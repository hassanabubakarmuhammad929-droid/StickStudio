import type {
  CameraComposition,
  EmotionalState,
  EnvironmentalEventType,
  StoryboardAuditIssue,
  StoryboardScene,
  StoryProject,
} from '../types/studio';
import { detectTimeMarkersFromNarration } from './timeMarkerEngine';
import {
  autoCorrectStoryboardForPursuit,
  validateProjectAnimation,
} from './hordePursuitEngine';
import {
  auditWorldStateVariety,
  buildWorldStateForProject,
  containsForbiddenGraffiti,
} from './worldStateEngine';

const CAMERA_ROTATION: CameraComposition[] = [
  'side-tracking',
  'medium',
  'rear-view',
  'close-up',
  'low-angle',
  'side-tracking',
  'static-observation',
  'wide-establishing',
  'medium',
  'close-up',
];

const ENV_EVENT_ROTATION: EnvironmentalEventType[][] = [
  ['drifting-clouds', 'distant-smoke'],
  ['wind-grass', 'crows-taking-flight'],
  ['drifting-clouds', 'swaying-cables'],
  ['distant-smoke', 'dust-gusts', 'swaying-signs'],
  ['birds-skyline', 'wind-grass'],
  ['flickering-fire', 'floating-embers'],
  ['rain-puddles', 'storm-lightning'],
  ['drifting-clouds', 'wildlife-deer', 'wind-grass'],
  ['flowing-water', 'falling-debris'],
  ['distant-settlement-lights', 'drifting-clouds'],
];

const EMOTION_ARC: EmotionalState[] = [
  'shock',
  'loneliness',
  'curiosity',
  'hope',
  'confusion',
  'fear',
  'determination',
  'grief',
  'relief',
  'acceptance',
];

const ZOOM_CAMERAS = new Set<CameraComposition>([
  'zoom-in',
  'zoom-out',
  'slow-reveal',
  'tilt-up-reveal',
  'tilt-down',
]);

const WIDE_CAMERAS = new Set<CameraComposition>(['wide-establishing', 'high-angle']);

export function auditStoryboard(project: StoryProject): StoryboardAuditIssue[] {
  const issues: StoryboardAuditIssue[] = [];
  const scenes = project.scenes;
  const knownCharIds = new Set((project.supportingCharacters || []).map((c) => c.id));

  let consecutiveWalk = 0;
  let consecutiveSameCam = 1;
  let consecutiveSameDist = 1;
  let consecutiveZooms = 0;
  let totalZooms = 0;
  let consecutiveWide = 0;
  let totalWide = 0;

  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i];
    const prev = i > 0 ? scenes[i - 1] : null;

    if (WIDE_CAMERAS.has(sc.camera)) {
      totalWide++;
      consecutiveWide++;
      if (consecutiveWide >= 2) {
        issues.push({
          id: `audit-wide-seq-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'camera',
          message: `Scene ${sc.sceneNumber}: Back-to-back wide shot ("${sc.camera}"); return to closer character tracking or medium framing after establishing locations.`,
        });
      }
      const isCloseInteraction =
        sc.encounterType === 'conversation' ||
        sc.encounterType === 'helping' ||
        sc.encounterType === 'first-encounter' ||
        sc.encounterType === 'dangerous' ||
        sc.action === 'collecting-supplies' ||
        sc.action === 'opening-doors';
      if (isCloseInteraction) {
        issues.push({
          id: `audit-wide-interaction-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'camera',
          message: `Scene ${sc.sceneNumber}: Wide framing ("${sc.camera}") hides character detail during ${sc.encounterType || sc.action}; use medium, close-up, or side-tracking.`,
        });
      }
    } else {
      consecutiveWide = 0;
    }

    if (sc.otherCharacters && sc.otherCharacters.length > 0) {
      for (const app of sc.otherCharacters) {
        if (!knownCharIds.has(app.characterId)) {
          issues.push({
            id: `audit-char-missing-${sc.id}-${app.characterId}`,
            severity: 'warning',
            sceneId: sc.id,
            sceneNumber: sc.sceneNumber,
            category: 'characters',
            message: `Scene ${sc.sceneNumber}: References character "${app.characterId}" missing from supportingCharacters bible.`,
          });
        }
      }
    }

    if (ZOOM_CAMERAS.has(sc.camera)) {
      totalZooms++;
      consecutiveZooms++;
      if (consecutiveZooms >= 2) {
        issues.push({
          id: `audit-zoom-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'camera',
          message: `Scene ${sc.sceneNumber}: Back-to-back zoom camera ("${sc.camera}"); use zooms occasionally with static or tracking shots between them.`,
        });
      }
    } else {
      consecutiveZooms = 0;
    }

    if (sc.action === 'walking' || sc.action === 'running') {
      consecutiveWalk++;
      if (consecutiveWalk >= 3) {
        issues.push({
          id: `audit-walk-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'movement',
          message: `Scene ${sc.sceneNumber}: ${consecutiveWalk} consecutive travel scenes without an observation, discovery, or shelter beat.`,
        });
      }
    } else {
      consecutiveWalk = 0;
    }

    if (prev && sc.camera === prev.camera) {
      consecutiveSameCam++;
      if (consecutiveSameCam >= 3) {
        issues.push({
          id: `audit-cam-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'camera',
          message: `Scene ${sc.sceneNumber}: Camera "${sc.camera}" repeated ${consecutiveSameCam} times in a row.`,
        });
      }
    } else {
      consecutiveSameCam = 1;
    }

    if (prev && sc.districtId === prev.districtId) {
      consecutiveSameDist++;
      if (sc.camera === prev.camera && sc.obstacles[0] === prev.obstacles[0]) {
        issues.push({
          id: `audit-rep-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'repetition',
          message: `Scene ${sc.sceneNumber}: Identical district, camera, and obstacle as Scene ${prev.sceneNumber}.`,
        });
      } else if (consecutiveSameDist >= 3) {
        issues.push({
          id: `audit-dist-${sc.id}`,
          severity: 'info',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'repetition',
          message: `Scene ${sc.sceneNumber}: Spends ${consecutiveSameDist} consecutive shots in ${sc.locationName}.`,
        });
      }
    } else {
      consecutiveSameDist = 1;
    }

    if (!sc.emotionalState) {
      issues.push({
        id: `audit-emo-${sc.id}`,
        severity: 'info',
        sceneId: sc.id,
        sceneNumber: sc.sceneNumber,
        category: 'emotion',
        message: `Scene ${sc.sceneNumber}: Missing explicit emotional state direction.`,
      });
    }
  }

  if (scenes.length >= 6 && totalWide / scenes.length > 0.25) {
    issues.push({
      id: 'audit-wide-overuse',
      severity: 'warning',
      category: 'camera',
      message: `${totalWide} of ${scenes.length} scenes use wide shots; keep wide establishing shots occasional (<= 25%) so characters stay large and expressive.`,
    });
  }

  if (scenes.length >= 6 && totalZooms / scenes.length > 0.5) {
    issues.push({
      id: 'audit-zoom-overuse',
      severity: 'warning',
      category: 'camera',
      message: `${totalZooms} of ${scenes.length} scenes use zoom cameras; keep zooms occasional (<= 45%) for stronger cinematic impact.`,
    });
  }

  // Check if narration mentions temporal phrases that lack enabled time markers
  const detectedFromText = detectTimeMarkersFromNarration(
    project.transcriptSegments,
    project.scenes,
    project.duration
  );
  const existing = project.timeMarkers || [];
  if (detectedFromText.length > 0 && existing.length === 0) {
    issues.push({
      id: 'audit-missing-markers',
      severity: 'warning',
      category: 'time-markers',
      message: `${detectedFromText.length} temporal time reference(s) found in narration without scheduled time markers.`,
    });
  }

  // Check 1-chapter-per-minute guideline on multi-minute narrations
  const expectedMinChapters = Math.min(20, Math.floor(project.duration / 65));
  if (project.duration >= 300 && scenes.length < expectedMinChapters) {
    issues.push({
      id: 'audit-chapter-density',
      severity: 'info',
      category: 'environment',
      message: `Long narration (${Math.round(project.duration / 60)} min) has ${scenes.length} scenes; recommend at least ${expectedMinChapters} visual chapters.`,
    });
  }

  issues.push(...auditWorldStateVariety(project));

  const pursuitIssues = validateProjectAnimation(project);
  for (const pi of pursuitIssues) {
    issues.push({
      id: pi.id,
      severity: pi.severity,
      sceneId: pi.sceneId,
      sceneNumber: pi.sceneNumber,
      category: 'pursuit',
      message: pi.message,
    });
  }

  return issues;
}

const CLOSER_CAMERAS: CameraComposition[] = [
  'side-tracking',
  'medium',
  'close-up',
  'rear-view',
  'static-observation',
  'low-angle',
];

export function autoDiversifyStoryboard(project: StoryProject): StoryboardScene[] {
  const districts = project.worldBlueprint.districts;
  const output: StoryboardScene[] = [];
  let wideCount = 0;
  const maxWideAllowed = Math.max(1, Math.floor(project.scenes.length * 0.22));

  for (let idx = 0; idx < project.scenes.length; idx++) {
    const sc = project.scenes[idx];
    const prev = idx > 0 ? output[idx - 1] : null;
    let nextCam = sc.camera;

    const isCloseInteraction =
      sc.encounterType === 'conversation' ||
      sc.encounterType === 'helping' ||
      sc.encounterType === 'first-encounter' ||
      sc.encounterType === 'dangerous' ||
      sc.action === 'collecting-supplies' ||
      sc.action === 'opening-doors';

    if (WIDE_CAMERAS.has(nextCam)) {
      if (
        isCloseInteraction ||
        (prev && WIDE_CAMERAS.has(prev.camera)) ||
        wideCount >= maxWideAllowed
      ) {
        nextCam = isCloseInteraction ? 'medium' : CLOSER_CAMERAS[idx % CLOSER_CAMERAS.length];
      }
    }

    if (prev && prev.camera === nextCam) {
      nextCam = CLOSER_CAMERAS[(idx + 1) % CLOSER_CAMERAS.length];
    }
    if (prev && ZOOM_CAMERAS.has(prev.camera) && ZOOM_CAMERAS.has(nextCam)) {
      nextCam = CLOSER_CAMERAS[idx % CLOSER_CAMERAS.length];
    }

    if (WIDE_CAMERAS.has(nextCam)) {
      wideCount++;
    }

    let nextDist = districts.find((d) => d.id === sc.districtId) || districts[idx % districts.length];
    if (prev && prev.districtId === sc.districtId && idx % 2 === 1 && districts.length > 1) {
      const curDIdx = districts.findIndex((d) => d.id === sc.districtId);
      nextDist = districts[(curDIdx + 1) % districts.length];
    }

    let nextAction = sc.action;
    if (
      idx > 1 &&
      output[idx - 1].action === sc.action &&
      output[idx - 2].action === sc.action
    ) {
      nextAction = idx % 2 === 0 ? 'looking-around' : 'collecting-supplies';
    }

    const rawEnvDesc = sc.environmentDescription;
    const cleanEnvDesc = containsForbiddenGraffiti(rawEnvDesc)
      ? rawEnvDesc.replace(/\b(?:STAY ALIVE|SAFE ZONE)\b/gi, 'SECTOR MARKER').replace(/\b(?:RUN|HELP|SURVIVORS)\b/g, 'marker')
      : rawEnvDesc;
    const rawDev =
      sc.newVisualDevelopment ||
      `Enters ${nextDist.name} with ${nextCam.replace(/-/g, ' ')} framing.`;
    const cleanDev = containsForbiddenGraffiti(rawDev)
      ? rawDev.replace(/\b(?:STAY ALIVE|SAFE ZONE)\b/gi, 'route block').replace(/\b(?:RUN|HELP|SURVIVORS)\b/g, 'marker')
      : rawDev;

    output.push({
      ...sc,
      districtId: nextDist.id,
      locationName: nextDist.name,
      isInterior: nextDist.isInterior,
      environmentDescription: cleanEnvDesc,
      camera: nextCam,
      action: nextAction,
      emotionalState: sc.emotionalState || EMOTION_ARC[idx % EMOTION_ARC.length],
      environmentalActivity:
        sc.environmentalActivity && sc.environmentalActivity.length > 0
          ? sc.environmentalActivity
          : ENV_EVENT_ROTATION[idx % ENV_EVENT_ROTATION.length],
      newVisualDevelopment: cleanDev,
    });
  }

  return autoCorrectStoryboardForPursuit({
    ...project,
    scenes: output,
  });
}

export function autoDiversifyProject(project: StoryProject): StoryProject {
  const scenes = autoDiversifyStoryboard(project);
  const worldState = buildWorldStateForProject(
    project.worldBlueprint,
    scenes,
    project.worldBlueprint.seed || 4072
  );
  return {
    ...project,
    scenes,
    worldState,
  };
}

