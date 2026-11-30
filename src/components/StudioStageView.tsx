import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Mic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Subtitles,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { audioEngine } from '../engine/audioEngine';
import { VISUAL_STYLES } from '../engine/worldGenerator';
import type {
  AspectRatioId,
  OutputQualityId,
  StoryProject,
  VisualStyleId,
} from '../types/studio';
import { formatTimecode } from './StoryboardWorkspace';

interface StudioStageViewProps {
  project: StoryProject;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  currentTime: number;
  isPlaying: boolean;
  isLooping: boolean;
  showSubtitles: boolean;
  analysisStep: string | null;
  analysisError: string | null;
  onClearError: () => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onToggleSubtitles: () => void;
  onSeek: (time: number) => void;
  onPrevScene: () => void;
  onNextScene: () => void;
  onChangeVisualStyle: (style: VisualStyleId) => void;
  onChangeAspectRatio: (ratio: AspectRatioId) => void;
  onCreateProjectFromVoiceover: (params: {
    title: string;
    audioFile: File | Blob;
    audioName: string;
    audioMimeType: string;
    duration: number;
    peaks: number[];
    energyEnvelope: number[];
    visualStyle: VisualStyleId;
    aspectRatio: AspectRatioId;
    outputQuality: OutputQualityId;
    manualTranscript?: string;
  }) => Promise<void>;
  onOpenScenes: () => void;
  onGoToExport: () => void;
}

const STORY_IDEAS = [
  '30 Days After a Nuclear Blast',
  '100 Days After Civilization Collapsed',
  '10 Days Surviving in a Frozen City',
  '7 Days Lost in a Prehistoric Forest',
  '20 Days Trapped in an Abandoned Underground City',
];

function formatDur(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function titleFromFilename(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base || base.length < 4) return '30 Days After a Nuclear Blast';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function StudioStageView({
  project,
  canvasRef,
  currentTime,
  isPlaying,
  isLooping,
  showSubtitles,
  analysisStep,
  analysisError,
  onClearError,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onToggleSubtitles,
  onSeek,
  onPrevScene,
  onNextScene,
  onChangeVisualStyle,
  onChangeAspectRatio,
  onCreateProjectFromVoiceover,
  onOpenScenes,
  onGoToExport,
}: StudioStageViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [storyTitle, setStoryTitle] = useState(project.title);
  const [manualTranscript, setManualTranscript] = useState('');
  const [showScriptInput, setShowScriptInput] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [decodingAudio, setDecodingAudio] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  useEffect(() => {
    setStoryTitle(project.title);
  }, [project.id, project.title]);

  const activeSceneIndex = Math.max(
    0,
    project.scenes.findIndex((s) => currentTime >= s.startTime && currentTime <= s.endTime)
  );
  const activeScene = project.scenes[activeSceneIndex] || project.scenes[0];

  const canvasDims =
    project.aspectRatio === '9:16'
      ? { width: 540, height: 960 }
      : { width: 1280, height: 720 };

  const isBusy = Boolean(analysisStep) || decodingAudio;
  const activeError = localError || analysisError;
  const hasUploadedVoiceover = !project.audioName.includes('Demo Preview');

  const processVoiceoverAndRunBackground = async (
    blob: File | Blob,
    fileName: string,
    mimeType: string
  ) => {
    setLocalError(null);
    onClearError();
    setDecodingAudio(true);

    try {
      const decoded = await audioEngine.decodeBlob(blob);
      setDecodingAudio(false);

      const resolvedTitle = storyTitle.trim() || titleFromFilename(fileName);

      await onCreateProjectFromVoiceover({
        title: resolvedTitle,
        audioFile: blob,
        audioName: fileName,
        audioMimeType: mimeType,
        duration: decoded.buffer.duration,
        peaks: decoded.peaks,
        energyEnvelope: decoded.energyEnvelope,
        visualStyle: project.visualStyle,
        aspectRatio: project.aspectRatio,
        outputQuality: project.outputQuality,
        manualTranscript: manualTranscript.trim() || undefined,
      });
    } catch (err) {
      setDecodingAudio(false);
      setLocalError(
        err instanceof Error
          ? `Could not process audio: ${err.message}`
          : 'Unsupported or corrupted audio file.'
      );
    }
  };

  const handleFileSelected = async (file: File) => {
    await processVoiceoverAndRunBackground(
      file,
      file.name,
      file.type || 'audio/mpeg'
    );
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileSelected(file);
    }
  };

  const handleToggleMic = async () => {
    setLocalError(null);
    onClearError();
    if (isRecording) {
      setIsRecording(false);
      setMicLevel(0);
      try {
        setDecodingAudio(true);
        const res = await audioEngine.stopMicRecording();
        setDecodingAudio(false);
        await onCreateProjectFromVoiceover({
          title: storyTitle.trim() || project.title,
          audioFile: res.blob,
          audioName: 'Recorded Narration.webm',
          audioMimeType: res.blob.type || 'audio/webm',
          duration: res.buffer.duration,
          peaks: res.peaks,
          energyEnvelope: res.energyEnvelope,
          visualStyle: project.visualStyle,
          aspectRatio: project.aspectRatio,
          outputQuality: project.outputQuality,
          manualTranscript: manualTranscript.trim() || undefined,
        });
      } catch (err) {
        setDecodingAudio(false);
        setLocalError(err instanceof Error ? err.message : 'Microphone capture failed.');
      }
    } else {
      try {
        await audioEngine.startMicRecording((lvl) => setMicLevel(lvl));
        setIsRecording(true);
      } catch (err) {
        setLocalError(
          err instanceof Error
            ? `Microphone access denied: ${err.message}`
            : 'Microphone unavailable.'
        );
      }
    }
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[#0D0F12]">
      <div className="max-w-[1280px] mx-auto w-full px-4 sm:px-6 py-4 space-y-4">
        {/* Compact Metadata & Quick Stage Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 text-xs text-[#94A3B8]">
            <span className="font-semibold text-sm text-[#F1F3F5] truncate">{project.title}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{project.worldBlueprint.worldName}</span>
            {activeScene && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400 truncate">
                  Scene {activeScene.sceneNumber}: {activeScene.locationName}
                </span>
                {activeScene.emotionalState && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#CBD5E1] capitalize truncate">
                      {activeScene.emotionalState}
                    </span>
                  </>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center p-0.5 bg-[#13161B] border border-white/[0.1] rounded-md text-xs">
              {(['16:9', '9:16'] as AspectRatioId[]).map((ar) => (
                <button
                  key={ar}
                  type="button"
                  onClick={() => onChangeAspectRatio(ar)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    project.aspectRatio === ar
                      ? 'bg-[#232832] text-[#F1F3F5]'
                      : 'text-[#94A3B8] hover:text-[#F1F3F5]'
                  }`}
                >
                  {ar}
                </button>
              ))}
            </div>

            <select
              value={project.visualStyle}
              onChange={(e) => onChangeVisualStyle(e.target.value as VisualStyleId)}
              aria-label="Visual style"
              className="h-8 px-2.5 text-xs bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded-md"
            >
              {VISUAL_STYLES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onOpenScenes}
              className="h-8 px-3 text-xs font-medium text-[#CBD5E1] hover:text-[#F1F3F5] bg-[#13161B] hover:bg-[#1C212A] border border-white/[0.1] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Edit Scenes
            </button>
          </div>
        </div>

        {/* BIG PREVIEW SCREEN */}
        <section
          aria-label="Animation preview screen"
          className="rounded-xl bg-[#08090C] border border-white/[0.09] overflow-hidden"
        >
          <div className="w-full flex items-center justify-center bg-[#060709]">
            <div
              onClick={onTogglePlay}
              title={isPlaying ? 'Click to pause preview' : 'Click to play preview'}
              className={`relative cursor-pointer select-none mx-auto ${
                project.aspectRatio === '9:16'
                  ? 'aspect-[9/16] h-[64vh] max-h-[680px]'
                  : 'aspect-video w-full max-w-[calc(64vh*16/9)]'
              }`}
            >
              <canvas
                ref={canvasRef}
                width={canvasDims.width}
                height={canvasDims.height}
                className="w-full h-full object-contain block"
              />
            </div>
          </div>

          {/* Transport Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-white/[0.08] bg-[#13161B]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPrevScene}
                aria-label="Previous scene"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#1C212A] hover:bg-[#252B36] text-[#CBD5E1] border border-white/[0.08] cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0D0F12] cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onNextScene}
                aria-label="Next scene"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#1C212A] hover:bg-[#252B36] text-[#CBD5E1] border border-white/[0.08] cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onStop}
                aria-label="Reset to start"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#1C212A] hover:bg-[#252B36] text-[#CBD5E1] border border-white/[0.08] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onToggleLoop}
                className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-xs border whitespace-nowrap shrink-0 cursor-pointer ${
                  isLooping
                    ? 'bg-[#232832] text-amber-400 border-amber-500/40'
                    : 'bg-[#1C212A] text-[#94A3B8] border-white/[0.08]'
                }`}
              >
                <Repeat className="w-3 h-3" />
                <span>Loop</span>
              </button>

              <button
                type="button"
                onClick={onToggleSubtitles}
                className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-xs border whitespace-nowrap shrink-0 cursor-pointer ${
                  showSubtitles
                    ? 'bg-[#232832] text-amber-400 border-amber-500/40'
                    : 'bg-[#1C212A] text-[#94A3B8] border-white/[0.08]'
                }`}
              >
                <Subtitles className="w-3 h-3" />
                <span>Captions</span>
              </button>
            </div>

            <div className="flex-1 min-w-[180px] mx-1">
              <input
                type="range"
                min={0}
                max={project.duration}
                step={0.25}
                value={Math.min(project.duration, currentTime)}
                onChange={(e) => onSeek(Number(e.target.value))}
                aria-label="Preview timeline scrubber"
                className="w-full studio-slider"
              />
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="font-mono text-xs tabular-nums text-[#CBD5E1] whitespace-nowrap">
                {formatTimecode(currentTime)} <span className="text-[#64748B]">/</span>{' '}
                <span className="text-[#94A3B8]">{formatTimecode(project.duration)}</span>
              </span>

              <button
                type="button"
                onClick={onGoToExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#0D0F12] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export MP4</span>
              </button>
            </div>
          </div>
        </section>

        {/* VOICEOVER UPLOAD SECTION (Directly Below Big Preview Screen) */}
        <section
          aria-label="Voiceover upload and automatic generation"
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl bg-[#13161B] border transition-colors p-5 space-y-4 ${
            isDragging ? 'border-amber-500 bg-[#181C24]' : 'border-white/[0.08]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileSelected(file);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
                Voiceover Upload
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Drop or upload 10–25 min narration (MP3, WAV, M4A) — transcription, unique world creation, and stick-figure scenes run automatically in the background.
              </p>
            </div>

            <div className="text-xs text-[#94A3B8] font-mono tabular-nums whitespace-nowrap">
              {hasUploadedVoiceover ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    {project.audioName} · {formatDur(project.duration)}
                  </span>
                </span>
              ) : (
                <span>Demo Preview · {formatDur(project.duration)}</span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Upload & Record Drop Zone */}
            <div className="lg:col-span-5 p-4 rounded-lg bg-[#0D0F12] border border-dashed border-white/[0.14] flex flex-col justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={isBusy || isRecording}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0D0F12] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{hasUploadedVoiceover ? 'Upload New Voiceover' : 'Upload Voiceover'}</span>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleToggleMic}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isRecording
                      ? 'bg-red-600 hover:bg-red-500 border-red-500 text-white'
                      : 'bg-[#1C212A] hover:bg-[#252B36] border-white/[0.1] text-[#CBD5E1]'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop & Generate</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      <span>Record Voiceover</span>
                    </>
                  )}
                </button>
              </div>

              {isRecording ? (
                <div className="h-2 w-full bg-[#13161B] rounded-full overflow-hidden border border-white/[0.08]">
                  <div
                    className="h-full bg-red-500 transition-[width] duration-75"
                    style={{ width: `${Math.round(micLevel * 100)}%` }}
                  />
                </div>
              ) : (
                <p className="text-[11px] text-[#64748B]">
                  Drag and drop an audio file anywhere in this box to start generating automatically.
                </p>
              )}
            </div>

            {/* Story Title / Theme & Optional Transcript */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="studio-story-title" className="text-xs font-medium text-[#CBD5E1]">
                  Story Title / World Theme
                </label>
                <button
                  type="button"
                  onClick={() => setShowScriptInput((s) => !s)}
                  className="text-[11px] text-[#94A3B8] hover:text-amber-400 transition-colors cursor-pointer"
                >
                  {showScriptInput ? 'Hide Script Override' : 'Optional Script Override'}
                </button>
              </div>

              <input
                id="studio-story-title"
                type="text"
                value={storyTitle}
                disabled={isBusy}
                onChange={(e) => {
                  setStoryTitle(e.target.value);
                }}
                placeholder="e.g. 30 Days After a Nuclear Blast"
                className="w-full h-10 px-3.5 text-sm bg-[#0D0F12] text-[#F1F3F5] placeholder:text-[#64748B] border border-white/[0.12] rounded-lg focus:outline-none focus:border-amber-500"
              />

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                <span className="text-[#64748B]">Themes:</span>
                {STORY_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setStoryTitle(idea);
                    }}
                    className="text-[#94A3B8] hover:text-amber-400 transition-colors cursor-pointer"
                  >
                    {idea}
                  </button>
                ))}
              </div>

              {showScriptInput && (
                <textarea
                  rows={2}
                  value={manualTranscript}
                  disabled={isBusy}
                  onChange={(e) => setManualTranscript(e.target.value)}
                  placeholder="Optional: paste narration script if you want exact text instead of automatic audio transcription..."
                  className="w-full p-2.5 text-xs bg-[#0D0F12] text-[#F1F3F5] placeholder:text-[#64748B] border border-white/[0.1] rounded-lg focus:outline-none focus:border-amber-500"
                />
              )}
            </div>
          </div>

          {/* Live Background Pipeline Status */}
          {(decodingAudio || analysisStep) && (
            <div className="p-3.5 rounded-lg bg-[#0D0F12] border border-amber-500/40 space-y-2">
              <div className="flex items-center justify-between gap-3 text-xs text-[#F1F3F5]">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
                  <span>
                    {decodingAudio
                      ? 'Decoding narration audio waveform...'
                      : analysisStep}
                  </span>
                </span>
                <span className="text-[11px] text-[#94A3B8] font-mono">
                  Running in background
                </span>
              </div>
              <div className="h-1.5 w-full bg-[#1C212A] rounded-full overflow-hidden">
                <div className="h-full w-2/3 bg-amber-500/80 animate-pulse rounded-full" />
              </div>
            </div>
          )}

          {activeError && (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 flex items-center gap-2 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{activeError}</span>
            </div>
          )}

          {/* Active Voiceover Waveform Preview */}
          {hasUploadedVoiceover && !isBusy && (
            <div className="pt-1">
              <div className="h-7 flex items-center gap-[2px] px-2 rounded-md bg-[#0D0F12] border border-white/[0.06] overflow-hidden">
                {project.peaks.slice(0, 150).map((pk, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${Math.max(14, Math.round(pk * 85))}%` }}
                    className="flex-1 bg-amber-500/65 rounded-full min-w-[1px]"
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
