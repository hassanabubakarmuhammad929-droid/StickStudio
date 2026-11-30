import { AlertCircle, CheckCircle2, Download, Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { getResolutionForProject, SOUNDSCAPE_CATALOG } from '../engine/worldGenerator';
import type {
  AspectRatioId,
  AudioMixConfig,
  OutputQualityId,
  SoundscapePresetId,
  StoryProject,
} from '../types/studio';
import { formatTimecode } from './StoryboardWorkspace';

interface ExportViewProps {
  project: StoryProject;
  isExporting: boolean;
  exportPhase: 'idle' | 'rendering' | 'uploading' | 'muxing';
  exportProgress: number;
  exportFrameInfo: { currentFrame: number; totalFrames: number; currentSceneIndex: number };
  exportError: string | null;
  lastExportUrl: string | null;
  onUpdateProjectSettings: (patch: {
    aspectRatio?: AspectRatioId;
    outputQuality?: OutputQualityId;
    audioMix?: AudioMixConfig;
  }) => void;
  onStartExport: (options: {
    fps: number;
    includeAmbience: boolean;
    includeSfx: boolean;
    includeSubtitles: boolean;
  }) => void;
  onCancelExport: () => void;
}

export function ExportView({
  project,
  isExporting,
  exportPhase,
  exportProgress,
  exportFrameInfo,
  exportError,
  lastExportUrl,
  onUpdateProjectSettings,
  onStartExport,
  onCancelExport,
}: ExportViewProps) {
  const [fps, setFps] = useState<number>(project.duration >= 300 ? 15 : 24);
  const [includeAmbience, setIncludeAmbience] = useState<boolean>(true);
  const [includeSfx, setIncludeSfx] = useState<boolean>(true);
  const [includeSubtitles, setIncludeSubtitles] = useState<boolean>(false);

  const dims = getResolutionForProject(project.aspectRatio, project.outputQuality);
  const { audioMix } = project;

  const phaseText =
    exportPhase === 'muxing'
      ? 'Muxing 1080p MP4 with full narration audio via FFmpeg...'
      : exportPhase === 'uploading'
      ? 'Attaching original narration and soundscape audio...'
      : `Rendering scene ${exportFrameInfo.currentSceneIndex + 1} of ${project.scenes.length} (frame ${exportFrameInfo.currentFrame} / ${exportFrameInfo.totalFrames})`;

  return (
    <div className="flex-1 overflow-y-auto bg-[#0D0F12]">
      <div className="max-w-[960px] mx-auto px-6 py-8 space-y-6">
        <div className="pb-5 border-b border-white/[0.08]">
          <h1 className="font-display text-2xl font-bold text-[#F1F3F5]">Export Production MP4</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Render {project.title} in full {formatTimecode(project.duration)} length, preserving your complete uploaded narration track.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Video Output Settings */}
          <div className="p-5 rounded-lg bg-[#13161B] border border-white/[0.08] space-y-4">
            <h2 className="text-sm font-semibold text-[#F1F3F5]">Video Output</h2>

            <div className="space-y-1.5">
              <span className="block text-xs text-[#94A3B8]">Aspect Ratio</span>
              <div className="grid grid-cols-2 gap-2 p-1 bg-[#0D0F12] border border-white/[0.06] rounded-md">
                {(['16:9', '9:16'] as AspectRatioId[]).map((ar) => (
                  <button
                    key={ar}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onUpdateProjectSettings({ aspectRatio: ar })}
                    className={`py-1.5 text-xs font-medium rounded cursor-pointer ${
                      project.aspectRatio === ar
                        ? 'bg-[#232832] text-[#F1F3F5]'
                        : 'text-[#94A3B8]'
                    }`}
                  >
                    {ar === '16:9' ? '16:9 Landscape' : '9:16 Vertical'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs text-[#94A3B8]">Resolution</span>
              <div className="grid grid-cols-3 gap-2 p-1 bg-[#0D0F12] border border-white/[0.06] rounded-md">
                {(['1080p', '720p', 'draft'] as OutputQualityId[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isExporting}
                    onClick={() => onUpdateProjectSettings({ outputQuality: q })}
                    className={`py-1.5 text-xs font-medium rounded uppercase cursor-pointer ${
                      project.outputQuality === q
                        ? 'bg-[#232832] text-[#F1F3F5]'
                        : 'text-[#94A3B8]'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
              <p className="text-[11px] font-mono text-[#64748B]">
                Output frame size: {dims.width} × {dims.height} px
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs text-[#94A3B8]">Frame Rate</span>
              <div className="grid grid-cols-3 gap-2 p-1 bg-[#0D0F12] border border-white/[0.06] rounded-md">
                {[12, 15, 24].map((val) => (
                  <button
                    key={val}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setFps(val)}
                    className={`py-1.5 text-xs font-mono rounded cursor-pointer ${
                      fps === val ? 'bg-[#232832] text-[#F1F3F5]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {val} fps
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between pt-2 text-xs text-[#CBD5E1] cursor-pointer">
              <span>Burn Narration Captions into Video</span>
              <input
                type="checkbox"
                checked={includeSubtitles}
                disabled={isExporting}
                onChange={(e) => setIncludeSubtitles(e.target.checked)}
                className="accent-amber-500 w-4 h-4"
              />
            </label>
          </div>

          {/* Audio Synchronization & Mix */}
          <div className="p-5 rounded-lg bg-[#13161B] border border-white/[0.08] space-y-4">
            <h2 className="text-sm font-semibold text-[#F1F3F5]">Audio & Narration Mix</h2>

            <div className="p-3 rounded-md bg-[#0D0F12] border border-white/[0.06] text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[#CBD5E1] truncate">{project.audioName}</span>
                <span className="font-mono tabular-nums text-amber-400">
                  {formatTimecode(project.duration)}
                </span>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Original narration is preserved at full duration without shortening.
              </p>
            </div>

            <label className="block space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#94A3B8]">Narration Volume</span>
                <span className="font-mono tabular-nums text-[#CBD5E1]">
                  {Math.round(audioMix.narrationVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                disabled={isExporting}
                value={audioMix.narrationVolume}
                onChange={(e) =>
                  onUpdateProjectSettings({
                    audioMix: { ...audioMix, narrationVolume: Number(e.target.value) },
                  })
                }
                className="w-full studio-slider"
              />
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="text-[#94A3B8]">Optional Ambient Soundscape</span>
              <select
                value={audioMix.soundscapeId}
                disabled={isExporting}
                onChange={(e) =>
                  onUpdateProjectSettings({
                    audioMix: { ...audioMix, soundscapeId: e.target.value as SoundscapePresetId },
                  })
                }
                className="w-full h-9 px-2.5 bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
              >
                {SOUNDSCAPE_CATALOG.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-2 pt-1 text-xs text-[#CBD5E1]">
              <label className="flex items-center justify-between cursor-pointer">
                <span>Include Background Ambience</span>
                <input
                  type="checkbox"
                  checked={includeAmbience}
                  disabled={isExporting}
                  onChange={(e) => setIncludeAmbience(e.target.checked)}
                  className="accent-amber-500 w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer">
                <span>Include Footsteps & Environmental SFX</span>
                <input
                  type="checkbox"
                  checked={includeSfx}
                  disabled={isExporting}
                  onChange={(e) => setIncludeSfx(e.target.checked)}
                  className="accent-amber-500 w-4 h-4"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Export Progress & Trigger */}
        <div className="p-5 rounded-lg bg-[#13161B] border border-white/[0.08] space-y-4">
          {isExporting ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-[#F1F3F5] font-medium">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>{phaseText}</span>
                </span>
                <span className="font-mono tabular-nums text-amber-400">
                  {Math.round(exportProgress * 100)}%
                </span>
              </div>
              <div className="h-2.5 w-full bg-[#0D0F12] rounded-full overflow-hidden border border-white/[0.08]">
                <div
                  className="h-full bg-amber-500 transition-[width] duration-150"
                  style={{ width: `${Math.round(exportProgress * 100)}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onCancelExport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C212A] hover:bg-red-600/80 text-[#F1F3F5] border border-white/[0.1] rounded-md cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel Export</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-[#94A3B8]">
                Ready to render {project.scenes.length} synchronized scenes at {dims.width}×{dims.height} ({fps} fps).
              </div>
              <button
                type="button"
                onClick={() =>
                  onStartExport({ fps, includeAmbience, includeSfx, includeSubtitles })
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-amber-500 hover:bg-amber-400 text-[#0D0F12] rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Render & Download MP4</span>
              </button>
            </div>
          )}

          {exportError && (
            <div className="p-3 rounded-md bg-red-950/50 border border-red-500/40 flex items-center gap-2 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          {lastExportUrl && !isExporting && (
            <div className="p-3 rounded-md bg-emerald-950/40 border border-emerald-500/40 flex items-center justify-between gap-3 text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>MP4 export finished successfully.</span>
              </div>
              <a
                href={lastExportUrl}
                download={`${project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'storymotion'}.mp4`}
                className="px-3 py-1.5 rounded bg-emerald-500 text-[#0D0F12] font-semibold hover:bg-emerald-400"
              >
                Download Again
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
