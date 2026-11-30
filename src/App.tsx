import { useCallback, useEffect, useRef, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { ExportView } from './components/ExportView';
import { StoryboardWorkspace } from './components/StoryboardWorkspace';
import { StudioStageView } from './components/StudioStageView';
import { TopBar } from './components/TopBar';
import { WorldEditorView } from './components/WorldEditorView';
import { audioEngine } from './engine/audioEngine';
import {
  deleteProject,
  listProjects,
  loadProjectAudioBlob,
  saveProject,
  saveProjectAudioBlob,
} from './engine/projectStorage';
import { clearRendererCache, renderStoryFrame } from './engine/storyMotionRenderer';
import { autoDiversifyStoryboard } from './engine/storyboardAudit';
import {
  detectTimeMarkersFromNarration,
  normalizeManualAndAutoTimeMarkers,
} from './engine/timeMarkerEngine';
import { exportStoryMotionMp4 } from './engine/videoExporter';
import {
  createEndlessChaseProject,
  ENDLESS_CHASE_PROJECT_ID,
} from './engine/endlessChaseProject';
import {
  buildUniqueWorldBlueprint,
  createInitialCharacterBible,
  createSeededRng,
  createStarterProject,
} from './engine/worldGenerator';
import { buildWorldStateForProject } from './engine/worldStateEngine';
import type {
  AspectRatioId,
  AudioMixConfig,
  CharacterBible,
  OutputQualityId,
  StoryboardScene,
  StoryProject,
  StudioView,
  TimeMarker,
  TranscriptSegment,
  VisualStyleId,
  WorldScaleReference,
} from './types/studio';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const [projects, setProjects] = useState<StoryProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<StudioView>('studio');

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isLooping, setIsLooping] = useState(true);
  const [showSubtitles, setShowSubtitles] = useState(false);

  const [analysisStep, setAnalysisStep] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [regeneratingSceneId, setRegeneratingSceneId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [exportPhase, setExportPhase] = useState<'idle' | 'rendering' | 'uploading' | 'muxing'>(
    'idle'
  );
  const [exportProgress, setExportProgress] = useState(0);
  const [exportFrameInfo, setExportFrameInfo] = useState({
    currentFrame: 0,
    totalFrames: 0,
    currentSceneIndex: 0,
  });
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportUrl, setLastExportUrl] = useState<string | null>(null);

  const timeRef = useRef(0);
  const lastFrameTsRef = useRef<number | null>(null);
  const lastSceneIdxRef = useRef<number>(-1);
  const delayedSfxSceneRef = useRef<number>(-1);
  const lastStepPulseRef = useRef<number>(0);
  const stepCountRef = useRef<number>(0);
  const lastZombiePulseRef = useRef<number>(0);
  const lastBreathPulseRef = useRef<number>(0);
  const prevProjectIdRef = useRef<string | null>(null);
  const autoPlayNextRef = useRef<boolean>(false);

  useEffect(() => {
    timeRef.current = currentTime;
  }, [currentTime]);

  // Initial Load from IndexedDB
  useEffect(() => {
    let mounted = true;
    (async () => {
      let existing = await listProjects();
      if (existing.length === 0) {
        const endlessChase = createEndlessChaseProject();
        const p1 = createStarterProject('30 Days After a Nuclear Blast', 4072, 600);
        const p2 = createStarterProject('100 Days After Civilization Collapsed', 8195, 660);
        await saveProject(endlessChase);
        await saveProject(p1);
        await saveProject(p2);
        existing = [endlessChase, p1, p2];
      } else {
        // Refresh unmodified starter previews & ensure The Endless Chase 15-min film is present & up to date
        let changed = false;
        let hasEndlessChase = false;
        const upgraded = await Promise.all(
          existing.map(async (p) => {
            if (p.id === ENDLESS_CHASE_PROJECT_ID) {
              hasEndlessChase = true;
              const ecOutdated =
                p.scenes.length < 60 ||
                Math.abs(p.duration - 900) > 1 ||
                !p.worldState ||
                !p.worldState.forbiddenGraffitiCleared ||
                !p.scenes.some((s) => Boolean(s.endTitleCard)) ||
                !p.scenes.some((s) => Boolean(s.looseBackpackStrap)) ||
                !p.scenes.some((s) => Boolean(s.hordeConfig)) ||
                p.scenes[0]?.hordeConfig?.pursuitStartTime !== 1 ||
                !p.scenes.find((s) => s.sceneNumber === 49)?.zombies?.length ||
                p.scenes.some((s) => s.zombies?.some((z) => z.distanceMeters >= 0));
              if (ecOutdated) {
                changed = true;
                const freshEc = createEndlessChaseProject();
                await saveProject(freshEc);
                return freshEc;
              }
              return p;
            }
            const needsUpgrade =
              (p.id === 'proj-4072' || p.id === 'proj-8195') &&
              p.audioName.includes('Demo Preview') &&
              (!p.worldBlueprint.scaleReference ||
                !p.worldState ||
                !p.timeMarkers ||
                !p.supportingCharacters ||
                p.supportingCharacters.length === 0 ||
                p.scenes.length < 10 ||
                p.characterBible.clothingStyle !== 'minimalist' ||
                p.scenes.every((s) => s.sfxCue !== 'distant-siren'));

            if (needsUpgrade) {
              changed = true;
              const fresh = createStarterProject(
                p.title,
                p.id === 'proj-4072' ? 4072 : 8195,
                p.id === 'proj-4072' ? 600 : 660
              );
              await saveProject(fresh);
              return fresh;
            }
            if (!p.worldState) {
              changed = true;
              const hydrated = {
                ...p,
                worldState: buildWorldStateForProject(
                  p.worldBlueprint,
                  p.scenes,
                  p.worldBlueprint.seed || 4072
                ),
              };
              await saveProject(hydrated);
              return hydrated;
            }
            return p;
          })
        );
        if (changed) existing = upgraded;
        if (!hasEndlessChase) {
          const endlessChase = createEndlessChaseProject();
          await saveProject(endlessChase);
          existing = [endlessChase, ...existing];
        }
      }
      if (!mounted) return;
      const defaultProj =
        existing.find((p) => p.id === ENDLESS_CHASE_PROJECT_ID) || existing[0] || null;
      setProjects(existing);
      setActiveProjectId(defaultProj?.id || null);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const persistActiveProject = useCallback((updated: StoryProject) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      return exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated, ...prev];
    });
    void saveProject(updated);
  }, []);

  // Load saved audio blob whenever active project changes
  useEffect(() => {
    if (!activeProjectId) return;
    let cancelled = false;
    const shouldAutoPlay = autoPlayNextRef.current;
    autoPlayNextRef.current = false;

    audioEngine.stopPlayback();
    if (shouldAutoPlay) {
      setIsPlaying(true);
    } else if (prevProjectIdRef.current !== null && prevProjectIdRef.current !== activeProjectId) {
      setIsPlaying(false);
    }
    prevProjectIdRef.current = activeProjectId;
    setCurrentTime(0);
    timeRef.current = 0;
    lastSceneIdxRef.current = -1;
    delayedSfxSceneRef.current = -1;
    lastStepPulseRef.current = 0;
    lastZombiePulseRef.current = 0;
    lastBreathPulseRef.current = 0;

    (async () => {
      const blob = await loadProjectAudioBlob(activeProjectId);
      if (cancelled) return;
      if (blob) {
        try {
          const decoded = await audioEngine.decodeBlob(blob);
          if (!cancelled) {
            audioEngine.setVoiceAudio(decoded.buffer, blob);
            if (shouldAutoPlay && activeProject) {
              audioEngine.startPlayback(0, activeProject.audioMix);
            }
          }
        } catch {
          audioEngine.setVoiceAudio(null, null);
        }
      } else {
        audioEngine.setVoiceAudio(null, null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeProjectId]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  // Draw current frame whenever state or playhead changes
  const drawCurrentFrame = useCallback(
    (t: number) => {
      if (!activeProject) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      renderStoryFrame({
        ctx,
        width: canvas.width,
        height: canvas.height,
        time: t,
        duration: activeProject.duration,
        world: activeProject.worldBlueprint,
        characterBible: activeProject.characterBible,
        supportingCharacters: activeProject.supportingCharacters,
        scenes: activeProject.scenes,
        worldState: activeProject.worldState,
        visualStyle: activeProject.visualStyle,
        timeMarkers: activeProject.timeMarkers,
        audioEnvelope: activeProject.energyEnvelope,
        showSubtitles,
      });
    },
    [activeProject, showSubtitles]
  );

  const isStageView = activeView === 'studio' || activeView === 'storyboard';

  useEffect(() => {
    if (isStageView) {
      drawCurrentFrame(timeRef.current);
    }
  }, [isStageView, drawCurrentFrame, currentTime]);

  // Real-time playback animation loop
  useEffect(() => {
    if (!isPlaying || isExporting || !isStageView || !activeProject) {
      lastFrameTsRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (ts: number) => {
      if (lastFrameTsRef.current === null) {
        lastFrameTsRef.current = ts;
      }
      const dt = Math.min(0.1, (ts - lastFrameTsRef.current) / 1000);
      lastFrameTsRef.current = ts;

      let nextT = timeRef.current + dt;
        if (nextT >= activeProject.duration) {
        if (isLooping) {
          nextT = 0;
          lastSceneIdxRef.current = -1;
          delayedSfxSceneRef.current = -1;
          lastStepPulseRef.current = 0;
          lastZombiePulseRef.current = 0;
          lastBreathPulseRef.current = 0;
          audioEngine.startPlayback(0, activeProject.audioMix);
        } else {
          nextT = activeProject.duration;
          timeRef.current = nextT;
          setCurrentTime(nextT);
          setIsPlaying(false);
          audioEngine.stopPlayback();
          return;
        }
      }

      // Scene transition, delayed distant sirens & synchronized footstep SFX
      const sceneIdx = activeProject.scenes.findIndex(
        (s) => nextT >= s.startTime && nextT <= s.endTime
      );
      if (sceneIdx >= 0) {
        const sc = activeProject.scenes[sceneIdx];
        const isDistantCue =
          sc.sfxCue === 'distant-siren' ||
          sc.sfxCue === 'warning-alarm' ||
          sc.sfxCue === 'car-alarm' ||
          sc.sfxCue === 'distant-thunder' ||
          sc.sfxCue === 'birds';

        if (sceneIdx !== lastSceneIdxRef.current) {
          lastSceneIdxRef.current = sceneIdx;
          if (sc.sfxCue !== 'none' && !isDistantCue) {
            audioEngine.triggerSfx(
              sc.sfxCue,
              activeProject.audioMix.sfxVolume,
              activeProject.audioMix.sfxMuted
            );
          }
        }

        if (
          isDistantCue &&
          delayedSfxSceneRef.current !== sceneIdx &&
          nextT - sc.startTime >= 1.1
        ) {
          delayedSfxSceneRef.current = sceneIdx;
          audioEngine.triggerSfx(
            sc.sfxCue,
            activeProject.audioMix.sfxVolume,
            activeProject.audioMix.sfxMuted
          );
        }

        const dur = Math.max(0.1, sc.endTime - sc.startTime);
        const localT = (nextT - sc.startTime) / dur;
        const obs = sc.obstacles[0] || 'none';
        const hasHardStop =
          obs === 'broken-bridge' ||
          obs === 'cliff' ||
          obs === 'sinkhole' ||
          obs === 'locked-door' ||
          obs === 'damaged-elevator' ||
          obs === 'collapsed-building' ||
          obs === 'fire' ||
          obs === 'river';
        const isHalted =
          (hasHardStop && localT >= 0.62) ||
          (sc.action === 'bike-crash' && localT >= 0.38) ||
          (isDistantCue && dur >= 5 && localT >= 0.22 && localT <= 0.38);

        if (!isHalted) {
          const stepInterval =
            sc.action === 'fast-cycling'
              ? 0.24
              : sc.action === 'cycling'
              ? 0.34
              : sc.action === 'sprinting' || sc.action === 'escaping-danger'
              ? 0.34
              : sc.action === 'running'
              ? 0.42
              : sc.action === 'exhausted-walking' || sc.action === 'injured-walking'
              ? 0.72
              : 0.6;
          if (Math.abs(nextT - lastStepPulseRef.current) >= stepInterval) {
            lastStepPulseRef.current = nextT;
            stepCountRef.current += 1;
            audioEngine.triggerFootstep(
              sc.action,
              activeProject.audioMix.sfxVolume,
              activeProject.audioMix.sfxMuted,
              {
                isRain: Boolean(sc.environmentalActivity?.includes('rain-puddles')),
                stepIndex: stepCountRef.current,
              }
            );
          }
        }

        // Subtle continuous zombie pursuit groans & rasps (never loud or jarring)
        const hasZombies = (sc.zombies?.length || 0) > 0 || (sc.hordeSwarmCount || 0) > 0;
        const pursuitStart = sc.hordeConfig?.pursuitStartTime ?? sc.startTime;
        if (hasZombies && nextT >= pursuitStart + 0.35) {
          const zInterval = (sc.hordeSwarmCount || 0) >= 24 || (sc.hordeConfig?.minSwarmSize || 0) >= 24 ? 2.45 : 3.45;
          if (Math.abs(nextT - lastZombiePulseRef.current) >= zInterval) {
            lastZombiePulseRef.current = nextT;
            audioEngine.triggerSubtleZombieVoice(
              sc.emotionalIntensity ?? 0.7,
              activeProject.audioMix.sfxVolume,
              activeProject.audioMix.sfxMuted,
              sc.sceneNumber + Math.floor(nextT)
            );
          }
        }

        // Subtle heavy breathing during sprints or exhaustion
        if (
          sc.action === 'sprinting' ||
          sc.action === 'escaping-danger' ||
          sc.action === 'exhausted-walking' ||
          sc.action === 'resting-knees'
        ) {
          if (Math.abs(nextT - lastBreathPulseRef.current) >= 1.85) {
            lastBreathPulseRef.current = nextT;
            audioEngine.triggerSubtleBreath(
              sc.emotionalIntensity ?? 0.75,
              activeProject.audioMix.sfxVolume,
              activeProject.audioMix.sfxMuted
            );
          }
        }
      }

      timeRef.current = nextT;
      setCurrentTime(nextT);
      drawCurrentFrame(nextT);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeProject, drawCurrentFrame, isExporting, isLooping, isPlaying, isStageView]);

  const handleOpenProject = (proj: StoryProject) => {
    clearRendererCache();
    autoPlayNextRef.current = true;
    setActiveProjectId(proj.id);
    setActiveView('studio');
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteProject(projectId);
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== projectId);
      if (activeProjectId === projectId) {
        setActiveProjectId(remaining[0]?.id || null);
      }
      return remaining;
    });
  };

  const handleCreateShowcaseWorld = async (title: string) => {
    const seed = Math.floor(Math.random() * 89000) + 1000;
    const proj = createStarterProject(title, seed, 960);
    await saveProject(proj);
    setProjects((prev) => [proj, ...prev]);
    clearRendererCache();
    setActiveProjectId(proj.id);
    setActiveView('world');
    showToast(`Generated unique world blueprint: ${proj.worldBlueprint.worldName}`);
  };

  const handleLaunchEndlessChase = async () => {
    const existingEc = projects.find((p) => p.id === ENDLESS_CHASE_PROJECT_ID);
    const ec =
      existingEc &&
      existingEc.scenes.length >= 60 &&
      existingEc.worldState &&
      existingEc.scenes[0]?.hordeConfig?.pursuitStartTime === 1 &&
      Boolean(existingEc.scenes.find((s) => s.sceneNumber === 49)?.zombies?.length) &&
      !existingEc.scenes.some((s) => s.zombies?.some((z) => z.distanceMeters >= 0))
        ? existingEc
        : createEndlessChaseProject();
    await saveProject(ec);
    setProjects((prev) =>
      prev.some((p) => p.id === ec.id)
        ? prev.map((p) => (p.id === ec.id ? ec : p))
        : [ec, ...prev]
    );
    clearRendererCache();
    autoPlayNextRef.current = true;
    setActiveProjectId(ec.id);
    setActiveView('studio');
    showToast('Loaded 15-minute film: The Endless Chase (63 scenes · 16:9 · 1080p)');
  };

  const handleCreateProject = async (params: {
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
  }) => {
    setAnalysisError(null);
    const seed = Math.floor(Math.random() * 89000) + 1000;
    const projectId = `proj-${Date.now()}-${seed}`;

    try {
      let transcriptSegments: TranscriptSegment[] = [];
      let fullTranscript = params.manualTranscript || '';

      if (!fullTranscript) {
        setAnalysisStep('Transcribing narration audio with Gemini...');
        const audioBytes = await params.audioFile.arrayBuffer();
        const transRes = await fetch(
          `/api/transcribe?duration=${encodeURIComponent(String(params.duration))}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: audioBytes,
          }
        );
        const transData = await transRes.json();
        if (!transRes.ok) {
          throw new Error(transData?.error || 'Audio transcription failed.');
        }
        transcriptSegments = Array.isArray(transData.segments) ? transData.segments : [];
        fullTranscript = String(transData.fullTranscript || '');
      } else {
        // Segment manual transcript cleanly across narration duration for time marker sync
        const sentences = fullTranscript
          .split(/(?<=[.!?])\s+|\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const totalChars = Math.max(1, sentences.reduce((acc, s) => acc + s.length, 0));
        let cursor = 0;
        transcriptSegments = sentences.map((txt) => {
          const segDur = (txt.length / totalChars) * params.duration;
          const seg = {
            startTime: Number(cursor.toFixed(2)),
            endTime: Number((cursor + segDur).toFixed(2)),
            text: txt,
          };
          cursor += segDur;
          return seg;
        });
      }

      setAnalysisStep('Designing unique procedural world, real-world scale, and multi-chapter storyboard...');
      const genRes = await fetch('/api/generate-story-world', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: params.title,
          durationSeconds: params.duration,
          visualStyle: params.visualStyle,
          aspectRatio: params.aspectRatio,
          transcriptSegments,
          fullTranscript,
          seed,
        }),
      });
      const genData = await genRes.json();
      if (!genRes.ok) {
        throw new Error(genData?.error || 'Story & world generation failed.');
      }

      const rawProjectDraft: StoryProject = {
        id: projectId,
        title: params.title,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        visualStyle: params.visualStyle,
        aspectRatio: params.aspectRatio,
        outputQuality: params.outputQuality,
        audioName: params.audioName,
        audioMimeType: params.audioMimeType,
        duration: params.duration,
        peaks: params.peaks,
        energyEnvelope: params.energyEnvelope,
        transcriptSegments,
        fullTranscript,
        worldBlueprint: genData.worldBlueprint,
        characterBible: genData.characterBible,
        supportingCharacters: Array.isArray(genData.supportingCharacters)
          ? genData.supportingCharacters
          : [],
        scenes: genData.scenes,
        audioMix: {
          soundscapeId: 'none',
          customBgmName: '',
          bgmVolume: 0.25,
          bgmMuted: false,
          sfxVolume: 0.5,
          sfxMuted: false,
          narrationVolume: 1.0,
          narrationMuted: false,
          voiceFx: 'natural',
        },
        renderStatus: {
          status: 'idle',
          progress: 0,
          completedScenes: 0,
          totalScenes: genData.scenes.length,
          updatedAt: Date.now(),
        },
      };

      const diversifiedScenes = autoDiversifyStoryboard(rawProjectDraft);
      const timeMarkers = detectTimeMarkersFromNarration(
        transcriptSegments,
        diversifiedScenes,
        params.duration
      );
      const worldState = buildWorldStateForProject(
        rawProjectDraft.worldBlueprint,
        diversifiedScenes,
        rawProjectDraft.worldBlueprint.seed || seed
      );
      const newProject: StoryProject = {
        ...rawProjectDraft,
        scenes: diversifiedScenes,
        worldState,
        timeMarkers,
      };

      await saveProjectAudioBlob(projectId, params.audioFile);
      await saveProject(newProject);

      clearRendererCache();
      autoPlayNextRef.current = true;
      setProjects((prev) => [newProject, ...prev]);
      setActiveProjectId(projectId);
      setActiveView('studio');
      showToast(`World & storyboard ready: ${newProject.worldBlueprint.worldName}`);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Failed analyzing audio.');
    } finally {
      setAnalysisStep(null);
    }
  };

  // Playback Controls
  const handleTogglePlay = () => {
    if (!activeProject) return;
    audioEngine.unlockOnGesture();
    if (isPlaying) {
      setIsPlaying(false);
      audioEngine.stopPlayback();
    } else {
      const startFrom =
        timeRef.current >= activeProject.duration - 0.1 ? 0 : timeRef.current;
      timeRef.current = startFrom;
      setCurrentTime(startFrom);
      setIsPlaying(true);
      audioEngine.startPlayback(startFrom, activeProject.audioMix);
    }
  };

  const handleStop = () => {
    setIsPlaying(false);
    audioEngine.stopPlayback();
    timeRef.current = 0;
    setCurrentTime(0);
    lastSceneIdxRef.current = -1;
    drawCurrentFrame(0);
  };

  const handleSeek = (t: number) => {
    if (!activeProject) return;
    const clamped = Math.max(0, Math.min(activeProject.duration, t));
    timeRef.current = clamped;
    setCurrentTime(clamped);
    lastSceneIdxRef.current = -1;
    drawCurrentFrame(clamped);
    if (isPlaying) {
      audioEngine.startPlayback(clamped, activeProject.audioMix);
    }
  };

  const handlePrevScene = () => {
    if (!activeProject) return;
    const idx = activeProject.scenes.findIndex(
      (s) => currentTime >= s.startTime && currentTime <= s.endTime
    );
    const targetIdx = Math.max(0, (idx > 0 ? idx : 1) - 1);
    const target = activeProject.scenes[targetIdx];
    if (target) handleSeek(target.startTime);
  };

  const handleNextScene = () => {
    if (!activeProject) return;
    const idx = activeProject.scenes.findIndex(
      (s) => currentTime >= s.startTime && currentTime <= s.endTime
    );
    const targetIdx = Math.min(activeProject.scenes.length - 1, Math.max(0, idx) + 1);
    const target = activeProject.scenes[targetIdx];
    if (target) handleSeek(target.startTime);
  };

  // Storyboard Mutations
  const handleUpdateScene = (sceneId: string, patch: Partial<StoryboardScene>) => {
    if (!activeProject) return;
    const nextScenes = activeProject.scenes.map((s) =>
      s.id === sceneId ? { ...s, ...patch } : s
    );
    const nextWorldState = buildWorldStateForProject(
      activeProject.worldBlueprint,
      nextScenes,
      activeProject.worldBlueprint.seed || 4072
    );
    persistActiveProject({ ...activeProject, scenes: nextScenes, worldState: nextWorldState });
  };

  const handleAdjustSceneDuration = (sceneId: string, deltaSec: number) => {
    if (!activeProject) return;
    const idx = activeProject.scenes.findIndex((s) => s.id === sceneId);
    if (idx < 0 || idx >= activeProject.scenes.length - 1) return;

    const scenes = activeProject.scenes.map((s) => ({ ...s }));
    const curr = scenes[idx];
    const next = scenes[idx + 1];
    const minDur = 2;

    const newEnd = curr.endTime + deltaSec;
    if (newEnd - curr.startTime < minDur || next.endTime - newEnd < minDur) return;

    curr.endTime = Number(newEnd.toFixed(2));
    next.startTime = Number(newEnd.toFixed(2));
    persistActiveProject({ ...activeProject, scenes });
  };

  const handleReorderScene = (sceneId: string, direction: 'up' | 'down') => {
    if (!activeProject) return;
    const idx = activeProject.scenes.findIndex((s) => s.id === sceneId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= activeProject.scenes.length) return;

    const scenes = activeProject.scenes.map((s) => ({ ...s }));
    const a = scenes[idx];
    const b = scenes[swapIdx];
    // Swap visual direction fields while preserving contiguous timeline slots
    const keys: Array<keyof StoryboardScene> = [
      'districtId',
      'locationName',
      'isInterior',
      'environmentDescription',
      'action',
      'camera',
      'obstacles',
      'lightingMood',
      'carriedProp',
      'animationInstructions',
    ];
    for (const k of keys) {
      const tmp = a[k];
      (a as Record<string, unknown>)[k] = b[k];
      (b as Record<string, unknown>)[k] = tmp;
    }
    const nextWorldState = buildWorldStateForProject(
      activeProject.worldBlueprint,
      scenes,
      activeProject.worldBlueprint.seed || 4072
    );
    persistActiveProject({ ...activeProject, scenes, worldState: nextWorldState });
  };

  const handleRegenerateScene = async (scene: StoryboardScene) => {
    if (!activeProject) return;
    setRegeneratingSceneId(scene.id);
    try {
      const res = await fetch('/api/regenerate-scene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeProject.title,
          worldName: activeProject.worldBlueprint.worldName,
          scene,
          supportingCharacters: activeProject.supportingCharacters || [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Scene regeneration failed.');
      handleUpdateScene(scene.id, {
        action: data.action || scene.action,
        camera: data.camera || scene.camera,
        emotionalState: data.emotionalState || scene.emotionalState,
        encounterType: data.encounterType || scene.encounterType,
        otherCharacters: Array.isArray(data.otherCharacters)
          ? data.otherCharacters
          : scene.otherCharacters,
        environmentalActivity:
          Array.isArray(data.environmentalActivity) && data.environmentalActivity.length > 0
            ? data.environmentalActivity
            : scene.environmentalActivity,
        newVisualDevelopment: data.newVisualDevelopment || scene.newVisualDevelopment,
        scaleNotes: data.scaleNotes || scene.scaleNotes,
        obstacles: Array.isArray(data.obstacles) && data.obstacles.length > 0 ? data.obstacles : scene.obstacles,
        lightingMood: data.lightingMood || scene.lightingMood,
        animationInstructions: data.animationInstructions || scene.animationInstructions,
        environmentDescription: data.environmentDescription || scene.environmentDescription,
      });
      showToast(`Regenerated Scene ${scene.sceneNumber}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed regenerating scene.');
    } finally {
      setRegeneratingSceneId(null);
    }
  };

  const handleUpdateTimeMarkers = (markers: TimeMarker[]) => {
    if (!activeProject) return;
    const normalized = normalizeManualAndAutoTimeMarkers(markers, activeProject.duration);
    persistActiveProject({ ...activeProject, timeMarkers: normalized });
  };

  const handleRegenerateTimeMarkers = () => {
    if (!activeProject) return;
    const detected = detectTimeMarkersFromNarration(
      activeProject.transcriptSegments,
      activeProject.scenes,
      activeProject.duration
    );
    persistActiveProject({ ...activeProject, timeMarkers: detected });
    showToast(`Detected ${detected.length} time marker(s) from narration.`);
  };

  const handleAutoFixStoryboard = () => {
    if (!activeProject) return;
    const diversified = autoDiversifyStoryboard(activeProject);
    const nextWorldState = buildWorldStateForProject(
      activeProject.worldBlueprint,
      diversified,
      activeProject.worldBlueprint.seed || 4072
    );
    persistActiveProject({ ...activeProject, scenes: diversified, worldState: nextWorldState });
    showToast('Diversified repeated shots, unique vehicles, locations, and environmental activity.');
  };

  const handleUpdateScaleReference = (scaleReference: WorldScaleReference) => {
    if (!activeProject) return;
    clearRendererCache();
    persistActiveProject({
      ...activeProject,
      worldBlueprint: {
        ...activeProject.worldBlueprint,
        scaleReference,
      },
    });
  };

  // World & Character Mutations
  const handleRegenerateWorld = () => {
    if (!activeProject) return;
    clearRendererCache();
    const newSeed = Math.floor(Math.random() * 89000) + 1000;
    const newWorld = buildUniqueWorldBlueprint(
      activeProject.title,
      newSeed,
      activeProject.worldBlueprint.archetype
    );
    const updatedScenes = activeProject.scenes.map((s, idx) => {
      const dist = newWorld.districts[idx % newWorld.districts.length];
      return {
        ...s,
        districtId: dist.id,
        locationName: dist.name,
        isInterior: dist.isInterior,
      };
    });
    const nextBible = createInitialCharacterBible(newWorld.archetype);
    const nextWorldState = buildWorldStateForProject(newWorld, updatedScenes, newSeed);
    persistActiveProject({
      ...activeProject,
      worldBlueprint: newWorld,
      characterBible: {
        ...activeProject.characterBible,
        outlineRimColor: nextBible.outlineRimColor,
      },
      scenes: updatedScenes,
      worldState: nextWorldState,
    });
    showToast(`Generated fresh city layout: ${newWorld.worldName}`);
  };

  const handleRegenerateDistrict = (districtId: string) => {
    if (!activeProject) return;
    clearRendererCache();
    const rng = createSeededRng(Date.now() % 100000);
    const silhouettes = [
      'tilted-skyscraper',
      'broken-bridge',
      'cooling-towers',
      'control-tower',
      'dome-mall',
      'water-tower',
      'monument-arch',
      'crane-harbor',
      'bunker-blast-door',
      'ancient-megalith',
    ] as const;

    const nextDistricts = activeProject.worldBlueprint.districts.map((d) => {
      if (d.id !== districtId) return d;
      const lmType = silhouettes[Math.floor(rng() * silhouettes.length)];
      return {
        ...d,
        destructionLevel: Number((0.35 + rng() * 0.6).toFixed(2)),
        buildingDensity: Number((0.4 + rng() * 0.55).toFixed(2)),
        overgrowth: Number((d.overgrowth * 0.5 + rng() * 0.4).toFixed(2)),
        landmarks: d.landmarks.map((lm) => ({
          ...lm,
          silhouetteType: lmType,
          scale: Number((0.9 + rng() * 0.7).toFixed(2)),
          damage: Number((0.3 + rng() * 0.65).toFixed(2)),
        })),
      };
    });

    const nextWorld = {
      ...activeProject.worldBlueprint,
      seed: activeProject.worldBlueprint.seed + 17,
      districts: nextDistricts,
    };
    const nextWorldState = buildWorldStateForProject(
      nextWorld,
      activeProject.scenes,
      nextWorld.seed
    );
    persistActiveProject({
      ...activeProject,
      worldBlueprint: nextWorld,
      worldState: nextWorldState,
    });
    showToast('Regenerated district architecture & landmarks');
  };

  const handleUpdateCharacterBible = (bible: CharacterBible) => {
    if (!activeProject) return;
    persistActiveProject({ ...activeProject, characterBible: bible });
  };

  // Export MP4
  const handleStartExport = async (options: {
    fps: number;
    includeAmbience: boolean;
    includeSfx: boolean;
    includeSubtitles: boolean;
  }) => {
    if (!activeProject || isExporting) return;
    setIsPlaying(false);
    audioEngine.stopPlayback();
    setExportError(null);
    setIsExporting(true);
    setExportPhase('rendering');
    setExportProgress(0);

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const mp4Blob = await exportStoryMotionMp4({
        project: activeProject,
        fps: options.fps,
        includeAmbience: options.includeAmbience,
        includeSfx: options.includeSfx,
        includeSubtitles: options.includeSubtitles,
        signal: controller.signal,
        onProgress: (info) => {
          setExportPhase(info.phase);
          setExportProgress(info.progress);
          setExportFrameInfo({
            currentFrame: info.currentFrame,
            totalFrames: info.totalFrames,
            currentSceneIndex: info.currentSceneIndex,
          });
        },
      });

      if (lastExportUrl) URL.revokeObjectURL(lastExportUrl);
      const url = URL.createObjectURL(mp4Blob);
      setLastExportUrl(url);

      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeProject.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'storymotion'}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();

      persistActiveProject({
        ...activeProject,
        renderStatus: {
          status: 'completed',
          progress: 1,
          completedScenes: activeProject.scenes.length,
          totalScenes: activeProject.scenes.length,
          updatedAt: Date.now(),
        },
      });
      showToast('MP4 video exported and downloaded!');
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setExportError('Export cancelled.');
      } else {
        setExportError(err instanceof Error ? err.message : 'MP4 export failed.');
      }
    } finally {
      setIsExporting(false);
      setExportPhase('idle');
      exportAbortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0D0F12] text-[#F1F3F5] overflow-hidden">
      <TopBar
        activeView={activeView}
        onSelectView={(v) => {
          if (v !== 'studio' && v !== 'storyboard') {
            setIsPlaying(false);
            audioEngine.stopPlayback();
          }
          setActiveView(v);
        }}
        hasActiveProject={Boolean(activeProject)}
        isExporting={isExporting}
        exportProgress={exportProgress}
        onCancelExport={handleCancelExport}
      />

      {toastMessage && (
        <div className="px-6 py-2 bg-[#171B22] border-b border-amber-500/30 text-xs text-amber-200 flex items-center justify-between">
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-[#94A3B8] hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeView === 'studio' && activeProject && (
        <StudioStageView
          project={activeProject}
          canvasRef={canvasRef}
          currentTime={currentTime}
          isPlaying={isPlaying}
          isLooping={isLooping}
          showSubtitles={showSubtitles}
          analysisStep={analysisStep}
          analysisError={analysisError}
          onClearError={() => setAnalysisError(null)}
          onTogglePlay={handleTogglePlay}
          onStop={handleStop}
          onToggleLoop={() => setIsLooping((l) => !l)}
          onToggleSubtitles={() => setShowSubtitles((s) => !s)}
          onSeek={handleSeek}
          onPrevScene={handlePrevScene}
          onNextScene={handleNextScene}
          onChangeVisualStyle={(style) => {
            clearRendererCache();
            persistActiveProject({ ...activeProject, visualStyle: style });
          }}
          onChangeAspectRatio={(ratio) => {
            clearRendererCache();
            persistActiveProject({ ...activeProject, aspectRatio: ratio });
          }}
          onCreateProjectFromVoiceover={handleCreateProject}
          onOpenScenes={() => setActiveView('storyboard')}
          onGoToExport={() => {
            setIsPlaying(false);
            audioEngine.stopPlayback();
            setActiveView('export');
          }}
        />
      )}

      {activeView === 'dashboard' && (
        <DashboardView
          projects={projects}
          activeProjectId={activeProjectId}
          onOpenProject={handleOpenProject}
          onDeleteProject={handleDeleteProject}
          onCreateNew={() => setActiveView(activeProject ? 'studio' : 'dashboard')}
          onCreateShowcaseWorld={handleCreateShowcaseWorld}
          onLaunchEndlessChase={handleLaunchEndlessChase}
        />
      )}

      {activeView === 'storyboard' && activeProject && (
        <StoryboardWorkspace
          project={activeProject}
          canvasRef={canvasRef}
          currentTime={currentTime}
          isPlaying={isPlaying}
          isLooping={isLooping}
          showSubtitles={showSubtitles}
          regeneratingSceneId={regeneratingSceneId}
          onTogglePlay={handleTogglePlay}
          onStop={handleStop}
          onToggleLoop={() => setIsLooping((l) => !l)}
          onToggleSubtitles={() => setShowSubtitles((s) => !s)}
          onSeek={handleSeek}
          onPrevScene={handlePrevScene}
          onNextScene={handleNextScene}
          onUpdateScene={handleUpdateScene}
          onAdjustSceneDuration={handleAdjustSceneDuration}
          onReorderScene={handleReorderScene}
          onRegenerateScene={handleRegenerateScene}
          onUpdateTimeMarkers={handleUpdateTimeMarkers}
          onRegenerateTimeMarkers={handleRegenerateTimeMarkers}
          onAutoFixStoryboard={handleAutoFixStoryboard}
          onChangeVisualStyle={(style) => {
            clearRendererCache();
            persistActiveProject({ ...activeProject, visualStyle: style });
          }}
          onGoToExport={() => {
            setIsPlaying(false);
            audioEngine.stopPlayback();
            setActiveView('export');
          }}
        />
      )}

      {activeView === 'world' && activeProject && (
        <WorldEditorView
          project={activeProject}
          onRegenerateWorld={handleRegenerateWorld}
          onRegenerateDistrict={handleRegenerateDistrict}
          onUpdateCharacterBible={handleUpdateCharacterBible}
          onUpdateScaleReference={handleUpdateScaleReference}
        />
      )}

      {activeView === 'export' && activeProject && (
        <ExportView
          project={activeProject}
          isExporting={isExporting}
          exportPhase={exportPhase}
          exportProgress={exportProgress}
          exportFrameInfo={exportFrameInfo}
          exportError={exportError}
          lastExportUrl={lastExportUrl}
          onUpdateProjectSettings={(patch: {
            aspectRatio?: AspectRatioId;
            outputQuality?: OutputQualityId;
            audioMix?: AudioMixConfig;
          }) => {
            clearRendererCache();
            persistActiveProject({ ...activeProject, ...patch });
          }}
          onStartExport={handleStartExport}
          onCancelExport={handleCancelExport}
        />
      )}
    </div>
  );
}
