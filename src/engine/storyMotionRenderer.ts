import {
  solveCharacterPose,
  type SolvedCharacterPose,
} from './locomotionRig';
import {
  buildSceneObstacleBoxes,
  computeSceneTimelineAnchors,
  computeSceneWalkSeconds,
  evaluateSceneHordeAtTime,
  getActionMetersPerSecond,
  HARD_STOP_OBSTACLES,
  resolveObstacleWorldMeters,
  resolveSetPieceWorldMeters,
  resolveVehicleWorldMeters,
  SIREN_CUES,
  STEP_OVER_OBSTACLES,
} from './hordePursuitEngine';
import {
  getBasePixelsPerMeter,
  metersToPx,
  resolveScaleReference,
} from './scaleSystem';
import { drawTimeMarkerOverlay } from './timeMarkerEngine';
import { createSeededRng, getCharacterStateAtScene, hashString } from './worldGenerator';
import { ensureWorldStateForProject } from './worldStateEngine';
import type {
  CameraComposition,
  CarriedProp,
  CharacterAccessory,
  CharacterAction,
  CharacterBible,
  CharacterHeadwear,
  DistrictNode,
  EmotionalState,
  EncounterType,
  EnvironmentalEventType,
  LandmarkSpec,
  LightingMood,
  ObstacleType,
  ProceduralVehicleVariant,
  ProtagonistInteractionMode,
  SceneCharacterAppearance,
  SceneEnvironmentSpec,
  SceneSetPiece,
  SimulatedZombieMember,
  SfxCueType,
  StoryboardScene,
  StoryCharacter,
  SurvivorEncounterBehavior,
  TimeMarker,
  VisualStyleId,
  WeatherParticleType,
  WorldBlueprint,
  WorldObjectRecord,
  WorldScaleReference,
  WorldStateDatabase,
} from '../types/studio';

export { getActionMetersPerSecond };

export interface RenderStoryFrameParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  duration: number;
  world: WorldBlueprint;
  characterBible: CharacterBible;
  supportingCharacters?: StoryCharacter[];
  scenes: StoryboardScene[];
  worldState?: WorldStateDatabase;
  visualStyle: VisualStyleId;
  timeMarkers?: TimeMarker[];
  audioEnvelope?: number[];
  showSubtitles?: boolean;
}

export interface CameraFramingContext {
  action?: CharacterAction;
  encounterType?: EncounterType;
  otherCount?: number;
  emotionalState?: EmotionalState;
  hasPursuingZombies?: boolean;
}

export interface CameraFraming {
  worldScale: number;
  groundYFrac: number;
  panOffsetPx: number;
  shakeX: number;
  shakeY: number;
  isRearView: boolean;
  charScreenXFrac: number;
  isAnimatedCamera: boolean;
}

interface Vec2 {
  x: number;
  y: number;
}

interface Particle {
  x: number;
  y: number;
  speed: number;
  size: number;
  alpha: number;
  phase: number;
}

const PARTICLE_POOL: Particle[] = Array.from({ length: 140 }, (_, i) => ({
  x: ((i * 197) % 1000) / 1000,
  y: ((i * 313) % 1000) / 1000,
  speed: 0.4 + ((i * 73) % 100) / 110,
  size: 1.2 + (i % 4) * 0.9,
  alpha: 0.25 + ((i * 29) % 70) / 100,
  phase: i * 0.61,
}));



const layerCache = new Map<string, HTMLCanvasElement>();
const MAX_CACHE_ENTRIES = 32;

function getCachedBackdrop(
  key: string,
  width: number,
  height: number,
  drawFn: (c: CanvasRenderingContext2D, w: number, h: number) => void
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const hit = layerCache.get(key);
  if (hit) return hit;

  if (layerCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = layerCache.keys().next().value;
    if (oldest) layerCache.delete(oldest);
  }
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const octx = off.getContext('2d');
  if (!octx) return null;
  drawFn(octx, width, height);
  layerCache.set(key, off);
  return off;
}

export function clearRendererCache(): void {
  layerCache.clear();
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function sampleEnergy(envelope: number[] | undefined, time: number, duration: number): number {
  if (!envelope || envelope.length === 0 || duration <= 0) {
    return 0.45 + 0.15 * Math.sin(time * 1.3);
  }
  const idx = clamp(Math.floor((time / duration) * (envelope.length - 1)), 0, envelope.length - 1);
  return envelope[idx] ?? 0.45;
}

function findSceneAtTime(
  scenes: StoryboardScene[],
  time: number
): { scene: StoryboardScene; index: number; localT: number } {
  if (scenes.length === 0) {
    return {
      index: 0,
      localT: 0,
      scene: {
        id: 'empty',
        sceneNumber: 1,
        startTime: 0,
        endTime: 60,
        narrationExcerpt: '',
        districtId: '',
        locationName: 'Unknown Sector',
        isInterior: false,
        environmentDescription: '',
        action: 'walking',
        camera: 'side-tracking',
        obstacles: ['none'],
        props: [],
        carriedProp: 'none',
        animationInstructions: '',
        sfxCue: 'none',
        transition: 'crossfade',
        lightingMood: 'overcast-haze',
        emotionalIntensity: 0.5,
        approved: true,
      },
    };
  }
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    if (time >= s.startTime && time <= s.endTime) {
      const dur = Math.max(0.1, s.endTime - s.startTime);
      return { scene: s, index: i, localT: clamp((time - s.startTime) / dur, 0, 1) };
    }
  }
  const lastIdx = scenes.length - 1;
  return { scene: scenes[lastIdx], index: lastIdx, localT: 1 };
}

function worldMetersToScreenX(
  objectWorldMeters: number,
  protagonistWorldMeters: number,
  charX: number,
  effectivePxPerMeter: number,
  panOffsetPx: number
): number {
  return charX + (objectWorldMeters - protagonistWorldMeters) * effectivePxPerMeter - panOffsetPx;
}

/**
 * Character-First Metric Camera Framing + Automatic Camera Quality Check.
 * At 540p reference height (basePxPerMeter = 42), 1.75m human height = 13.61% * worldScale:
 * - Wide establishing (`wide-establishing`): worldScale ~ 1.02 -> ~13.9% (target 10-18%)
 * - Normal walking/tracking (`side-tracking`): worldScale ~ 2.18 -> ~29.7% (target 25-35%)
 * - Running/action (`running` + `side-tracking`): worldScale ~ 2.40 -> ~32.7% (target 25-40%)
 * - Medium shot (`medium`): worldScale ~ 3.08 -> ~41.9% (target 35-50%)
 * - Close-up (`close-up`): worldScale ~ 4.25 -> ~57.9% (target 50-70%)
 */
export function getCameraFraming(
  camera: CameraComposition,
  localT: number,
  time: number,
  intensity: number,
  width: number,
  height: number,
  sceneContext?: CameraFramingContext
): CameraFraming {
  const e = easeInOut(localT);
  const act = sceneContext?.action;
  const isActionRun =
    act === 'running' ||
    act === 'sprinting' ||
    act === 'escaping-danger' ||
    act === 'jumping' ||
    act === 'cycling' ||
    act === 'fast-cycling' ||
    act === 'climbing-barrier' ||
    act === 'climbing-window';
  const encounter = sceneContext?.encounterType || 'none';
  const otherCount = sceneContext?.otherCount || 0;

  let worldScale = isActionRun ? 2.40 : 2.18;
  let panOffsetPx = 0;
  let shakeAmp = intensity * 0.45;
  let isRearView = false;
  let charScreenXFrac = 0.44;
  let isAnimatedCamera = false;

  switch (camera) {
    case 'wide-establishing':
      worldScale = 1.02; // 13.88% of frame height (target 10-18%)
      shakeAmp = intensity * 0.15;
      break;
    case 'high-angle':
      worldScale = 1.12; // 15.24% (target 10-18%)
      break;
    case 'rear-view':
      worldScale = 2.24; // 30.49% (target 25-35%)
      charScreenXFrac = sceneContext?.hasPursuingZombies ? 0.66 : 0.54;
      isRearView = true;
      break;
    case 'medium':
      worldScale = 3.08; // 41.92% (target 35-50%)
      break;
    case 'close-up':
      worldScale = 4.25; // 57.85% (target 50-70%)
      charScreenXFrac = 0.44;
      shakeAmp = intensity * 0.2;
      break;
    case 'low-angle':
      worldScale = 2.34; // 31.85% (target 25-35%)
      break;
    case 'slow-reveal':
      worldScale = lerp(3.05, 1.18, e);
      panOffsetPx = lerp(-width * 0.04, width * 0.05, e);
      isAnimatedCamera = true;
      break;
    case 'static-observation':
      worldScale = 2.14; // 29.13% (target 25-35%)
      shakeAmp = 0;
      break;
    case 'zoom-in':
      worldScale = lerp(2.15, 3.68, e); // 29.3% -> 50.1%
      isAnimatedCamera = true;
      break;
    case 'zoom-out':
      worldScale = lerp(3.15, 1.10, e); // 42.9% -> 15.0%
      isAnimatedCamera = true;
      break;
    case 'pan-left':
      worldScale = 2.16;
      panOffsetPx = lerp(-width * 0.07, width * 0.07, e);
      break;
    case 'pan-right':
      worldScale = 2.16;
      panOffsetPx = lerp(width * 0.07, -width * 0.07, e);
      break;
    case 'tilt-up-reveal':
      worldScale = lerp(2.75, 1.25, e);
      charScreenXFrac = 0.40;
      isAnimatedCamera = true;
      break;
    case 'tilt-down':
      worldScale = lerp(1.25, 2.85, e);
      isAnimatedCamera = true;
      break;
    case 'dramatic-shake':
      worldScale = 2.48; // 33.75% (target 25-40%)
      shakeAmp = 3.8 + intensity * 5.8;
      break;
    case 'static-tension':
      worldScale = 3.00; // 40.8% (target 35-50%)
      shakeAmp = 0.15;
      break;
    case 'side-tracking':
    default:
      worldScale = isActionRun ? 2.40 : 2.18;
      break;
  }

  // Automatic Camera Quality Check: ensure character-first visibility & multi-character framing
  if (act === 'collecting-supplies' || act === 'opening-doors') {
    if (worldScale < 2.35) worldScale = 2.55;
  }
  if (encounter === 'group-encounter' || otherCount >= 3) {
    // Group of 3+ survivors: frame cleanly at ~28-33% height so every survivor fits in frame
    worldScale = clamp(worldScale, 2.05, 2.45);
    charScreenXFrac = 0.24;
  } else if (otherCount >= 1 && encounter !== 'distant-watcher') {
    // Two-character interaction: never frame so widely characters become tiny; center pair
    if (encounter === 'conversation' || encounter === 'helping') {
      worldScale = clamp(Math.max(worldScale, 2.82), 2.75, 3.25); // ~38-44% two-shot
    } else {
      worldScale = clamp(Math.max(worldScale, 2.28), 2.25, 3.15);
    }
    charScreenXFrac = 0.36;
  } else {
    if (sceneContext?.hasPursuingZombies) {
      // Shift protagonist right so the chasing horde fills the left road behind him cleanly
      if (camera === 'rear-view') {
        charScreenXFrac = 0.72;
      } else if (camera === 'wide-establishing' || camera === 'high-angle') {
        charScreenXFrac = 0.60;
      } else if (camera === 'medium' || camera === 'static-tension' || camera === 'close-up') {
        charScreenXFrac = 0.62;
      } else if (!isAnimatedCamera) {
        charScreenXFrac = 0.64;
      }
    }
    if (camera !== 'wide-establishing' && camera !== 'high-angle' && !isAnimatedCamera) {
      // Guarantee non-wide shots never drop below 25% character height
      worldScale = Math.max(worldScale, 1.92);
    }
  }

  // Adaptive ground line so tall 30-60% characters always have comfortable headroom
  let groundYFrac = 0.77;
  if (worldScale >= 3.8) groundYFrac = 0.90;
  else if (worldScale >= 2.7) groundYFrac = 0.85;
  else if (worldScale >= 1.9) groundYFrac = 0.80;
  else if (camera === 'high-angle') groundYFrac = 0.71;

  const maxShake = Math.min(height * 0.012, shakeAmp);
  const shakeX = maxShake > 0 ? Math.sin(time * 31.7) * maxShake + Math.cos(time * 19.3) * maxShake * 0.4 : 0;
  const shakeY = maxShake > 0 ? Math.cos(time * 27.1) * maxShake * 0.65 : 0;

  return {
    worldScale,
    groundYFrac,
    panOffsetPx,
    shakeX,
    shakeY,
    isRearView,
    charScreenXFrac,
    isAnimatedCamera,
  };
}

function getMoodAdjustments(mood: LightingMood): {
  overlayColor: string;
  overlayAlpha: number;
  flashlightBoost: number;
  vignetteStrength: number;
} {
  switch (mood) {
    case 'golden-ash':
      return { overlayColor: '#EA580C', overlayAlpha: 0.14, flashlightBoost: 0.25, vignetteStrength: 0.4 };
    case 'deep-shadow':
      return { overlayColor: '#020617', overlayAlpha: 0.32, flashlightBoost: 0.75, vignetteStrength: 0.62 };
    case 'emergency-red':
      return { overlayColor: '#DC2626', overlayAlpha: 0.17, flashlightBoost: 0.65, vignetteStrength: 0.58 };
    case 'flashlight-dark':
      return { overlayColor: '#030712', overlayAlpha: 0.42, flashlightBoost: 1.0, vignetteStrength: 0.68 };
    case 'cold-moonlight':
      return { overlayColor: '#0EA5E9', overlayAlpha: 0.12, flashlightBoost: 0.35, vignetteStrength: 0.44 };
    case 'fire-glow':
      return { overlayColor: '#F97316', overlayAlpha: 0.16, flashlightBoost: 0.4, vignetteStrength: 0.5 };
    case 'ambient-day':
      return { overlayColor: '#FEF3C7', overlayAlpha: 0.05, flashlightBoost: 0.05, vignetteStrength: 0.2 };
    case 'overcast-haze':
    default:
      return { overlayColor: '#64748B', overlayAlpha: 0.1, flashlightBoost: 0.15, vignetteStrength: 0.32 };
  }
}

function drawLandmarkSilhouette(
  ctx: CanvasRenderingContext2D,
  landmark: LandmarkSpec,
  x: number,
  groundY: number,
  pxPerMeter: number,
  color: string,
  accentColor: string,
  destructionPattern: WorldBlueprint['destructionPattern']
) {
  const farScale = pxPerMeter * 0.24 * landmark.scale;
  const h = 38 * farScale;
  const w = 18 * farScale;
  ctx.save();
  ctx.translate(x, groundY);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  switch (landmark.silhouetteType) {
    case 'ferris-wheel': {
      const wheelR = h * 0.42;
      const hubY = -h * 0.56;
      const lineW = Math.max(1.4, farScale * 0.36);

      ctx.lineWidth = Math.max(2.2, farScale * 0.6);
      ctx.beginPath();
      ctx.moveTo(-wheelR * 0.62, 0);
      ctx.lineTo(0, hubY);
      ctx.lineTo(wheelR * 0.58, 0);
      ctx.stroke();

      ctx.lineWidth = lineW * 1.3;
      ctx.beginPath();
      ctx.arc(0, hubY, wheelR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = lineW * 0.85;
      ctx.beginPath();
      ctx.arc(0, hubY, wheelR * 0.78, 0, Math.PI * 2);
      ctx.stroke();

      const spokes = 16;
      for (let s = 0; s < spokes; s++) {
        const ang = (s / spokes) * Math.PI * 2 + 0.12;
        const gx = Math.cos(ang) * wheelR;
        const gy = hubY + Math.sin(ang) * wheelR;
        ctx.lineWidth = Math.max(1, farScale * 0.22);
        ctx.beginPath();
        ctx.moveTo(0, hubY);
        ctx.lineTo(gx, gy);
        ctx.stroke();
        if (s % 5 !== 2) {
          ctx.fillRect(gx - 0.6 * farScale, gy, 1.2 * farScale, 1.4 * farScale);
        }
      }

      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.26;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.arc(0, hubY, wheelR, Math.PI * 0.85, Math.PI * 1.55);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'tilted-skyscraper': {
      ctx.save();
      ctx.rotate(landmark.damage * 0.08);
      ctx.beginPath();
      ctx.moveTo(-w * 0.44, 0);
      ctx.lineTo(-w * 0.4, -h * 0.68);
      ctx.lineTo(w * 0.06, -h * 0.58);
      ctx.lineTo(w * 0.4, -h * 0.72);
      ctx.lineTo(w * 0.44, 0);
      ctx.closePath();
      ctx.fill();

      ctx.lineWidth = Math.max(1.2, farScale * 0.25);
      for (let col = -3; col <= 3; col++) {
        const cx = col * w * 0.11;
        const topH = h * (0.94 + ((col * 7) % 3) * 0.06);
        ctx.beginPath();
        ctx.moveTo(cx, -h * 0.56);
        ctx.lineTo(cx, -topH);
        ctx.stroke();
      }
      for (let floor = 0; floor < 7; floor++) {
        const fy = -h * (0.6 + floor * 0.055);
        ctx.beginPath();
        ctx.moveTo(-w * 0.34, fy);
        ctx.lineTo(w * 0.34, fy + (floor % 2 === 0 ? 2 : -1));
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'broken-bridge': {
      const towerH = h * 0.85;
      ctx.fillRect(-w * 0.7, -towerH, w * 0.14, towerH);
      ctx.fillRect(w * 0.55, -towerH * 0.92, w * 0.14, towerH * 0.92);
      ctx.beginPath();
      ctx.moveTo(-w * 1.25, -h * 0.28);
      ctx.lineTo(-w * 0.15, -h * 0.26);
      ctx.lineTo(-w * 0.05, -h * 0.12);
      ctx.lineTo(-w * 1.25, -h * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w * 0.22, -h * 0.22);
      ctx.lineTo(w * 1.25, -h * 0.28);
      ctx.lineTo(w * 1.25, -h * 0.2);
      ctx.lineTo(w * 0.22, -h * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, farScale * 0.3);
      ctx.beginPath();
      ctx.moveTo(-w * 1.2, -h * 0.28);
      ctx.quadraticCurveTo(-w * 0.9, -h * 0.45, -w * 0.63, -towerH);
      ctx.quadraticCurveTo(-w * 0.35, -h * 0.45, -w * 0.15, -h * 0.24);
      ctx.stroke();
      break;
    }
    case 'cooling-towers': {
      for (const offset of [-w * 0.48, w * 0.42]) {
        ctx.beginPath();
        ctx.moveTo(offset - w * 0.35, 0);
        ctx.quadraticCurveTo(offset - w * 0.2, -h * 0.48, offset - w * 0.25, -h * 0.82);
        ctx.lineTo(offset + w * 0.05, -h * 0.72);
        ctx.lineTo(offset + w * 0.25, -h * 0.85);
        ctx.quadraticCurveTo(offset + w * 0.2, -h * 0.48, offset + w * 0.35, 0);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'control-tower': {
      ctx.fillRect(-w * 0.14, -h * 0.85, w * 0.28, h * 0.85);
      ctx.beginPath();
      ctx.moveTo(-w * 0.36, -h * 0.85);
      ctx.lineTo(-w * 0.44, -h);
      ctx.lineTo(w * 0.44, -h);
      ctx.lineTo(w * 0.36, -h * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-w * 0.03, -h * 1.18, w * 0.06, h * 0.2);
      break;
    }
    case 'crane-harbor': {
      ctx.lineWidth = Math.max(2, farScale * 0.45);
      ctx.strokeRect(-w * 0.28, -h * 0.75, w * 0.56, h * 0.75);
      ctx.beginPath();
      ctx.moveTo(-w * 0.4, -h * 0.75);
      ctx.lineTo(w * 0.95, -h * 0.92);
      ctx.lineTo(w * 0.2, -h * 1.05);
      ctx.lineTo(-w * 0.28, -h * 0.75);
      ctx.stroke();
      break;
    }
    case 'dome-mall': {
      ctx.beginPath();
      ctx.arc(0, -h * 0.15, w * 0.75, Math.PI, 0);
      ctx.lineTo(w * 0.82, 0);
      ctx.lineTo(-w * 0.82, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'bunker-blast-door': {
      ctx.fillRect(-w * 0.65, -h * 0.62, w * 1.3, h * 0.62);
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(0, -h * 0.3, w * 0.32, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ancient-megalith': {
      ctx.beginPath();
      ctx.moveTo(-w * 0.5, 0);
      ctx.lineTo(-w * 0.3, -h * 0.95);
      ctx.lineTo(w * 0.05, -h * 1.05);
      ctx.lineTo(w * 0.45, -h * 0.7);
      ctx.lineTo(w * 0.58, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'monument-arch': {
      ctx.fillRect(-w * 0.6, -h * 0.68, w * 1.2, h * 0.68);
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(0, 0, w * 0.34, Math.PI, 0);
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    default: {
      ctx.lineWidth = Math.max(2, farScale * 0.45);
      ctx.beginPath();
      ctx.moveTo(-w * 0.25, 0);
      ctx.lineTo(-w * 0.16, -h * 0.6);
      ctx.moveTo(w * 0.25, 0);
      ctx.lineTo(w * 0.16, -h * 0.6);
      ctx.stroke();
      ctx.fillRect(-w * 0.26, -h * 0.86, w * 0.52, h * 0.28);
      break;
    }
  }

  if (destructionPattern === 'overgrown-vine' || destructionPattern === 'flooded-submerged') {
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = Math.max(1.5, farScale * 0.32);
    for (let v = -2; v <= 2; v++) {
      ctx.beginPath();
      ctx.moveTo(v * w * 0.16, -h * 0.72);
      ctx.quadraticCurveTo(v * w * 0.16 + 10, -h * 0.35, v * w * 0.16 - 6, 0);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawSkyBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  world: WorldBlueprint,
  district: DistrictNode
) {
  const atm = world.atmosphere;

  if (district.isInterior) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#050608');
    bgGrad.addColorStop(0.45, atm.ambientColor);
    bgGrad.addColorStop(1, '#090B0F');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.fillRect(0, 0, w, h * 0.16);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += w * 0.12) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h * 0.22);
      ctx.stroke();
    }

    if (district.zoneType !== 'underground-shelter' && district.zoneType !== 'subway-network') {
      ctx.fillStyle = atm.skyHorizon;
      ctx.globalAlpha = 0.32;
      for (let i = 0; i < 4; i++) {
        const wx = w * (0.14 + i * 0.22);
        ctx.fillRect(wx, h * 0.2, w * 0.09, h * 0.26);
      }
      ctx.globalAlpha = 1;
    }
    return;
  }

  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, atm.skyTop);
  skyGrad.addColorStop(0.42, atm.skyMid);
  skyGrad.addColorStop(0.84, atm.skyHorizon);
  skyGrad.addColorStop(1, atm.fogColor);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  const rng = createSeededRng(world.seed + hashString(district.id));
  const sunX = w * (0.34 + rng() * 0.22);
  const sunY = groundY * (0.86 - atm.sunElevation * 0.56);
  const sunRadius = Math.min(w, h) * 0.09;
  const halo = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.25, sunX, sunY, sunRadius * 4.2);
  halo.addColorStop(0, atm.sunOrMoonColor);
  halo.addColorStop(0.28, `${atm.sunOrMoonColor}66`);
  halo.addColorStop(0.6, `${atm.skyHorizon}22`);
  halo.addColorStop(1, 'transparent');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunRadius * 4.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = atm.sunOrMoonColor;
  ctx.globalAlpha = 0.94;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunRadius * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawFarParallaxLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  scrollDistPx: number,
  world: WorldBlueprint,
  district: DistrictNode,
  visualStyle: VisualStyleId,
  scaleRef: WorldScaleReference
) {
  if (district.isInterior) return;
  const atm = world.atmosphere;
  const pxPerMeter = getBasePixelsPerMeter(h);
  const farScroll = scrollDistPx * 0.12;
  const districtSeed = hashString(`${world.id}:${district.id}`);
  const farPerspective = 0.16;

  if (
    world.geography === 'mountain-valley' ||
    world.geography === 'desert-canyon' ||
    world.geography === 'coastal-harbor' ||
    district.zoneType === 'overgrown-park'
  ) {
    const mSpan = w * 1.4;
    const baseTile = Math.floor((farScroll * 0.6) / mSpan);
    ctx.fillStyle = atm.buildingSilhouetteFar;
    ctx.globalAlpha = 0.45;
    for (let tile = baseTile - 1; tile <= baseTile + 1; tile++) {
      const mRng = createSeededRng(districtSeed + Math.abs(tile) * 89 + 11);
      const startX = tile * mSpan - farScroll * 0.6;
      ctx.beginPath();
      ctx.moveTo(startX, groundY);
      const steps = 10;
      for (let s = 0; s <= steps; s++) {
        const px = startX + (s / steps) * mSpan;
        const peak = groundY - h * (0.11 + mRng() * 0.17);
        ctx.lineTo(px, peak);
      }
      ctx.lineTo(startX + mSpan, groundY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const bCount = Math.round(14 + district.buildingDensity * 12);
  const span = w * 1.5;
  const segW = span / bCount;
  const baseTile = Math.floor(farScroll / span);
  const isParkOrForest =
    district.zoneType === 'overgrown-park' ||
    district.zoneType === 'dense-forest' ||
    world.architecturalMotif === 'prehistoric-canopy-cliffs';
  const isLowResidential =
    district.zoneType === 'residential-district' ||
    district.zoneType === 'remote-settlement' ||
    district.zoneType === 'petrol-station';

  for (let tile = baseTile - 1; tile <= baseTile + 1; tile++) {
    for (let i = 0; i < bCount; i++) {
      const bx = tile * span + i * segW - farScroll;
      if (bx + segW * 1.4 < -40 || bx > w + 40) continue;

      const rng = createSeededRng(districtSeed + i * 31 + Math.abs(tile) * 211);
      const bw = segW * (0.76 + rng() * 0.45);
      const floors = isLowResidential ? 2 + Math.floor(rng() * 3) : 6 + Math.floor(rng() * 11);
      const realHeightM = isParkOrForest
        ? scaleRef.largeTreeHeightMeters * (0.85 + rng() * 0.65)
        : floors * scaleRef.floorHeightMeters;
      const bh = metersToPx(realHeightM, pxPerMeter, farPerspective);

      ctx.save();
      ctx.fillStyle = atm.buildingSilhouetteFar;
      ctx.strokeStyle = atm.buildingSilhouetteFar;

      if (isParkOrForest) {
        ctx.fillRect(bx + bw * 0.42, groundY - bh, bw * 0.16, bh);
        ctx.beginPath();
        ctx.arc(bx + bw * 0.5, groundY - bh, bw * 0.54, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      const damageMode = rng();
      if (damageMode > 0.64 && visualStyle !== 'classic-minimalist' && !isLowResidential) {
        const coreH = bh * (0.48 + rng() * 0.2);
        ctx.fillRect(bx, groundY - coreH, bw, coreH);
        const cols = Math.max(3, Math.floor(bw / 10));
        const rows = Math.max(3, Math.floor((bh - coreH) / 12));
        ctx.lineWidth = Math.max(1.0, w / 950);
        for (let c = 0; c <= cols; c++) {
          const cx = bx + (c / cols) * bw;
          ctx.beginPath();
          ctx.moveTo(cx, groundY - coreH);
          ctx.lineTo(cx, groundY - bh + rng() * 10);
          ctx.stroke();
        }
        for (let r = 1; r <= rows; r++) {
          const ry = groundY - coreH - (r / rows) * (bh - coreH);
          ctx.beginPath();
          ctx.moveTo(bx, ry);
          ctx.lineTo(bx + bw, ry + (rng() - 0.5) * 3);
          ctx.stroke();
        }
      } else if (damageMode > 0.34) {
        ctx.beginPath();
        ctx.moveTo(bx, groundY);
        ctx.lineTo(bx, groundY - bh);
        ctx.lineTo(bx + bw * 0.45, groundY - bh * (0.74 + rng() * 0.18));
        ctx.lineTo(bx + bw, groundY - bh * (0.58 + rng() * 0.25));
        ctx.lineTo(bx + bw, groundY);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(bx, groundY - bh, bw, bh);
      }
      ctx.restore();
    }
  }

  if (!isParkOrForest && visualStyle !== 'classic-minimalist') {
    const towerX = (((w * 0.21 - farScroll * 0.9) % span) + span) % span - span * 0.15;
    const towerH = metersToPx(32, pxPerMeter, farPerspective);
    ctx.save();
    ctx.strokeStyle = atm.buildingSilhouetteFar;
    ctx.lineWidth = Math.max(1.2, w / 860);
    ctx.beginPath();
    ctx.moveTo(towerX - 10, groundY);
    ctx.lineTo(towerX - 2, groundY - towerH * 0.72);
    ctx.lineTo(towerX + 6, groundY - towerH);
    ctx.moveTo(towerX + 10, groundY);
    ctx.lineTo(towerX + 2, groundY - towerH * 0.72);
    for (let r = 1; r <= 5; r++) {
      const y0 = groundY - (r / 6) * towerH * 0.72;
      const spread = lerp(9, 2.5, r / 6);
      ctx.moveTo(towerX - spread, y0);
      ctx.lineTo(towerX + spread, y0);
    }
    ctx.stroke();
    ctx.restore();
  }

  if (district.landmarks[0]) {
    const lmWrap = w * 1.45;
    const lmX = (((w * 0.78 - farScroll) % lmWrap) + lmWrap) % lmWrap - w * 0.15;
    drawLandmarkSilhouette(
      ctx,
      district.landmarks[0],
      lmX,
      groundY,
      pxPerMeter,
      atm.buildingSilhouetteFar,
      atm.sunOrMoonColor,
      world.destructionPattern
    );
  }

  const fogGrad = ctx.createLinearGradient(0, groundY - h * 0.28, 0, groundY + 10);
  fogGrad.addColorStop(0, 'transparent');
  fogGrad.addColorStop(1, atm.fogColor);
  ctx.globalAlpha = atm.fogDensity * 0.72;
  ctx.fillStyle = fogGrad;
  ctx.fillRect(0, groundY - h * 0.28, w, h * 0.3);
  ctx.globalAlpha = 1;
}

function drawMovingCloudsAndLight(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  time: number,
  world: WorldBlueprint,
  district: DistrictNode,
  events: EnvironmentalEventType[]
) {
  if (district.isInterior) return;
  const atm = world.atmosphere;
  const windSpeed = events.includes('drifting-clouds') ? 16 : 6;
  const rng = createSeededRng(world.seed + 77);

  ctx.save();
  for (let c = 0; c < 10; c++) {
    const baseX = rng() * w;
    const cx = ((baseX + time * windSpeed * (0.5 + (c % 3) * 0.25)) % (w + 300)) - 150;
    const cy = h * (0.07 + rng() * 0.26);
    const cw = w * (0.12 + rng() * 0.18);
    const ch = h * (0.02 + rng() * 0.028);
    ctx.fillStyle = c % 2 === 0 ? atm.skyTop : atm.skyMid;
    ctx.globalAlpha = 0.28 + rng() * 0.18;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, ch, -0.04, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = atm.skyHorizon;
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.ellipse(cx, cy + ch * 0.45, cw * 0.78, ch * 0.3, -0.04, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (events.includes('storm-lightning')) {
    const flashCycle = (time * 0.45) % 4.7;
    if (flashCycle < 0.14) {
      ctx.save();
      ctx.fillStyle = 'rgba(224, 242, 254, 0.24)';
      ctx.fillRect(0, 0, w, groundY);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = 2;
      const lx = w * (0.25 + ((Math.floor(time) * 37) % 50) / 100);
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx - 14, h * 0.16);
      ctx.lineTo(lx + 10, h * 0.26);
      ctx.lineTo(lx - 8, h * 0.44);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawLivingSkyAndWildlife(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  effectivePxPerMeter: number,
  time: number,
  scrollDistPx: number,
  world: WorldBlueprint,
  district: DistrictNode,
  events: EnvironmentalEventType[],
  sceneLocalT: number
) {
  if (district.isInterior) return;

  if (events.includes('distant-smoke')) {
    const spanSmoke = w * 1.35;
    const smokeOff = (scrollDistPx * 0.1) % spanSmoke;
    const sources = [
      (((w * 0.64 - smokeOff) % spanSmoke) + spanSmoke) % spanSmoke - w * 0.1,
      (((w * 0.96 - smokeOff) % spanSmoke) + spanSmoke) % spanSmoke - w * 0.1,
    ];
    ctx.save();
    for (let s = 0; s < sources.length; s++) {
      const sx = sources[s];
      for (let p = 0; p < 9; p++) {
        const prog = (time * 0.13 + p * 0.11 + s * 0.37) % 1;
        const px = sx + prog * w * 0.12 + Math.sin(time * 0.8 + p) * 9;
        const py = groundY - h * 0.22 - prog * h * 0.46;
        const rad = (10 + prog * 34) * (h / 540);
        ctx.fillStyle = world.atmosphere.skyTop;
        ctx.globalAlpha = (1 - prog) * 0.25;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  if (events.includes('birds-skyline') || events.includes('crows-taking-flight')) {
    const isScatter = events.includes('crows-taking-flight');
    const takeOff = isScatter ? easeInOut(clamp((sceneLocalT - 0.18) * 1.65, 0, 1)) : 1;
    const roostX = w * 0.72 - (scrollDistPx % (w * 0.9)) * 0.18;
    const roostY = groundY - metersToPx(3.6, effectivePxPerMeter, 0.38);

    ctx.save();
    ctx.strokeStyle = '#090B0E';
    ctx.lineWidth = 1.6;
    const count = isScatter ? 6 : 4;
    for (let b = 0; b < count; b++) {
      const skyBx = ((w * (0.22 + b * 0.1) + time * (24 + b * 4)) % (w + 120)) - 60;
      const skyBy = h * (0.14 + (b % 3) * 0.05) + Math.sin(time * 2 + b) * 5;
      const perchedX = roostX + (b - 2.5) * 10;
      const perchedY = roostY + (b % 2) * 3;
      const bx = isScatter ? lerp(perchedX, skyBx + b * 14, takeOff) : skyBx;
      const by = isScatter ? lerp(perchedY, skyBy - takeOff * h * 0.05, takeOff) : skyBy;
      const flapAmp = isScatter && takeOff < 0.05 ? 0.8 : 5.2;
      const flap = Math.sin(time * (takeOff > 0.05 ? 12 : 2) + b * 1.7) * flapAmp;
      const span = (7 + (b % 2) * 3) * (h / 540);
      ctx.beginPath();
      ctx.moveTo(bx - span, by - flap);
      ctx.quadraticCurveTo(bx - span * 0.4, by - (takeOff > 0.05 ? 4 : 1.5), bx, by);
      ctx.quadraticCurveTo(bx + span * 0.4, by - (takeOff > 0.05 ? 4 : 1.5), bx + span, by - flap);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (events.includes('wildlife-deer')) {
    const deerX = w * 0.78 - ((scrollDistPx * 0.35) % (w * 0.35));
    const dh = metersToPx(1.2, effectivePxPerMeter, 0.55);
    ctx.save();
    ctx.translate(deerX, groundY);
    ctx.fillStyle = '#181412';
    ctx.beginPath();
    ctx.ellipse(0, -dh * 0.65, dh * 0.55, dh * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#181412';
    ctx.lineWidth = Math.max(1.8, dh * 0.07);
    for (const lx of [-dh * 0.35, -dh * 0.2, dh * 0.24, dh * 0.38]) {
      ctx.beginPath();
      ctx.moveTo(lx, -dh * 0.5);
      ctx.lineTo(lx, 0);
      ctx.stroke();
    }
    const nod = Math.sin(time * 1.6) * 0.15;
    ctx.beginPath();
    ctx.moveTo(-dh * 0.38, -dh * 0.72);
    ctx.lineTo(-dh * 0.56, -dh * 1.08 + nod * dh);
    ctx.lineTo(-dh * 0.72, -dh * 1.02 + nod * dh);
    ctx.stroke();
    ctx.restore();
  }

  if (events.includes('distant-settlement-lights')) {
    const lightShift = (scrollDistPx * 0.06) % (w * 0.3);
    ctx.save();
    for (let l = 0; l < 5; l++) {
      const lx = w * (0.74 + l * 0.045) - lightShift * 0.15;
      const ly = groundY - h * (0.05 + (l % 2) * 0.03);
      const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 24 * (h / 540));
      glow.addColorStop(0, 'rgba(253, 224, 71, 0.92)');
      glow.addColorStop(0.35, 'rgba(245, 158, 11, 0.45)');
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, ly, 24 * (h / 540), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawMidgroundByZone(
  ctx: CanvasRenderingContext2D,
  w: number,
  groundY: number,
  midPxPerMeter: number,
  scrollDistPx: number,
  time: number,
  world: WorldBlueprint,
  district: DistrictNode,
  scene: StoryboardScene,
  visualStyle: VisualStyleId,
  scaleRef: WorldScaleReference,
  events: EnvironmentalEventType[]
) {
  const atm = world.atmosphere;
  const pxPerMeter = midPxPerMeter;
  const midPersp = 0.34;

  if (district.isInterior) {
    const ceilingY = groundY - metersToPx(4.2, pxPerMeter, 0.78);
    ctx.fillStyle = '#07090D';
    ctx.fillRect(0, 0, w, Math.max(0, ceilingY));

    const pillarStep = metersToPx(7.5, pxPerMeter, 0.72);
    const offset = ((scrollDistPx * 0.5) % pillarStep + pillarStep) % pillarStep;
    for (let x = -offset - pillarStep; x < w + pillarStep; x += pillarStep) {
      ctx.fillStyle = '#0D1016';
      ctx.fillRect(x, ceilingY, metersToPx(0.85, pxPerMeter, 0.72), groundY - ceilingY);

      const dw = metersToPx(1.05, pxPerMeter, 0.72);
      const dh = metersToPx(scaleRef.doorwayHeightMeters, pxPerMeter, 0.72);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + pillarStep * 0.38, groundY - dh, dw, dh);

      if (district.zoneType === 'subway-network' && Math.abs(Math.floor((x + scrollDistPx * 0.5) / pillarStep)) % 2 === 0) {
        const carW = metersToPx(11.5, pxPerMeter, 0.72);
        const carH = metersToPx(3.2, pxPerMeter, 0.72);
        ctx.fillStyle = '#181E28';
        ctx.strokeStyle = '#07080B';
        ctx.fillRect(x + pillarStep * 0.25, groundY - carH, carW, carH - 4);
        ctx.strokeRect(x + pillarStep * 0.25, groundY - carH, carW, carH - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        for (let win = 0; win < 5; win++) {
          ctx.fillRect(
            x + pillarStep * 0.25 + (win + 0.35) * (carW / 5.4),
            groundY - carH * 0.72,
            carW / 7.5,
            carH * 0.32
          );
        }
      }
    }
    return;
  }

  const sceneHash = hashString(`${world.id}:${district.id}`);
  const midScroll = scrollDistPx * 0.40;
  const blockCount = 9;
  const span = w * 1.6;
  const step = span / blockCount;
  const baseTile = Math.floor(midScroll / span);

  for (let tile = baseTile - 1; tile <= baseTile + 1; tile++) {
    for (let i = 0; i < blockCount; i++) {
      const worldX = tile * span + i * step;
      const sx = worldX - midScroll;
      if (sx + step < -160 || sx > w + 160) continue;

      const localRng = createSeededRng(sceneHash + i * 43 + Math.abs(tile) * 197);
      const bw = step * (0.68 + localRng() * 0.42);

      ctx.save();
      ctx.fillStyle = atm.buildingSilhouetteNear;
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 1.6;

      if (district.zoneType === 'overgrown-park' || district.zoneType === 'dense-forest') {
        const treeH = metersToPx(scaleRef.largeTreeHeightMeters * (0.75 + localRng() * 0.65), pxPerMeter, midPersp * 1.35);
        const trunkW = metersToPx(0.7, pxPerMeter, midPersp * 1.35);
        const sway = events.includes('wind-grass') ? Math.sin(time * 1.8 + i) * 3 : 0;
        ctx.fillRect(sx + bw * 0.42, groundY - treeH, trunkW, treeH);
        ctx.fillStyle = district.overgrowth > 0.5 ? '#152A1B' : atm.buildingSilhouetteNear;
        ctx.beginPath();
        ctx.ellipse(sx + bw * 0.45 + sway, groundY - treeH * 0.92, bw * 0.48, treeH * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      if (district.zoneType === 'residential-district') {
        const floors = 2 + Math.floor(localRng() * 2);
        const bh = metersToPx(floors * scaleRef.floorHeightMeters, pxPerMeter, midPersp * 1.35);
        const roofH = metersToPx(2.2, pxPerMeter, midPersp * 1.35);
        ctx.fillRect(sx, groundY - bh, bw, bh);
        ctx.strokeRect(sx, groundY - bh, bw, bh);
        ctx.beginPath();
        ctx.moveTo(sx - 6, groundY - bh);
        ctx.lineTo(sx + bw * 0.5, groundY - bh - roofH);
        ctx.lineTo(sx + bw + 6, groundY - bh);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (district.zoneType === 'shopping-mall' || district.zoneType === 'petrol-station') {
        const bh = metersToPx(6.2 + localRng() * 3.5, pxPerMeter, midPersp * 1.35);
        ctx.fillRect(sx, groundY - bh, bw * 1.15, bh);
        ctx.strokeRect(sx, groundY - bh, bw * 1.15, bh);
        ctx.fillStyle = atm.skyHorizon;
        ctx.globalAlpha = 0.24;
        ctx.fillRect(sx + 8, groundY - bh * 0.58, bw * 0.9, bh * 0.42);
        ctx.globalAlpha = 1;
      } else if (district.zoneType === 'industrial-facility') {
        const bh = metersToPx(12 + localRng() * 14, pxPerMeter, midPersp * 1.25);
        ctx.fillRect(sx, groundY - bh, bw * 0.78, bh);
        ctx.fillRect(sx + bw * 0.65, groundY - bh * 1.35, bw * 0.14, bh * 1.35);
        ctx.strokeRect(sx, groundY - bh, bw * 0.78, bh);
      } else {
        const floors = 4 + Math.floor(localRng() * 7);
        const bh = metersToPx(floors * scaleRef.floorHeightMeters, pxPerMeter, midPersp * 1.15);
        ctx.beginPath();
        ctx.moveTo(sx, groundY);
        ctx.lineTo(sx, groundY - bh);
        const crumble = district.destructionLevel * 0.25 * bh;
        ctx.lineTo(sx + bw * 0.45, groundY - bh + localRng() * crumble);
        ctx.lineTo(sx + bw, groundY - bh * (0.76 + localRng() * 0.22));
        ctx.lineTo(sx + bw, groundY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (visualStyle !== 'classic-minimalist') {
          const rows = Math.floor(bh / 18);
          for (let r = 1; r < rows; r++) {
            for (let c = 0; c < 3; c++) {
              const wx = sx + 8 + c * ((bw - 16) / 3);
              const wy = groundY - bh + 10 + r * 16;
              const isFire = events.includes('flickering-fire') && r === 2 && c === 1 && i % 4 === 1;
              const isSky = r === 1 && localRng() > 0.45;
              ctx.fillStyle = isFire
                ? Math.sin(time * 16 + i) > 0
                  ? '#FB923C'
                  : '#EA580C'
                : isSky
                ? atm.skyHorizon
                : '#090B0E';
              ctx.globalAlpha = isFire ? 0.88 : isSky ? 0.4 : 0.72;
              ctx.fillRect(wx, wy, Math.max(4, (bw - 24) / 3.5), 8);
            }
          }
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
    }
  }

  if (
    (district.zoneType === 'financial-core' ||
      district.zoneType === 'collapsed-highway' ||
      district.zoneType === 'massive-bridge') &&
    visualStyle !== 'classic-minimalist'
  ) {
    const deckHeightM = 7.5;
    const deckYLeft = groundY - metersToPx(deckHeightM * 0.65, pxPerMeter, 0.52);
    const deckYRight = groundY - metersToPx(deckHeightM * 1.0, pxPerMeter, 0.52);
    const deckThick = metersToPx(1.2, pxPerMeter, 0.52);

    const pierStep = metersToPx(14, pxPerMeter, 0.52);
    const pierOff = ((scrollDistPx * 0.5) % pierStep + pierStep) % pierStep;
    ctx.fillStyle = '#1A1615';
    ctx.strokeStyle = '#07080B';
    ctx.lineWidth = 1.5;
    for (let px = -pierOff; px < w + pierStep; px += pierStep) {
      const t = clamp(px / w, 0, 1);
      const py = lerp(deckYLeft, deckYRight, t);
      ctx.fillRect(px - 8, py + deckThick * 0.6, 16, groundY - py);
      ctx.strokeRect(px - 8, py + deckThick * 0.6, 16, groundY - py);
      ctx.fillRect(px - 18, py + deckThick * 0.4, 36, 7);
    }

    ctx.fillStyle = '#201B19';
    ctx.beginPath();
    ctx.moveTo(0, deckYLeft);
    ctx.lineTo(w, deckYRight);
    ctx.lineTo(w, deckYRight + deckThick);
    ctx.lineTo(0, deckYLeft + deckThick);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const carStep = metersToPx(22, pxPerMeter, 0.52);
    const carOff = ((scrollDistPx * 0.5) % carStep + carStep) % carStep;
    ctx.fillStyle = '#120F0E';
    for (let cx = -carOff + 80; cx < w + carStep; cx += carStep) {
      const t = clamp(cx / w, 0, 1);
      const cy = lerp(deckYLeft, deckYRight, t);
      const isBus = Math.abs(Math.floor((cx + scrollDistPx * 0.5) / carStep)) % 2 === 0;
      const vw = metersToPx(isBus ? scaleRef.busLengthMeters : scaleRef.passengerCarLengthMeters, pxPerMeter, 0.34);
      const vh = metersToPx(isBus ? scaleRef.busHeightMeters : scaleRef.passengerCarHeightMeters, pxPerMeter, 0.34);
      ctx.fillRect(cx, cy - vh, vw, vh);
    }
  }
}

/**
 * Draws procedural real-scale vehicles covering all 15 archetypes with unique colors,
 * damage signatures, open/missing doors, fire/flood states, and interactive state memory.
 */
function drawUniqueWorldVehicle(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  pxPerMeter: number,
  scaleRef: WorldScaleReference,
  obj: WorldObjectRecord,
  time: number,
  perspective = 1.0
) {
  const s = pxPerMeter * perspective;
  const variant = obj.variant as ProceduralVehicleVariant;
  const isOverturned = obj.damageCondition === 'overturned' || variant === 'overturned-city-bus';
  const isBurned = obj.damageCondition === 'burned-out' || variant === 'burned-taxi' || variant === 'burned-military-vehicle';
  const bodyFill = isBurned ? '#1C1917' : obj.primaryColor;
  const accentFill = obj.secondaryColor;

  ctx.save();
  ctx.translate(x, groundY);
  if (obj.submerged) {
    ctx.translate(0, 0.28 * s);
  }
  ctx.scale(obj.facingDir, 1);
  ctx.rotate(obj.tiltRad);

  ctx.strokeStyle = '#07080B';
  ctx.lineWidth = Math.max(1.6, 2 * perspective);

  if (variant === 'overturned-city-bus' || variant === 'school-bus') {
    const len = scaleRef.busLengthMeters * s;
    const ht = scaleRef.busHeightMeters * s;
    const wheelR = 0.52 * s;
    const isSchool = variant === 'school-bus';

    if (isOverturned) {
      // Rolled onto its flank with roof buckled and tires facing viewer
      ctx.fillStyle = bodyFill;
      ctx.beginPath();
      ctx.roundRect(-len * 0.48, -ht * 0.72, len * 0.96, ht * 0.72, 0.22 * s);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accentFill;
      ctx.fillRect(-len * 0.44, -ht * 0.42, len * 0.88, ht * 0.14);

      // Shattered roof hatches & side glass
      ctx.fillStyle = '#090B0E';
      for (let i = 0; i < 6; i++) {
        ctx.fillRect(-len * 0.41 + i * (len * 0.14), -ht * 0.65, len * 0.11, ht * 0.18);
      }
      // Exposed chassis wheels lifted off ground
      ctx.fillStyle = '#08090C';
      ctx.beginPath();
      ctx.arc(-len * 0.28, -ht * 0.12, wheelR * 0.88, 0, Math.PI * 2);
      ctx.arc(len * 0.28, -ht * 0.12, wheelR * 0.88, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = bodyFill;
      ctx.beginPath();
      ctx.roundRect(-len * 0.5, -ht, len, ht - wheelR * 0.4, 0.22 * s);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accentFill;
      ctx.fillRect(-len * 0.49, -ht * 0.46, len * 0.98, ht * (isSchool ? 0.08 : 0.14));

      ctx.fillStyle = '#0B0D10';
      const winCount = isSchool ? 8 : 6;
      for (let i = 0; i < winCount; i++) {
        ctx.fillRect(-len * 0.44 + i * (len * (0.86 / winCount)), -ht * 0.84, len * (0.64 / winCount), ht * 0.3);
      }
      if (isSchool) {
        // Stop-arm hinged ajar on school bus
        ctx.fillStyle = '#991B1B';
        ctx.fillRect(-len * 0.34, -ht * 0.56, 0.28 * s, 0.28 * s);
      }
      // Open rear door when interacted
      if (obj.interacted || obj.movedOrChanged) {
        ctx.fillStyle = '#050608';
        ctx.fillRect(len * 0.34, -ht * 0.86, 0.72 * s, ht * 0.68);
      }
      ctx.fillStyle = '#08090C';
      ctx.beginPath();
      ctx.arc(-len * 0.3, -wheelR, wheelR, 0, Math.PI * 2);
      ctx.arc(len * 0.3, -wheelR, wheelR, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (variant === 'blocking-truck') {
    const cabW = 2.3 * s;
    const cabH = 2.65 * s;
    const trW = 7.4 * s;
    const trH = 3.55 * s;
    const wheelR = 0.52 * s;
    // Trailer
    ctx.fillStyle = bodyFill;
    ctx.fillRect(-trW * 0.65, -trH, trW, trH - wheelR * 0.45);
    ctx.strokeRect(-trW * 0.65, -trH, trW, trH - wheelR * 0.45);
    ctx.fillStyle = accentFill;
    ctx.fillRect(-trW * 0.62, -trH * 0.52, trW * 0.94, 0.24 * s);
    // Cab
    ctx.fillStyle = '#1E242D';
    ctx.fillRect(trW * 0.38, -cabH, cabW, cabH - wheelR * 0.45);
    ctx.strokeRect(trW * 0.38, -cabH, cabW, cabH - wheelR * 0.45);
    ctx.fillStyle = '#090B0E';
    ctx.fillRect(trW * 0.38 + cabW * 0.42, -cabH * 0.86, cabW * 0.48, cabH * 0.34);
    ctx.fillStyle = '#08090C';
    for (const wx of [-trW * 0.48, -trW * 0.32, trW * 0.24, trW * 0.38 + cabW * 0.68]) {
      ctx.beginPath();
      ctx.arc(wx, -wheelR, wheelR, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (variant === 'construction-excavator') {
    const trackW = 3.8 * s;
    const trackH = 0.72 * s;
    ctx.fillStyle = '#18181B';
    ctx.beginPath();
    ctx.roundRect(-trackW * 0.5, -trackH, trackW, trackH, 0.3 * s);
    ctx.fill();
    ctx.stroke();
    // Cab body
    ctx.fillStyle = bodyFill;
    ctx.fillRect(-1.3 * s, -2.5 * s, 2.5 * s, 1.8 * s);
    ctx.strokeRect(-1.3 * s, -2.5 * s, 2.5 * s, 1.8 * s);
    ctx.fillStyle = '#0B0F17';
    ctx.fillRect(-0.2 * s, -2.35 * s, 1.15 * s, 0.9 * s);
    // Articulated boom + bucket
    ctx.strokeStyle = bodyFill;
    ctx.lineWidth = Math.max(4, 0.32 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.8 * s, -1.6 * s);
    ctx.lineTo(2.4 * s, -3.4 * s);
    ctx.lineTo(3.9 * s, -1.3 * s);
    ctx.stroke();
    ctx.fillStyle = accentFill;
    ctx.beginPath();
    ctx.moveTo(3.65 * s, -1.3 * s);
    ctx.lineTo(4.35 * s, -0.75 * s);
    ctx.lineTo(3.55 * s, -0.45 * s);
    ctx.closePath();
    ctx.fill();
  } else if (variant === 'wrecked-motorcycle' || variant === 'roadside-bicycle') {
    const isMoto = variant === 'wrecked-motorcycle';
    const wheelR = (isMoto ? 0.31 : 0.33) * s;
    ctx.strokeStyle = '#090B0E';
    ctx.lineWidth = Math.max(2.5, (isMoto ? 0.08 : 0.045) * s);
    ctx.beginPath();
    ctx.arc(-0.58 * s, -wheelR, wheelR, 0, Math.PI * 2);
    ctx.arc(0.58 * s, -wheelR, wheelR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = bodyFill;
    ctx.lineWidth = Math.max(2.2, (isMoto ? 0.14 : 0.05) * s);
    ctx.beginPath();
    ctx.moveTo(-0.58 * s, -wheelR);
    ctx.lineTo(-0.08 * s, -0.78 * s);
    ctx.lineTo(0.45 * s, -0.82 * s);
    ctx.lineTo(0.58 * s, -wheelR);
    ctx.stroke();
    if (isMoto) {
      ctx.fillStyle = bodyFill;
      ctx.fillRect(-0.32 * s, -0.92 * s, 0.65 * s, 0.24 * s);
    }
  } else if (variant === 'crushed-delivery-van' || variant === 'damaged-ambulance' || variant === 'burned-military-vehicle') {
    const len = (variant === 'burned-military-vehicle' ? 5.2 : 5.3) * s;
    const ht = (variant === 'damaged-ambulance' ? 2.45 : variant === 'burned-military-vehicle' ? 2.2 : 2.35) * s;
    const wheelR = 0.42 * s;
    const roofCrush = variant === 'crushed-delivery-van' ? 0.34 * s : 0;

    ctx.fillStyle = bodyFill;
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, -wheelR * 0.45);
    ctx.lineTo(-len * 0.5, -ht + roofCrush * 0.2);
    ctx.lineTo(-len * 0.1, -ht + roofCrush);
    ctx.lineTo(len * 0.24, -ht);
    ctx.lineTo(len * 0.28, -ht * 0.56);
    ctx.lineTo(len * 0.5, -ht * 0.5);
    ctx.lineTo(len * 0.5, -wheelR * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (variant === 'damaged-ambulance') {
      ctx.fillStyle = accentFill;
      ctx.fillRect(-len * 0.49, -ht * 0.42, len * 0.72, 0.14 * s);
      ctx.fillRect(-len * 0.25, -ht * 0.78, 0.46 * s, 0.14 * s);
      ctx.fillRect(-len * 0.25 + 0.16 * s, -ht * 0.92, 0.14 * s, 0.44 * s);
    } else if (variant === 'burned-military-vehicle') {
      ctx.fillStyle = '#0B0D10';
      ctx.fillRect(-len * 0.42, -ht * 0.84, len * 0.24, ht * 0.26);
      ctx.fillRect(len * 0.04, -ht * 0.84, len * 0.2, ht * 0.26);
    }
    if (obj.interacted || obj.movedOrChanged) {
      ctx.fillStyle = '#07090C';
      ctx.fillRect(-len * 0.52, -ht * 0.86, 0.32 * s, ht * 0.65);
    }

    ctx.fillStyle = '#08090C';
    ctx.beginPath();
    ctx.arc(-len * 0.32, -wheelR, wheelR, 0, Math.PI * 2);
    ctx.arc(len * 0.33, -wheelR, wheelR, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Sedans / Taxis / Police Cruisers / Missing-door / Flooded / Trapped-under-rubble / Shopfront crash
    const len = scaleRef.passengerCarLengthMeters * s;
    const isCrushed = variant === 'trapped-under-rubble';
    const ht = (isCrushed ? scaleRef.passengerCarHeightMeters * 0.74 : scaleRef.passengerCarHeightMeters) * s;
    const wheelR = 0.34 * s;

    ctx.fillStyle = bodyFill;
    ctx.beginPath();
    ctx.roundRect(-len * 0.5, -ht * 0.56, len, ht * 0.44, 0.11 * s);
    ctx.fill();
    ctx.stroke();

    // Roof cabin
    ctx.beginPath();
    ctx.moveTo(-len * 0.3, -ht * 0.56);
    ctx.lineTo(-len * 0.16, -ht);
    ctx.lineTo(len * 0.18, -ht);
    ctx.lineTo(len * 0.33, -ht * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (variant === 'police-cruiser') {
      ctx.fillStyle = accentFill;
      ctx.fillRect(-len * 0.16, -ht * 0.54, len * 0.34, ht * 0.4);
      // Roof lightbar (cracked/dead)
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(-0.18 * s, -ht - 0.11 * s, 0.18 * s, 0.1 * s);
      ctx.fillStyle = '#2563EB';
      ctx.fillRect(0.0, -ht - 0.11 * s, 0.18 * s, 0.1 * s);
    } else if (variant === 'burned-taxi') {
      ctx.fillStyle = '#0F172A';
      for (let chk = 0; chk < 5; chk++) {
        ctx.fillRect(-len * 0.25 + chk * 0.24 * s, -ht * 0.46, 0.12 * s, 0.12 * s);
      }
      ctx.fillStyle = '#451A03';
      ctx.fillRect(-0.14 * s, -ht - 0.1 * s, 0.28 * s, 0.1 * s);
    }

    // Hollow open cabin when missing doors or interacted
    if (variant === 'missing-door-sedan' || obj.interacted) {
      ctx.fillStyle = '#090B0E';
      ctx.fillRect(-len * 0.08, -ht * 0.88, len * 0.28, ht * 0.72);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(len * 0.14, -ht * 0.45);
      ctx.lineTo(len * 0.06, -ht * 0.62);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#090B0E';
      ctx.beginPath();
      ctx.moveTo(-len * 0.14, -ht * 0.92);
      ctx.lineTo(len * 0.15, -ht * 0.92);
      ctx.lineTo(len * 0.27, -ht * 0.58);
      ctx.lineTo(-len * 0.24, -ht * 0.58);
      ctx.closePath();
      ctx.fill();
    }

    // Crushed concrete slab + rebar pinned atop trapped-under-rubble
    if (isCrushed) {
      ctx.fillStyle = '#3F3A36';
      ctx.strokeStyle = '#07080B';
      ctx.beginPath();
      ctx.moveTo(-len * 0.44, -ht * 0.85);
      ctx.lineTo(-len * 0.05, -ht * 1.48);
      ctx.lineTo(len * 0.48, -ht * 1.15);
      ctx.lineTo(len * 0.36, -ht * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Shopfront glass framing around shopfront-crash-car
    if (variant === 'shopfront-crash-car') {
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(len * 0.2, -ht * 2.2, 2.2 * s, ht * 2.2);
    }

    // Wheels
    ctx.fillStyle = '#08090C';
    ctx.beginPath();
    ctx.arc(-len * 0.31, -wheelR, wheelR, 0, Math.PI * 2);
    ctx.arc(len * 0.31, -wheelR, wheelR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#645A52';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(-len * 0.31, -wheelR, wheelR * 0.46, 0, Math.PI * 2);
    ctx.arc(len * 0.31, -wheelR, wheelR * 0.46, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Flickering fire / smoke glow on burning wrecks
  if (obj.burning) {
    const fH = (0.75 + Math.sin(time * 11 + obj.sceneNumber) * 0.22) * s;
    const glow = ctx.createRadialGradient(0.4 * s, -1.2 * s, 2, 0.4 * s, -1.2 * s, 1.5 * s);
    glow.addColorStop(0, 'rgba(251, 146, 60, 0.78)');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0.4 * s, -1.2 * s, 1.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.moveTo(0.2 * s, -1.0 * s);
    ctx.lineTo(0.42 * s, -1.0 * s - fH);
    ctx.lineTo(0.68 * s, -1.0 * s);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawNearLocationSetPiece(
  ctx: CanvasRenderingContext2D,
  w: number,
  groundY: number,
  pxPerMeter: number,
  scaleRef: WorldScaleReference,
  world: WorldBlueprint,
  district: DistrictNode,
  scene: StoryboardScene,
  sceneEnv: SceneEnvironmentSpec | undefined,
  scrollDistPx: number,
  time: number,
  events: EnvironmentalEventType[]
) {
  if (district.isInterior) return;

  const districtHash = hashString(`${world.id}:${district.id}:near`);
  const nearScroll = scrollDistPx * 0.84;
  const step = metersToPx(13.5, pxPerMeter);
  const baseTile = Math.floor(nearScroll / step);
  const maxTiles = Math.ceil(w / Math.max(40, step)) + 1;
  const swaySign = events.includes('swaying-signs') ? Math.sin(time * 2.3) * 0.08 : 0;
  const signTileIdx = Math.round((nearScroll + w * 0.45) / step);

  for (let tile = baseTile - 1; tile <= baseTile + maxTiles; tile++) {
    const anchorX = tile * step - nearScroll;
    if (anchorX + step * 1.1 < -80 || anchorX > w + 80) continue;

    const layoutVar = Math.abs(tile * 7 + (districtHash % 19)) % 5;
    // Skip occasional slots on open highways/settlements so horizon stays visible
    if (
      (district.zoneType === 'collapsed-highway' ||
        district.zoneType === 'massive-bridge' ||
        district.zoneType === 'remote-settlement') &&
      Math.abs(tile) % 2 === 1
    ) {
      continue;
    }

    ctx.save();
    ctx.translate(anchorX, groundY);

    if (district.zoneType === 'petrol-station') {
      const canopyH = metersToPx(4.6, pxPerMeter);
      const canopyW = metersToPx(7.5, pxPerMeter);
      ctx.fillStyle = '#1E1B18';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.fillRect(0, -canopyH, metersToPx(0.45, pxPerMeter), canopyH);
      ctx.fillRect(canopyW * 0.85, -canopyH, metersToPx(0.45, pxPerMeter), canopyH);
      ctx.fillStyle = '#332924';
      ctx.fillRect(-metersToPx(0.6, pxPerMeter), -canopyH, canopyW, metersToPx(0.75, pxPerMeter));
      ctx.strokeRect(-metersToPx(0.6, pxPerMeter), -canopyH, canopyW, metersToPx(0.75, pxPerMeter));

      const pumpH = metersToPx(1.9, pxPerMeter);
      const pumpW = metersToPx(0.85, pxPerMeter);
      for (const px of [canopyW * 0.25, canopyW * 0.56]) {
        ctx.fillStyle = '#7F1D1D';
        ctx.fillRect(px, -pumpH, pumpW, pumpH);
        ctx.strokeRect(px, -pumpH, pumpW, pumpH);
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(px + pumpW * 0.16, -pumpH * 0.82, pumpW * 0.68, pumpH * 0.28);
      }
    } else if (district.zoneType === 'shopping-mall' || sceneEnv?.buildingProfile === 'strip-plaza') {
      const storeW = metersToPx(8.2 + (layoutVar % 3) * 1.1, pxPerMeter);
      const storeH = metersToPx(5.0 + (layoutVar % 2) * 0.8, pxPerMeter);
      const doorW = metersToPx(1.2, pxPerMeter);
      const doorH = metersToPx(scaleRef.doorwayHeightMeters, pxPerMeter);

      ctx.fillStyle = layoutVar % 2 === 0 ? '#1F2024' : '#262124';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.fillRect(0, -storeH, storeW, storeH);
      ctx.strokeRect(0, -storeH, storeW, storeH);

      ctx.fillStyle = layoutVar % 2 === 0 ? '#7C2D12' : '#1E3A5F';
      ctx.fillRect(-0.2 * pxPerMeter, -metersToPx(3.0, pxPerMeter), storeW + 0.4 * pxPerMeter, metersToPx(0.45, pxPerMeter));
      ctx.fillStyle = '#0F1216';
      ctx.fillRect(doorW * 1.4, -metersToPx(2.6, pxPerMeter), storeW - doorW * 1.8, metersToPx(2.6, pxPerMeter));
      ctx.fillStyle = '#090B0E';
      ctx.fillRect(metersToPx(0.4, pxPerMeter), -doorH, doorW, doorH);
      ctx.strokeStyle = '#64748B';
      ctx.strokeRect(metersToPx(0.4, pxPerMeter), -doorH, doorW, doorH);

      const cartX = storeW + metersToPx(0.6, pxPerMeter);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(cartX, -metersToPx(0.95, pxPerMeter), metersToPx(0.9, pxPerMeter), metersToPx(0.55, pxPerMeter));
      ctx.beginPath();
      ctx.moveTo(cartX + metersToPx(0.1, pxPerMeter), -metersToPx(0.4, pxPerMeter));
      ctx.lineTo(cartX + metersToPx(0.1, pxPerMeter), 0);
      ctx.moveTo(cartX + metersToPx(0.8, pxPerMeter), -metersToPx(0.4, pxPerMeter));
      ctx.lineTo(cartX + metersToPx(0.8, pxPerMeter), 0);
      ctx.stroke();

      if (sceneEnv?.uniqueSignage && tile === signTileIdx && Math.abs(tile) % 2 === 0) {
        ctx.save();
        ctx.translate(storeW * 0.42, -storeH + metersToPx(0.65, pxPerMeter));
        ctx.rotate(swaySign);
        ctx.font = `700 ${Math.round(metersToPx(0.52, pxPerMeter))}px "Bricolage Grotesque", sans-serif`;
        ctx.fillStyle = '#D97706';
        ctx.fillText(sceneEnv.uniqueSignage, 0, 0);
        ctx.restore();
      }
    } else if (district.zoneType === 'abandoned-hospital' || sceneEnv?.buildingProfile === 'hospital-wing') {
      const hospW = metersToPx(7.5, pxPerMeter);
      const hospH = metersToPx(6.4, pxPerMeter);
      const doorH = metersToPx(scaleRef.doorwayHeightMeters, pxPerMeter);
      ctx.fillStyle = '#252930';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.fillRect(0, -hospH, hospW, hospH);
      ctx.strokeRect(0, -hospH, hospW, hospH);

      ctx.fillStyle = '#334155';
      ctx.fillRect(-0.5 * pxPerMeter, -metersToPx(3.1, pxPerMeter), metersToPx(3.6, pxPerMeter), metersToPx(0.45, pxPerMeter));
      ctx.fillStyle = '#0B0E13';
      ctx.fillRect(metersToPx(0.8, pxPerMeter), -doorH, metersToPx(1.8, pxPerMeter), doorH);

      ctx.fillStyle = '#991B1B';
      ctx.fillRect(metersToPx(1.5, pxPerMeter), -hospH * 0.65, metersToPx(0.9, pxPerMeter), metersToPx(0.28, pxPerMeter));
      ctx.fillRect(metersToPx(1.81, pxPerMeter), -hospH * 0.7, metersToPx(0.28, pxPerMeter), metersToPx(0.9, pxPerMeter));

      const strX = hospW + metersToPx(0.8, pxPerMeter);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 2;
      ctx.strokeRect(strX, -metersToPx(0.85, pxPerMeter), metersToPx(2.0, pxPerMeter), metersToPx(0.22, pxPerMeter));
      ctx.beginPath();
      ctx.moveTo(strX + 4, -metersToPx(0.63, pxPerMeter));
      ctx.lineTo(strX + 4, 0);
      ctx.moveTo(strX + metersToPx(1.9, pxPerMeter), -metersToPx(0.63, pxPerMeter));
      ctx.lineTo(strX + metersToPx(1.9, pxPerMeter), 0);
      ctx.stroke();
    } else if (district.zoneType === 'residential-district' || sceneEnv?.buildingProfile === 'suburban-gable') {
      const houseW = metersToPx(5.8 + (layoutVar % 3) * 0.7, pxPerMeter);
      const houseH = metersToPx(scaleRef.floorHeightMeters * (layoutVar % 2 === 0 ? 2 : 1.5), pxPerMeter);
      const doorH = metersToPx(scaleRef.doorwayHeightMeters, pxPerMeter);
      ctx.fillStyle = layoutVar % 2 === 0 ? '#24201E' : '#2A2521';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.fillRect(0, -houseH, houseW, houseH);
      ctx.strokeRect(0, -houseH, houseW, houseH);
      ctx.fillStyle = '#090B0E';
      ctx.fillRect(metersToPx(1.0, pxPerMeter), -doorH, metersToPx(1.0, pxPerMeter), doorH);

      ctx.strokeStyle = '#44403C';
      ctx.lineWidth = 2;
      for (let f = 0; f < 5; f++) {
        const fx = houseW + metersToPx(0.4 + f * 0.45, pxPerMeter);
        const fh = metersToPx(f === 2 ? 0.65 : 1.05, pxPerMeter);
        ctx.beginPath();
        ctx.moveTo(fx, 0);
        ctx.lineTo(fx + (f === 3 ? 4 : 0), -fh);
        ctx.stroke();
      }
    } else if (district.zoneType === 'overgrown-park' || district.zoneType === 'dense-forest') {
      const treeH = metersToPx(9.5 + (layoutVar % 3) * 1.4, pxPerMeter);
      ctx.fillStyle = '#1C1713';
      ctx.fillRect(0, -treeH, metersToPx(0.65, pxPerMeter), treeH);
      ctx.fillStyle = layoutVar % 2 === 0 ? '#14331F' : '#1A2E1A';
      ctx.beginPath();
      ctx.arc(metersToPx(0.32, pxPerMeter), -treeH * 0.9, metersToPx(3.0, pxPerMeter), 0, Math.PI * 2);
      ctx.fill();

      if (layoutVar % 2 === 0) {
        const benchX = metersToPx(1.8, pxPerMeter);
        ctx.fillStyle = '#3F2E22';
        ctx.fillRect(benchX, -metersToPx(0.46, pxPerMeter), metersToPx(1.8, pxPerMeter), metersToPx(0.12, pxPerMeter));
        ctx.fillRect(benchX, -metersToPx(0.9, pxPerMeter), metersToPx(1.8, pxPerMeter), metersToPx(0.26, pxPerMeter));
      }
    } else if (district.zoneType === 'remote-settlement') {
      const tw = metersToPx(2.4, pxPerMeter);
      const th = metersToPx(9.5, pxPerMeter);
      ctx.strokeStyle = '#1F1B18';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tw * 0.2, -th);
      ctx.moveTo(tw, 0);
      ctx.lineTo(tw * 0.8, -th);
      ctx.stroke();
      ctx.fillStyle = '#29221D';
      ctx.fillRect(-tw * 0.1, -th - metersToPx(1.8, pxPerMeter), tw * 1.2, metersToPx(1.8, pxPerMeter));
    } else {
      const fw = metersToPx(4.8 + (layoutVar % 3) * 0.9, pxPerMeter);
      const fh = metersToPx(5.6 + (layoutVar % 3) * 1.1, pxPerMeter);
      ctx.fillStyle = layoutVar % 2 === 0 ? '#231F1D' : '#1E2229';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -fh);
      ctx.lineTo(fw * (0.55 + (layoutVar % 3) * 0.1), -fh * (0.9 + (layoutVar % 2) * 0.1));
      ctx.lineTo(fw * 0.92, -fh * 0.68);
      ctx.lineTo(fw, -fh * 0.38);
      ctx.lineTo(fw, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = world.atmosphere.skyMid;
      ctx.fillRect(fw * 0.14, -fh * 0.84, fw * 0.3, fh * 0.22);
      ctx.fillRect(fw * 0.52, -fh * 0.78, fw * 0.22, fh * 0.18);

      if (sceneEnv?.uniqueSignage && tile === signTileIdx && Math.abs(tile) % 2 === 0) {
        ctx.save();
        ctx.font = `700 ${Math.round(metersToPx(0.42, pxPerMeter))}px "Bricolage Grotesque", sans-serif`;
        ctx.fillStyle = '#B45309';
        ctx.globalAlpha = 0.84;
        ctx.fillText(sceneEnv.uniqueSignage, fw * 0.12, -fh * 0.34);
        ctx.restore();
      }
    }

    ctx.restore();
  }
}

function drawGroundAndRoadSurface(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  effectivePxPerMeter: number,
  scrollDistPx: number,
  time: number,
  world: WorldBlueprint,
  district: DistrictNode,
  scene: StoryboardScene,
  sceneEnv: SceneEnvironmentSpec | undefined,
  scaleRef: WorldScaleReference,
  events: EnvironmentalEventType[]
) {
  const atm = world.atmosphere;
  const pxPerMeter = effectivePxPerMeter;

  // 1. Reflective Water Channel / Flooded Street
  if (district.waterLevel > 0.08 && !district.isInterior) {
    const waterH = (h - groundY) * 0.56;
    const wGrad = ctx.createLinearGradient(0, groundY - 8, 0, groundY + waterH);
    wGrad.addColorStop(0, `${atm.skyHorizon}99`);
    wGrad.addColorStop(0.4, `${atm.skyMid}77`);
    wGrad.addColorStop(1, '#091116');
    ctx.fillStyle = wGrad;
    ctx.fillRect(0, groundY - 8, w, waterH);

    ctx.fillStyle = atm.sunOrMoonColor;
    ctx.globalAlpha = 0.25;
    for (let r = 0; r < 10; r++) {
      const rx = (((r * 135 - scrollDistPx * 0.72) % (w + 180)) + w + 180) % (w + 180) - 90;
      const ry = groundY - 3 + (r % 4) * 8;
      ctx.fillRect(rx, ry, 55 + Math.sin(time * 2 + r) * 14, 2);
    }
    ctx.globalAlpha = 1;

    if (events.includes('rain-puddles')) {
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
      ctx.lineWidth = 1.2;
      for (let rp = 0; rp < 5; rp++) {
        const phase = (time * 1.6 + rp * 0.23) % 1;
        const rpx = w * (0.18 + rp * 0.16);
        const rpy = groundY + 12 + (rp % 2) * 14;
        ctx.beginPath();
        ctx.ellipse(rpx, rpy, 4 + phase * 18, 1.5 + phase * 5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // 2. Near-Plane Location Set Piece (drawn behind road surface & characters at 0.84x parallax)
  drawNearLocationSetPiece(
    ctx,
    w,
    groundY,
    pxPerMeter * 0.72,
    scaleRef,
    world,
    district,
    scene,
    sceneEnv,
    scrollDistPx,
    time,
    events
  );

  // 3. Roadway & Ground Contact Surface
  ctx.fillStyle = atm.groundBaseColor;
  ctx.fillRect(0, groundY, w, h - groundY + 8);
  ctx.fillStyle = '#332C28';
  ctx.fillRect(0, groundY - 2, w, 5);

  const slabStep = metersToPx(3.2, pxPerMeter);
  const slabOff = ((scrollDistPx % slabStep) + slabStep) % slabStep;
  ctx.strokeStyle = '#0C0A09';
  ctx.lineWidth = 1.6;
  const windBend = events.includes('wind-grass') ? Math.sin(time * 2.8) * 6 : 0;
  for (let x = -slabOff; x < w + slabStep; x += slabStep) {
    ctx.beginPath();
    ctx.moveTo(x, groundY);
    ctx.lineTo(x - 12, groundY + 24);
    ctx.lineTo(x + 6, groundY + 48);
    ctx.stroke();

    if (world.archetype !== 'frozen-arctic-city') {
      ctx.strokeStyle = district.overgrowth > 0.25 ? '#166534' : '#3F4A36';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + 18, groundY);
      ctx.lineTo(x + 13 + windBend, groundY - metersToPx(0.28, pxPerMeter));
      ctx.moveTo(x + 20, groundY);
      ctx.lineTo(x + 24 + windBend, groundY - metersToPx(0.34, pxPerMeter));
      ctx.stroke();
      ctx.strokeStyle = '#0C0A09';
      ctx.lineWidth = 1.6;
    }
  }

  if (district.roadStyle === 'subway-tracks') {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, groundY + 4, w, 4);
    const tieStep = metersToPx(1.05, pxPerMeter);
    const off = ((scrollDistPx % tieStep) + tieStep) % tieStep;
    for (let x = -off; x < w; x += tieStep) {
      ctx.fillRect(x, groundY + 8, metersToPx(0.38, pxPerMeter), 6);
    }
  } else if (district.roadStyle === 'snow-road') {
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(0, groundY, w, 10);
  }

  // 4. Real-Scale 8.2m Streetlights
  if (!district.isInterior && district.zoneType !== 'overgrown-park' && district.zoneType !== 'dense-forest') {
    const poleStep = metersToPx(16, pxPerMeter);
    const poleOff = ((scrollDistPx % poleStep) + poleStep) % poleStep;
    const poleH = metersToPx(scaleRef.streetlightHeightMeters, pxPerMeter);
    for (let x = -poleOff + poleStep * 0.55; x < w + poleStep; x += poleStep) {
      ctx.save();
      ctx.translate(x, groundY);
      ctx.rotate(-0.08);
      ctx.strokeStyle = '#0A0C0F';
      ctx.lineWidth = Math.max(3, metersToPx(0.14, pxPerMeter));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -poleH * 0.88);
      ctx.quadraticCurveTo(0, -poleH, -metersToPx(1.4, pxPerMeter), -poleH * 1.02);
      ctx.stroke();

      ctx.fillStyle = '#181B20';
      ctx.fillRect(-metersToPx(2.0, pxPerMeter), -poleH * 1.04, metersToPx(0.95, pxPerMeter), metersToPx(0.24, pxPerMeter));

      const sway = events.includes('swaying-cables') ? Math.sin(time * 2.2 + x * 0.02) * 8 : 2;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-metersToPx(1.5, pxPerMeter), -poleH * 1.0);
      ctx.quadraticCurveTo(-metersToPx(1.6, pxPerMeter) + sway, -poleH * 0.82, -metersToPx(1.35, pxPerMeter) + sway, -poleH * 0.72);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawWorldVehiclesAndObstacles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  effectivePxPerMeter: number,
  time: number,
  district: DistrictNode,
  scene: StoryboardScene,
  sceneWorldObjects: WorldObjectRecord[],
  scaleRef: WorldScaleReference,
  obsX: number,
  charX: number,
  protagonistWorldMeters: number,
  sceneStartWorldMeters: number,
  sceneTotalWalkMeters: number,
  panOffsetPx: number,
  skyHorizonColor: string
) {
  const pxPerMeter = effectivePxPerMeter;
  const atm = { skyHorizon: skyHorizonColor };

  // 4b. Unique Persistent World-State Vehicles anchored to FIXED world coordinates (never glued to charX)
  const primaryObstacle = scene.obstacles[0] || 'none';
  const vehicleObjs = sceneWorldObjects.filter((o) => o.category === 'vehicle');
  const skipSetPieceVehicles =
    scene.setPiece === 'abandoned-bus-cars' ||
    scene.setPiece === 'delivery-truck-overturned-car' ||
    scene.setPiece === 'maintenance-vehicle';

  if (!skipSetPieceVehicles && primaryObstacle !== 'abandoned-vehicle' && vehicleObjs.length > 0) {
    vehicleObjs.forEach((vObj, vIdx) => {
      const vWorldM = resolveVehicleWorldMeters(
        scene,
        sceneStartWorldMeters,
        sceneTotalWalkMeters,
        vObj,
        vIdx
      );
      const vx = worldMetersToScreenX(
        vWorldM,
        protagonistWorldMeters,
        charX,
        pxPerMeter,
        panOffsetPx
      );
      if (vx > -metersToPx(14, pxPerMeter) && vx < w + metersToPx(14, pxPerMeter)) {
        drawUniqueWorldVehicle(ctx, vx, groundY + 4, pxPerMeter, scaleRef, vObj, time, 1.0);
      }
    });
  }

  // 5. Real-Scale Foreground/Roadway Obstacles & Broken Infrastructure
  if (primaryObstacle === 'none') {
    return;
  }

  ctx.save();
  ctx.translate(obsX, groundY);

  switch (primaryObstacle) {
    case 'abandoned-vehicle': {
      const leadVeh = vehicleObjs[0];
      if (leadVeh) {
        drawUniqueWorldVehicle(ctx, 0, 0, pxPerMeter, scaleRef, leadVeh, time, 1.0);
      } else {
        const fallbackObj: WorldObjectRecord = {
          id: `fb-${scene.id}`,
          category: 'vehicle',
          variant: district.zoneType === 'abandoned-hospital' ? 'damaged-ambulance' : 'missing-door-sedan',
          label: 'Abandoned Vehicle',
          primaryColor: '#334155',
          secondaryColor: '#94A3B8',
          damageCondition: 'missing-doors',
          damageNotes: '',
          districtId: district.id,
          sceneNumber: scene.sceneNumber,
          worldMetersX: 0,
          tiltRad: 0,
          submerged: false,
          burning: false,
          facingDir: 1,
          hasAppeared: true,
          interacted: false,
          movedOrChanged: false,
          persistInWorld: true,
        };
        drawUniqueWorldVehicle(ctx, 0, 0, pxPerMeter, scaleRef, fallbackObj, time, 1.0);
      }
      break;
    }
    case 'broken-bridge':
    case 'cliff': {
      const gapHalf = metersToPx(1.55, pxPerMeter);
      const pitH = h - groundY + 12;
      ctx.fillStyle = '#0B131A';
      ctx.fillRect(-gapHalf, -2, gapHalf * 2.4, pitH);

      ctx.fillStyle = atm.skyHorizon;
      ctx.globalAlpha = 0.28;
      for (let wr = 0; wr < 4; wr++) {
        const wy = pitH * (0.45 + wr * 0.12);
        ctx.fillRect(-gapHalf * 0.8 + ((time * 28 + wr * 22) % 45), wy, metersToPx(0.9, pxPerMeter), 2);
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = '#2A2523';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-gapHalf - metersToPx(1.2, pxPerMeter), -2);
      ctx.lineTo(-gapHalf + metersToPx(0.15, pxPerMeter), -2);
      ctx.lineTo(-gapHalf - metersToPx(0.25, pxPerMeter), metersToPx(0.75, pxPerMeter));
      ctx.lineTo(-gapHalf - metersToPx(1.2, pxPerMeter), metersToPx(0.75, pxPerMeter));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 2;
      for (let rb = 0; rb < 4; rb++) {
        const ry = metersToPx(0.08 + rb * 0.14, pxPerMeter);
        ctx.beginPath();
        ctx.moveTo(-gapHalf, ry);
        ctx.lineTo(-gapHalf + metersToPx(0.45 + (rb % 2) * 0.25, pxPerMeter), ry + (rb - 1.5) * 3);
        ctx.stroke();
      }

      const cableSway = Math.sin(time * 1.9) * metersToPx(0.18, pxPerMeter);
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-gapHalf - metersToPx(0.2, pxPerMeter), -metersToPx(4.0, pxPerMeter));
      ctx.quadraticCurveTo(-gapHalf + cableSway, -metersToPx(1.2, pxPerMeter), -gapHalf + metersToPx(0.25, pxPerMeter) + cableSway, metersToPx(0.9, pxPerMeter));
      ctx.stroke();

      ctx.fillStyle = '#201B19';
      ctx.fillRect(gapHalf * 0.9, -2, metersToPx(2.8, pxPerMeter), metersToPx(0.85, pxPerMeter));
      drawUniqueWorldVehicle(
        ctx,
        gapHalf * 1.65,
        0,
        pxPerMeter,
        scaleRef,
        {
          id: `bridge-wreck-${scene.id}`,
          category: 'vehicle',
          variant: 'burned-taxi',
          label: 'Bridge Wreck',
          primaryColor: '#A16207',
          secondaryColor: '#0F172A',
          damageCondition: 'burned-out',
          damageNotes: '',
          districtId: district.id,
          sceneNumber: scene.sceneNumber,
          worldMetersX: 2.5,
          tiltRad: -0.14,
          submerged: false,
          burning: false,
          facingDir: 1,
          hasAppeared: true,
          interacted: false,
          movedOrChanged: false,
          persistInWorld: true,
        },
        time,
        0.85
      );
      break;
    }
    case 'sinkhole': {
      const gapHalf = metersToPx(1.5, pxPerMeter);
      const pitH = h - groundY + 10;
      ctx.fillStyle = '#07080B';
      ctx.beginPath();
      ctx.moveTo(-gapHalf, -2);
      ctx.lineTo(gapHalf, -2);
      ctx.lineTo(gapHalf * 0.8, pitH);
      ctx.lineTo(-gapHalf * 0.8, pitH);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#3F3A36';
      ctx.fillRect(-gapHalf - metersToPx(0.1, pxPerMeter), metersToPx(0.25, pxPerMeter), metersToPx(0.8, pxPerMeter), metersToPx(0.32, pxPerMeter));
      break;
    }
    case 'traffic-light-barricade': {
      const poleH = metersToPx(4.6, pxPerMeter);
      ctx.save();
      ctx.rotate(0.22);
      ctx.strokeStyle = '#181B20';
      ctx.lineWidth = Math.max(3, metersToPx(0.12, pxPerMeter));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -poleH);
      ctx.lineTo(-metersToPx(1.4, pxPerMeter), -poleH);
      ctx.stroke();
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-metersToPx(1.4, pxPerMeter), -poleH - metersToPx(0.15, pxPerMeter), metersToPx(0.36, pxPerMeter), metersToPx(0.85, pxPerMeter));
      ctx.fillStyle = Math.sin(time * 3.5) > 0 ? '#D97706' : '#451A03';
      ctx.beginPath();
      ctx.arc(-metersToPx(1.22, pxPerMeter), -poleH + metersToPx(0.28, pxPerMeter), metersToPx(0.09, pxPerMeter), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const bw = metersToPx(1.6, pxPerMeter);
      const bh = metersToPx(0.92, pxPerMeter);
      ctx.fillStyle = '#3F3F46';
      ctx.strokeStyle = '#090B0E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-bw * 0.5, 0);
      ctx.lineTo(-bw * 0.28, -bh);
      ctx.lineTo(bw * 0.28, -bh);
      ctx.lineTo(bw * 0.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'fallen-pole': {
      ctx.save();
      ctx.fillStyle = '#29221C';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-metersToPx(1.4, pxPerMeter), 0);
      ctx.lineTo(metersToPx(1.3, pxPerMeter), -metersToPx(0.65, pxPerMeter));
      ctx.lineTo(metersToPx(1.35, pxPerMeter), -metersToPx(0.42, pxPerMeter));
      ctx.lineTo(-metersToPx(1.25, pxPerMeter), 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-metersToPx(0.8, pxPerMeter), 0);
      ctx.quadraticCurveTo(0, -metersToPx(0.95, pxPerMeter), metersToPx(1.2, pxPerMeter), -metersToPx(0.5, pxPerMeter));
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'broken-pipeline': {
      const pw = metersToPx(2.8, pxPerMeter);
      const ph = metersToPx(0.55, pxPerMeter);
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#090B0E';
      ctx.lineWidth = 2;
      ctx.fillRect(-pw * 0.5, -ph, pw * 0.44, ph);
      ctx.fillRect(pw * 0.08, -ph * 1.15, pw * 0.42, ph);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 3, metersToPx(1.3, pxPerMeter), 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1.5;
      for (let sp = 0; sp < 3; sp++) {
        const sy = (time * 18 + sp * 9) % 24;
        ctx.beginPath();
        ctx.moveTo(0, -ph * 0.6);
        ctx.lineTo((sp - 1) * 7, -ph * 0.6 - sy);
        ctx.stroke();
      }
      break;
    }
    case 'collapsed-railway': {
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(2.5, metersToPx(0.08, pxPerMeter));
      ctx.beginPath();
      ctx.moveTo(-metersToPx(1.8, pxPerMeter), 0);
      ctx.quadraticCurveTo(-metersToPx(0.4, pxPerMeter), -metersToPx(0.2, pxPerMeter), metersToPx(1.4, pxPerMeter), -metersToPx(1.1, pxPerMeter));
      ctx.moveTo(-metersToPx(1.6, pxPerMeter), 4);
      ctx.quadraticCurveTo(0, -metersToPx(0.1, pxPerMeter), metersToPx(1.6, pxPerMeter), -metersToPx(0.85, pxPerMeter));
      ctx.stroke();
      break;
    }
    case 'fire': {
      const rw = metersToPx(2.2, pxPerMeter);
      const rh = metersToPx(0.85, pxPerMeter);
      ctx.fillStyle = '#1C1917';
      ctx.fillRect(-rw * 0.45, -rh * 0.45, rw * 0.9, rh * 0.45);
      const fr = metersToPx(2.2, pxPerMeter);
      const fGrad = ctx.createRadialGradient(0, -rh, 4, 0, -rh, fr);
      fGrad.addColorStop(0, 'rgba(251, 146, 60, 0.65)');
      fGrad.addColorStop(1, 'transparent');
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.arc(0, -rh, fr, 0, Math.PI * 2);
      ctx.fill();

      for (let f = -1; f <= 1; f++) {
        const flick = Math.sin(time * 19 + f * 2.1) * metersToPx(0.18, pxPerMeter);
        ctx.fillStyle = f === 0 ? '#FB923C' : '#EA580C';
        ctx.beginPath();
        ctx.moveTo(f * metersToPx(0.45, pxPerMeter) - metersToPx(0.28, pxPerMeter), 0);
        ctx.quadraticCurveTo(f * metersToPx(0.45, pxPerMeter), -metersToPx(1.3, pxPerMeter) + flick, f * metersToPx(0.45, pxPerMeter) + metersToPx(0.28, pxPerMeter), 0);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'river': {
      const rHalf = metersToPx(1.7, pxPerMeter);
      ctx.fillStyle = '#0F293A';
      ctx.fillRect(-rHalf, -2, rHalf * 2, h - groundY + 10);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.35)';
      for (let s = 0; s < 5; s++) {
        const sx = -rHalf * 0.8 + ((time * 40 + s * 28) % (rHalf * 1.4));
        ctx.fillRect(sx, 6 + s * 6, metersToPx(0.55, pxPerMeter), 2);
      }
      break;
    }
    case 'rubble':
    case 'collapsed-building':
    case 'blocked-road': {
      const rw = metersToPx(3.2, pxPerMeter);
      const rh = metersToPx(primaryObstacle === 'collapsed-building' ? 2.4 : 0.95, pxPerMeter);
      ctx.fillStyle = '#272321';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-rw * 0.5, 0);
      ctx.lineTo(-rw * 0.25, -rh * 0.75);
      ctx.lineTo(0, -rh);
      ctx.lineTo(rw * 0.3, -rh * 0.6);
      ctx.lineTo(rw * 0.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'locked-door':
    case 'damaged-elevator': {
      const dw = metersToPx(1.05, pxPerMeter);
      const dh = metersToPx(scaleRef.doorwayHeightMeters, pxPerMeter);
      ctx.fillStyle = '#1C2026';
      ctx.fillRect(-dw * 0.5, -dh, dw, dh);
      ctx.strokeStyle = '#F59E0B';
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2;
      ctx.strokeRect(-dw * 0.44, -dh * 0.96, dw * 0.88, dh * 0.94);
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-dw * 0.34, -metersToPx(1.0, pxPerMeter), metersToPx(0.16, pxPerMeter), metersToPx(0.06, pxPerMeter));
      break;
    }
    case 'supply-crate': {
      const cw = metersToPx(1.1, pxPerMeter);
      const ch = metersToPx(0.75, pxPerMeter);
      ctx.fillStyle = '#3F3A32';
      ctx.fillRect(-cw * 0.5, -ch, cw, ch);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.strokeRect(-cw * 0.5, -ch, cw, ch);
      break;
    }
    case 'campfire': {
      const flicker = Math.sin(time * 18) * metersToPx(0.12, pxPerMeter);
      const fr = metersToPx(1.9, pxPerMeter);
      const fGrad = ctx.createRadialGradient(0, -metersToPx(0.35, pxPerMeter), 4, 0, -metersToPx(0.35, pxPerMeter), fr);
      fGrad.addColorStop(0, 'rgba(251, 146, 60, 0.72)');
      fGrad.addColorStop(1, 'transparent');
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.arc(0, -metersToPx(0.35, pxPerMeter), fr, 0, Math.PI * 2);
      ctx.fill();

      // Campfire logs
      ctx.fillStyle = '#291D16';
      ctx.fillRect(-metersToPx(0.36, pxPerMeter), -metersToPx(0.12, pxPerMeter), metersToPx(0.72, pxPerMeter), metersToPx(0.12, pxPerMeter));

      ctx.fillStyle = '#F97316';
      ctx.beginPath();
      ctx.moveTo(-metersToPx(0.28, pxPerMeter), 0);
      ctx.quadraticCurveTo(-metersToPx(0.12, pxPerMeter), -metersToPx(0.68, pxPerMeter) + flicker, 0, -metersToPx(0.92, pxPerMeter) - flicker);
      ctx.quadraticCurveTo(metersToPx(0.16, pxPerMeter), -metersToPx(0.62, pxPerMeter) - flicker, metersToPx(0.28, pxPerMeter), 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'metal-barrier':
    case 'concrete-barrier': {
      const bw = metersToPx(2.3, pxPerMeter);
      const bh = metersToPx(primaryObstacle === 'concrete-barrier' ? 0.96 : 0.88, pxPerMeter);
      if (primaryObstacle === 'concrete-barrier') {
        ctx.fillStyle = '#333842';
        ctx.strokeStyle = '#07080B';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-bw * 0.5, 0);
        ctx.lineTo(-bw * 0.34, -bh);
        ctx.lineTo(bw * 0.34, -bh);
        ctx.lineTo(bw * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#D97706';
        ctx.fillRect(-bw * 0.22, -bh * 0.85, bw * 0.44, bh * 0.14);
      } else {
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = Math.max(2.5, metersToPx(0.08, pxPerMeter));
        ctx.strokeRect(-bw * 0.48, -bh, bw * 0.96, bh * 0.85);
        for (let bar = -3; bar <= 3; bar++) {
          ctx.beginPath();
          ctx.moveTo(bar * bw * 0.12, -bh);
          ctx.lineTo(bar * bw * 0.12, 0);
          ctx.stroke();
        }
      }
      break;
    }
    case 'fallen-branch': {
      const len = metersToPx(2.4, pxPerMeter);
      ctx.strokeStyle = '#291E16';
      ctx.lineWidth = Math.max(3, metersToPx(0.14, pxPerMeter));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-len * 0.5, -2);
      ctx.quadraticCurveTo(0, -metersToPx(0.32, pxPerMeter), len * 0.5, -2);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, metersToPx(0.06, pxPerMeter));
      ctx.beginPath();
      ctx.moveTo(-len * 0.15, -metersToPx(0.16, pxPerMeter));
      ctx.lineTo(len * 0.1, -metersToPx(0.48, pxPerMeter));
      ctx.stroke();
      break;
    }
    case 'shipping-containers': {
      const cw = metersToPx(6.0, pxPerMeter);
      const ch = metersToPx(2.6, pxPerMeter);
      ctx.fillStyle = '#3B1E1E';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.fillRect(-cw * 0.5, -ch, cw, ch);
      ctx.strokeRect(-cw * 0.5, -ch, cw, ch);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      for (let rib = 1; rib < 10; rib++) {
        const rx = -cw * 0.5 + (rib / 10) * cw;
        ctx.beginPath();
        ctx.moveTo(rx, -ch);
        ctx.lineTo(rx, 0);
        ctx.stroke();
      }
      break;
    }
    case 'broken-window': {
      const wallW = metersToPx(3.0, pxPerMeter);
      const wallH = metersToPx(3.6, pxPerMeter);
      ctx.fillStyle = '#1E2229';
      ctx.fillRect(-wallW * 0.5, -wallH, wallW, wallH);
      ctx.fillStyle = '#07090D';
      ctx.fillRect(-wallW * 0.28, -wallH * 0.72, wallW * 0.56, wallH * 0.36);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-wallW * 0.28, -wallH * 0.72, wallW * 0.56, wallH * 0.36);
      break;
    }
    case 'staircase': {
      const sw = metersToPx(3.8, pxPerMeter);
      const sh = metersToPx(3.4, pxPerMeter);
      ctx.fillStyle = '#191D24';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      for (let st = 0; st < 8; st++) {
        const sx = -sw * 0.4 + st * (sw * 0.1);
        const sy = -(st + 1) * (sh / 8);
        ctx.fillRect(sx, sy, sw * 0.12, -sy);
        ctx.strokeRect(sx, sy, sw * 0.12, -sy);
      }
      break;
    }
    case 'checkpoint-barrier': {
      const bw = metersToPx(2.2, pxPerMeter);
      const bh = metersToPx(1.05, pxPerMeter);
      ctx.fillStyle = '#2B303A';
      ctx.fillRect(-bw * 0.5, -bh, bw, bh);
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(-bw * 0.48, -bh * 0.9, bw * 0.96, bh * 0.18);
      break;
    }
    case 'watchtower-gate': {
      // Rendered in detail by drawSceneSetPiece
      break;
    }
    default: {
      const rw = metersToPx(1.8, pxPerMeter);
      const rh = metersToPx(0.75, pxPerMeter);
      ctx.fillStyle = '#1E242B';
      ctx.beginPath();
      ctx.arc(0, 0, rh, Math.PI, 0);
      ctx.lineTo(rw * 0.5, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

interface ExpressiveFigureState {
  camera: CameraComposition;
  primaryObstacle: ObstacleType;
  sfxCue: SfxCueType;
  isHaltedAtObstacle: boolean;
  isSirenPaused: boolean;
  stepOverLiftMeters: number;
  hasWind: boolean;
  localT?: number;
  walkedMeters?: number;
  motionBlend?: number;
  facingDir?: 1 | -1;
  jacketColor?: string;
  headwear?: CharacterHeadwear;
  strokeWidthScale?: number;
  isTalking?: boolean;
  talkPhaseOffset?: number;
  isKneelingHelp?: boolean;
  isLookingAtPerson?: boolean;
  isHostile?: boolean;
  lookBehind?: boolean;
  headLowered?: boolean;
  looseBackpackStrap?: boolean;
  isZombie?: boolean;
  zombieReach?: number;
  zombieStumble?: boolean;
  zombieJawOpen?: boolean;
  zombieGaitAsymmetry?: number;
  interactionMode?: ProtagonistInteractionMode;
  survivorBehavior?: SurvivorEncounterBehavior;
  vaultProgress?: number;
  obstacleTopMeters?: number;
}

function drawCarriedPropInHand(
  ctx: CanvasRenderingContext2D,
  prop: CarriedProp,
  hand: Vec2,
  m: number,
  facingDir: 1 | -1
) {
  if (prop === 'none') return;
  ctx.save();
  ctx.translate(hand.x, hand.y);
  if (prop === 'medkit') {
    const w = 0.24 * m;
    const h = 0.18 * m;
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = '#07080B';
    ctx.lineWidth = Math.max(1.2, 0.02 * m);
    ctx.fillRect(-w * 0.5, -h * 0.4, w, h);
    ctx.strokeRect(-w * 0.5, -h * 0.4, w, h);
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(-w * 0.18, -h * 0.05, w * 0.36, h * 0.22);
    ctx.fillRect(-w * 0.07, -h * 0.2, w * 0.14, h * 0.5);
  } else if (prop === 'radio') {
    const w = 0.09 * m;
    const h = 0.17 * m;
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(1.2, 0.02 * m);
    ctx.fillRect(-w * 0.5, -h, w, h);
    ctx.strokeRect(-w * 0.5, -h, w, h);
    ctx.beginPath();
    ctx.moveTo(0, -h);
    ctx.lineTo(0, -h * 1.8);
    ctx.stroke();
  } else if (prop === 'supply-crate') {
    const w = 0.32 * m;
    const h = 0.24 * m;
    ctx.fillStyle = '#3F3A32';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(1.2, 0.02 * m);
    ctx.fillRect(-w * 0.5, -h * 0.6, w, h);
    ctx.strokeRect(-w * 0.5, -h * 0.6, w, h);
  } else if (prop === 'crowbar' || prop === 'spear') {
    ctx.strokeStyle = prop === 'spear' ? '#78350F' : '#94A3B8';
    ctx.lineWidth = Math.max(2, 0.035 * m);
    ctx.beginPath();
    ctx.moveTo(-0.2 * m * facingDir, 0.15 * m);
    ctx.lineTo(0.45 * m * facingDir, -0.35 * m);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHeadwear(
  ctx: CanvasRenderingContext2D,
  headPos: Vec2,
  headRadius: number,
  headwear: CharacterHeadwear | undefined,
  facingDir: 1 | -1,
  jacketColor: string | undefined,
  time: number
) {
  if (!headwear || headwear === 'none') return;
  ctx.save();
  ctx.translate(headPos.x, headPos.y);
  if (headwear === 'cap') {
    ctx.fillStyle = jacketColor || '#334155';
    ctx.beginPath();
    ctx.arc(0, -headRadius * 0.1, headRadius * 1.08, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#050608';
    ctx.lineWidth = Math.max(2, headRadius * 0.25);
    ctx.beginPath();
    ctx.moveTo(0, -headRadius * 0.15);
    ctx.lineTo(headRadius * 1.65 * facingDir, -headRadius * 0.05);
    ctx.stroke();
  } else if (headwear === 'beanie') {
    ctx.fillStyle = jacketColor || '#991B1B';
    ctx.beginPath();
    ctx.arc(0, -headRadius * 0.15, headRadius * 1.12, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
  } else if (headwear === 'helmet') {
    ctx.fillStyle = '#D97706';
    ctx.beginPath();
    ctx.arc(0, -headRadius * 0.12, headRadius * 1.22, Math.PI * 0.92, Math.PI * 2.08);
    ctx.fill();
  } else if (headwear === 'hood') {
    ctx.fillStyle = jacketColor || '#1E293B';
    ctx.beginPath();
    ctx.arc(-headRadius * 0.18 * facingDir, 0, headRadius * 1.24, Math.PI * 0.55, Math.PI * 1.75);
    ctx.fill();
  } else if (headwear === 'ponytail') {
    const sway = Math.sin(time * 4.5) * headRadius * 0.25;
    ctx.strokeStyle = '#050608';
    ctx.lineWidth = Math.max(2.5, headRadius * 0.42);
    ctx.beginPath();
    ctx.moveTo(-headRadius * 0.85 * facingDir, -headRadius * 0.1);
    ctx.quadraticCurveTo(-headRadius * 1.45 * facingDir, headRadius * 0.35 + sway, -headRadius * 1.3 * facingDir, headRadius * 1.05 + sway);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStickFigure(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  pxPerMeter: number,
  scaleRef: WorldScaleReference,
  time: number,
  bible: CharacterBible,
  action: CharacterAction,
  emotion: EmotionalState | undefined,
  accessories: CharacterAccessory[],
  carriedProp: CarriedProp,
  isInterior: boolean,
  flashlightBoost: number,
  visualStyle: VisualStyleId,
  isRearView: boolean,
  expr: ExpressiveFigureState
) {
  const humanH = scaleRef.humanHeightMeters * clamp(bible.heightScale, 0.72, 1.14);
  const m = pxPerMeter * (humanH / 1.75);
  const figureGroundY = groundY - expr.stepOverLiftMeters * m;
  const facingDir: 1 | -1 = expr.facingDir ?? 1;

  const speedMps = expr.isHaltedAtObstacle || expr.isSirenPaused ? 0 : getActionMetersPerSecond(action);
  const pose = solveCharacterPose({
    x,
    figureGroundY,
    m,
    time,
    speedMps,
    walkedMeters: expr.walkedMeters,
    motionBlend: expr.motionBlend,
    localT: expr.localT,
    action,
    emotion,
    condition: bible.condition,
    accessories,
    carriedProp,
    isInterior,
    flashlightBoost,
    isRearView,
    facingDir,
    isHaltedAtObstacle: expr.isHaltedAtObstacle,
    isSirenPaused: expr.isSirenPaused,
    isTalking: Boolean(expr.isTalking),
    talkPhaseOffset: expr.talkPhaseOffset ?? 0,
    isKneelingHelp: Boolean(expr.isKneelingHelp),
    isLookingAtPerson: Boolean(expr.isLookingAtPerson),
    isHostile: Boolean(expr.isHostile),
    primaryObstacle: expr.primaryObstacle,
    cameraTiltUp: expr.camera === 'tilt-up-reveal' || expr.camera === 'low-angle',
    lookBehind: expr.lookBehind,
    headLowered: expr.headLowered,
    isZombie: expr.isZombie,
    zombieReach: expr.zombieReach,
    zombieStumble: expr.zombieStumble,
    zombieGaitAsymmetry: expr.zombieGaitAsymmetry,
    interactionMode: expr.interactionMode,
    survivorBehavior: expr.survivorBehavior,
    vaultProgress: expr.vaultProgress,
    obstacleTopMeters: expr.obstacleTopMeters,
  });

  const hipPos = pose.pelvis;
  const neckPos = pose.neck;
  const headPos = pose.head;
  const headRadius = pose.headRadius;
  const lean = pose.lean;

  ctx.save();
  const lw = Math.max(4.0, (bible.strokeWidth / 5.2) * (expr.strokeWidthScale ?? 1.0) * 0.088 * m);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const rimColor = expr.isZombie
    ? '#991B1B'
    : expr.isHostile
    ? '#EF4444'
    : bible.outlineRimColor;

  // Atmospheric separation halo so figure never disappears against dark ruins
  if (!expr.isZombie) {
    const backGlow = ctx.createRadialGradient(hipPos.x, hipPos.y - 0.35 * m, 0.12 * m, hipPos.x, hipPos.y - 0.35 * m, 1.55 * m);
    backGlow.addColorStop(0, `${rimColor}48`);
    backGlow.addColorStop(0.55, `${rimColor}18`);
    backGlow.addColorStop(1, 'transparent');
    ctx.fillStyle = backGlow;
    ctx.beginPath();
    ctx.arc(hipPos.x, hipPos.y - 0.35 * m, 1.55 * m, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground shadow anchored strictly on true groundY (never floating in mid-air!)
  const shadowCenterX = lerp(hipPos.x, (pose.legL.ankle.x + pose.legR.ankle.x) * 0.5, 0.45);
  const lowestFootY = Math.max(pose.legL.toe.y, pose.legR.toe.y);
  const airHeightFrac = clamp((groundY - lowestFootY) / (0.85 * m), 0, 1);
  ctx.fillStyle = `rgba(0,0,0,${(0.48 - airHeightFrac * 0.22).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(shadowCenterX, groundY + 2, (0.36 - airHeightFrac * 0.11) * m, (0.07 - airHeightFrac * 0.02) * m, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wind-fluttered scarf or backpack strap
  if (accessories.includes('scarf') || expr.hasWind) {
    const flutter = Math.sin(time * 5.6) * 0.07 * m;
    const trailLen = accessories.includes('scarf') ? 0.42 * m : 0.24 * m;
    ctx.strokeStyle = accessories.includes('scarf') ? '#7F1D1D' : '#3F3A36';
    ctx.lineWidth = Math.max(2, lw * 0.44);
    ctx.beginPath();
    ctx.moveTo(neckPos.x - 0.05 * m * facingDir, neckPos.y + 0.04 * m);
    ctx.quadraticCurveTo(
      neckPos.x - trailLen * 0.55 * facingDir,
      neckPos.y + 0.08 * m + flutter,
      neckPos.x - trailLen * facingDir,
      neckPos.y + 0.14 * m - flutter * 0.7
    );
    ctx.stroke();
  }

  // Proportionate Backpack / Satchel anchored to spine chest/neck
  if (accessories.includes('backpack') || accessories.includes('satchel')) {
    ctx.save();
    const packOffset = isRearView ? 0 : -0.14 * m * facingDir;
    ctx.translate(neckPos.x + packOffset, neckPos.y + 0.25 * m);
    ctx.rotate(lean * facingDir);
    ctx.fillStyle = accessories.includes('satchel') && !accessories.includes('backpack') ? '#422006' : '#262320';
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = Math.max(1.2, 0.025 * m);
    ctx.beginPath();
    ctx.roundRect(-0.13 * m, -0.21 * m, 0.25 * m, 0.42 * m, 0.06 * m);
    ctx.fill();
    ctx.stroke();

    // Persistent unbuckled loose backpack strap (from 07:22 onwards across entire rest of film!)
    if (expr.looseBackpackStrap) {
      const sway = Math.sin(time * 8.5) * 0.06 * m;
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = Math.max(1.8, lw * 0.34);
      ctx.beginPath();
      ctx.moveTo(-0.08 * m * facingDir, 0.15 * m);
      ctx.quadraticCurveTo(
        -0.22 * m * facingDir + sway,
        0.34 * m,
        -0.16 * m * facingDir + sway * 1.4,
        0.54 * m
      );
      ctx.stroke();
      // Small metallic buckle tip
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-0.18 * m * facingDir + sway * 1.4, 0.52 * m, 0.05 * m, 0.04 * m);
    }
    ctx.restore();
  }

  // Crisp rim highlight pass
  ctx.strokeStyle = rimColor;
  ctx.fillStyle = rimColor;
  ctx.globalAlpha = expr.isZombie ? 0.32 : visualStyle === 'classic-minimalist' ? 0.58 : 0.76;
  const rimWidth = lw + Math.max(1.6, 0.036 * m);
  drawArticulatedRig(ctx, pose, headRadius + 0.018 * m, rimWidth);
  ctx.globalAlpha = 1;

  // Primary Pure Black Stick Figure Body
  ctx.strokeStyle = bible.bodyColor;
  ctx.fillStyle = bible.bodyColor;
  drawArticulatedRig(ctx, pose, headRadius, lw);

  // Subtle colored torso jacket / tattered clothing remnant accent
  if (expr.jacketColor) {
    ctx.save();
    ctx.strokeStyle = expr.jacketColor;
    ctx.lineWidth = lw * (expr.isZombie ? 1.25 : 1.45);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(neckPos.x, neckPos.y + 0.04 * m);
    ctx.quadraticCurveTo(pose.chest.x, pose.chest.y, lerp(neckPos.x, hipPos.x, 0.85), lerp(neckPos.y, hipPos.y, 0.85));
    ctx.stroke();
    ctx.restore();
  }

  // Distinctive Red Mouth on Zombies (especially visible when growling or opening jaws)
  if (expr.isZombie) {
    const lookSign = facingDir;
    const jawOpen = expr.zombieJawOpen ?? true;
    const mouthW = (jawOpen ? 0.82 : 0.54) * headRadius;
    const mouthH = (jawOpen ? 0.58 : 0.24) * headRadius;
    const mx = headPos.x + headRadius * 0.42 * lookSign;
    const my = headPos.y + headRadius * 0.34;
    ctx.save();
    ctx.fillStyle = jawOpen ? '#EF4444' : '#B91C1C';
    ctx.beginPath();
    ctx.ellipse(mx, my, mouthW * 0.65, mouthH * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    if (jawOpen) {
      ctx.fillStyle = '#7F1D1D';
      ctx.beginPath();
      ctx.ellipse(mx, my, mouthW * 0.36, mouthH * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle headwear/hair silhouette for character identity consistency
  drawHeadwear(ctx, headPos, headRadius, expr.headwear, facingDir, expr.jacketColor, time);

  // Carried Prop in Front Hand (wrist)
  drawCarriedPropInHand(ctx, carriedProp, pose.armL.wrist, m, facingDir);

  // Flashlight Beam only when actively held in dark / interior
  if (
    carriedProp === 'flashlight' &&
    (isInterior || flashlightBoost > 0.48) &&
    pose.locomotionMode !== 'run' &&
    pose.locomotionMode !== 'sprint'
  ) {
    const beamLen = 5.5 * m;
    const handAngle = Math.atan2(
      pose.armL.handTip.y - pose.armL.wrist.y,
      pose.armL.handTip.x - pose.armL.wrist.x
    );
    const beamAngle =
      action === 'looking-around'
        ? (facingDir < 0 ? Math.PI : 0) + Math.sin(time * 2.2) * 0.22
        : Number.isFinite(handAngle)
        ? handAngle * 0.35 + (facingDir < 0 ? Math.PI : 0)
        : facingDir < 0
        ? Math.PI
        : 0;
    ctx.save();
    ctx.translate(pose.armL.handTip.x, pose.armL.handTip.y);
    ctx.rotate(beamAngle);
    const beam = ctx.createLinearGradient(0, 0, beamLen, 0);
    beam.addColorStop(0, 'rgba(254, 240, 138, 0.52)');
    beam.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(0, -0.04 * m);
    ctx.lineTo(beamLen, -1.25 * m);
    ctx.lineTo(beamLen, 1.25 * m);
    ctx.lineTo(0, 0.04 * m);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

function drawArticulatedRig(
  ctx: CanvasRenderingContext2D,
  pose: SolvedCharacterPose,
  headR: number,
  lw: number
) {
  const { pelvis, chest, neck, head, legL, legR, armL, armR } = pose;

  // 1. Far-side limbs (Right arm & Right leg) behind torso
  ctx.lineWidth = lw * 0.94;
  ctx.beginPath();
  ctx.moveTo(neck.x, neck.y);
  ctx.lineTo(armR.shoulder.x, armR.shoulder.y);
  ctx.lineTo(armR.elbow.x, armR.elbow.y);
  ctx.lineTo(armR.wrist.x, armR.wrist.y);
  ctx.moveTo(pelvis.x, pelvis.y);
  ctx.lineTo(legR.hip.x, legR.hip.y);
  ctx.lineTo(legR.knee.x, legR.knee.y);
  ctx.lineTo(legR.ankle.x, legR.ankle.y);
  ctx.stroke();

  // Far-side hand & foot extremities
  ctx.lineWidth = lw * 0.72;
  ctx.beginPath();
  ctx.moveTo(armR.wrist.x, armR.wrist.y);
  ctx.lineTo(armR.handTip.x, armR.handTip.y);
  ctx.moveTo(legR.ankle.x, legR.ankle.y);
  ctx.lineTo(legR.toe.x, legR.toe.y);
  ctx.stroke();

  // 2. Articulated spine (pelvis -> chest -> neck) & head
  ctx.lineWidth = lw * 1.04;
  ctx.beginPath();
  ctx.moveTo(pelvis.x, pelvis.y);
  ctx.quadraticCurveTo(chest.x, chest.y, neck.x, neck.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(head.x, head.y, headR, 0, Math.PI * 2);
  ctx.fill();

  // 3. Near-side limbs (Left leg & Left arm) in foreground
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(pelvis.x, pelvis.y);
  ctx.lineTo(legL.hip.x, legL.hip.y);
  ctx.lineTo(legL.knee.x, legL.knee.y);
  ctx.lineTo(legL.ankle.x, legL.ankle.y);
  ctx.moveTo(neck.x, neck.y);
  ctx.lineTo(armL.shoulder.x, armL.shoulder.y);
  ctx.lineTo(armL.elbow.x, armL.elbow.y);
  ctx.lineTo(armL.wrist.x, armL.wrist.y);
  ctx.stroke();

  // Near-side hand & foot extremities
  ctx.lineWidth = lw * 0.76;
  ctx.beginPath();
  ctx.moveTo(armL.wrist.x, armL.wrist.y);
  ctx.lineTo(armL.handTip.x, armL.handTip.y);
  ctx.moveTo(legL.ankle.x, legL.ankle.y);
  ctx.lineTo(legL.toe.x, legL.toe.y);
  ctx.stroke();
}

function drawSupportingCharacters(
  ctx: CanvasRenderingContext2D,
  scene: StoryboardScene,
  supportingCharacters: StoryCharacter[],
  charX: number,
  groundY: number,
  effectivePxPerMeter: number,
  scaleRef: WorldScaleReference,
  time: number,
  localT: number,
  rimColor: string,
  isInterior: boolean,
  flashlightBoost: number,
  visualStyle: VisualStyleId,
  hasWind: boolean,
  scrollMeters: number
) {
  const appearances = scene.otherCharacters;
  if (!appearances || appearances.length === 0) return;

  const encounter = scene.encounterType || 'first-encounter';

  appearances.forEach((app: SceneCharacterAppearance, idx: number) => {
    const identity = supportingCharacters.find((c) => c.id === app.characterId);
    const fallbackColors = ['#B91C1C', '#3F6212', '#334155', '#B45309'];
    const fallbackHeadwear: CharacterHeadwear[] = ['beanie', 'cap', 'hood', 'helmet'];

    const charBible: CharacterBible = {
      name: identity?.name || `Survivor ${idx + 1}`,
      role: identity?.role || 'Survivor',
      strokeWidth: 5.2,
      heightScale: identity?.heightScale ?? (0.94 + (idx % 3) * 0.05),
      bodyColor: identity?.bodyColor || '#050608',
      outlineRimColor: rimColor,
      clothingStyle: identity?.clothingStyle || 'survivor-jacket',
      accessories: identity?.accessories || ['backpack'],
      inventory: [],
      condition: identity?.condition || 'healthy',
      notes: identity?.notes || '',
    };

    const jacketColor = identity?.jacketColor || fallbackColors[idx % fallbackColors.length];
    const headwear = identity?.headwear || fallbackHeadwear[idx % fallbackHeadwear.length];
    const isHostile = identity?.relationship === 'hostile' || encounter === 'dangerous';

    let distMeters = app.distanceMeters ?? (encounter === 'conversation' ? 1.45 : 2.8 + idx * 1.1);
    let yOffsetPx = 0;
    let facingDir: 1 | -1 = -1;
    let action = app.action;
    let isTalking = false;
    let isKneelingHelp = false;
    let otherWalkedMeters: number | undefined;
    let otherMotionBlend = 1.0;

    if (app.behavior === 'trapped-in-car') {
      distMeters = app.distanceMeters ?? 2.2;
      facingDir = -1;
      action = 'sitting';
      yOffsetPx = -metersToPx(0.18, effectivePxPerMeter);
    } else if (app.behavior === 'injured-by-vehicle' || app.behavior === 'exhausted-wall-sit') {
      distMeters = app.distanceMeters ?? 1.55 + idx * 0.7;
      facingDir = -1;
      action = 'sitting';
      isKneelingHelp = app.behavior === 'injured-by-vehicle';
    } else if (app.behavior === 'rooftop-waver' || app.positionRole === 'distant-rooftop') {
      distMeters = app.distanceMeters ?? 4.6;
      yOffsetPx = -metersToPx(3.6, effectivePxPerMeter);
      facingDir = -1;
      action = 'signaling';
    } else if (app.behavior === 'child-hiding') {
      distMeters = app.distanceMeters ?? 2.35;
      facingDir = -1;
      action = 'hiding';
      charBible.heightScale = 0.72;
    } else if (app.behavior === 'arguing-pair') {
      distMeters = app.distanceMeters ?? (idx % 2 === 0 ? 2.2 : 3.4);
      facingDir = idx % 2 === 0 ? 1 : -1;
      action = 'looking-around';
      isTalking = true;
    } else if (app.behavior === 'fleeing-swarm') {
      distMeters = (app.distanceMeters ?? 2.8 + idx * 0.9) + localT * 1.4;
      facingDir = 1;
      action = 'running';
      otherWalkedMeters = scrollMeters + localT * 4.5 + idx * 0.6;
    } else if (app.behavior === 'limping-road' || app.behavior === 'carrying-injured') {
      facingDir = 1;
      action = app.behavior === 'limping-road' ? 'injured-walking' : 'carrying';
      otherWalkedMeters = scrollMeters * 0.85 + idx * 0.45;
    } else if (encounter === 'first-encounter') {
      const stepT = clamp((localT - 0.55) / 0.35, 0, 1);
      const stepCloser = easeInOut(stepT);
      distMeters = lerp(3.4, 2.2, stepCloser);
      action = localT >= 0.55 && localT < 0.9 ? 'walking' : 'looking-around';
      facingDir = -1;
      otherWalkedMeters = Math.abs(3.4 - distMeters);
      otherMotionBlend = clamp(Math.sin(stepT * Math.PI) * 2.4, 0, 1);
    } else if (encounter === 'conversation') {
      distMeters = app.distanceMeters ?? 1.45;
      facingDir = -1;
      isTalking = true;
    } else if (encounter === 'helping') {
      distMeters = 1.25;
      facingDir = -1;
      action = 'sitting';
      isKneelingHelp = app.positionRole === 'kneeling-injured';
    } else if (encounter === 'separation') {
      if (localT < 0.35) {
        distMeters = 1.45;
        facingDir = -1;
        isTalking = true;
      } else {
        const leave = clamp((localT - 0.35) / 0.65, 0, 1);
        distMeters = lerp(1.45, 5.2, leave);
        facingDir = 1;
        action = 'walking';
        otherWalkedMeters = Math.abs(distMeters - 1.45);
        otherMotionBlend = clamp(leave * 6, 0, 1);
      }
    } else if (encounter === 'distant-watcher') {
      distMeters = app.distanceMeters ?? 4.8;
      yOffsetPx = -metersToPx(3.6, effectivePxPerMeter);
      facingDir = -1;
      action = 'looking-around';
    } else if (encounter === 'group-encounter') {
      distMeters = app.distanceMeters ?? 1.3 + idx * 1.1;
      facingDir = idx === 0 ? 1 : -1;
      isTalking = idx === 0 || idx === 2;
    } else if (app.positionRole === 'walking-beside') {
      facingDir = 1;
      otherWalkedMeters = scrollMeters + (idx + 1) * 0.42;
    }

    const otherX = charX + distMeters * effectivePxPerMeter;
    const otherGroundY = groundY + yOffsetPx;

    drawStickFigure(
      ctx,
      otherX,
      otherGroundY,
      effectivePxPerMeter,
      scaleRef,
      time + idx * 0.45,
      charBible,
      action,
      app.emotionalState,
      charBible.accessories,
      app.carriedProp || 'none',
      isInterior,
      flashlightBoost,
      visualStyle,
      false,
      {
        camera: scene.camera,
        primaryObstacle: 'none',
        sfxCue: 'none',
        isHaltedAtObstacle: false,
        isSirenPaused: false,
        stepOverLiftMeters: 0,
        hasWind,
        walkedMeters: otherWalkedMeters,
        motionBlend: otherMotionBlend,
        facingDir,
        jacketColor,
        headwear,
        strokeWidthScale: identity?.strokeWidthScale ?? 1.0,
        isTalking,
        talkPhaseOffset: 1.9 + idx,
        isKneelingHelp,
        isLookingAtPerson: true,
        isHostile,
        survivorBehavior: app.behavior,
      }
    );
  });
}

function drawBicycle(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  m: number,
  state: NonNullable<StoryboardScene['bicycleState']>,
  localT: number,
  wheelAngle: number,
  facingDir: 1 | -1
) {
  if (state === 'none') return;
  const wheelR = 0.34 * m;
  const rearAxleX = -0.52 * m * facingDir;
  const frontAxleX = 0.52 * m * facingDir;
  const axleY = -wheelR;
  const bbX = -0.04 * m * facingDir;
  const bbY = -0.32 * m;
  const seatTopX = -0.22 * m * facingDir;
  const seatTopY = -0.92 * m;
  const headTopX = 0.34 * m * facingDir;
  const headTopY = -0.96 * m;
  const handleX = 0.42 * m * facingDir;
  const handleY = -1.04 * m;

  ctx.save();
  ctx.translate(x, groundY);

  let tiltAngle = 0;
  let brokenChain = false;
  let verticalShift = 0;
  if (state === 'crashing') {
    const fallT = clamp((localT - 0.16) / 0.34, 0, 1);
    const wobble = localT < 0.2 ? Math.sin(localT * 65) * 0.08 : 0;
    tiltAngle = wobble + easeInOut(fallT) * 1.18 * facingDir;
    verticalShift = easeInOut(fallT) * 0.22 * m;
    brokenChain = localT > 0.22;
  } else if (state === 'broken-ground' || state === 'abandoned-behind') {
    tiltAngle = 1.18 * facingDir;
    verticalShift = 0.22 * m;
    brokenChain = true;
  }

  if (tiltAngle !== 0) {
    ctx.translate(0, verticalShift);
    ctx.rotate(tiltAngle);
  }

  const strokeW = Math.max(2.0, 0.045 * m);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Rotating spoked wheels touching asphalt road
  const drawWheel = (cx: number, cy: number, spin: number) => {
    ctx.strokeStyle = '#090B0E';
    ctx.lineWidth = Math.max(3, 0.055 * m);
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = Math.max(1.2, 0.02 * m);
    ctx.beginPath();
    ctx.arc(cx, cy, wheelR * 0.9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = Math.max(1.0, 0.015 * m);
    for (let sp = 0; sp < 6; sp++) {
      const a = spin + (sp * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * wheelR * 0.88, cy + Math.sin(a) * wheelR * 0.88);
      ctx.lineTo(cx - Math.cos(a) * wheelR * 0.88, cy - Math.sin(a) * wheelR * 0.88);
      ctx.stroke();
    }
  };

  drawWheel(rearAxleX, axleY, wheelAngle);
  drawWheel(frontAxleX, axleY, state === 'broken-ground' || state === 'abandoned-behind' ? wheelAngle * 0.2 : wheelAngle);

  // Bicycle Frame
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = strokeW;
  ctx.beginPath();
  ctx.moveTo(rearAxleX, axleY);
  ctx.lineTo(bbX, bbY);
  ctx.lineTo(seatTopX, seatTopY);
  ctx.lineTo(rearAxleX, axleY);
  ctx.moveTo(seatTopX, seatTopY + 0.08 * m);
  ctx.lineTo(headTopX, headTopY);
  ctx.lineTo(bbX, bbY);
  ctx.moveTo(headTopX, headTopY);
  ctx.lineTo(frontAxleX, axleY);
  ctx.moveTo(headTopX, headTopY);
  ctx.lineTo(handleX, handleY);
  ctx.stroke();

  // Saddle & Handlebars
  ctx.strokeStyle = '#050608';
  ctx.lineWidth = strokeW * 1.3;
  ctx.beginPath();
  ctx.moveTo(seatTopX - 0.08 * m * facingDir, seatTopY);
  ctx.lineTo(seatTopX + 0.08 * m * facingDir, seatTopY);
  ctx.moveTo(handleX - 0.04 * m * facingDir, handleY);
  ctx.lineTo(handleX + 0.05 * m * facingDir, handleY + 0.03 * m);
  ctx.stroke();

  // Crank & dangling slipped chain if broken
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = Math.max(1.5, 0.024 * m);
  ctx.beginPath();
  ctx.arc(bbX, bbY, 0.08 * m, 0, Math.PI * 2);
  ctx.stroke();
  if (brokenChain) {
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = Math.max(1.4, 0.02 * m);
    ctx.beginPath();
    ctx.moveTo(rearAxleX, axleY + 0.03 * m);
    ctx.quadraticCurveTo(bbX - 0.12 * m * facingDir, bbY + 0.24 * m, bbX + 0.04 * m * facingDir, bbY + 0.28 * m);
    ctx.stroke();
  }

  ctx.restore();
}

function drawSceneSetPiece(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  groundY: number,
  effectivePxPerMeter: number,
  scaleRef: WorldScaleReference,
  scene: StoryboardScene,
  sceneEnv: SceneEnvironmentSpec | undefined,
  sceneWorldObjects: WorldObjectRecord[],
  charX: number,
  protagonistWorldMeters: number,
  sceneStartWorldMeters: number,
  sceneTotalWalkMeters: number,
  obsWorldMeters: number,
  obsX: number,
  panOffsetPx: number,
  time: number,
  localT: number
) {
  const sp: SceneSetPiece = scene.setPiece || 'none';
  if (sp === 'none') return;
  const m = effectivePxPerMeter;
  const vObjs = sceneWorldObjects.filter((o) => o.category === 'vehicle');
  const spWorldM = resolveSetPieceWorldMeters(
    scene,
    sp,
    sceneStartWorldMeters,
    sceneTotalWalkMeters,
    obsWorldMeters
  );
  const spX = worldMetersToScreenX(spWorldM, protagonistWorldMeters, charX, m, panOffsetPx);

  ctx.save();
  if (sp === 'swinging-traffic-light') {
    const poleX = spX;
    const poleH = metersToPx(5.2, m);
    const swing = Math.sin(time * 2.4) * 0.14;
    ctx.strokeStyle = '#14171D';
    ctx.lineWidth = Math.max(3, 0.12 * m);
    ctx.beginPath();
    ctx.moveTo(poleX, groundY);
    ctx.lineTo(poleX, groundY - poleH);
    ctx.lineTo(poleX - 1.9 * m, groundY - poleH);
    ctx.stroke();
    ctx.save();
    ctx.translate(poleX - 1.65 * m, groundY - poleH);
    ctx.rotate(swing);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-0.18 * m, 0, 0.36 * m, 0.88 * m);
    ctx.fillStyle = Math.sin(time * 4) > 0 ? '#F59E0B' : '#451A03';
    ctx.beginPath();
    ctx.arc(0, 0.44 * m, 0.09 * m, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (sp === 'abandoned-bus-cars') {
    const busX = spX;
    const leadBus: WorldObjectRecord = vObjs[0] || {
      id: `sp-bus-${scene.id}`,
      category: 'vehicle',
      variant: 'overturned-city-bus',
      label: 'City Transit Bus',
      primaryColor: '#3A4A5A',
      secondaryColor: '#94A3B8',
      damageCondition: 'dented',
      damageNotes: '',
      districtId: scene.districtId,
      sceneNumber: scene.sceneNumber,
      worldMetersX: spWorldM - sceneStartWorldMeters,
      tiltRad: 0,
      submerged: false,
      burning: false,
      facingDir: 1,
      hasAppeared: true,
      interacted: false,
      movedOrChanged: false,
      persistInWorld: true,
    };
    drawUniqueWorldVehicle(ctx, busX, groundY, m, scaleRef, leadBus, time, 1.0);
    if (vObjs[1]) {
      drawUniqueWorldVehicle(ctx, busX - 9.2 * m, groundY + 2, m, scaleRef, vObjs[1], time, 0.96);
    }
  } else if (sp === 'swinging-road-sign') {
    const sx = spX;
    const sh = 3.8 * m;
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = Math.max(2.5, 0.09 * m);
    ctx.beginPath();
    ctx.moveTo(sx, groundY);
    ctx.lineTo(sx, groundY - sh);
    ctx.stroke();
    ctx.save();
    ctx.translate(sx, groundY - sh * 0.88);
    ctx.rotate(Math.sin(time * 2.9) * 0.22 + 0.15);
    ctx.fillStyle = '#B45309';
    ctx.fillRect(-0.65 * m, 0, 1.3 * m, 0.45 * m);
    if (sceneEnv?.uniqueSignage) {
      ctx.fillStyle = '#0F172A';
      ctx.font = `700 ${Math.max(10, Math.round(0.22 * m))}px sans-serif`;
      ctx.fillText(sceneEnv.uniqueSignage, -0.52 * m, 0.3 * m);
    }
    ctx.restore();
  } else if (sp === 'delivery-truck-overturned-car') {
    const truckX = spX;
    const truckObj: WorldObjectRecord = vObjs[0] || {
      id: `sp-truck-${scene.id}`,
      category: 'vehicle',
      variant: 'crushed-delivery-van',
      label: 'Delivery Van',
      primaryColor: '#475569',
      secondaryColor: '#CBD5E1',
      damageCondition: 'crushed-roof',
      damageNotes: '',
      districtId: scene.districtId,
      sceneNumber: scene.sceneNumber,
      worldMetersX: spWorldM - sceneStartWorldMeters,
      tiltRad: 0,
      submerged: false,
      burning: false,
      facingDir: 1,
      hasAppeared: true,
      interacted: false,
      movedOrChanged: false,
      persistInWorld: true,
    };
    drawUniqueWorldVehicle(ctx, truckX, groundY, m, scaleRef, truckObj, time, 1.0);
    if (vObjs[1]) {
      drawUniqueWorldVehicle(ctx, truckX - 6.8 * m, groundY - 0.12 * m, m, scaleRef, vObjs[1], time, 0.95);
    }
  } else if (sp === 'supermarket-entrance') {
    const sx = spX - 1.8 * m;
    ctx.fillStyle = '#1B1D23';
    ctx.fillRect(sx, groundY - 4.8 * m, 7.2 * m, 4.8 * m);
    ctx.fillStyle = '#050608';
    ctx.fillRect(sx + 1.2 * m, groundY - 2.15 * m, 1.8 * m, 2.15 * m);
    if (sceneEnv?.uniqueSignage) {
      ctx.fillStyle = '#D97706';
      ctx.font = `700 ${Math.max(12, Math.round(0.42 * m))}px sans-serif`;
      ctx.fillText(sceneEnv.uniqueSignage, sx + 2.2 * m, groundY - 3.8 * m);
    }
  } else if (sp === 'metal-debris-crash') {
    const dx = spX + 0.55 * m;
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(dx - 0.45 * m, groundY);
    ctx.lineTo(dx - 0.1 * m, groundY - 0.24 * m);
    ctx.lineTo(dx + 0.52 * m, groundY - 0.18 * m);
    ctx.lineTo(dx + 0.6 * m, groundY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (sp === 'residential-alley-containers' || sp === 'low-metal-barrier') {
    ctx.fillStyle = '#0F1216';
    ctx.fillRect(spX - 8.5 * m, 0, 2.4 * m, groundY);
    ctx.fillRect(spX + 6.5 * m, 0, 2.4 * m, groundY);
    ctx.fillStyle = '#1E3A2F';
    ctx.fillRect(spX - 3.2 * m, groundY - 1.35 * m, 2.0 * m, 1.35 * m);
    ctx.strokeStyle = '#07080B';
    ctx.strokeRect(spX - 3.2 * m, groundY - 1.35 * m, 2.0 * m, 1.35 * m);
    if (sp === 'low-metal-barrier') {
      const bx = spX;
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = Math.max(2.5, 0.08 * m);
      ctx.strokeRect(bx - 0.8 * m, groundY - 0.9 * m, 1.6 * m, 0.9 * m);
    }
  } else if (sp === 'collapsed-highway-water' || sp === 'highway-ramp') {
    const edgeX = sp === 'collapsed-highway-water' ? obsX - 1.4 * m : spX + 1.5 * m;
    const clampedEdgeX = Math.max(0, edgeX);
    if (clampedEdgeX < w) {
      ctx.fillStyle = '#0F293A';
      ctx.fillRect(clampedEdgeX, groundY + 4, w - clampedEdgeX, h - groundY);
      ctx.fillStyle = 'rgba(186,230,253,0.35)';
      const spanW = Math.max(60, w - clampedEdgeX);
      for (let s = 0; s < 6; s++) {
        ctx.fillRect(clampedEdgeX + ((time * 45 + s * 40) % spanW), groundY + 12 + s * 8, 0.9 * m, 2);
      }
    }
    if (sp === 'highway-ramp') {
      ctx.fillStyle = '#2B2623';
      ctx.beginPath();
      ctx.moveTo(spX - 2.0 * m, groundY);
      ctx.lineTo(spX + 12.0 * m, groundY + 1.9 * m);
      ctx.lineTo(spX + 12.0 * m, h);
      ctx.lineTo(spX - 2.0 * m, h);
      ctx.closePath();
      ctx.fill();
    }
  } else if (sp === 'dark-underpass-flicker' || sp === 'maintenance-vehicle') {
    ctx.fillStyle = '#06070A';
    ctx.fillRect(0, 0, w, groundY - 3.6 * m);
    ctx.fillStyle = '#181B22';
    ctx.fillRect(0, groundY - 3.8 * m, w, 0.35 * m);
    const flickerOn = Math.sin(time * 23) + Math.cos(time * 13) > -0.35;
    if (flickerOn) {
      const lx = spX;
      const g = ctx.createRadialGradient(lx, groundY - 3.5 * m, 4, lx, groundY - 1.2 * m, 3.8 * m);
      g.addColorStop(0, 'rgba(253, 224, 71, 0.28)');
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx, groundY - 1.8 * m, 3.8 * m, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(186,230,253,0.45)';
    ctx.lineWidth = 1.4;
    for (let d = 0; d < 5; d++) {
      const dy = ((time * 2.2 + d * 0.37) % 1) * (3.5 * m);
      const dx = spX + (d - 2) * 2.2 * m;
      ctx.beginPath();
      ctx.moveTo(dx, groundY - 3.5 * m + dy);
      ctx.lineTo(dx, groundY - 3.35 * m + dy);
      ctx.stroke();
    }
    if (sp === 'maintenance-vehicle' && vObjs[0]) {
      drawUniqueWorldVehicle(ctx, spX, groundY, m, scaleRef, vObjs[0], time, 1.0);
    }
  } else if (sp === 'office-entrance-door') {
    const dx = spX;
    ctx.fillStyle = '#161920';
    ctx.fillRect(dx - 0.9 * m, groundY - 2.6 * m, 1.8 * m, 2.6 * m);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.fillRect(dx - 0.55 * m, groundY - 2.15 * m, 1.1 * m, 0.9 * m);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(dx - 0.55 * m, groundY - 2.15 * m, 1.1 * m, 0.9 * m);
  } else if (sp === 'office-corridor-dust' || sp === 'office-staircase') {
    const beamX = spX + 1.5 * m;
    const beam = ctx.createLinearGradient(beamX, 0, beamX - 2.5 * m, groundY);
    beam.addColorStop(0, 'rgba(226, 232, 240, 0.18)');
    beam.addColorStop(1, 'rgba(226, 232, 240, 0.02)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(beamX - 0.5 * m, 0);
    ctx.lineTo(beamX + 0.9 * m, 0);
    ctx.lineTo(beamX - 1.8 * m, groundY);
    ctx.lineTo(beamX - 3.4 * m, groundY);
    ctx.closePath();
    ctx.fill();
    for (let p = 0; p < 18; p++) {
      const px = beamX - 2.2 * m + Math.sin(time * 0.9 + p * 1.3) * 1.4 * m;
      const py = groundY * (0.2 + ((p * 0.17 + time * 0.04) % 0.75));
      ctx.fillStyle = 'rgba(241, 245, 249, 0.4)';
      ctx.fillRect(px, py, 2.2, 2.2);
    }
    if (sp === 'office-staircase') {
      const sx = spX;
      ctx.fillStyle = '#101319';
      for (let st = 0; st < 9; st++) {
        ctx.fillRect(sx + st * 0.42 * m, groundY - (st + 1) * 0.36 * m, 0.48 * m, (st + 1) * 0.36 * m);
      }
    }
  } else if (sp === 'broken-window-platform') {
    const wx = spX;
    ctx.fillStyle = '#1B1F27';
    ctx.fillRect(wx - 0.5 * m, groundY - 3.6 * m, 1.0 * m, 2.1 * m);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(wx - 0.3 * m, groundY - 2.5 * m, 1.1 * m, 1.2 * m);
    ctx.fillStyle = '#2B303A';
    ctx.fillRect(wx + 0.6 * m, groundY - 0.75 * m, 3.6 * m, 0.75 * m);
  } else if (sp === 'industrial-containers' || sp === 'creaking-factory-sign') {
    const cx = spX;
    ctx.fillStyle = '#3B1D1D';
    ctx.fillRect(cx, groundY - 2.6 * m, 5.4 * m, 2.6 * m);
    ctx.fillStyle = '#1E3A5F';
    ctx.fillRect(cx + 0.4 * m, groundY - 5.2 * m, 4.8 * m, 2.6 * m);
    if (sp === 'creaking-factory-sign' && sceneEnv?.uniqueSignage) {
      ctx.save();
      ctx.translate(spX - 3.6 * m, groundY - 4.1 * m);
      ctx.rotate(Math.sin(time * 2.1) * 0.12);
      ctx.fillStyle = '#475569';
      ctx.fillRect(-0.9 * m, 0, 1.8 * m, 0.55 * m);
      ctx.fillStyle = '#F59E0B';
      ctx.font = `700 ${Math.max(10, Math.round(0.24 * m))}px sans-serif`;
      ctx.fillText(sceneEnv.uniqueSignage, -0.7 * m, 0.35 * m);
      ctx.restore();
    }
  } else if (sp === 'hilltop-overlook') {
    // Rising hilltop overlook anchored smoothly in world space dropping toward valley road behind/below
    const crestX = clamp(spX, w * 0.28, w * 0.72);
    ctx.fillStyle = '#111A14';
    ctx.beginPath();
    ctx.moveTo(0, groundY + 1.5 * m);
    ctx.lineTo(crestX, groundY);
    ctx.lineTo(w, groundY + 0.5 * m);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
  } else if (sp === 'downhill-checkpoint' || sp === 'concrete-hiding-structure') {
    const bx = spX;
    ctx.fillStyle = '#252932';
    ctx.fillRect(bx + 1.4 * m, groundY - 2.6 * m, 2.4 * m, 2.6 * m);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(bx + 1.7 * m, groundY - 2.1 * m, 1.5 * m, 0.9 * m);
    if (sp === 'concrete-hiding-structure') {
      ctx.fillStyle = '#333842';
      ctx.strokeStyle = '#07080B';
      ctx.lineWidth = 2;
      ctx.fillRect(bx - 0.1 * m, groundY - 1.35 * m, 1.2 * m, 1.35 * m);
      ctx.strokeRect(bx - 0.1 * m, groundY - 1.35 * m, 1.2 * m, 1.35 * m);
    }
  } else if (sp === 'settlement-watchtower-gate') {
    const gateX = spX;
    const flickerFactor = scene.sceneNumber >= 62 && Math.sin(time * 19) > 0.35 ? 0.35 : 1.0;

    // Perimeter fence & settlement interior buildings
    ctx.fillStyle = '#181C24';
    ctx.fillRect(gateX + 0.6 * m, groundY - 3.6 * m, 3.2 * m, 3.6 * m);
    ctx.fillRect(gateX + 4.1 * m, groundY - 2.8 * m, 2.6 * m, 2.8 * m);

    // Perimeter chain-link/steel fence
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    for (let f = -3; f <= 4; f++) {
      ctx.beginPath();
      ctx.moveTo(gateX + f * 0.9 * m, groundY);
      ctx.lineTo(gateX + f * 0.9 * m, groundY - 2.9 * m);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(gateX - 2.7 * m, groundY - 2.9 * m);
    ctx.lineTo(gateX + 3.6 * m, groundY - 2.9 * m);
    ctx.stroke();

    // Tall Watchtower
    const towerX = gateX - 0.4 * m;
    const towerH = 6.2 * m;
    ctx.strokeStyle = '#1E242D';
    ctx.lineWidth = Math.max(2.5, 0.12 * m);
    ctx.beginPath();
    ctx.moveTo(towerX - 0.7 * m, groundY);
    ctx.lineTo(towerX - 0.4 * m, groundY - towerH);
    ctx.moveTo(towerX + 0.7 * m, groundY);
    ctx.lineTo(towerX + 0.4 * m, groundY - towerH);
    ctx.stroke();
    ctx.fillStyle = '#151921';
    ctx.fillRect(towerX - 0.85 * m, groundY - towerH - 1.2 * m, 1.7 * m, 1.2 * m);

    // Illuminated spotlight glow
    const spot = ctx.createRadialGradient(towerX, groundY - towerH - 0.6 * m, 4, towerX, groundY - towerH - 0.6 * m, 4.5 * m);
    spot.addColorStop(0, `rgba(253, 224, 71, ${0.85 * flickerFactor})`);
    spot.addColorStop(0.35, `rgba(245, 158, 11, ${0.32 * flickerFactor})`);
    spot.addColorStop(1, 'transparent');
    ctx.fillStyle = spot;
    ctx.beginPath();
    ctx.arc(towerX, groundY - towerH - 0.6 * m, 4.5 * m, 0, Math.PI * 2);
    ctx.fill();

    // Watchtower figures (1 then 2 silhouettes!)
    const figs = scene.watchtowerFigures ?? 0;
    for (let wf = 0; wf < figs; wf++) {
      const fx = towerX + (wf === 0 ? -0.25 : 0.25) * m;
      const fy = groundY - towerH - 0.1 * m;
      ctx.fillStyle = '#050608';
      ctx.beginPath();
      ctx.arc(fx, fy - 0.85 * m, 0.14 * m, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#050608';
      ctx.lineWidth = Math.max(2.5, 0.09 * m);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx, fy - 0.72 * m);
      ctx.stroke();
    }

    // Sliding / Opening Metal Gate
    const openProg = clamp(scene.gateOpeningProgress ?? 0, 0, 1);
    const gateSlide = openProg * 1.45 * m;
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.fillRect(gateX - 1.4 * m + gateSlide, groundY - 2.6 * m, 2.2 * m, 2.6 * m);
    ctx.strokeRect(gateX - 1.4 * m + gateSlide, groundY - 2.6 * m, 2.2 * m, 2.6 * m);
  }
  ctx.restore();
}

function drawZombieUnit(
  ctx: CanvasRenderingContext2D,
  w: number,
  zombie: SimulatedZombieMember,
  charX: number,
  groundY: number,
  effectivePxPerMeter: number,
  scaleRef: WorldScaleReference,
  time: number,
  localT: number,
  isInterior: boolean,
  flashlightBoost: number,
  visualStyle: VisualStyleId,
  protagonistWorldMeters: number,
  panOffsetPx: number
) {
  const zx = worldMetersToScreenX(
    zombie.worldMetersX,
    protagonistWorldMeters,
    charX,
    effectivePxPerMeter,
    panOffsetPx
  );
  if (zx < -3 * effectivePxPerMeter || zx > w + 3 * effectivePxPerMeter) {
    return;
  }

  const depthScale = zombie.depthLayer === 'far' ? 0.58 : zombie.depthLayer === 'mid' ? 0.8 : 1.0;
  const zPxPerM = effectivePxPerMeter * depthScale;
  const seed = hashString(zombie.id);
  const phaseOffset = (seed % 100) * 0.07;
  const asym = ((seed % 7) - 3) * 0.22;
  const yOffPx =
    metersToPx(zombie.resolvedYOffsetMeters, effectivePxPerMeter) +
    zombie.laneDepthOffsetM * 0.22 * effectivePxPerMeter;

  const zBible: CharacterBible = {
    name: zombie.id,
    role: 'Zombie',
    strokeWidth: 4.8,
    heightScale: zombie.heightScale ?? (0.9 + ((seed % 20) - 10) * 0.01),
    bodyColor: zombie.depthLayer === 'far' ? '#14171D' : zombie.depthLayer === 'mid' ? '#0B0D12' : '#050608',
    outlineRimColor: '#7F1D1D',
    clothingStyle: 'tattered-coat',
    accessories: [],
    inventory: [],
    condition: zombie.behavior === 'limping' ? 'limping' : 'healthy',
    notes: '',
  };

  drawStickFigure(
    ctx,
    zx,
    groundY + yOffPx,
    zPxPerM,
    scaleRef,
    time + phaseOffset,
    zBible,
    zombie.resolvedAction,
    'fear',
    [],
    'none',
    isInterior,
    flashlightBoost,
    visualStyle,
    false,
    {
      camera: 'side-tracking',
      primaryObstacle: 'none',
      sfxCue: 'none',
      isHaltedAtObstacle:
        zombie.behavior === 'motionless' ||
        zombie.behavior === 'behind-door-glass' ||
        zombie.obstacleAction === 'brink-hold',
      isSirenPaused: false,
      stepOverLiftMeters: 0,
      hasWind: true,
      localT,
      walkedMeters: zombie.walkedMeters,
      motionBlend:
        zombie.behavior === 'motionless' || zombie.behavior === 'behind-door-glass' ? 0 : 1,
      facingDir: zombie.facingDir,
      jacketColor: zombie.clothingTint,
      headwear: seed % 5 === 0 ? 'hood' : seed % 4 === 0 ? 'cap' : 'none',
      strokeWidthScale: 0.96,
      isZombie: true,
      zombieReach: zombie.resolvedReach,
      zombieStumble: zombie.resolvedStumble,
      zombieJawOpen: zombie.jawOpen ?? zombie.behavior !== 'motionless',
      zombieGaitAsymmetry: asym,
      vaultProgress: zombie.resolvedAction === 'climbing-barrier' ? ((time * 1.1 + phaseOffset) % 1) : undefined,
      obstacleTopMeters: 0.85,
    }
  );
}

function drawMassiveHilltopSwarm(
  ctx: CanvasRenderingContext2D,
  w: number,
  charX: number,
  groundY: number,
  m: number,
  time: number,
  swarmCount: number
) {
  ctx.save();
  const count = Math.max(24, Math.min(80, swarmCount));
  const leftEdge = w * 0.02;
  const rightEdge = Math.max(w * 0.34, charX - 0.75 * m);
  const swarmSpan = Math.max(120, rightEdge - leftEdge);

  for (let i = 0; i < count; i++) {
    const lane = i % 4;
    const xBase = leftEdge + ((i * 83) % Math.round(swarmSpan));
    const xDrift = Math.sin(time * (1.2 + (i % 5) * 0.2) + i) * 9;
    const sx = xBase + xDrift;
    const sy = groundY + (0.25 + lane * 0.52) * m;
    const zm = m * (0.28 + lane * 0.11);
    const phase = time * (5.2 + (i % 4) * 0.9) + i * 1.7;
    const stepL = Math.sin(phase) * 0.2 * zm;
    const stepR = -stepL;
    const kneeL = Math.max(0, Math.cos(phase)) * 0.12 * zm;
    const kneeR = Math.max(0, -Math.cos(phase)) * 0.12 * zm;
    const lean = (0.14 + (i % 3) * 0.05) * zm;

    ctx.fillStyle = lane < 2 ? '#0B0D12' : '#050608';
    ctx.strokeStyle = lane < 2 ? '#0B0D12' : '#050608';
    ctx.lineWidth = Math.max(1.8, 0.085 * zm);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const hipY = sy - 0.82 * zm;
    const neckY = sy - 1.38 * zm;
    const headX = sx + lean * 1.25;
    const headY = sy - 1.54 * zm;

    // Articulated head, forward-lunging (+right) spine, bent knees, and asymmetrical reaching arms
    ctx.beginPath();
    ctx.arc(headX, headY, 0.14 * zm, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(sx, hipY);
    ctx.lineTo(sx + lean, neckY);
    ctx.moveTo(sx, hipY);
    ctx.lineTo(sx + stepL * 0.55 + 0.06 * zm, sy - 0.42 * zm - kneeL);
    ctx.lineTo(sx + stepL, sy);
    ctx.moveTo(sx, hipY);
    ctx.lineTo(sx + stepR * 0.55 + 0.06 * zm, sy - 0.42 * zm - kneeR);
    ctx.lineTo(sx + stepR, sy);
    const reachWave = Math.sin(phase * 0.8 + i) * 0.08 * zm;
    ctx.moveTo(sx + lean, neckY + 0.05 * zm);
    ctx.lineTo(sx + lean + 0.16 * zm, neckY + 0.14 * zm + reachWave);
    ctx.lineTo(sx + lean + 0.34 * zm, neckY + 0.06 * zm + reachWave);
    ctx.moveTo(sx + lean, neckY + 0.05 * zm);
    ctx.lineTo(sx + lean + 0.12 * zm, neckY + 0.2 * zm - reachWave);
    ctx.lineTo(sx + lean + 0.28 * zm, neckY + 0.18 * zm - reachWave);
    ctx.stroke();

    // Red mouth punctuating crowd facing right toward protagonist
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(headX + 0.06 * zm, headY + 0.04 * zm, Math.max(1.5, 0.055 * zm), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawWeatherParticles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  weather: WeatherParticleType,
  intensity: number,
  events: EnvironmentalEventType[]
) {
  const effectiveWeather: WeatherParticleType = events.includes('rain-puddles')
    ? 'rain'
    : events.includes('floating-embers')
    ? 'embers'
    : events.includes('dust-gusts')
    ? 'dust'
    : weather;

  if (effectiveWeather === 'none' || intensity <= 0.05) return;
  const count = Math.round(PARTICLE_POOL.length * clamp(intensity, 0.1, 1));
  ctx.save();

  for (let i = 0; i < count; i++) {
    const p = PARTICLE_POOL[i];
    if (effectiveWeather === 'rain') {
      const px = ((p.x * w - time * 190 * p.speed) % w + w) % w;
      const py = ((p.y * h + time * 580 * p.speed) % h + h) % h;
      ctx.strokeStyle = `rgba(186, 230, 253, ${p.alpha * 0.55})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 6, py + 16);
      ctx.stroke();
    } else if (effectiveWeather === 'snow') {
      const px = ((p.x * w - time * 55 * p.speed + Math.sin(time * 2 + p.phase) * 18) % w + w) % w;
      const py = ((p.y * h + time * 72 * p.speed) % h + h) % h;
      ctx.fillStyle = `rgba(241, 245, 249, ${p.alpha * 0.78})`;
      ctx.beginPath();
      ctx.arc(px, py, p.size * 1.1, 0, Math.PI * 2);
      ctx.fill();
    } else if (effectiveWeather === 'embers') {
      const px = ((p.x * w + Math.sin(time * 2.5 + p.phase) * 24) % w + w) % w;
      const py = ((p.y * h - time * 68 * p.speed) % h + h) % h;
      ctx.fillStyle = `rgba(251, 146, 60, ${p.alpha * 0.85})`;
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const px = ((p.x * w - time * 42 * p.speed) % w + w) % w;
      const py = ((p.y * h + Math.sin(time * 1.4 + p.phase) * 14) % h + h) % h;
      ctx.fillStyle =
        effectiveWeather === 'spores'
          ? `rgba(167, 243, 208, ${p.alpha * 0.55})`
          : `rgba(226, 205, 185, ${p.alpha * 0.45})`;
      ctx.beginPath();
      ctx.arc(px, py, p.size * 0.95, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawUniqueForegroundDebris(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scrollDistPx: number,
  camScale: number,
  sceneEnv: SceneEnvironmentSpec | undefined
) {
  const profile = sceneEnv?.rubbleProfile || 'none';
  if (profile === 'none' || camScale >= 2.5) return;

  const fScale = (height / 540) * Math.min(1.1, camScale * 0.55);
  const seed = sceneEnv?.layoutSeed || 17;
  const fgStep = 460 + (seed % 180);
  const fgOff = ((scrollDistPx * 1.32) % fgStep + fgStep) % fgStep;

  ctx.save();
  let slot = 0;
  for (let x = -fgOff; x < width + fgStep; x += fgStep) {
    slot++;
    // Only draw every other slot or varied positions so foreground never feels tiled
    if ((slot + seed) % 2 === 1 && profile !== 'fallen-timber') continue;
    ctx.fillStyle = '#141110';
    ctx.strokeStyle = '#07080B';
    ctx.lineWidth = 1.6;

    if (profile === 'fallen-timber') {
      ctx.fillStyle = '#231912';
      ctx.beginPath();
      ctx.roundRect(x, height - 24 * fScale, 150 * fScale, 26 * fScale, 6);
      ctx.fill();
      ctx.stroke();
    } else if (profile === 'tire-barricade') {
      ctx.fillStyle = '#0F1115';
      for (let t = 0; t < 2; t++) {
        ctx.beginPath();
        ctx.ellipse(x + (32 + t * 44) * fScale, height - 16 * fScale, 24 * fScale, 14 * fScale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (profile === 'crate-spill') {
      ctx.fillStyle = '#2A221B';
      ctx.fillRect(x + 16 * fScale, height - 34 * fScale, 42 * fScale, 34 * fScale);
      ctx.strokeRect(x + 16 * fScale, height - 34 * fScale, 42 * fScale, 34 * fScale);
    } else if (profile === 'twisted-girders') {
      ctx.strokeStyle = '#3F2D22';
      ctx.lineWidth = 5 * fScale;
      ctx.beginPath();
      ctx.moveTo(x + 12 * fScale, height);
      ctx.lineTo(x + 88 * fScale, height - 42 * fScale);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x, height);
      ctx.lineTo(x + 18 * fScale, height - 26 * fScale);
      ctx.lineTo(x + 64 * fScale, height - 34 * fScale);
      ctx.lineTo(x + 102 * fScale, height - 14 * fScale);
      ctx.lineTo(x + 132 * fScale, height);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (profile === 'rebar-mound') {
        ctx.strokeStyle = '#4A2C1D';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 42 * fScale, height - 30 * fScale);
        ctx.lineTo(x + 62 * fScale, height - 50 * fScale);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

export function renderStoryFrame(params: RenderStoryFrameParams): void {
  const {
    ctx,
    width,
    height,
    time,
    duration,
    world,
    characterBible,
    supportingCharacters = [],
    scenes,
    visualStyle,
    timeMarkers,
    audioEnvelope,
    showSubtitles,
  } = params;

  const worldState =
    params.worldState ||
    ensureWorldStateForProject({
      id: world.id,
      title: world.worldName,
      createdAt: 0,
      updatedAt: 0,
      visualStyle,
      aspectRatio: width >= height ? '16:9' : '9:16',
      outputQuality: '1080p',
      audioName: '',
      audioMimeType: 'audio/wav',
      duration,
      peaks: [],
      energyEnvelope: [],
      transcriptSegments: [],
      fullTranscript: '',
      worldBlueprint: world,
      characterBible,
      supportingCharacters,
      scenes,
      audioMix: {
        soundscapeId: 'wasteland-wind',
        customBgmName: '',
        bgmVolume: 0.3,
        bgmMuted: false,
        sfxVolume: 0.6,
        sfxMuted: false,
        narrationVolume: 1,
        narrationMuted: false,
        voiceFx: 'natural',
      },
      renderStatus: { status: 'idle', progress: 0, completedScenes: 0, totalScenes: scenes.length, updatedAt: 0 },
    });

  const { scene, index, localT } = findSceneAtTime(scenes, time);
  const sceneEnv = worldState.sceneEnvironments[scene.id];
  const sceneWorldObjects = sceneEnv
    ? worldState.objects.filter((o) => sceneEnv.objectIds.includes(o.id))
    : [];
  const district =
    world.districts.find((d) => d.id === scene.districtId) ||
    world.districts[index % Math.max(1, world.districts.length)];

  const scaleRef = resolveScaleReference(world.scaleReference);
  const basePxPerMeter = getBasePixelsPerMeter(height);
  const events: EnvironmentalEventType[] =
    scene.environmentalActivity && scene.environmentalActivity.length > 0
      ? scene.environmentalActivity
      : ['drifting-clouds', 'wind-grass'];

  const energy = sampleEnergy(audioEnvelope, time, duration);
  const otherCount = scene.otherCharacters?.length || 0;
  const isInterior = district.isInterior || scene.isInterior;

  const anchors = computeSceneTimelineAnchors(scenes, world.seed);
  const anchor = anchors[index] || {
    sceneStartWorldMeters: (world.seed % 97) * 2.5,
    sceneTotalWalkMeters: 0,
    sceneEndWorldMeters: (world.seed % 97) * 2.5,
  };
  const sceneStartWorldMeters = anchor.sceneStartWorldMeters;
  const sceneTotalWalkMeters = anchor.sceneTotalWalkMeters;
  const currentWalkInfo = computeSceneWalkSeconds(scene, localT);
  const currentSceneWalkMeters =
    currentWalkInfo.walkedSeconds * getActionMetersPerSecond(scene.action);
  const scrollMeters = sceneStartWorldMeters + currentSceneWalkMeters;

  const primaryObstacle = scene.obstacles[0] || 'none';
  const obsWorldMeters = resolveObstacleWorldMeters(
    scene,
    primaryObstacle,
    sceneStartWorldMeters,
    sceneTotalWalkMeters
  );
  const obstacleBoxes = buildSceneObstacleBoxes(
    scene,
    sceneWorldObjects,
    sceneStartWorldMeters,
    sceneTotalWalkMeters
  );
  const hordeSim = evaluateSceneHordeAtTime({
    scene,
    sceneIndex: index,
    totalScenes: scenes.length,
    localT,
    time,
    protagonistWorldMeters: scrollMeters,
    sceneStartWorldMeters,
    sceneTotalWalkMeters,
    isInterior,
    obstacleBoxes,
  });

  const cam = getCameraFraming(
    scene.camera,
    localT,
    time,
    scene.emotionalIntensity * (0.7 + energy * 0.6),
    width,
    height,
    {
      action: scene.action,
      encounterType: scene.encounterType,
      otherCount,
      emotionalState: scene.emotionalState,
      hasPursuingZombies:
        hordeSim.mode === 'pursuit-horde' ||
        Boolean(scene.zombies?.some((z) => z.distanceMeters < 0)),
    }
  );

  // Foreground metric scale (keeps exact real-world ratios between humans, vehicles, doors, and obstacles)
  const effectivePxPerMeter = basePxPerMeter * cam.worldScale;
  // Midground telephoto lens scale (keeps ruined city skyline visible behind close-ups and medium shots!)
  const midPxPerMeter = basePxPerMeter * (0.9 + Math.max(0, cam.worldScale - 1.0) * 0.28);
  const groundY = height * cam.groundYFrac;
  const scrollDistPx = metersToPx(scrollMeters, effectivePxPerMeter) + cam.panOffsetPx;
  const charX = width * cam.charScreenXFrac;
  const obsX = worldMetersToScreenX(
    obsWorldMeters,
    scrollMeters,
    charX,
    effectivePxPerMeter,
    cam.panOffsetPx
  );

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (Math.abs(cam.shakeX) > 0.25 || Math.abs(cam.shakeY) > 0.25) {
    const overscan = 1.035;
    ctx.translate(width * 0.5 + cam.shakeX, height * 0.5 + cam.shakeY);
    ctx.scale(overscan, overscan);
    ctx.translate(-width * 0.5, -height * 0.5);
  }

  // 1a. Static / Cached Horizon Sky & Sun Backdrop
  if (cam.isAnimatedCamera) {
    drawSkyBackdrop(ctx, width, height, groundY, world, district);
  } else {
    const qGround = Math.round(groundY);
    const cacheKey = `${world.id}:${district.id}:${width}x${height}:${qGround}:sky`;
    const backdrop = getCachedBackdrop(cacheKey, width, height, (octx, cw, ch) => {
      drawSkyBackdrop(octx, cw, ch, qGround, world, district);
    });
    if (backdrop) ctx.drawImage(backdrop, 0, 0);
    else drawSkyBackdrop(ctx, width, height, groundY, world, district);
  }

  // 1b. Far Horizon Parallax Layer (0.12x scrolling mountains, skylines & distant landmarks)
  drawFarParallaxLayer(
    ctx,
    width,
    height,
    groundY,
    scrollDistPx,
    world,
    district,
    visualStyle,
    scaleRef
  );

  // 2. Dynamic Living Sky: Drifting Clouds, Lightning, Smoke Plumes, Birds & Wildlife
  drawMovingCloudsAndLight(ctx, width, height, groundY, time, world, district, events);
  drawLivingSkyAndWildlife(
    ctx,
    width,
    height,
    groundY,
    midPxPerMeter,
    time,
    scrollDistPx,
    world,
    district,
    events,
    localT
  );

  // 3. Midground District-Specific Architecture & Elevated Highway Viaduct (0.40x-0.52x parallax)
  drawMidgroundByZone(
    ctx,
    width,
    groundY,
    midPxPerMeter,
    scrollDistPx,
    time,
    world,
    district,
    scene,
    visualStyle,
    scaleRef,
    events
  );

  // 3b. Atmospheric depth separation haze
  const hazeGrad = ctx.createLinearGradient(0, groundY - height * 0.3, 0, groundY + 4);
  hazeGrad.addColorStop(0, 'transparent');
  hazeGrad.addColorStop(1, world.atmosphere.fogColor);
  ctx.save();
  ctx.globalAlpha = 0.36;
  ctx.fillStyle = hazeGrad;
  ctx.fillRect(0, groundY - height * 0.3, width, height * 0.32);
  ctx.restore();

  let stepOverLiftMeters = 0;
  if (
    STEP_OVER_OBSTACLES.has(primaryObstacle) &&
    scene.action !== 'climbing-barrier' &&
    scene.action !== 'climbing-window' &&
    scene.action !== 'jumping' &&
    getActionMetersPerSecond(scene.action) > 0.05 &&
    Math.abs(obsX - charX) < 0.95 * effectivePxPerMeter
  ) {
    const u = 1 - Math.abs(obsX - charX) / (0.95 * effectivePxPerMeter);
    stepOverLiftMeters = Math.sin(u * Math.PI * 0.5) * 0.18;
  }

  // 4a. Near curb buildings (0.84x) & asphalt road surface + streetlights (1.0x)
  drawGroundAndRoadSurface(
    ctx,
    width,
    height,
    groundY,
    effectivePxPerMeter,
    scrollDistPx,
    time,
    world,
    district,
    scene,
    sceneEnv,
    scaleRef,
    events
  );

  const charState = getCharacterStateAtScene(characterBible, scenes, index);
  const bibleForScene: CharacterBible = {
    ...characterBible,
    condition: charState.condition,
  };
  const mood = getMoodAdjustments(scene.lightingMood);
  const hasWind = events.includes('wind-grass') || events.includes('dust-gusts');

  // 4b. Far-Plane & Back-Lane Midground Pursuers (drawn behind parked vehicles & road wrecks)
  for (const z of hordeSim.members) {
    if (z.depthLayer === 'far' || (z.depthLayer === 'mid' && z.laneDepthOffsetM <= 0)) {
      drawZombieUnit(
        ctx,
        width,
        z,
        charX,
        groundY,
        effectivePxPerMeter,
        scaleRef,
        time,
        localT,
        isInterior,
        mood.flashlightBoost,
        visualStyle,
        scrollMeters,
        cam.panOffsetPx
      );
    }
  }

  // 4c. Static World Vehicles, Obstacles & Scene Set Pieces (fixed in worldMetersX, never glued to charX)
  drawWorldVehiclesAndObstacles(
    ctx,
    width,
    height,
    groundY,
    effectivePxPerMeter,
    time,
    district,
    scene,
    sceneWorldObjects,
    scaleRef,
    obsX,
    charX,
    scrollMeters,
    sceneStartWorldMeters,
    sceneTotalWalkMeters,
    cam.panOffsetPx,
    world.atmosphere.skyHorizon
  );

  drawSceneSetPiece(
    ctx,
    width,
    height,
    groundY,
    effectivePxPerMeter,
    scaleRef,
    scene,
    sceneEnv,
    sceneWorldObjects,
    charX,
    scrollMeters,
    sceneStartWorldMeters,
    sceneTotalWalkMeters,
    obsWorldMeters,
    obsX,
    cam.panOffsetPx,
    time,
    localT
  );

  // Massive Hilltop Valley Swarm (Chapter 13) flanking strictly from the left road behind him
  if (scene.hordeSwarmCount && scene.hordeSwarmCount > 0) {
    drawMassiveHilltopSwarm(
      ctx,
      width,
      charX,
      groundY,
      effectivePxPerMeter,
      time,
      scene.hordeSwarmCount
    );
  }

  // 4d. Front-Lane Midground Zombies weaving past/around obstacles
  for (const z of hordeSim.members) {
    if (z.depthLayer === 'mid' && z.laneDepthOffsetM > 0) {
      drawZombieUnit(
        ctx,
        width,
        z,
        charX,
        groundY,
        effectivePxPerMeter,
        scaleRef,
        time,
        localT,
        isInterior,
        mood.flashlightBoost,
        visualStyle,
        scrollMeters,
        cam.panOffsetPx
      );
    }
  }

  // 5a. Supporting Characters (when present in encounters)
  if (otherCount > 0) {
    drawSupportingCharacters(
      ctx,
      scene,
      supportingCharacters,
      charX,
      groundY,
      effectivePxPerMeter,
      scaleRef,
      time,
      localT,
      bibleForScene.outlineRimColor,
      isInterior,
      mood.flashlightBoost,
      visualStyle,
      hasWind,
      scrollMeters
    );
  }

  // 5b. Bicycle Continuity (riding, crashing, lying broken next to him, or fixed on road behind)
  const bikeState = scene.bicycleState || 'none';
  const bikeAngle = scrollMeters / 0.34;
  if (bikeState !== 'none') {
    const bikeX =
      bikeState === 'abandoned-behind'
        ? worldMetersToScreenX(
            sceneStartWorldMeters - 1.55,
            scrollMeters,
            charX,
            effectivePxPerMeter,
            cam.panOffsetPx
          )
        : bikeState === 'broken-ground'
        ? charX + 0.55 * effectivePxPerMeter
        : charX;
    drawBicycle(
      ctx,
      bikeX,
      groundY,
      effectivePxPerMeter * clamp(bibleForScene.heightScale, 0.72, 1.14),
      bikeState,
      localT,
      bikeAngle,
      1
    );
  }

  // 5c. Main Protagonist (1.75m Pure Black Stick Figure with Backpack)
  const isDialogue = scene.encounterType === 'conversation' || scene.encounterType === 'separation';
  const isHelpingNow =
    (scene.encounterType === 'helping' ||
      scene.protagonistInteraction === 'kneel-examine' ||
      scene.protagonistInteraction === 'offer-supplies' ||
      scene.protagonistInteraction === 'free-trapped') &&
    localT >= 0.28;
  const isDangerousStepBack =
    (scene.encounterType === 'dangerous' || scene.protagonistInteraction === 'reluctant-leave') && localT >= 0.45;
  let protagonistAction: CharacterAction =
    scene.protagonistInteraction === 'reluctant-leave' && localT >= 0.55
      ? 'running'
      : isHelpingNow
      ? 'crouching'
      : scene.action;

  // Grounded obstacle traversal: only trigger climbing-barrier / jumping vault kinematics when
  // physically crossing the obstacle box — stay 100% grounded running before & after!
  const dxObsMeters = obsWorldMeters - scrollMeters;
  let vaultProgress: number | undefined;
  let obstacleTopMeters: number | undefined;

  if (protagonistAction === 'climbing-barrier') {
    const climbHalfSpanM = 1.25;
    if (Math.abs(dxObsMeters) <= climbHalfSpanM) {
      vaultProgress = clamp((climbHalfSpanM - dxObsMeters) / (climbHalfSpanM * 2), 0, 1);
      obstacleTopMeters = primaryObstacle === 'concrete-barrier' ? 0.96 : 0.88;
    } else {
      protagonistAction = 'running';
    }
  } else if (protagonistAction === 'jumping') {
    if (primaryObstacle !== 'none') {
      const jumpHalfSpanM = 1.45;
      if (Math.abs(dxObsMeters) <= jumpHalfSpanM) {
        vaultProgress = clamp((jumpHalfSpanM - dxObsMeters) / (jumpHalfSpanM * 2), 0, 1);
      } else {
        protagonistAction = 'running';
      }
    } else {
      vaultProgress = clamp((localT - 0.15) / 0.7, 0, 1);
    }
  } else if (protagonistAction === 'climbing-window') {
    vaultProgress = clamp((localT - 0.12) / 0.72, 0, 1);
    obstacleTopMeters = 1.12;
  }

  drawStickFigure(
    ctx,
    isDangerousStepBack ? charX - metersToPx(0.45, effectivePxPerMeter) : charX,
    groundY,
    effectivePxPerMeter,
    scaleRef,
    time,
    bibleForScene,
    protagonistAction,
    scene.emotionalState,
    charState.accessories,
    scene.carriedProp,
    isInterior,
    mood.flashlightBoost,
    visualStyle,
    cam.isRearView,
    {
      camera: scene.camera,
      primaryObstacle,
      sfxCue: scene.sfxCue,
      isHaltedAtObstacle: currentWalkInfo.isHaltedAtObstacle,
      isSirenPaused: currentWalkInfo.isSirenPaused,
      stepOverLiftMeters,
      hasWind,
      localT,
      walkedMeters: scrollMeters,
      motionBlend: currentWalkInfo.speedFactor,
      isTalking: isDialogue && (scene.encounterType === 'conversation' || localT < 0.35),
      isKneelingHelp: isHelpingNow,
      isLookingAtPerson: otherCount > 0,
      lookBehind: scene.lookBehind || scene.protagonistInteraction === 'hesitate-zombies',
      headLowered: scene.headLowered,
      looseBackpackStrap: Boolean(scene.looseBackpackStrap || charState.looseBackpackStrap),
      interactionMode: scene.protagonistInteraction,
      vaultProgress,
      obstacleTopMeters,
    }
  );

  // 5d. Near-depth Zombies drawn in foreground interaction plane
  for (const z of hordeSim.members) {
    if (z.depthLayer === 'near') {
      drawZombieUnit(
        ctx,
        width,
        z,
        charX,
        groundY,
        effectivePxPerMeter,
        scaleRef,
        time,
        localT,
        isInterior,
        mood.flashlightBoost,
        visualStyle,
        scrollMeters,
        cam.panOffsetPx
      );
    }
  }

  // 6. Non-repeating Foreground Debris (driven by sceneEnv.rubbleProfile)
  if (visualStyle !== 'classic-minimalist') {
    drawUniqueForegroundDebris(ctx, width, height, scrollDistPx, cam.worldScale, sceneEnv);
  }

  // 7. Weather & Debris Particles
  drawWeatherParticles(
    ctx,
    width,
    height,
    time,
    world.atmosphere.weather,
    world.atmosphere.weatherIntensity,
    events
  );

  ctx.restore();

  // 8. Mood Color Grading, Vignette & Scene Transition Fades
  ctx.save();
  ctx.fillStyle = mood.overlayColor;
  ctx.globalAlpha = mood.overlayAlpha;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;

  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.36,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  vig.addColorStop(0, 'transparent');
  vig.addColorStop(1, `rgba(0, 0, 0, ${mood.vignetteStrength * 0.72})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  const elapsedInScene = time - scene.startTime;
  const remainingInScene = scene.endTime - time;
  if (index > 0 && elapsedInScene < 0.45 && scene.transition !== 'cut') {
    const a = 1 - elapsedInScene / 0.45;
    ctx.fillStyle = `rgba(0, 0, 0, ${clamp(a * 0.85, 0, 1)})`;
    ctx.fillRect(0, 0, width, height);
  } else if (remainingInScene < 0.35 && scene.transition === 'fade-black') {
    const a = 1 - remainingInScene / 0.35;
    ctx.fillStyle = `rgba(0, 0, 0, ${clamp(a * 0.85, 0, 1)})`;
    ctx.fillRect(0, 0, width, height);
  }

  // 9. Independent Synchronized 4-Second Cinematic Time Marker Overlay Layer
  drawTimeMarkerOverlay(ctx, width, height, time, timeMarkers);

  // 10. Optional Narration Subtitle Overlay
  if (showSubtitles && scene.narrationExcerpt && !scene.endTitleCard) {
    const fontSize = Math.max(14, Math.round(height * 0.03));
    ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    const maxW = width * 0.82;
    const text =
      scene.narrationExcerpt.length > 130
        ? `${scene.narrationExcerpt.slice(0, 127)}...`
        : scene.narrationExcerpt;

    const metrics = ctx.measureText(text);
    const pillW = Math.min(maxW, metrics.width + 32);
    ctx.fillStyle = 'rgba(10, 12, 16, 0.78)';
    ctx.beginPath();
    ctx.roundRect((width - pillW) / 2, height - fontSize * 2.5, pillW, fontSize * 1.7, 6);
    ctx.fill();
    ctx.fillStyle = '#F1F3F5';
    ctx.fillText(text, width / 2, height - fontSize * 1.35, maxW - 16);
  }

  // 11. End Cliffhanger Cut to Black ("TO BE CONTINUED...")
  if (scene.endTitleCard) {
    const cardAlpha = easeInOut(clamp(localT * 3.5, 0, 1));
    ctx.fillStyle = `rgba(0, 0, 0, ${cardAlpha})`;
    ctx.fillRect(0, 0, width, height);
    if (cardAlpha > 0.35) {
      const titlePx = Math.max(20, Math.round(height * 0.056));
      ctx.globalAlpha = clamp((cardAlpha - 0.35) / 0.65, 0, 1);
      ctx.font = `700 ${titlePx}px "Bricolage Grotesque", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#F1F3F5';
      ctx.fillText(scene.endTitleCard, width * 0.5, height * 0.5);
      ctx.globalAlpha = 1;
    }
  }

  ctx.restore();
}
