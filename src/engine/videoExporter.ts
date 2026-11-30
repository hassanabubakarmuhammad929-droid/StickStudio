import type { StoryProject } from '../types/studio';
import { audioEngine } from './audioEngine';
import { clearRendererCache, renderStoryFrame } from './storyMotionRenderer';
import { getResolutionForProject } from './worldGenerator';

export interface ExportVideoParams {
  project: StoryProject;
  fps: number;
  includeAmbience: boolean;
  includeSfx: boolean;
  includeSubtitles: boolean;
  signal: AbortSignal;
  onProgress: (info: {
    phase: 'rendering' | 'uploading' | 'muxing';
    progress: number;
    currentFrame: number;
    totalFrames: number;
    currentSceneIndex: number;
  }) => void;
}

const CHUNK_FLUSH_BYTES = 3_000_000;

async function uploadBlobInChunks(url: string, blob: Blob, signal: AbortSignal): Promise<void> {
  const sliceSize = 8_000_000;
  for (let offset = 0; offset < blob.size; offset += sliceSize) {
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const slice = blob.slice(offset, Math.min(blob.size, offset + sliceSize));
    const buf = await slice.arrayBuffer();
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf,
      signal,
    });
    if (!res.ok) {
      throw new Error('Failed uploading audio track for export.');
    }
  }
}

function getH264CodecForSize(width: number, height: number): string {
  return width >= 1920 || height >= 1920 ? 'avc1.420028' : 'avc1.42001f';
}

async function isWebCodecsH264Supported(width: number, height: number, fps: number): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return false;
  try {
    const check = await VideoEncoder.isConfigSupported({
      codec: getH264CodecForSize(width, height),
      width,
      height,
      bitrate: width >= 1920 || height >= 1920 ? 3_800_000 : 1_800_000,
      framerate: fps,
      hardwareAcceleration: 'prefer-hardware',
    });
    return Boolean(check.supported);
  } catch {
    return false;
  }
}

export async function exportStoryMotionMp4(params: ExportVideoParams): Promise<Blob> {
  const { project, fps, includeAmbience, includeSfx, includeSubtitles, signal, onProgress } = params;
  const { width, height } = getResolutionForProject(project.aspectRatio, project.outputQuality);
  const duration = Math.max(2, project.duration);
  const totalFrames = Math.max(12, Math.round(duration * fps));

  const startRes = await fetch('/api/export/start', { method: 'POST', signal });
  if (!startRes.ok) throw new Error('Could not initialize server export session.');
  const { jobId } = (await startRes.json()) as { jobId: string };

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  clearRendererCache();

  const canUseH264 = await isWebCodecsH264Supported(width, height, fps);
  let mode: 'h264' | 'mjpeg' = canUseH264 ? 'h264' : 'mjpeg';

  let pendingBytes = 0;
  let pendingParts: Uint8Array[] = [];
  let totalEncodedChunks = 0;

  const flushVideoParts = async () => {
    if (pendingParts.length === 0) return;
    const merged = new Uint8Array(pendingBytes);
    let pos = 0;
    for (const part of pendingParts) {
      merged.set(part, pos);
      pos += part.byteLength;
    }
    pendingParts = [];
    pendingBytes = 0;

    const res = await fetch(`/api/export/chunk?jobId=${encodeURIComponent(jobId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: merged,
      signal,
    });
    if (!res.ok) throw new Error('Failed uploading video frame batch.');
  };

  const findSceneIndexAt = (t: number) => {
    const idx = project.scenes.findIndex((s) => t >= s.startTime && t <= s.endTime);
    return idx >= 0 ? idx : Math.max(0, project.scenes.length - 1);
  };

  if (mode === 'h264') {
    let encoderError: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const arr = new Uint8Array(chunk.byteLength);
        chunk.copyTo(arr);
        pendingParts.push(arr);
        pendingBytes += arr.byteLength;
        totalEncodedChunks++;
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });

    encoder.configure({
      codec: getH264CodecForSize(width, height),
      width,
      height,
      bitrate: width >= 1920 || height >= 1920 ? 3_800_000 : 1_800_000,
      framerate: fps,
      avc: { format: 'annexb' },
      latencyMode: 'quality',
    } as VideoEncoderConfig);

    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) {
        try {
          encoder.close();
        } catch {
          // ignore
        }
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encoderError) throw encoderError;

      const t = f / fps;
      renderStoryFrame({
        ctx,
        width,
        height,
        time: t,
        duration,
        world: project.worldBlueprint,
        characterBible: project.characterBible,
        supportingCharacters: project.supportingCharacters,
        scenes: project.scenes,
        worldState: project.worldState,
        visualStyle: project.visualStyle,
        timeMarkers: project.timeMarkers,
        audioEnvelope: project.energyEnvelope,
        showSubtitles: includeSubtitles,
      });

      const timestampUs = Math.round((f * 1_000_000) / fps);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs });
      encoder.encode(frame, { keyFrame: f % (fps * 4) === 0 });
      frame.close();

      if (encoder.encodeQueueSize > 20) {
        await encoder.flush();
      }
      if (pendingBytes >= CHUNK_FLUSH_BYTES) {
        await flushVideoParts();
      }
      if (f % 15 === 0) {
        onProgress({
          phase: 'rendering',
          progress: (f / totalFrames) * 0.9,
          currentFrame: f,
          totalFrames,
          currentSceneIndex: findSceneIndexAt(t),
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await encoder.flush();
    encoder.close();
    if (encoderError) throw encoderError;
    await flushVideoParts();

    if (totalEncodedChunks === 0) {
      mode = 'mjpeg';
    }
  }

  if (mode === 'mjpeg') {
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const t = f / fps;
      renderStoryFrame({
        ctx,
        width,
        height,
        time: t,
        duration,
        world: project.worldBlueprint,
        characterBible: project.characterBible,
        supportingCharacters: project.supportingCharacters,
        scenes: project.scenes,
        worldState: project.worldState,
        visualStyle: project.visualStyle,
        timeMarkers: project.timeMarkers,
        audioEnvelope: project.energyEnvelope,
        showSubtitles: includeSubtitles,
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.78)
      );
      if (blob) {
        const buf = new Uint8Array(await blob.arrayBuffer());
        pendingParts.push(buf);
        pendingBytes += buf.byteLength;
      }

      if (pendingBytes >= CHUNK_FLUSH_BYTES) {
        await flushVideoParts();
      }
      if (f % 8 === 0) {
        onProgress({
          phase: 'rendering',
          progress: (f / totalFrames) * 0.9,
          currentFrame: f,
          totalFrames,
          currentSceneIndex: findSceneIndexAt(t),
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await flushVideoParts();
  }

  onProgress({
    phase: 'uploading',
    progress: 0.92,
    currentFrame: totalFrames,
    totalFrames,
    currentSceneIndex: Math.max(0, project.scenes.length - 1),
  });

  const voiceBlob = audioEngine.getVoiceBlob();
  if (voiceBlob && !project.audioMix.narrationMuted) {
    await uploadBlobInChunks(
      `/api/export/audio?jobId=${encodeURIComponent(jobId)}&kind=voice`,
      voiceBlob,
      signal
    );
  }

  if (includeAmbience && !project.audioMix.bgmMuted && project.audioMix.soundscapeId !== 'none') {
    if (project.audioMix.soundscapeId === 'custom') {
      const customBgm = audioEngine.getCustomBgmBlob();
      if (customBgm) {
        await uploadBlobInChunks(
          `/api/export/audio?jobId=${encodeURIComponent(jobId)}&kind=ambience`,
          customBgm,
          signal
        );
      }
    } else {
      const wavLoop = await audioEngine.renderAmbienceLoopWav(project.audioMix.soundscapeId);
      if (wavLoop) {
        await uploadBlobInChunks(
          `/api/export/audio?jobId=${encodeURIComponent(jobId)}&kind=ambience`,
          wavLoop,
          signal
        );
      }
    }
  }

  if (includeSfx && !project.audioMix.sfxMuted && project.audioMix.sfxVolume > 0.02) {
    const sfxTimeline = await audioEngine.renderTimelineSfxWav(project.scenes, duration);
    await uploadBlobInChunks(
      `/api/export/audio?jobId=${encodeURIComponent(jobId)}&kind=sfx`,
      sfxTimeline,
      signal
    );
  }

  onProgress({
    phase: 'muxing',
    progress: 0.97,
    currentFrame: totalFrames,
    totalFrames,
    currentSceneIndex: Math.max(0, project.scenes.length - 1),
  });

  const safeFileSlug = project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'storymotion-video';

  const finishRes = await fetch('/api/export/finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jobId,
      mode,
      fps,
      duration,
      filename: `${safeFileSlug}.mp4`,
      voiceVolume: project.audioMix.narrationVolume,
      bgmVolume: includeAmbience ? project.audioMix.bgmVolume * 0.55 : 0,
      sfxVolume: includeSfx ? project.audioMix.sfxVolume * 0.45 : 0,
    }),
    signal,
  });

  if (!finishRes.ok) {
    throw new Error('Server failed to encode MP4 video.');
  }

  return finishRes.blob();
}
