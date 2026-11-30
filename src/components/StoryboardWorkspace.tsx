import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { renderStoryFrame } from '../engine/storyMotionRenderer';
import { auditStoryboard } from '../engine/storyboardAudit';
import { normalizeManualAndAutoTimeMarkers } from '../engine/timeMarkerEngine';
import {
  CAMERA_COMPOSITIONS,
  CHARACTER_ACTIONS,
  getCharacterStateAtScene,
  LIGHTING_MOODS,
  OBSTACLE_LIBRARY,
  VISUAL_STYLES,
} from '../engine/worldGenerator';
import type {
  CameraComposition,
  CharacterAction,
  EmotionalState,
  EnvironmentalEventType,
  LightingMood,
  ObstacleType,
  StoryboardScene,
  StoryProject,
  TimeMarker,
  TimeMarkerPosition,
  VisualStyleId,
} from '../types/studio';

interface StoryboardWorkspaceProps {
  project: StoryProject;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  currentTime: number;
  isPlaying: boolean;
  isLooping: boolean;
  showSubtitles: boolean;
  regeneratingSceneId: string | null;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onToggleSubtitles: () => void;
  onSeek: (time: number) => void;
  onPrevScene: () => void;
  onNextScene: () => void;
  onUpdateScene: (sceneId: string, patch: Partial<StoryboardScene>) => void;
  onAdjustSceneDuration: (sceneId: string, deltaSec: number) => void;
  onReorderScene: (sceneId: string, direction: 'up' | 'down') => void;
  onRegenerateScene: (scene: StoryboardScene) => void;
  onUpdateTimeMarkers: (markers: TimeMarker[]) => void;
  onRegenerateTimeMarkers: () => void;
  onAutoFixStoryboard: () => void;
  onChangeVisualStyle: (style: VisualStyleId) => void;
  onGoToExport: () => void;
}

const EMOTIONAL_STATES: Array<{ id: EmotionalState; label: string }> = [
  { id: 'shock', label: 'Shock' },
  { id: 'fear', label: 'Fear' },
  { id: 'confusion', label: 'Confusion' },
  { id: 'loneliness', label: 'Loneliness' },
  { id: 'curiosity', label: 'Curiosity' },
  { id: 'desperation', label: 'Desperation' },
  { id: 'exhaustion', label: 'Exhaustion' },
  { id: 'discovery', label: 'Discovery' },
  { id: 'hope', label: 'Hope' },
  { id: 'relief', label: 'Relief' },
  { id: 'grief', label: 'Grief' },
  { id: 'determination', label: 'Determination' },
  { id: 'acceptance', label: 'Acceptance' },
];

const LIVING_WORLD_EVENTS: Array<{ id: EnvironmentalEventType; label: string }> = [
  { id: 'drifting-clouds', label: 'Drifting Clouds' },
  { id: 'distant-smoke', label: 'Distant Smoke' },
  { id: 'flickering-fire', label: 'Flickering Fire' },
  { id: 'floating-embers', label: 'Floating Embers' },
  { id: 'birds-skyline', label: 'Skyline Birds' },
  { id: 'crows-taking-flight', label: 'Crows Flight' },
  { id: 'wildlife-deer', label: 'Wildlife Deer' },
  { id: 'wind-grass', label: 'Wind Grass' },
  { id: 'swaying-cables', label: 'Swaying Cables' },
  { id: 'swaying-signs', label: 'Swaying Signs' },
  { id: 'rain-puddles', label: 'Rain Puddles' },
  { id: 'storm-lightning', label: 'Storm Lightning' },
  { id: 'distant-settlement-lights', label: 'Settlement Lights' },
];

const MARKER_POSITIONS: Array<{ id: TimeMarkerPosition; label: string }> = [
  { id: 'upper-center', label: 'Upper Center' },
  { id: 'center', label: 'Center Title' },
  { id: 'top-left', label: 'Top Left' },
  { id: 'bottom-left', label: 'Bottom Left' },
];

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function SceneThumbnail({
  project,
  scene,
}: {
  project: StoryProject;
  scene: StoryboardScene;
}) {
  const thumbRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = thumbRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const midTime = (scene.startTime + scene.endTime) * 0.5;
    renderStoryFrame({
      ctx,
      width: c.width,
      height: c.height,
      time: midTime,
      duration: project.duration,
      world: project.worldBlueprint,
      characterBible: project.characterBible,
      supportingCharacters: project.supportingCharacters,
      scenes: project.scenes,
      worldState: project.worldState,
      visualStyle: project.visualStyle,
      audioEnvelope: project.energyEnvelope,
      showSubtitles: false,
      timeMarkers: [],
    });
  }, [
    project.characterBible,
    project.duration,
    project.energyEnvelope,
    project.scenes,
    project.supportingCharacters,
    project.visualStyle,
    project.worldBlueprint,
    project.worldState,
    scene,
  ]);

  return (
    <canvas
      ref={thumbRef}
      width={160}
      height={90}
      className="w-24 h-[54px] rounded border border-white/[0.1] bg-black shrink-0 object-cover"
    />
  );
}

export function StoryboardWorkspace({
  project,
  canvasRef,
  currentTime,
  isPlaying,
  isLooping,
  showSubtitles,
  regeneratingSceneId,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onToggleSubtitles,
  onSeek,
  onPrevScene,
  onNextScene,
  onUpdateScene,
  onAdjustSceneDuration,
  onReorderScene,
  onRegenerateScene,
  onUpdateTimeMarkers,
  onRegenerateTimeMarkers,
  onAutoFixStoryboard,
  onChangeVisualStyle,
  onGoToExport,
}: StoryboardWorkspaceProps) {
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const [expandedSceneId, setExpandedSceneId] = useState<string | null>(
    project.scenes[0]?.id || null
  );
  const [rightTab, setRightTab] = useState<'scenes' | 'markers' | 'audit'>('scenes');

  const timeMarkers = project.timeMarkers || [];
  const auditIssues = useMemo(() => auditStoryboard(project), [project]);

  const activeSceneIndex = Math.max(
    0,
    project.scenes.findIndex((s) => currentTime >= s.startTime && currentTime <= s.endTime)
  );
  const activeScene = project.scenes[activeSceneIndex] || project.scenes[0];
  const charState = getCharacterStateAtScene(
    project.characterBible,
    project.scenes,
    activeSceneIndex
  );

  const canvasDims =
    project.aspectRatio === '9:16'
      ? { width: 540, height: 960 }
      : { width: 960, height: 540 };

  const playheadPct = Math.min(
    100,
    Math.max(0, (currentTime / Math.max(0.1, project.duration)) * 100)
  );

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = timelineRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(Number((ratio * project.duration).toFixed(2)));
  };

  const handlePatchMarker = (markerId: string, patch: Partial<TimeMarker>) => {
    const next = timeMarkers.map((m) => (m.id === markerId ? { ...m, ...patch } : m));
    onUpdateTimeMarkers(normalizeManualAndAutoTimeMarkers(next, project.duration));
  };

  const handleDeleteMarker = (markerId: string) => {
    const next = timeMarkers.filter((m) => m.id !== markerId);
    onUpdateTimeMarkers(next);
  };

  const handleAddCustomMarker = () => {
    const start = Math.min(Math.max(0, project.duration - 4), Math.round(currentTime));
    const newMarker: TimeMarker = {
      id: `tm-manual-${Date.now()}`,
      label: 'DAY 1',
      matchedPhrase: 'Manual time marker',
      triggerTime: start,
      startTime: start,
      duration: 4.0,
      position: 'upper-center',
      enabled: true,
      source: 'manual',
    };
    onUpdateTimeMarkers(
      normalizeManualAndAutoTimeMarkers([...timeMarkers, newMarker], project.duration)
    );
  };

  const toggleSceneEnvEvent = (sc: StoryboardScene, ev: EnvironmentalEventType) => {
    const current = sc.environmentalActivity || [];
    const exists = current.includes(ev);
    const next = exists ? current.filter((x) => x !== ev) : [...current, ev];
    onUpdateScene(sc.id, { environmentalActivity: next });
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-[#0D0F12]">
      {/* Left: Animation Preview Stage + Timeline */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Stage Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 border-b border-white/[0.08] bg-[#13161B]">
          <div className="flex items-center gap-2 min-w-0 text-xs text-[#94A3B8]">
            <span className="font-semibold text-[#F1F3F5] truncate">{project.title}</span>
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

          <div className="flex items-center gap-3 shrink-0">
            <select
              value={project.visualStyle}
              onChange={(e) => onChangeVisualStyle(e.target.value as VisualStyleId)}
              aria-label="Visual style"
              className="h-7 px-2 text-xs bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.12] rounded-md"
            >
              {VISUAL_STYLES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>

            <span className="text-xs font-mono text-[#94A3B8] hidden xl:inline">
              {charState.condition} · {charState.accessories.join(', ') || 'no gear'}
            </span>
          </div>
        </div>

        {/* Canvas Viewport */}
        <div className="flex-1 flex items-center justify-center p-4 min-h-0 bg-[#08090C]">
          <div
            className={`relative bg-black border border-white/[0.08] rounded-lg overflow-hidden ${
              project.aspectRatio === '9:16'
                ? 'aspect-[9/16] h-full max-h-[540px]'
                : 'aspect-video w-full max-w-4xl max-h-full'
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

        {/* Transport Controls */}
        <div className="flex items-center justify-between gap-4 px-5 py-2.5 border-t border-white/[0.08] bg-[#13161B]">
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

          <div className="flex-1 max-w-md mx-2">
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

          <div className="font-mono text-xs tabular-nums text-[#CBD5E1] whitespace-nowrap shrink-0">
            {formatTimecode(currentTime)} <span className="text-[#64748B]">/</span>{' '}
            <span className="text-[#94A3B8]">{formatTimecode(project.duration)}</span>
          </div>
        </div>

        {/* Synchronized Timeline */}
        <div className="border-t border-white/[0.08] bg-[#101318] shrink-0">
          <div className="flex">
            <div className="w-28 shrink-0 border-r border-white/[0.06] divide-y divide-white/[0.05]">
              <div className="h-6 px-3 flex items-center text-[11px] font-mono text-[#64748B]">
                Timeline
              </div>
              <div className="h-10 px-3 flex items-center text-[11px] font-medium text-[#CBD5E1]">
                Scenes ({project.scenes.length})
              </div>
              <div className="h-10 px-3 flex items-center text-[11px] font-medium text-[#CBD5E1]">
                Narration
              </div>
            </div>

            <div
              ref={timelineRef}
              onClick={handleTimelineClick}
              className="relative flex-1 min-w-0 divide-y divide-white/[0.05] cursor-pointer select-none"
            >
              {/* Ruler + Time Marker Ticks */}
              <div className="h-6 relative bg-[#0D0F12]">
                {[0, 0.25, 0.5, 0.75, 1].map((r) => (
                  <span
                    key={r}
                    style={{
                      left: `${r * 100}%`,
                      transform:
                        r === 1 ? 'translateX(-100%)' : r === 0 ? 'none' : 'translateX(-50%)',
                    }}
                    className="absolute top-1 text-[10px] font-mono tabular-nums text-[#64748B] px-1"
                  >
                    {formatTimecode(r * project.duration)}
                  </span>
                ))}

                {timeMarkers
                  .filter((m) => m.enabled)
                  .map((m) => {
                    const left = (m.startTime / Math.max(0.1, project.duration)) * 100;
                    const width = Math.max(
                      0.5,
                      (m.duration / Math.max(0.1, project.duration)) * 100
                    );
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRightTab('markers');
                          onSeek(m.startTime);
                        }}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        title={`${m.label} (${formatTimecode(m.startTime)})`}
                        className="absolute bottom-0 h-1.5 bg-amber-400/90 hover:bg-amber-300 rounded-t-sm cursor-pointer z-10"
                      />
                    );
                  })}
              </div>

              {/* Scenes Track */}
              <div className="h-10 relative bg-[#15181E]/60">
                {project.scenes.map((sc) => {
                  const left = (sc.startTime / Math.max(0.1, project.duration)) * 100;
                  const width =
                    ((sc.endTime - sc.startTime) / Math.max(0.1, project.duration)) * 100;
                  const active = currentTime >= sc.startTime && currentTime <= sc.endTime;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedSceneId(sc.id);
                        setRightTab('scenes');
                        onSeek(sc.startTime);
                      }}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`Scene ${sc.sceneNumber}: ${sc.locationName}`}
                      className={`absolute inset-y-1 px-1 text-left rounded border overflow-hidden cursor-pointer ${
                        active
                          ? 'bg-amber-500/25 border-amber-500 text-amber-200'
                          : 'bg-[#1D222B] border-white/[0.08] text-[#94A3B8] hover:border-white/25'
                      }`}
                    >
                      <span className="block text-[10px] font-mono truncate">
                        {sc.sceneNumber}. {sc.action}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Audio Peaks Track */}
              <div className="h-10 relative bg-[#15181E]/40 flex items-center px-1 gap-[2px] overflow-hidden">
                {project.peaks.slice(0, 140).map((pk, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${Math.max(12, Math.round(pk * 85))}%` }}
                    className="flex-1 bg-emerald-400/60 rounded-full min-w-[1px]"
                  />
                ))}
              </div>

              {/* Playhead */}
              <div
                style={{ left: `${playheadPct}%` }}
                className="absolute top-0 bottom-0 w-[2px] bg-amber-500 pointer-events-none z-20"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right: Storyboard, Time Markers & QA Audit */}
      <aside className="w-full lg:w-[430px] shrink-0 border-l border-white/[0.08] bg-[#13161B] flex flex-col min-h-0">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F1F3F5]">Storyboard & Sync</h2>
            <p className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
              {project.scenes.filter((s) => s.approved).length}/{project.scenes.length} approved ·{' '}
              {timeMarkers.filter((m) => m.enabled).length} markers
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToExport}
            className="px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#0D0F12] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            Render Video
          </button>
        </div>

        {/* 3-Tab Segmented Switcher */}
        <div className="px-3 py-2 border-b border-white/[0.08] bg-[#101318] flex items-center gap-1">
          <button
            type="button"
            onClick={() => setRightTab('scenes')}
            className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              rightTab === 'scenes'
                ? 'bg-[#232832] text-[#F1F3F5]'
                : 'text-[#94A3B8] hover:text-[#F1F3F5]'
            }`}
          >
            Scenes ({project.scenes.length})
          </button>
          <button
            type="button"
            onClick={() => setRightTab('markers')}
            className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              rightTab === 'markers'
                ? 'bg-[#232832] text-[#F1F3F5]'
                : 'text-[#94A3B8] hover:text-[#F1F3F5]'
            }`}
          >
            Time Markers ({timeMarkers.filter((m) => m.enabled).length})
          </button>
          <button
            type="button"
            onClick={() => setRightTab('audit')}
            className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              rightTab === 'audit'
                ? 'bg-[#232832] text-[#F1F3F5]'
                : auditIssues.some((i) => i.severity === 'warning')
                ? 'text-amber-400 hover:text-amber-300'
                : 'text-[#94A3B8] hover:text-[#F1F3F5]'
            }`}
          >
            QA Audit ({auditIssues.length})
          </button>
        </div>

        {/* Tab 1: Scenes */}
        {rightTab === 'scenes' && (
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {project.scenes.map((sc, idx) => {
              const isCurrent = currentTime >= sc.startTime && currentTime <= sc.endTime;
              const isExpanded = expandedSceneId === sc.id;
              const isRegen = regeneratingSceneId === sc.id;
              const sceneDur = Math.max(1, Math.round(sc.endTime - sc.startTime));

              return (
                <div
                  key={sc.id}
                  className={`rounded-lg border transition-colors ${
                    isCurrent
                      ? 'bg-[#1B2029] border-amber-500/70'
                      : 'bg-[#0D0F12] border-white/[0.08]'
                  }`}
                >
                  {/* Compact Header Row */}
                  <div
                    onClick={() => setExpandedSceneId(isExpanded ? null : sc.id)}
                    className="p-3 flex items-start gap-3 cursor-pointer"
                  >
                    <SceneThumbnail project={project} scene={sc} />

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#F1F3F5] truncate">
                          Scene {sc.sceneNumber} · {sc.locationName}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[#94A3B8] shrink-0">
                          {formatTimecode(sc.startTime)}–{formatTimecode(sc.endTime)}
                        </span>
                      </div>

                      <p className="text-[11px] text-[#94A3B8] line-clamp-2 leading-snug">
                        {sc.narrationExcerpt || sc.environmentDescription}
                      </p>

                      <div className="flex items-center justify-between pt-0.5 text-[11px] text-[#CBD5E1]">
                        <span className="truncate capitalize">
                          {sc.action} · {sc.camera}
                          {sc.emotionalState ? ` · ${sc.emotionalState}` : ''}
                          {sc.otherCharacters && sc.otherCharacters.length > 0
                            ? ` · ${sc.otherCharacters.length + 1} characters${
                                sc.encounterType && sc.encounterType !== 'none'
                                  ? ` (${sc.encounterType.replace(/-/g, ' ')})`
                                  : ''
                              }`
                            : ''}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSeek(sc.startTime);
                            }}
                            className="px-2 py-0.5 rounded bg-[#1C212A] hover:bg-[#252B36] text-amber-400 whitespace-nowrap cursor-pointer"
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            disabled={isRegen}
                            onClick={(e) => {
                              e.stopPropagation();
                              onRegenerateScene(sc);
                            }}
                            title="Regenerate scene with AI"
                            className="p-1 rounded bg-[#1C212A] hover:bg-[#252B36] text-[#CBD5E1] cursor-pointer"
                          >
                            {isRegen ? (
                              <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Controls */}
                  {isExpanded && (
                    <div className="px-3 pb-3 pt-2 border-t border-white/[0.06] space-y-2.5 text-xs">
                      {sc.newVisualDevelopment && (
                        <div className="text-[11px] text-[#CBD5E1] bg-[#13161B] border border-white/[0.06] rounded px-2.5 py-1.5">
                          <span className="text-[#64748B]">Visual beat: </span>
                          {sc.newVisualDevelopment}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block text-[11px] text-[#94A3B8]">Character Action</span>
                          <select
                            value={sc.action}
                            onChange={(e) =>
                              onUpdateScene(sc.id, { action: e.target.value as CharacterAction })
                            }
                            className="w-full h-8 px-2 bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                          >
                            {CHARACTER_ACTIONS.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="block text-[11px] text-[#94A3B8]">Camera Movement</span>
                          <select
                            value={sc.camera}
                            onChange={(e) =>
                              onUpdateScene(sc.id, {
                                camera: e.target.value as CameraComposition,
                              })
                            }
                            className="w-full h-8 px-2 bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                          >
                            {CAMERA_COMPOSITIONS.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block text-[11px] text-[#94A3B8]">
                            District Location
                          </span>
                          <select
                            value={sc.districtId}
                            onChange={(e) => {
                              const d = project.worldBlueprint.districts.find(
                                (x) => x.id === e.target.value
                              );
                              if (d) {
                                onUpdateScene(sc.id, {
                                  districtId: d.id,
                                  locationName: d.name,
                                  isInterior: d.isInterior,
                                });
                              }
                            }}
                            className="w-full h-8 px-2 bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                          >
                            {project.worldBlueprint.districts.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="block text-[11px] text-[#94A3B8]">Primary Obstacle</span>
                          <select
                            value={sc.obstacles[0] || 'none'}
                            onChange={(e) =>
                              onUpdateScene(sc.id, { obstacles: [e.target.value as ObstacleType] })
                            }
                            className="w-full h-8 px-2 bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                          >
                            {OBSTACLE_LIBRARY.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block text-[11px] text-[#94A3B8]">Emotional State</span>
                          <select
                            value={sc.emotionalState || 'loneliness'}
                            onChange={(e) =>
                              onUpdateScene(sc.id, {
                                emotionalState: e.target.value as EmotionalState,
                              })
                            }
                            className="w-full h-8 px-2 bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                          >
                            {EMOTIONAL_STATES.map((em) => (
                              <option key={em.id} value={em.id}>
                                {em.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1">
                          <span className="block text-[11px] text-[#94A3B8]">Lighting Mood</span>
                          <select
                            value={sc.lightingMood}
                            onChange={(e) =>
                              onUpdateScene(sc.id, {
                                lightingMood: e.target.value as LightingMood,
                              })
                            }
                            className="w-full h-8 px-2 bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                          >
                            {LIGHTING_MOODS.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      {/* Living World Environmental Activity */}
                      <div className="space-y-1">
                        <span className="block text-[11px] text-[#94A3B8]">
                          Living World Activity
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {LIVING_WORLD_EVENTS.map((ev) => {
                            const active = (sc.environmentalActivity || []).includes(ev.id);
                            return (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => toggleSceneEnvEvent(sc, ev.id)}
                                className={`px-2 py-1 text-[11px] text-left rounded border truncate cursor-pointer ${
                                  active
                                    ? 'bg-[#232832] border-amber-500/50 text-[#F1F3F5]'
                                    : 'bg-[#13161B] border-white/[0.08] text-[#94A3B8] hover:text-[#CBD5E1]'
                                }`}
                              >
                                {ev.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {sc.scaleNotes && (
                        <div className="text-[11px] font-mono text-[#64748B]">
                          Scale: {sc.scaleNotes}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] text-[#94A3B8] mr-1 font-mono tabular-nums">
                            {sceneDur}s
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustSceneDuration(sc.id, -5)}
                            className="px-2 py-1 rounded bg-[#1C212A] hover:bg-[#252B36] border border-white/[0.08] text-[11px] cursor-pointer"
                          >
                            -5s
                          </button>
                          <button
                            type="button"
                            onClick={() => onAdjustSceneDuration(sc.id, 5)}
                            className="px-2 py-1 rounded bg-[#1C212A] hover:bg-[#252B36] border border-white/[0.08] text-[11px] cursor-pointer"
                          >
                            +5s
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onReorderScene(sc.id, 'up')}
                            aria-label="Move scene earlier"
                            className="p-1.5 rounded bg-[#1C212A] hover:bg-[#252B36] disabled:opacity-40 border border-white/[0.08] cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === project.scenes.length - 1}
                            onClick={() => onReorderScene(sc.id, 'down')}
                            aria-label="Move scene later"
                            className="p-1.5 rounded bg-[#1C212A] hover:bg-[#252B36] disabled:opacity-40 border border-white/[0.08] cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateScene(sc.id, { approved: !sc.approved })}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                              sc.approved
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-[#1C212A] border-white/[0.1] text-[#94A3B8]'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>{sc.approved ? 'Approved' : 'Approve'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Tab 2: Animated Time Markers */}
        {rightTab === 'markers' && (
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onRegenerateTimeMarkers}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1C212A] hover:bg-[#252B36] text-amber-400 border border-amber-500/30 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Rescan Narration</span>
              </button>

              <button
                type="button"
                onClick={handleAddCustomMarker}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#1C212A] hover:bg-[#252B36] text-[#F1F3F5] border border-white/[0.1] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Marker</span>
              </button>
            </div>

            <p className="text-[11px] text-[#94A3B8] leading-snug">
              Auto-synced to spoken time phrases (rejecting non-time quantities like meters, kilograms, or people). Queued sequentially without overlap for 4.0s each.
            </p>

            {timeMarkers.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#0D0F12] border border-white/[0.08] text-xs text-[#94A3B8]">
                No temporal markers detected yet. Click Rescan Narration or Add Marker at the playhead.
              </div>
            ) : (
              <div className="space-y-2.5">
                {timeMarkers.map((marker) => (
                  <div
                    key={marker.id}
                    className={`p-3 rounded-lg border space-y-2 text-xs ${
                      marker.enabled
                        ? 'bg-[#0D0F12] border-white/[0.1]'
                        : 'bg-[#0D0F12]/50 border-white/[0.05] opacity-65'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <input
                        type="text"
                        value={marker.label}
                        onChange={(e) => handlePatchMarker(marker.id, { label: e.target.value })}
                        aria-label="Time marker label"
                        className="flex-1 h-7 px-2 font-mono text-xs font-semibold bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                      />
                      <button
                        type="button"
                        onClick={() => onSeek(marker.startTime)}
                        className="px-2 py-1 text-[11px] rounded bg-[#1C212A] hover:bg-[#252B36] text-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handlePatchMarker(marker.id, { enabled: !marker.enabled })
                        }
                        title={marker.enabled ? 'Disable marker' : 'Enable marker'}
                        className="p-1.5 rounded bg-[#1C212A] hover:bg-[#252B36] text-[#CBD5E1] cursor-pointer"
                      >
                        {marker.enabled ? (
                          <Eye className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-[#64748B]" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMarker(marker.id)}
                        title="Delete marker"
                        className="p-1.5 rounded bg-[#1C212A] hover:bg-red-950/60 text-[#94A3B8] hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-[11px] text-[#64748B] truncate">
                      Matched: &ldquo;{marker.matchedPhrase}&rdquo; · {marker.source}
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="space-y-0.5">
                        <span className="block text-[10px] text-[#94A3B8]">Start (s)</span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, project.duration - 1)}
                          step={0.5}
                          value={marker.startTime}
                          onChange={(e) =>
                            handlePatchMarker(marker.id, {
                              startTime: Number(e.target.value) || 0,
                            })
                          }
                          className="w-full h-7 px-2 font-mono tabular-nums text-[11px] bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                        />
                      </label>

                      <label className="space-y-0.5">
                        <span className="block text-[10px] text-[#94A3B8]">Hold (s)</span>
                        <input
                          type="number"
                          min={1.5}
                          max={10}
                          step={0.5}
                          value={marker.duration}
                          onChange={(e) =>
                            handlePatchMarker(marker.id, {
                              duration: Number(e.target.value) || 4.0,
                            })
                          }
                          className="w-full h-7 px-2 font-mono tabular-nums text-[11px] bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                        />
                      </label>

                      <label className="space-y-0.5">
                        <span className="block text-[10px] text-[#94A3B8]">Position</span>
                        <select
                          value={marker.position}
                          onChange={(e) =>
                            handlePatchMarker(marker.id, {
                              position: e.target.value as TimeMarkerPosition,
                            })
                          }
                          className="w-full h-7 px-1.5 text-[11px] bg-[#13161B] text-[#F1F3F5] border border-white/[0.1] rounded"
                        >
                          {MARKER_POSITIONS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Pre-Render Storyboard QA Audit */}
        {rightTab === 'audit' && (
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#94A3B8] font-mono tabular-nums">
                {auditIssues.length === 0
                  ? '0 issues detected'
                  : `${auditIssues.length} item(s) flagged`}
              </span>

              <button
                type="button"
                onClick={onAutoFixStoryboard}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1C212A] hover:bg-[#252B36] text-amber-400 border border-amber-500/30 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Auto-Fix Repetitions</span>
              </button>
            </div>

            {auditIssues.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#0D0F12] border border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">All storyboard quality checks passed</p>
                  <p className="text-[11px] text-[#94A3B8]">
                    Unique locations across consecutive scenes, varied camera framing, active emotional progression, and synchronized time markers are all verified.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {auditIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="p-3 rounded-lg bg-[#0D0F12] border border-white/[0.08] space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertTriangle
                          className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                            issue.severity === 'warning' ? 'text-amber-400' : 'text-[#94A3B8]'
                          }`}
                        />
                        <div className="space-y-0.5">
                          <span
                            className={`text-[10px] font-mono uppercase ${
                              issue.severity === 'warning' ? 'text-amber-400' : 'text-[#94A3B8]'
                            }`}
                          >
                            {issue.severity} · {issue.category}
                          </span>
                          <p className="text-[#CBD5E1] leading-snug">{issue.message}</p>
                        </div>
                      </div>
                    </div>

                    {issue.sceneId && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            const target = project.scenes.find((s) => s.id === issue.sceneId);
                            if (target) {
                              setExpandedSceneId(target.id);
                              setRightTab('scenes');
                              onSeek(target.startTime);
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] rounded bg-[#1C212A] hover:bg-[#252B36] text-amber-400 cursor-pointer"
                        >
                          Inspect Scene {issue.sceneNumber}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

