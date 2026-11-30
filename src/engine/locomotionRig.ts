import type {
  CarriedProp,
  CharacterAccessory,
  CharacterAction,
  CharacterBible,
  EmotionalState,
  ObstacleType,
  ProtagonistInteractionMode,
  SurvivorEncounterBehavior,
} from '../types/studio';

export interface Vec2 {
  x: number;
  y: number;
}

export interface LegJointChain {
  hip: Vec2;
  knee: Vec2;
  ankle: Vec2;
  toe: Vec2;
  thighAngle: number;
  shinAngle: number;
  footAngle: number;
  isStance: boolean;
}

export interface ArmJointChain {
  shoulder: Vec2;
  elbow: Vec2;
  wrist: Vec2;
  handTip: Vec2;
  upperArmAngle: number;
  foreArmAngle: number;
  elbowBendRad: number;
  wristAngle: number;
}

export interface SolvedCharacterPose {
  pelvis: Vec2;
  chest: Vec2;
  neck: Vec2;
  head: Vec2;
  headRadius: number;
  lean: number;
  legL: LegJointChain;
  legR: LegJointChain;
  armL: ArmJointChain;
  armR: ArmJointChain;
  groundY: number;
  gaitPhase: number;
  isLocomotion: boolean;
  locomotionMode:
    | 'walk'
    | 'run'
    | 'sprint'
    | 'injured-walk'
    | 'exhausted-walk'
    | 'crawl'
    | 'climb'
    | 'swim'
    | 'idle'
    | 'crouch'
    | 'sit'
    | 'sleep'
    | 'jump'
    | 'fall'
    | 'slide'
    | 'cycle'
    | 'bike-crash'
    | 'inspect-bike'
    | 'climb-barrier'
    | 'climb-window'
    | 'rest-knees'
    | 'signal';
  boneLengths: {
    thigh: number;
    shin: number;
    foot: number;
    upperArm: number;
    foreArm: number;
    hand: number;
    torso: number;
  };
  qualityReport: LocomotionQualityReport;
}

export interface LocomotionQualityReport {
  passed: boolean;
  armsMoving: boolean;
  armsOppositeLegs: boolean;
  elbowsBendingNaturally: boolean;
  handsFollowForearms: boolean;
  torsoMovingSubtly: boolean;
  weightTransferring: boolean;
  groundContactBelievable: boolean;
  humanNotRobotic: boolean;
  autoCorrected: boolean;
  notes: string[];
}

export interface SolvePoseParams {
  x: number;
  figureGroundY: number;
  m: number; // scaled pixels per human meter
  time: number;
  speedMps: number;
  walkedMeters?: number; // ground-locked cumulative travel distance for zero foot sliding
  motionBlend?: number; // 0..1 smooth transition between standing and locomotion
  localT?: number; // 0..1 normalized scene progress for multi-phase events (crash, barrier, window)
  action: CharacterAction;
  emotion?: EmotionalState;
  condition: CharacterBible['condition'];
  accessories: CharacterAccessory[];
  carriedProp: CarriedProp;
  isInterior: boolean;
  flashlightBoost: number;
  isRearView: boolean;
  facingDir: 1 | -1;
  isHaltedAtObstacle: boolean;
  isSirenPaused: boolean;
  isTalking: boolean;
  talkPhaseOffset: number;
  isKneelingHelp: boolean;
  isLookingAtPerson: boolean;
  isHostile: boolean;
  primaryObstacle: ObstacleType;
  cameraTiltUp: boolean;
  lookBehind?: boolean;
  headLowered?: boolean;
  isZombie?: boolean;
  zombieReach?: number;
  zombieStumble?: boolean;
  zombieGaitAsymmetry?: number;
  interactionMode?: ProtagonistInteractionMode;
  survivorBehavior?: SurvivorEncounterBehavior;
  vaultProgress?: number; // 0..1 progress strictly across physical obstacle contact span
  obstacleTopMeters?: number; // height of barrier/sill in meters for grounded hand brace
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function hermite(p0: number, p1: number, m0: number, m1: number, t: number): number {
  const u = clamp(t, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * p0 +
    (u3 - 2 * u2 + u) * m0 +
    (-2 * u3 + 3 * u2) * p1 +
    (u3 - u2) * m1
  );
}

function wrap01(v: number): number {
  const r = v % 1;
  return r < 0 ? r + 1 : r;
}

/**
 * Smoothly warps cycle u in [0, 1) so [0, stanceFrac] maps to [-pi/2, +pi/2]
 * and [stanceFrac, 1] maps to [+pi/2, +3pi/2]. Keeps arm reversal locked to leg
 * heel-strike (u=0) and toe-off (u=stanceFrac) in both 60/40 walking and 32/68 sprinting.
 */
function warpStanceSwingPhase(uRaw: number, stanceFrac: number): number {
  const u = wrap01(uRaw);
  const sf = clamp(stanceFrac, 0.25, 0.75);
  if (u <= sf) {
    return -Math.PI * 0.5 + (u / sf) * Math.PI;
  }
  return Math.PI * 0.5 + ((u - sf) / (1 - sf)) * Math.PI;
}

function normalizeAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function getStrideLengthForAction(
  action: CharacterAction,
  isInjured: boolean,
  isExhausted: boolean
): number {
  if (action === 'fast-cycling') return 2.14; // wheel circumference ~2.14m
  if (action === 'cycling') return 2.14;
  if (action === 'sprinting' || action === 'escaping-danger') return 2.96;
  if (action === 'running') return 2.34;
  if (action === 'injured-walking' || (action === 'walking' && isInjured)) return 0.98;
  if (action === 'exhausted-walking' || (action === 'walking' && isExhausted)) return 1.12;
  if (action === 'carrying') return 1.24;
  return 1.32; // natural 0.66m step x 2 = 1.32m stride (~132 steps/min at 1.45 m/s)
}

function getCycleSpeedForAction(
  action: CharacterAction,
  isInjured: boolean,
  isExhausted: boolean
): number {
  if (action === 'fast-cycling') return 14.5;
  if (action === 'cycling') return 9.6;
  if (action === 'sprinting' || action === 'escaping-danger') return 11.46;
  if (action === 'running') return 10.2;
  if (action === 'injured-walking' || (action === 'walking' && isInjured)) return 5.45;
  if (action === 'exhausted-walking' || (action === 'walking' && isExhausted)) return 5.33;
  if (action === 'carrying') return 6.4;
  if (action === 'crawling') return 4.6;
  if (action === 'climbing' || action === 'climbing-ladders' || action === 'climbing-barrier' || action === 'climbing-window') return 4.8;
  if (action === 'swimming') return 5.4;
  return 6.9; // 1.45 m/s / 1.32 m * 2*pi
}

/**
 * Analytical 2-bone Inverse Kinematics solver in the character's sagittal plane.
 * Guarantees natural forward knee flexion, zero hyperextension snap, and exact bone lengths.
 */
function solveTwoBoneLegIK(
  hip: Vec2,
  ankleSagittalX: number,
  ankleSagittalY: number,
  thighLen: number,
  shinLen: number,
  dir: number
): { knee: Vec2; ankle: Vec2; thighAngle: number; shinAngle: number } {
  const maxReach = (thighLen + shinLen) * 0.9975;
  const minReach = Math.abs(thighLen - shinLen) + 0.04 * (thighLen + shinLen);

  let dx = ankleSagittalX;
  let dy = ankleSagittalY;
  const rawDist = Math.hypot(dx, dy);
  let dist = clamp(rawDist, minReach, maxReach);
  if (rawDist > maxReach && rawDist > 1e-5) {
    const scale = maxReach / rawDist;
    dx *= scale;
    dy *= scale;
    dist = maxReach;
  } else if (rawDist < minReach && rawDist > 1e-5) {
    const scale = minReach / rawDist;
    dx *= scale;
    dy *= scale;
    dist = minReach;
  }

  const baseAngle = Math.atan2(dx, Math.max(1e-4, dy));
  const cosAlpha = clamp(
    (thighLen * thighLen + dist * dist - shinLen * shinLen) / (2 * thighLen * dist),
    -1,
    1
  );
  const alpha = Math.acos(cosAlpha);

  // Human knees always flex forward (+dx in sagittal plane)
  const thighAngle = baseAngle + alpha;
  const kneeSagX = Math.sin(thighAngle) * thighLen;
  const kneeSagY = Math.cos(thighAngle) * thighLen;
  const shinAngle = Math.atan2(dx - kneeSagX, dy - kneeSagY);

  return {
    knee: { x: hip.x + kneeSagX * dir, y: hip.y + kneeSagY },
    ankle: { x: hip.x + dx * dir, y: hip.y + dy },
    thighAngle,
    shinAngle,
  };
}

interface FootKinematicsSample {
  ankleRelX: number; // sagittal X relative to hip (in pixels)
  ankleLift: number; // height of ankle above resting sole clearance (in pixels, >= 0)
  footAngle: number; // 0 = flat, < 0 = toes pitched up (heel strike), > 0 = heel lifted (push-off)
  isStance: boolean;
}

/**
 * Evaluates natural human walking foot trajectory over normalized cycle u in [0, 1):
 * - u = 0.00: Heel strike (toes pitched up, heel touches ground)
 * - u in [0, 0.10]: Loading response (heel rolls smoothly to flat foot)
 * - u in [0.10, 0.38]: Mid-stance (flat foot planted, linear backward ground travel)
 * - u in [0.38, 0.60]: Terminal stance / push-off (toe stays planted while heel peels upward!)
 * - u in (0.60, 1.00): Swing phase (natural knee-bent ground clearance arc & soft heel deceleration)
 */
function sampleNaturalWalkFoot(
  uRaw: number,
  stepHalfSpan: number,
  footLen: number,
  m: number,
  isExhausted: boolean,
  isInjuredSide: boolean,
  stanceFraction: number
): FootKinematicsSample {
  const u = wrap01(uRaw);
  const frontReach = isInjuredSide ? stepHalfSpan * 0.68 : stepHalfSpan * 1.02;
  const backReach = isInjuredSide ? -stepHalfSpan * 0.92 : -stepHalfSpan * 0.98;
  const totalSpan = frontReach - backReach;

  const swingLiftPeak = (isExhausted ? 0.068 : isInjuredSide ? 0.072 : 0.112) * m;
  const maxPushOffAngle = isExhausted ? 0.28 : isInjuredSide ? 0.24 : 0.46;
  const heelStrikePitch = isExhausted ? -0.13 : isInjuredSide ? -0.10 : -0.23;

  const heelRockEnd = 0.10;
  const heelLiftStart = stanceFraction * 0.64; // ~0.384 for 0.60 stance

  if (u <= stanceFraction) {
    const s = u / stanceFraction;
    // Slight natural deceleration at initial contact, steady linear ground-locked travel through stance
    const linearX = lerp(frontReach, backReach, s);
    const ankleRelX = linearX;

    let footAngle = 0;
    let ankleLift = 0;

    if (u < heelRockEnd) {
      const rockT = easeOutCubic(u / heelRockEnd);
      footAngle = lerp(heelStrikePitch, 0, rockT);
      ankleLift = 0; // heel sits on ground while forefoot rolls down
    } else if (u > heelLiftStart) {
      const pushT = smoothstep((u - heelLiftStart) / (stanceFraction - heelLiftStart));
      footAngle = lerp(0, maxPushOffAngle, pushT);
      // Toe stays planted on groundY while ankle lifts vertically as heel peels up!
      ankleLift = Math.sin(footAngle) * footLen * 0.86;
    }

    return { ankleRelX, ankleLift, footAngle, isStance: true };
  }

  // Swing Phase (u in (stanceFraction, 1))
  const w = (u - stanceFraction) / (1 - stanceFraction);
  // Smooth Hermite swing: brief trailing follow-through at toe-off, natural mid-swing acceleration, soft heel landing
  const swingT = hermite(0, 1, 0.22, 0.32, w);
  const ankleRelX = lerp(backReach, frontReach, swingT);

  const pushOffEndLift = Math.sin(maxPushOffAngle) * footLen * 0.86;
  const baseLiftDecay = lerp(pushOffEndLift, 0, smoothstep(w));
  const clearanceArc = Math.pow(Math.sin(w * Math.PI), 0.92) * swingLiftPeak;
  const ankleLift = baseLiftDecay + clearanceArc;

  // Foot smoothly recovers from plantarflexion (toe-off) -> slight mid-swing dorsiflexion (toe clearance) -> heel-strike pitch
  const footAngle =
    lerp(maxPushOffAngle, heelStrikePitch, smoothstep(w)) - Math.sin(w * Math.PI) * 0.14;

  // Keep totalSpan referenced cleanly
  void totalSpan;

  return { ankleRelX, ankleLift, footAngle, isStance: false };
}

/**
 * Evaluates natural human running / sprinting foot trajectory:
 * - Shorter stance (~32-38% of cycle) creating true double-float flight phases
 * - Forefoot/midfoot strike, spring-mass stance absorption, explosive toe drive
 * - High heel recovery kick during swing for realistic running silhouette
 */
function sampleNaturalRunFoot(
  uRaw: number,
  stepHalfSpan: number,
  footLen: number,
  m: number,
  isSprint: boolean
): FootKinematicsSample {
  const u = wrap01(uRaw);
  const stanceFrac = isSprint ? 0.32 : 0.38;
  const frontReach = stepHalfSpan * (isSprint ? 0.82 : 0.86);
  const backReach = -stepHalfSpan * (isSprint ? 1.18 : 1.12);
  const swingLiftPeak = (isSprint ? 0.34 : 0.25) * m;
  const maxPushOffAngle = isSprint ? 0.56 : 0.48;
  const strikePitch = isSprint ? -0.06 : -0.12;

  if (u <= stanceFrac) {
    const s = u / stanceFrac;
    const ankleRelX = lerp(frontReach, backReach, s);
    let footAngle = 0;
    let ankleLift = 0;

    if (s < 0.22) {
      footAngle = lerp(strikePitch, 0, easeOutCubic(s / 0.22));
    } else if (s > 0.48) {
      const pushT = smoothstep((s - 0.48) / 0.52);
      footAngle = lerp(0, maxPushOffAngle, pushT);
      ankleLift = Math.sin(footAngle) * footLen * 0.86;
    }

    return { ankleRelX, ankleLift, footAngle, isStance: true };
  }

  const w = (u - stanceFrac) / (1 - stanceFrac);
  const swingT = hermite(0, 1, 0.16, 0.24, w);
  const ankleRelX = lerp(backReach, frontReach, swingT);

  const pushOffEndLift = Math.sin(maxPushOffAngle) * footLen * 0.86;
  // Peak heel kick happens earlier in swing (~w=0.38) then sweeps forward toward ground strike
  const kickWave = Math.sin(Math.pow(w, 0.78) * Math.PI);
  const ankleLift = lerp(pushOffEndLift, 0, smoothstep(w)) + kickWave * swingLiftPeak;

  const footAngle =
    lerp(maxPushOffAngle, strikePitch, smoothstep(w)) - Math.sin(w * Math.PI) * 0.12;

  return { ankleRelX, ankleLift, footAngle, isStance: false };
}

function solveCorePose(params: SolvePoseParams, disableHandOverrides: boolean): SolvedCharacterPose {
  const {
    x,
    figureGroundY,
    m,
    time,
    speedMps,
    walkedMeters,
    motionBlend = 1.0,
    localT = 0.5,
    action,
    emotion,
    condition = 'healthy',
    accessories = [],
    carriedProp = 'none',
    isInterior,
    flashlightBoost,
    isRearView,
    facingDir,
    isHaltedAtObstacle,
    isSirenPaused,
    isTalking,
    talkPhaseOffset,
    isKneelingHelp,
    isLookingAtPerson,
    isHostile,
    primaryObstacle,
    cameraTiltUp,
    lookBehind = false,
    headLowered = false,
    isZombie = false,
    zombieReach = 0,
    zombieStumble = false,
    zombieGaitAsymmetry = 0,
    interactionMode,
    survivorBehavior,
    vaultProgress,
    obstacleTopMeters,
  } = params;

  const isInjured =
    condition === 'injured' || condition === 'limping' || action === 'injured-walking';
  const isExhausted =
    action === 'exhausted-walking' ||
    action === 'resting-knees' ||
    condition === 'fatigued' ||
    emotion === 'exhaustion' ||
    emotion === 'grief';

  const blend = clamp(motionBlend, 0, 1);
  const isMoving = speedMps > 0.05 && blend > 0.03 && !isHaltedAtObstacle && !isSirenPaused;
  const dir = (isRearView ? 0.25 : 1.0) * facingDir;

  // Classify locomotion mode cleanly
  let mode: SolvedCharacterPose['locomotionMode'] = 'idle';
  if (action === 'cycling' || action === 'fast-cycling') mode = 'cycle';
  else if (action === 'bike-crash') mode = 'bike-crash';
  else if (action === 'inspecting-bike') mode = 'inspect-bike';
  else if (action === 'climbing-barrier') mode = 'climb-barrier';
  else if (action === 'climbing-window') mode = 'climb-window';
  else if (action === 'resting-knees') mode = 'rest-knees';
  else if (action === 'signaling' || survivorBehavior === 'rooftop-waver' || survivorBehavior === 'calling-for-help') mode = 'signal';
  else if (action === 'sleeping') mode = 'sleep';
  else if (action === 'sitting' || survivorBehavior === 'injured-by-vehicle' || survivorBehavior === 'exhausted-wall-sit' || survivorBehavior === 'trapped-in-car') mode = 'sit';
  else if (isKneelingHelp || interactionMode === 'kneel-examine' || interactionMode === 'offer-supplies' || interactionMode === 'free-trapped' || action === 'crouching' || action === 'hiding' || survivorBehavior === 'child-hiding') mode = 'crouch';
  else if (action === 'jumping') mode = 'jump';
  else if (action === 'falling') mode = 'fall';
  else if (action === 'sliding') mode = 'slide';
  else if (action === 'crawling') mode = 'crawl';
  else if (action === 'climbing' || action === 'climbing-ladders') mode = 'climb';
  else if (action === 'swimming') mode = 'swim';
  else if (isMoving) {
    if (action === 'sprinting' || action === 'escaping-danger') mode = 'sprint';
    else if (action === 'running') mode = 'run';
    else if (isInjured) mode = 'injured-walk';
    else if (isExhausted) mode = 'exhausted-walk';
    else mode = 'walk';
  }

  const isBipedalGait =
    mode === 'walk' ||
    mode === 'run' ||
    mode === 'sprint' ||
    mode === 'injured-walk' ||
    mode === 'exhausted-walk';

  const strideLenMeters = getStrideLengthForAction(action, isInjured, isExhausted);
  const cycleSpeed = isMoving ? getCycleSpeedForAction(action, isInjured, isExhausted) : 1.75;

  // Ground-locked gait phase when walkedMeters is provided (zero foot skating!)
  const gaitPhase =
    (isBipedalGait || mode === 'cycle') && typeof walkedMeters === 'number' && Number.isFinite(walkedMeters)
      ? (walkedMeters / strideLenMeters) * Math.PI * 2 * (mode === 'cycle' ? 1.35 : 1.0)
      : time * cycleSpeed;

  const uCycle = wrap01(gaitPhase / (Math.PI * 2));

  // Subtle low-frequency human micro-variation (~2% organic cadence breath, never robotic)
  const organicBreath = Math.sin(time * 2.15) * 0.014 + Math.cos(time * 0.9) * 0.01;

  // Bone proportions strictly anchored to human meter scale `m`
  const boneLengths = {
    thigh: 0.445 * m,
    shin: 0.435 * m,
    foot: 0.145 * m,
    upperArm: 0.305 * m,
    foreArm: 0.285 * m,
    hand: 0.105 * m,
    torso: 0.575 * m,
  };
  const ankleSoleClearance = 0.042 * m;

  // Pack weight counterbalance: heavy backpack subtly leans torso forward
  const hasBackpack = accessories.includes('backpack');
  const packLean = hasBackpack ? 0.042 : 0;

  let bodyDrop = 0;
  let sitDrop = 0;
  let jumpLift = 0;
  let baseLean = 0.045 + packLean;
  let shoulderSlouch = 0;

  if (mode === 'cycle') {
    // Seated comfortably on bicycle saddle (~0.94m above ground) leaning slightly forward toward handlebars
    sitDrop = -0.055 * m;
    baseLean = action === 'fast-cycling' ? 0.56 : 0.42;
  } else if (mode === 'bike-crash') {
    const impact = clamp(localT * 1.45, 0, 1);
    const recover = clamp((localT - 0.72) / 0.28, 0, 1);
    bodyDrop = lerp(0.18 * m, 0.78 * m, smoothstep(impact)) * (1 - recover * 0.45);
    baseLean = lerp(0.45, 1.15, smoothstep(impact)) * (1 - recover * 0.35);
  } else if (mode === 'inspect-bike') {
    bodyDrop = 0.22 * m;
    baseLean = 0.44;
  } else if (mode === 'climb-barrier') {
    const v = clamp(vaultProgress ?? localT, 0, 1);
    const barrierH = obstacleTopMeters ?? 0.92;
    if (v < 0.28) {
      // Stage 1: Approach with trailing foot grounded while torso leans & hand plants on barrier top
      const p = smoothstep(v / 0.28);
      jumpLift = lerp(0, 0.12 * m, p);
      bodyDrop = lerp(0.08 * m, 0.02 * m, p);
      baseLean = lerp(0.24, 0.44, p);
    } else if (v < 0.72) {
      // Stage 2: Weight over braced hands; pelvis clears barrier height naturally (never floating high in air!)
      const u = (v - 0.28) / 0.44;
      const arc = Math.sin(u * Math.PI);
      jumpLift = 0.12 * m + arc * Math.min(0.46, barrierH * 0.48) * m;
      baseLean = 0.44 + arc * 0.14;
    } else {
      // Stage 3: Grounded landing with knee impact absorption
      const landU = (v - 0.72) / 0.28;
      jumpLift = lerp(0.12 * m, 0, smoothstep(Math.min(1, landU * 1.4)));
      bodyDrop = Math.sin(landU * Math.PI) * 0.16 * m;
      baseLean = lerp(0.38, 0.24, landU);
    }
  } else if (mode === 'climb-window') {
    // Climb onto sill -> step through frame -> drop & bend knees cleanly onto ground
    const v = clamp(vaultProgress ?? localT, 0, 1);
    if (v < 0.32) {
      const p = smoothstep(v / 0.32);
      jumpLift = lerp(0, 0.24 * m, p);
      bodyDrop = 0.14 * m;
      baseLean = 0.48;
    } else if (v < 0.68) {
      const u = (v - 0.32) / 0.36;
      jumpLift = lerp(0.24 * m, 0.34 * m, Math.sin(u * Math.PI));
      bodyDrop = 0.16 * m;
      baseLean = lerp(0.48, 0.34, u);
    } else {
      const landT = (v - 0.68) / 0.32;
      jumpLift = lerp(0.22 * m, 0, smoothstep(Math.min(1, landT * 1.6)));
      bodyDrop = Math.sin(landT * Math.PI) * 0.22 * m;
      baseLean = lerp(0.32, 0.18, landT);
    }
  } else if (mode === 'rest-knees') {
    bodyDrop = 0.16 * m;
    baseLean = 0.72;
    shoulderSlouch = 0.04 * m;
  } else if (mode === 'signal') {
    baseLean = 0.05;
  } else if (mode === 'sprint') baseLean = 0.30 + packLean * 0.7;
  else if (mode === 'run') baseLean = 0.20 + packLean * 0.8;
  else if (mode === 'exhausted-walk') {
    baseLean = 0.16 + packLean;
    shoulderSlouch = 0.042 * m;
  } else if (mode === 'injured-walk') {
    baseLean = 0.13 + packLean;
    shoulderSlouch = 0.03 * m;
  } else if (mode === 'crouch') {
    bodyDrop = 0.42 * m;
    baseLean = 0.26;
  } else if (mode === 'crawl') {
    bodyDrop = 0.86 * m;
    baseLean = 1.24;
  } else if (mode === 'sit') {
    sitDrop = 0.43 * m;
    baseLean = -0.05;
  } else if (mode === 'sleep') {
    bodyDrop = 1.15 * m;
    baseLean = 1.48;
  } else if (mode === 'jump') {
    const v = clamp(vaultProgress ?? smoothstep(clamp((localT - 0.14) / 0.72, 0, 1)), 0, 1);
    if (v < 0.18) {
      // Grounded gather/push-off crouch
      const p = v / 0.18;
      bodyDrop = Math.sin(p * Math.PI * 0.5) * 0.15 * m;
      jumpLift = 0;
      baseLean = 0.28;
    } else if (v < 0.82) {
      // Parabolic athletic leap over fallen branch / low gap
      const flight = (v - 0.18) / 0.64;
      jumpLift = Math.sin(flight * Math.PI) * 0.44 * m;
      baseLean = lerp(0.30, 0.14, flight);
    } else {
      // Grounded landing knee absorption
      const land = (v - 0.82) / 0.18;
      jumpLift = 0;
      bodyDrop = Math.sin(land * Math.PI) * 0.16 * m;
      baseLean = 0.26;
    }
  } else if (mode === 'fall') {
    jumpLift = 0.7 * m;
    baseLean = -0.18;
  } else if (mode === 'slide') {
    bodyDrop = 0.55 * m;
    baseLean = -0.58;
  } else if (mode === 'swim') {
    bodyDrop = 0.45 * m;
    baseLean = 1.02;
  } else if (mode === 'climb') {
    jumpLift = ((time * 0.35) % 0.55) * m;
    baseLean = 0.12;
  } else if (isHaltedAtObstacle || isSirenPaused) {
    baseLean = isSirenPaused ? -0.04 : 0.09 + packLean * 0.5;
  } else if (action === 'carrying') {
    baseLean = -0.03;
  }

  if (isZombie) {
    const stumbleLurch = zombieStumble ? Math.max(0, Math.sin(time * 4.2)) * 0.28 : 0;
    const huntHeave = isBipedalGait ? Math.sin(gaitPhase * 2 - 0.45) * 0.075 : Math.sin(time * 2.8) * 0.04;
    baseLean += 0.16 + stumbleLurch + huntHeave + zombieGaitAsymmetry * 0.05;
    if (zombieStumble) {
      bodyDrop += Math.max(0, Math.sin(time * 4.2)) * 0.19 * m;
    }
  } else if (survivorBehavior === 'exhausted-wall-sit' || survivorBehavior === 'injured-by-vehicle') {
    baseLean = 0.22;
    shoulderSlouch = 0.04 * m;
  } else if (survivorBehavior === 'trapped-in-car') {
    sitDrop = 0.34 * m;
    baseLean = 0.24;
  } else if (interactionMode === 'kneel-examine' || interactionMode === 'offer-supplies') {
    baseLean = 0.34;
  } else if (interactionMode === 'free-trapped') {
    baseLean = 0.44;
  } else if (interactionMode === 'hesitate-zombies') {
    baseLean = -0.04;
  }

  // Smoothly blend lean toward relaxed upright when decelerating to a halt
  if (isBipedalGait && blend < 1) {
    baseLean = lerp(0.04 + packLean * 0.6, baseLean, blend);
  }

  // Subtle torso breathing / gait pitch modulation (phase-shifted slightly behind legs for spine elasticity)
  const leanMod = isBipedalGait
    ? Math.cos(2 * gaitPhase - 0.35) * (mode === 'sprint' || mode === 'run' ? 0.032 : 0.016) * blend +
      organicBreath * 0.35
    : mode === 'rest-knees'
    ? Math.sin(time * 4.6) * 0.032
    : mode === 'cycle'
    ? Math.sin(gaitPhase * 2) * 0.018
    : Math.sin(time * 1.75) * 0.01;
  if (emotion === 'shock' && !isMoving && mode !== 'bike-crash') baseLean = Math.min(baseLean, -0.06);
  const lean = baseLean + leanMod;

  // Vertical Center-of-Mass (COM) biomechanics
  let comVerticalOffset = 0;
  if (mode === 'walk' || mode === 'exhausted-walk' || mode === 'injured-walk') {
    const pendulumPhase = (uCycle - 0.29) * Math.PI * 4;
    const invPendulum = Math.cos(pendulumPhase);
    const amp = mode === 'exhausted-walk' ? 0.018 * m : 0.026 * m;
    const exhaustedSag = mode === 'exhausted-walk' ? -0.022 * m : 0;
    const limpDrop =
      mode === 'injured-walk' ? Math.max(0, Math.sin((uCycle - 0.48) * Math.PI * 2)) * 0.048 * m : 0;
    comVerticalOffset = (invPendulum * amp + exhaustedSag - limpDrop) * blend;
  } else if (mode === 'run' || mode === 'sprint') {
    const springWave = -Math.cos((uCycle - 0.16) * Math.PI * 4);
    const flightAmp = mode === 'sprint' ? 0.088 * m : 0.064 * m;
    comVerticalOffset = (springWave * flightAmp - 0.02 * m) * blend;
  } else if (mode === 'cycle') {
    comVerticalOffset = Math.sin(gaitPhase * 2) * 0.01 * m;
  } else if (mode === 'idle' || mode === 'rest-knees') {
    comVerticalOffset = Math.sin(time * (mode === 'rest-knees' ? 4.4 : 1.75)) * (mode === 'rest-knees' ? 0.018 : 0.008) * m;
  }

  // Head look & stabilization
  let headLookX = 0;
  let headLookY = 0;
  if (isExhausted && mode !== 'rest-knees') headLookY = 0.05 * m;
  else if (emotion === 'shock') headLookY = -0.04 * m;
  else if (emotion === 'fear' || emotion === 'desperation') {
    const glance = Math.sin(time * 2.4);
    if ((glance < -0.2 || isSirenPaused) && !isLookingAtPerson) headLookX = -0.06 * m;
  } else if (emotion === 'hope' || emotion === 'discovery') headLookY = -0.035 * m;
  else if (emotion === 'curiosity') headLookX = 0.035 * m;

  if (lookBehind || interactionMode === 'hesitate-zombies') {
    const lookCycle = mode === 'cycle' || isMoving ? clamp(Math.sin(time * 1.9 + 0.6) * 0.5 + 0.5, 0.45, 1) : 1;
    headLookX = -0.092 * m * lookCycle;
    headLookY = -0.015 * m;
  }
  if (isZombie) {
    headLookX += 0.045 * m + Math.sin(time * 5.2 + zombieGaitAsymmetry * 5) * 0.022 * m;
    headLookY += -0.025 * m + Math.cos(time * 4.6) * 0.024 * m;
  }
  if (headLowered) {
    headLookY = 0.072 * m;
  }

  if (isSirenPaused && !lookBehind) {
    headLookX = Math.sin(time * 3.1) * 0.065 * m - 0.03 * m;
    headLookY = -0.03 * m;
  } else if (isLookingAtPerson) {
    headLookX = 0.035 * m;
    headLookY = isTalking ? Math.sin(time * 3.2 + talkPhaseOffset) * 0.02 * m : 0;
  } else if (isHaltedAtObstacle && !lookBehind) {
    if (primaryObstacle === 'broken-bridge' || primaryObstacle === 'sinkhole' || primaryObstacle === 'cliff') {
      headLookY = 0.06 * m;
      headLookX = Math.sin(time * 1.9) * 0.045 * m + 0.025 * m;
    } else {
      headLookX = Math.sin(time * 2.1) * 0.05 * m;
    }
  } else if (cameraTiltUp && !headLowered) {
    headLookY = -0.055 * m;
  } else if (action === 'looking-around' && !lookBehind) {
    headLookX = Math.sin(time * 2.1) * 0.075 * m;
  } else if (action === 'collecting-supplies') {
    headLookY = 0.06 * m;
    headLookX = 0.04 * m;
  }

  // Pelvis position anchored cleanly so mid-stance leg retains soft ~12 deg bend (never stiffly locked!)
  const standingHipHeight = boneLengths.thigh + boneLengths.shin + ankleSoleClearance - 0.028 * m;
  const pelvis: Vec2 = {
    x,
    y: figureGroundY - standingHipHeight + bodyDrop + sitDrop - jumpLift - comVerticalOffset,
  };

  // Subtle 2.5D Hip & Shoulder counter-rotation along gait axis (peaks near heel-strike u=0 / u=0.5, with rear-view stance width)
  const hipYawCos = isBipedalGait ? Math.cos(gaitPhase) * blend : 0;
  const shoulderYawCos = isBipedalGait ? Math.cos(gaitPhase - 0.14) * blend : 0;
  const hipTwistScale = mode === 'sprint' ? 0.042 * m : mode === 'run' ? 0.034 * m : 0.026 * m;
  const shoulderTwistScale =
    mode === 'sprint' ? 0.054 * m : mode === 'run' ? 0.042 * m : 0.032 * m;
  const rearLateralHip = isRearView ? 0.045 * m : 0;
  const rearLateralShoulder = isRearView ? 0.075 * m : 0;

  const hipL: Vec2 = { x: pelvis.x + hipYawCos * hipTwistScale * dir - rearLateralHip, y: pelvis.y };
  const hipR: Vec2 = { x: pelvis.x - hipYawCos * hipTwistScale * dir + rearLateralHip, y: pelvis.y };

  // Compute chest, neck, shoulderL, shoulderR, head (with subtle thoracic curve & head stabilization)
  const computeUpperBody = (p: Vec2): {
    chest: Vec2;
    neck: Vec2;
    head: Vec2;
    shoulderL: Vec2;
    shoulderR: Vec2;
  } => {
    const slouchCurve = isExhausted || isInjured || mode === 'crouch' ? -0.028 * m : 0.012 * m;
    const breathChest = Math.sin(time * 1.9) * 0.005 * m;
    const c: Vec2 = {
      x: p.x + (Math.sin(lean) * boneLengths.torso * 0.56 + slouchCurve + breathChest) * dir,
      y: p.y - Math.cos(lean) * boneLengths.torso * 0.56,
    };
    const n: Vec2 = {
      x: p.x + Math.sin(lean) * boneLengths.torso * dir,
      y: p.y - Math.cos(lean) * boneLengths.torso + shoulderSlouch,
    };
    // Vestibulo-collic head stabilization: absorbs ~56% of COM bounce & dampens torso pitch
    const headStabilizeY = comVerticalOffset * 0.56;
    const headBobLag = isBipedalGait ? Math.sin(2 * gaitPhase - 0.7) * 0.006 * m * blend : 0;
    const h: Vec2 = {
      x: n.x + Math.sin(lean * 0.48) * 0.165 * m * dir + headLookX * facingDir,
      y: n.y - Math.cos(lean * 0.48) * 0.165 * m + headLookY + headStabilizeY + headBobLag,
    };
    // Opposite shoulder rotation: Left shoulder rotates opposite Left hip
    const shL: Vec2 = {
      x: n.x - shoulderYawCos * shoulderTwistScale * dir - rearLateralShoulder,
      y: n.y + 0.025 * m,
    };
    const shR: Vec2 = {
      x: n.x + shoulderYawCos * shoulderTwistScale * dir + rearLateralShoulder,
      y: n.y + 0.025 * m,
    };
    return { chest: c, neck: n, head: h, shoulderL: shL, shoulderR: shR };
  };

  // Leg kinematics: analytical 2-bone IK for natural bipedal gait + specialized poses
  const computeLegChain = (
    hip: Vec2,
    sidePhaseOffset: number,
    isInjuredSide: boolean
  ): LegJointChain => {
    const sidePhase = gaitPhase + sidePhaseOffset;

    if (mode === 'cycle') {
      // Crank center is forward/below saddle so rider's knees stay naturally bent and pedaling smoothly
      const crankX = (isRearView ? 0.02 : 0.14) * m * facingDir;
      const crankY = figureGroundY - 0.34 * m - hip.y;
      const crankR = 0.16 * m;
      const pedalAngle = sidePhase;
      const targetAnkleX = (crankX * facingDir + Math.cos(pedalAngle) * crankR) * (isRearView ? 0.25 : 1.0);
      const targetAnkleY = crankY + Math.sin(pedalAngle) * crankR;
      const solved = solveTwoBoneLegIK(
        hip,
        targetAnkleX,
        targetAnkleY,
        boneLengths.thigh,
        boneLengths.shin,
        dir
      );
      const toe: Vec2 = {
        x: solved.ankle.x + boneLengths.foot * 0.92 * dir,
        y: solved.ankle.y + 0.02 * m,
      };
      return {
        hip,
        knee: solved.knee,
        ankle: solved.ankle,
        toe,
        thighAngle: solved.thighAngle,
        shinAngle: solved.shinAngle,
        footAngle: 0.05,
        isStance: Math.sin(pedalAngle) > 0,
      };
    }

    if (mode === 'bike-crash') {
      const side = sidePhaseOffset === 0 ? 1 : -0.7;
      const impact = smoothstep(clamp(localT * 1.4, 0, 1));
      const ankleSagX = lerp(0.18 * m * side, -0.32 * m * side, impact);
      const ankleSagY = Math.max(0.14 * m, figureGroundY - ankleSoleClearance - hip.y);
      const solved = solveTwoBoneLegIK(hip, ankleSagX, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
      const toe: Vec2 = {
        x: solved.ankle.x + boneLengths.foot * 0.8 * dir,
        y: Math.min(figureGroundY, solved.ankle.y + ankleSoleClearance),
      };
      return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: 0.2, isStance: impact > 0.5 };
    }

    if (mode === 'inspect-bike' || mode === 'rest-knees') {
      const isLeft = sidePhaseOffset === 0;
      const footX = (isLeft ? 0.11 : -0.10) * m;
      const ankleSagY = figureGroundY - ankleSoleClearance - hip.y;
      const solved = solveTwoBoneLegIK(hip, footX, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
      const toe: Vec2 = { x: solved.ankle.x + boneLengths.foot * dir, y: figureGroundY };
      return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: 0, isStance: true };
    }

    if (mode === 'climb-barrier' || mode === 'climb-window') {
      const v = clamp(vaultProgress ?? localT, 0, 1);
      const isLead = sidePhaseOffset === 0;
      const barrierTopFrac = mode === 'climb-window' ? 1.05 : obstacleTopMeters ?? 0.92;

      if (v < 0.28) {
        // Stage 1: Trailing leg planted firmly on groundY, lead knee drives up toward barrier top
        const p = smoothstep(v / 0.28);
        const footRelX = isLead ? lerp(-0.18 * m, 0.28 * m, p) : lerp(0.12 * m, -0.22 * m, p);
        const footLift = isLead ? p * Math.min(0.68, barrierTopFrac * 0.72) * m : 0;
        const ankleSagY = Math.max(0.18 * m, figureGroundY - ankleSoleClearance - footLift - hip.y);
        const solved = solveTwoBoneLegIK(hip, footRelX, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
        const toe: Vec2 = {
          x: solved.ankle.x + boneLengths.foot * 0.88 * dir,
          y: Math.min(figureGroundY, solved.ankle.y + ankleSoleClearance),
        };
        return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: isLead ? -0.15 : 0, isStance: !isLead };
      } else if (v < 0.72) {
        // Stage 2: Tucked knees clearing barrier height smoothly (never stiffly hanging straight!)
        const u = (v - 0.28) / 0.44;
        const clearSin = Math.sin(u * Math.PI);
        const footRelX = isLead
          ? lerp(0.28 * m, 0.34 * m, u)
          : lerp(-0.24 * m, 0.16 * m, smoothstep(u));
        const tuckHeight = isLead
          ? lerp(0.66, 0.86, clearSin) * m
          : lerp(0.28, 0.84, clearSin) * m;
        const targetAnkleY = Math.min(figureGroundY - ankleSoleClearance, figureGroundY - tuckHeight);
        const ankleSagY = clamp(targetAnkleY - hip.y, 0.14 * m, (boneLengths.thigh + boneLengths.shin) * 0.78);
        const solved = solveTwoBoneLegIK(hip, footRelX, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
        const toe: Vec2 = {
          x: solved.ankle.x + boneLengths.foot * 0.85 * dir,
          y: Math.min(figureGroundY, solved.ankle.y + ankleSoleClearance),
        };
        return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: 0.12, isStance: false };
      } else {
        // Stage 3: Grounded landing absorption onto groundY
        const landU = (v - 0.72) / 0.28;
        const footRelX = isLead ? lerp(0.26 * m, 0.18 * m, landU) : lerp(-0.18 * m, -0.14 * m, landU);
        const trailDropLift = isLead ? 0 : (1 - smoothstep(Math.min(1, landU * 1.5))) * 0.34 * m;
        const ankleSagY = Math.max(0.18 * m, figureGroundY - ankleSoleClearance - trailDropLift - hip.y);
        const solved = solveTwoBoneLegIK(hip, footRelX, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
        const toe: Vec2 = {
          x: solved.ankle.x + boneLengths.foot * 0.92 * dir,
          y: Math.min(figureGroundY, solved.ankle.y + ankleSoleClearance),
        };
        return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: 0, isStance: isLead || landU > 0.55 };
      }
    }

    if (mode === 'signal') {
      const isLeft = sidePhaseOffset === 0;
      const ankleSagY = figureGroundY - ankleSoleClearance - hip.y;
      const solved = solveTwoBoneLegIK(hip, (isLeft ? 0.07 : -0.07) * m, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
      const toe: Vec2 = { x: solved.ankle.x + boneLengths.foot * dir, y: figureGroundY };
      return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: 0, isStance: true };
    }

    if (mode === 'sit') {
      const thighA = 1.42;
      const shinA = 0.08;
      const knee: Vec2 = {
        x: hip.x + Math.sin(thighA) * boneLengths.thigh * facingDir,
        y: hip.y + Math.cos(thighA) * boneLengths.thigh,
      };
      const ankle: Vec2 = {
        x: knee.x + Math.sin(shinA) * boneLengths.shin * facingDir,
        y: Math.min(figureGroundY - ankleSoleClearance, knee.y + Math.cos(shinA) * boneLengths.shin),
      };
      const toe: Vec2 = {
        x: ankle.x + boneLengths.foot * facingDir,
        y: figureGroundY,
      };
      return { hip, knee, ankle, toe, thighAngle: thighA, shinAngle: shinA, footAngle: 0, isStance: true };
    }

    if (mode === 'crouch') {
      const backSign = sidePhaseOffset > 0 ? -1 : 1;
      const thighA = backSign > 0 ? 0.72 : -0.22;
      const shinA = backSign > 0 ? -0.35 : -0.78;
      const knee: Vec2 = {
        x: hip.x + Math.sin(thighA) * boneLengths.thigh * facingDir,
        y: hip.y + Math.cos(thighA) * boneLengths.thigh,
      };
      const ankle: Vec2 = {
        x: knee.x + Math.sin(shinA) * boneLengths.shin * facingDir,
        y: Math.min(figureGroundY - ankleSoleClearance, knee.y + Math.cos(shinA) * boneLengths.shin),
      };
      const toe: Vec2 = {
        x: ankle.x + boneLengths.foot * 0.9 * facingDir,
        y: Math.min(figureGroundY, ankle.y + ankleSoleClearance),
      };
      return { hip, knee, ankle, toe, thighAngle: thighA, shinAngle: shinA, footAngle: 0, isStance: true };
    }

    if (mode === 'crawl') {
      const crawlSwing = Math.sin(sidePhase) * 0.42;
      const thighA = -0.35 + crawlSwing;
      const shinA = -1.35 + crawlSwing * 0.35;
      const knee: Vec2 = {
        x: hip.x + Math.sin(thighA) * boneLengths.thigh * 0.9 * dir,
        y: Math.min(figureGroundY - 0.04 * m, hip.y + Math.cos(thighA) * boneLengths.thigh * 0.9),
      };
      const ankle: Vec2 = {
        x: knee.x + Math.sin(shinA) * boneLengths.shin * 0.85 * dir,
        y: Math.min(figureGroundY - 0.02 * m, knee.y + Math.cos(shinA) * boneLengths.shin * 0.85),
      };
      const toe: Vec2 = {
        x: ankle.x - 0.08 * m * dir,
        y: figureGroundY,
      };
      return { hip, knee, ankle, toe, thighAngle: thighA, shinAngle: shinA, footAngle: 0, isStance: true };
    }

    if (mode === 'climb') {
      const climbLift = Math.sin(sidePhase);
      const thighA = 0.65 + Math.max(0, climbLift) * 0.52;
      const shinA = -0.35 - Math.max(0, climbLift) * 0.32;
      const knee: Vec2 = {
        x: hip.x + Math.sin(thighA) * boneLengths.thigh * dir,
        y: hip.y + Math.cos(thighA) * boneLengths.thigh,
      };
      const ankle: Vec2 = {
        x: knee.x + Math.sin(shinA) * boneLengths.shin * dir,
        y: knee.y + Math.cos(shinA) * boneLengths.shin,
      };
      const toe: Vec2 = { x: ankle.x + boneLengths.foot * 0.7 * dir, y: ankle.y + 0.02 * m };
      return { hip, knee, ankle, toe, thighAngle: thighA, shinAngle: shinA, footAngle: 0, isStance: climbLift <= 0 };
    }

    const isLeft = sidePhaseOffset === 0;
    const idleFootRelX = (isLeft ? 0.055 : -0.075) * m;

    if (mode === 'idle') {
      const ankleSagY = figureGroundY - ankleSoleClearance - hip.y;
      const solved = solveTwoBoneLegIK(
        hip,
        idleFootRelX,
        ankleSagY,
        boneLengths.thigh,
        boneLengths.shin,
        dir
      );
      const toe: Vec2 = {
        x: solved.ankle.x + boneLengths.foot * dir,
        y: figureGroundY,
      };
      return {
        hip,
        knee: solved.knee,
        ankle: solved.ankle,
        toe,
        thighAngle: solved.thighAngle,
        shinAngle: solved.shinAngle,
        footAngle: 0,
        isStance: true,
      };
    }

    if (isBipedalGait) {
      const u = wrap01(sidePhase / (Math.PI * 2));
      const isRunLike = mode === 'run' || mode === 'sprint';
      const stepHalfSpan = (strideLenMeters * 0.245) * m; // ~0.323m for walk -> 0.646m step

      let footSample: FootKinematicsSample;
      if (isRunLike) {
        footSample = sampleNaturalRunFoot(
          u,
          stepHalfSpan,
          boneLengths.foot,
          m,
          mode === 'sprint'
        );
      } else {
        const stanceFraction = mode === 'injured-walk' ? (isInjuredSide ? 0.51 : 0.64) : 0.60;
        footSample = sampleNaturalWalkFoot(
          u,
          stepHalfSpan,
          boneLengths.foot,
          m,
          mode === 'exhausted-walk',
          isInjuredSide,
          stanceFraction
        );
      }

      // Smoothly blend foot target into relaxed idle stance when decelerating to a halt
      const targetAnkleRelX = lerp(idleFootRelX, footSample.ankleRelX, blend);
      const targetAnkleLift = footSample.ankleLift * blend;
      const targetFootAngle = footSample.footAngle * blend;

      const baseAnkleY = figureGroundY - ankleSoleClearance - targetAnkleLift;
      const ankleSagY = baseAnkleY - hip.y;

      const solved = solveTwoBoneLegIK(
        hip,
        targetAnkleRelX,
        ankleSagY,
        boneLengths.thigh,
        boneLengths.shin,
        dir
      );

      // Compute toe anchored cleanly to foot orientation (never piercing below figureGroundY)
      const toe: Vec2 = {
        x: solved.ankle.x + Math.cos(targetFootAngle) * boneLengths.foot * dir,
        y: clamp(
          solved.ankle.y + ankleSoleClearance + Math.sin(targetFootAngle) * boneLengths.foot * 0.86,
          solved.ankle.y - 0.05 * m,
          figureGroundY
        ),
      };

      return {
        hip,
        knee: solved.knee,
        ankle: solved.ankle,
        toe,
        thighAngle: solved.thighAngle,
        shinAngle: solved.shinAngle,
        footAngle: targetFootAngle,
        isStance: footSample.isStance,
      };
    }

    // Airborne / non-bipedal dynamic modes: Jump, Fall, Slide, Swim
    if (mode === 'jump') {
      const v = clamp(vaultProgress ?? smoothstep(clamp((localT - 0.14) / 0.72, 0, 1)), 0, 1);
      const isLead = sidePhaseOffset === 0;
      if (v < 0.18 || v >= 0.82) {
        // Grounded push-off & landing bend cleanly anchored onto figureGroundY
        const footRelX = isLead ? 0.16 * m : -0.18 * m;
        const ankleSagY = Math.max(0.18 * m, figureGroundY - ankleSoleClearance - hip.y);
        const solved = solveTwoBoneLegIK(hip, footRelX, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
        const toe: Vec2 = { x: solved.ankle.x + boneLengths.foot * 0.9 * dir, y: figureGroundY };
        return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: 0, isStance: true };
      }
      // Athletic tucked flight over fallen branch/gap
      const flight = (v - 0.18) / 0.64;
      const tuck = Math.sin(flight * Math.PI);
      const footRelX = isLead ? lerp(0.22, 0.34, flight) * m : lerp(-0.28, -0.08, flight) * m;
      const footHeight = (isLead ? 0.32 + tuck * 0.36 : 0.16 + tuck * 0.42) * m;
      const ankleSagY = clamp(figureGroundY - ankleSoleClearance - footHeight - hip.y, 0.16 * m, (boneLengths.thigh + boneLengths.shin) * 0.82);
      const solved = solveTwoBoneLegIK(hip, footRelX, ankleSagY, boneLengths.thigh, boneLengths.shin, dir);
      const toe: Vec2 = {
        x: solved.ankle.x + boneLengths.foot * 0.9 * dir,
        y: Math.min(figureGroundY, solved.ankle.y + ankleSoleClearance),
      };
      return { hip, knee: solved.knee, ankle: solved.ankle, toe, thighAngle: solved.thighAngle, shinAngle: solved.shinAngle, footAngle: 0.15, isStance: false };
    }

    const s = Math.sin(sidePhase);
    const c = Math.cos(sidePhase);
    const thighA =
      mode === 'slide'
        ? (sidePhaseOffset === 0 ? 1.15 : 0.65)
        : mode === 'swim'
        ? s * 0.36 - 0.3
        : s * 0.28 + 0.12;
    const kneeFlex = mode === 'slide' ? 0.25 : 0.42 + Math.max(0, -c) * 0.4;
    const shinA = thighA - kneeFlex;
    const knee: Vec2 = {
      x: hip.x + Math.sin(thighA) * boneLengths.thigh * dir,
      y: hip.y + Math.cos(thighA) * boneLengths.thigh,
    };
    const ankle: Vec2 = {
      x: knee.x + Math.sin(shinA) * boneLengths.shin * dir,
      y: Math.min(figureGroundY - ankleSoleClearance, knee.y + Math.cos(shinA) * boneLengths.shin),
    };
    const toe: Vec2 = {
      x: ankle.x + boneLengths.foot * 0.9 * dir,
      y: Math.min(figureGroundY, ankle.y + ankleSoleClearance),
    };
    return { hip, knee, ankle, toe, thighAngle: thighA, shinAngle: shinA, footAngle: 0.1, isStance: false };
  };

  const legL = computeLegChain(hipL, 0, false);
  const legR = computeLegChain(hipR, Math.PI, isInjured);

  const upper = computeUpperBody(pelvis);

  // Arm kinematics with natural coupled-pendulum forearm & wrist phase lag:
  // Each arm uses warpStanceSwingPhase matched to its ipsilateral leg's stance/swing timing
  // so arm reversal always aligns with heel-strike (u=0) and toe-off (u=stanceFrac).
  const leftStanceFrac =
    mode === 'sprint' ? 0.32 : mode === 'run' ? 0.38 : mode === 'injured-walk' ? 0.64 : 0.60;
  const rightStanceFrac =
    mode === 'sprint' ? 0.32 : mode === 'run' ? 0.38 : mode === 'injured-walk' ? 0.51 : 0.60;

  const computeArmChain = (
    shoulder: Vec2,
    isLeftArm: boolean
  ): ArmJointChain => {
    const isFrontVisual = isLeftArm;
    const armOppositePhase = isBipedalGait
      ? warpStanceSwingPhase(
          uCycle + (isLeftArm ? 0 : 0.5),
          isLeftArm ? leftStanceFrac : rightStanceFrac
        )
      : gaitPhase + (isLeftArm ? -Math.PI * 0.5 : Math.PI * 0.5);

    // Cycling: both hands grip bicycle handlebars cleanly ahead of chest
    if (mode === 'cycle') {
      const steerBarX = (isRearView ? (isLeftArm ? -0.24 : 0.24) : 0.42) * m * facingDir;
      const steerBarY = figureGroundY - 1.04 * m;
      const targetX = shoulder.x + steerBarX;
      const targetY = steerBarY + Math.sin(gaitPhase * 2) * 0.012 * m;
      const elbow: Vec2 = {
        x: lerp(shoulder.x, targetX, 0.52) + 0.04 * m * dir,
        y: lerp(shoulder.y, targetY, 0.58) + 0.06 * m,
      };
      const wrist: Vec2 = { x: targetX, y: targetY };
      const handTip: Vec2 = { x: wrist.x + 0.055 * m * dir, y: wrist.y + 0.025 * m };
      return {
        shoulder,
        elbow,
        wrist,
        handTip,
        upperArmAngle: Math.atan2((elbow.x - shoulder.x) * dir, elbow.y - shoulder.y),
        foreArmAngle: Math.atan2((wrist.x - elbow.x) * dir, wrist.y - elbow.y),
        elbowBendRad: 0.42,
        wristAngle: 1.0,
      };
    }

    if (mode === 'bike-crash') {
      const reach = Math.sin(time * 9 + (isLeftArm ? 0 : 1.4)) * 0.05 * m;
      const elbow: Vec2 = { x: shoulder.x + 0.24 * m * dir, y: shoulder.y + 0.14 * m };
      const wrist: Vec2 = { x: elbow.x + 0.22 * m * dir, y: Math.min(figureGroundY - 0.03 * m, elbow.y + 0.16 * m + reach) };
      const handTip: Vec2 = { x: wrist.x + 0.07 * m * dir, y: wrist.y + 0.02 * m };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: 0.85, foreArmAngle: 0.95, elbowBendRad: 0.28, wristAngle: 0.95 };
    }

    if (mode === 'inspect-bike') {
      const pull = Math.sin(time * 5.2) * 0.04 * m;
      const elbow: Vec2 = { x: shoulder.x + (isLeftArm ? 0.22 : 0.14) * m * dir, y: shoulder.y + 0.18 * m };
      const wrist: Vec2 = { x: elbow.x + 0.24 * m * dir + pull, y: figureGroundY - 0.72 * m };
      const handTip: Vec2 = { x: wrist.x + 0.06 * m * dir, y: wrist.y + 0.02 * m };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: 0.72, foreArmAngle: 0.95, elbowBendRad: 0.35, wristAngle: 0.95 };
    }

    if (mode === 'rest-knees') {
      const breathArm = Math.sin(time * 4.4) * 0.014 * m;
      const elbow: Vec2 = { x: shoulder.x + (isLeftArm ? 0.08 : 0.02) * m * dir, y: shoulder.y + 0.22 * m };
      const wrist: Vec2 = { x: elbow.x + 0.08 * m * dir, y: figureGroundY - 0.52 * m + breathArm };
      const handTip: Vec2 = { x: wrist.x + 0.05 * m * dir, y: wrist.y + 0.05 * m };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: 0.28, foreArmAngle: 0.45, elbowBendRad: 0.25, wristAngle: 0.45 };
    }

    if (mode === 'signal' && isLeftArm) {
      const wave = Math.sin(time * 3.4) * 0.14;
      const upperA = 2.48 + wave;
      const elbowBend = 0.28;
      const foreA = upperA + elbowBend;
      const elbow: Vec2 = { x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir, y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm };
      const wrist: Vec2 = { x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir, y: elbow.y + Math.cos(foreA) * boneLengths.foreArm };
      const handTip: Vec2 = { x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir, y: wrist.y + Math.cos(foreA) * boneLengths.hand };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
    }

    if (mode === 'climb-barrier' || mode === 'climb-window') {
      const v = clamp(vaultProgress ?? localT, 0, 1);
      const barrierTopY = figureGroundY - (mode === 'climb-window' ? 1.12 : obstacleTopMeters ?? 0.92) * m;
      if (v < 0.74) {
        // Hands reach forward & DOWN to physically brace on the barrier top (not stiffly in empty air!)
        const reachWeight = v < 0.25 ? smoothstep(v / 0.25) : 1.0;
        const braceX = shoulder.x + (isLeftArm ? 0.34 : 0.22) * m * dir;
        const braceY = clamp(barrierTopY, shoulder.y - 0.15 * m, shoulder.y + (boneLengths.upperArm + boneLengths.foreArm) * 0.92);
        const wrist: Vec2 = {
          x: lerp(shoulder.x + 0.18 * m * dir, braceX, reachWeight),
          y: lerp(shoulder.y + 0.32 * m, braceY, reachWeight),
        };
        const elbow: Vec2 = {
          x: lerp(shoulder.x, wrist.x, 0.5) - 0.06 * m * dir,
          y: Math.min(wrist.y - 0.08 * m, lerp(shoulder.y, wrist.y, 0.45) - 0.1 * m),
        };
        const handTip: Vec2 = { x: wrist.x + 0.08 * m * dir, y: wrist.y + 0.01 * m };
        const upperA = Math.atan2((elbow.x - shoulder.x) * dir, elbow.y - shoulder.y);
        const foreA = Math.atan2((wrist.x - elbow.x) * dir, wrist.y - elbow.y);
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: Math.abs(foreA - upperA), wristAngle: foreA };
      }
      // Push-off swing upon landing
      const landU = (v - 0.74) / 0.26;
      const upperA = lerp(0.55, isLeftArm ? -0.25 : 0.35, landU);
      const elbowBend = lerp(0.45, 0.95, landU);
      const foreA = upperA + elbowBend;
      const elbow: Vec2 = { x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir, y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm };
      const wrist: Vec2 = { x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir, y: elbow.y + Math.cos(foreA) * boneLengths.foreArm };
      const handTip: Vec2 = { x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir, y: wrist.y + Math.cos(foreA) * boneLengths.hand };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
    }

    if (mode === 'jump') {
      const v = clamp(vaultProgress ?? smoothstep(clamp((localT - 0.14) / 0.72, 0, 1)), 0, 1);
      const drive = Math.sin(v * Math.PI);
      const upperA = (isLeftArm ? 0.75 : -0.35) * drive + 0.15;
      const elbowBend = 1.15;
      const foreA = upperA + elbowBend;
      const elbow: Vec2 = { x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir, y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm };
      const wrist: Vec2 = { x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir, y: elbow.y + Math.cos(foreA) * boneLengths.foreArm };
      const handTip: Vec2 = { x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir, y: wrist.y + Math.cos(foreA) * boneLengths.hand };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
    }

    // Zombies reaching forward aggressively while retaining organic weight-shifted arm pumping
    if (isZombie && zombieReach > 0.2) {
      const sideSwing = isBipedalGait ? Math.sin(armOppositePhase) * 0.26 * blend : 0;
      const twitch = Math.sin(time * 4.8 + (isLeftArm ? 0 : 2.35) + zombieGaitAsymmetry * 4) * 0.18;
      const upperA = (isLeftArm ? 1.16 : 0.92) * zombieReach + sideSwing + twitch;
      const elbowBend = 0.32 + (isLeftArm ? 0.12 : 0.28) + Math.max(0, Math.cos(armOppositePhase)) * 0.18;
      const foreA = upperA + elbowBend;
      const wristAngle = foreA - 0.18; // Predatory claw-hook hand follow-through
      const elbow: Vec2 = { x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir, y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm };
      const wrist: Vec2 = { x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir, y: elbow.y + Math.cos(foreA) * boneLengths.foreArm };
      const handTip: Vec2 = { x: wrist.x + Math.sin(wristAngle) * boneLengths.hand * dir, y: wrist.y + Math.cos(wristAngle) * boneLengths.hand };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle };
    }

    // Special interactive non-gait arm poses ONLY when appropriate (never freeze arms during running/ordinary walking!)
    if (!disableHandOverrides) {
      if (survivorBehavior === 'trapped-in-car') {
        const frantic = Math.sin(time * 5.6 + (isLeftArm ? 0 : 1.5)) * 0.22;
        const upperA = isFrontVisual ? 1.85 + frantic : 0.72;
        const elbowBend = isFrontVisual ? 0.34 : 0.82;
        const foreA = upperA + elbowBend;
        const elbow: Vec2 = { x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir, y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm };
        const wrist: Vec2 = { x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir, y: elbow.y + Math.cos(foreA) * boneLengths.foreArm };
        const handTip: Vec2 = { x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir, y: wrist.y + Math.cos(foreA) * boneLengths.hand };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
      }

      if (interactionMode === 'help-stand' || interactionMode === 'support-walking') {
        if (isFrontVisual) {
          const assistOsc = Math.sin(time * 2.4) * 0.08;
          const upperA = 0.86 + assistOsc;
          const elbowBend = 0.64;
          const foreA = upperA + elbowBend;
          const elbow: Vec2 = { x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir, y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm };
          const wrist: Vec2 = { x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir, y: elbow.y + Math.cos(foreA) * boneLengths.foreArm };
          const handTip: Vec2 = { x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir, y: wrist.y + Math.cos(foreA) * boneLengths.hand };
          return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
        }
      }

      if ((interactionMode === 'offer-supplies' || interactionMode === 'free-trapped') && !isMoving) {
        const reachPulse = Math.sin(time * (interactionMode === 'free-trapped' ? 6.2 : 2.6)) * 0.14;
        const upperA = (isFrontVisual ? 0.92 : 0.68) + reachPulse;
        const elbowBend = interactionMode === 'free-trapped' ? 0.54 : 0.72;
        const foreA = upperA + elbowBend;
        const elbow: Vec2 = { x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir, y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm };
        const wrist: Vec2 = { x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir, y: elbow.y + Math.cos(foreA) * boneLengths.foreArm };
        const handTip: Vec2 = { x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir, y: wrist.y + Math.cos(foreA) * boneLengths.hand };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
      }

      if (action === 'opening-doors' && isFrontVisual) {
        const handleY = figureGroundY - 1.0 * m;
        const elbow: Vec2 = { x: shoulder.x + 0.22 * m * facingDir, y: (shoulder.y + handleY) * 0.52 };
        const wrist: Vec2 = { x: shoulder.x + 0.46 * m * facingDir, y: handleY + Math.sin(time * 5) * 0.03 * m };
        const handTip: Vec2 = { x: wrist.x + 0.08 * m * facingDir, y: wrist.y + 0.02 * m };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: 0.7, foreArmAngle: 1.35, elbowBendRad: 0.65, wristAngle: 1.35 };
      }

      if ((action === 'collecting-supplies' || isKneelingHelp || interactionMode === 'kneel-examine') && !isMoving) {
        const elbow: Vec2 = { x: shoulder.x + (isFrontVisual ? 0.2 : 0.12) * m * facingDir, y: shoulder.y + 0.19 * m };
        const wrist: Vec2 = {
          x: elbow.x + (isFrontVisual ? 0.22 : 0.16) * m * facingDir,
          y: figureGroundY - 0.34 * m + Math.sin(time * 4 + (isFrontVisual ? 0 : 1)) * 0.035 * m,
        };
        const handTip: Vec2 = { x: wrist.x + 0.08 * m * facingDir, y: wrist.y + 0.04 * m };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: 0.65, foreArmAngle: 1.05, elbowBendRad: 0.4, wristAngle: 1.1 };
      }

      if (action === 'carrying' && (carriedProp === 'supply-crate' || carriedProp === 'medkit' || carriedProp === 'radio')) {
        const carryBob = isMoving ? Math.sin(gaitPhase * 2) * 0.018 * m * blend : 0;
        const upperA = 0.22 + (isFrontVisual ? 0.04 : -0.02);
        const elbow: Vec2 = {
          x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
          y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm + carryBob,
        };
        const foreA = 1.48;
        const wrist: Vec2 = {
          x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
          y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
        };
        const handTip: Vec2 = { x: wrist.x + boneLengths.hand * dir, y: wrist.y - 0.02 * m };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: foreA - upperA, wristAngle: foreA };
      }

      if (isFrontVisual && isTalking && !isMoving) {
        const gesture = Math.sin(time * 4.2 + talkPhaseOffset);
        const upperA = 0.28 + gesture * 0.12;
        const elbowBend = 1.25 + Math.max(0, gesture) * 0.35;
        const foreA = upperA + elbowBend;
        const elbow: Vec2 = {
          x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
          y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
        };
        const wrist: Vec2 = {
          x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
          y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
        };
        const handTip: Vec2 = {
          x: wrist.x + Math.sin(foreA + 0.15) * boneLengths.hand * dir,
          y: wrist.y + Math.cos(foreA + 0.15) * boneLengths.hand,
        };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA + 0.15 };
      }

      if ((isHostile || isSirenPaused || (emotion === 'shock' && !isMoving)) && !isMoving) {
        const upperA = isFrontVisual ? 0.55 : 0.3;
        const elbowBend = 1.15;
        const foreA = upperA + elbowBend;
        const elbow: Vec2 = {
          x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
          y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
        };
        const wrist: Vec2 = {
          x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
          y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
        };
        const handTip: Vec2 = {
          x: wrist.x + Math.sin(foreA + 0.1) * boneLengths.hand * dir,
          y: wrist.y + Math.cos(foreA + 0.1) * boneLengths.hand,
        };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA + 0.1 };
      }

      // Flashlight arm when actively holding flashlight in dark interiors
      if (
        isFrontVisual &&
        carriedProp === 'flashlight' &&
        (isInterior || flashlightBoost > 0.48) &&
        mode !== 'run' &&
        mode !== 'sprint'
      ) {
        const walkSway = isMoving ? Math.sin(armOppositePhase) * 0.11 * blend : Math.sin(time * 2.0) * 0.05;
        const upperA = 0.46 + walkSway;
        const elbowBend = 1.04 - walkSway * 0.25;
        const foreA = upperA + elbowBend;
        const elbow: Vec2 = {
          x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
          y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
        };
        const wrist: Vec2 = {
          x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
          y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
        };
        const handTip: Vec2 = {
          x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir,
          y: wrist.y + Math.cos(foreA) * boneLengths.hand,
        };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
      }

      // Injured guarding arm on one side when injured
      if (mode === 'injured-walk' && !isFrontVisual) {
        const guardSway = Math.sin(armOppositePhase) * 0.12 * blend;
        const upperA = 0.18 + guardSway;
        const elbowBend = 1.14;
        const foreA = upperA + elbowBend;
        const elbow: Vec2 = {
          x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
          y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
        };
        const wrist: Vec2 = {
          x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
          y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
        };
        const handTip: Vec2 = {
          x: wrist.x + Math.sin(foreA + 0.12) * boneLengths.hand * dir,
          y: wrist.y + Math.cos(foreA + 0.12) * boneLengths.hand,
        };
        return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA + 0.12 };
      }
    }

    if (mode === 'sit') {
      const upperA = 0.25;
      const elbowBend = 0.85;
      const foreA = upperA + elbowBend;
      const elbow: Vec2 = {
        x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
        y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
      };
      const wrist: Vec2 = {
        x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
        y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
      };
      const handTip: Vec2 = {
        x: wrist.x + Math.sin(foreA - 0.18) * boneLengths.hand * dir,
        y: wrist.y + Math.cos(foreA - 0.18) * boneLengths.hand,
      };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA - 0.18 };
    }

    if (mode === 'crawl') {
      const reach = Math.sin(armOppositePhase) * 0.35;
      const upperA = 0.45 + reach;
      const elbowBend = 0.22;
      const foreA = upperA + elbowBend;
      const elbow: Vec2 = {
        x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
        y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
      };
      const wrist: Vec2 = {
        x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
        y: Math.min(figureGroundY - 0.02 * m, elbow.y + Math.cos(foreA) * boneLengths.foreArm),
      };
      const handTip: Vec2 = { x: wrist.x + 0.08 * m * dir, y: figureGroundY };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
    }

    if (mode === 'climb') {
      const reach = Math.sin(armOppositePhase);
      const upperA = 1.65 + reach * 0.45;
      const elbowBend = 0.85 - reach * 0.25;
      const foreA = upperA + elbowBend;
      const elbow: Vec2 = {
        x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
        y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
      };
      const wrist: Vec2 = {
        x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
        y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
      };
      const handTip: Vec2 = {
        x: wrist.x + Math.sin(foreA) * boneLengths.hand * dir,
        y: wrist.y + Math.cos(foreA) * boneLengths.hand,
      };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: upperA, foreArmAngle: foreA, elbowBendRad: elbowBend, wristAngle: foreA };
    }

    // Idle baseline
    const breathe = Math.sin(time * 1.75 + (isLeftArm ? 0 : 0.4)) * 0.032;
    const idleUpperA = (isLeftArm ? 0.055 : -0.045) + breathe;
    const idleElbowBend = 0.22 + (isLeftArm ? 0.035 : 0);

    if (!isMoving) {
      const foreA = idleUpperA + idleElbowBend;
      const elbow: Vec2 = {
        x: shoulder.x + Math.sin(idleUpperA) * boneLengths.upperArm * dir,
        y: shoulder.y + Math.cos(idleUpperA) * boneLengths.upperArm,
      };
      const wrist: Vec2 = {
        x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
        y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
      };
      const wristAngle = foreA * 0.72;
      const handTip: Vec2 = {
        x: wrist.x + Math.sin(wristAngle) * boneLengths.hand * dir,
        y: wrist.y + Math.cos(wristAngle) * boneLengths.hand,
      };
      return { shoulder, elbow, wrist, handTip, upperArmAngle: idleUpperA, foreArmAngle: foreA, elbowBendRad: idleElbowBend, wristAngle };
    }

    // BIOMECHANICAL COUPLED-PENDULUM ARM SWING WITH FOREARM & WRIST PHASE LAG
    const isRunLike = mode === 'run' || mode === 'sprint';
    const armAmp =
      mode === 'sprint'
        ? 0.90
        : mode === 'run'
        ? 0.74
        : mode === 'exhausted-walk'
        ? 0.25
        : mode === 'injured-walk'
        ? 0.34
        : 0.36;

    // Slight natural second-harmonic ease makes backswing slower/relaxed and forward swing crisp
    const primarySwing = Math.sin(armOppositePhase) + 0.07 * Math.sin(2 * armOppositePhase);
    const gaitUpperA = primarySwing * armAmp + (isRunLike ? 0.08 : 0.045);

    // Forearm trails upper arm by ~0.48 rad phase lag so elbow folds organically on forward swing
    // and unfolds gracefully during backswing (eliminates robotic synchronized joints!)
    const forearmLagPhase = armOppositePhase - (isRunLike ? 0.32 : 0.48);
    const laggedFlexFactor = clamp((Math.sin(forearmLagPhase) + 1) * 0.5, 0, 1);
    const gaitElbowBend = isRunLike
      ? lerp(1.16, 1.66, laggedFlexFactor)
      : mode === 'exhausted-walk'
      ? lerp(0.15, 0.32, laggedFlexFactor)
      : lerp(0.18, 0.64, laggedFlexFactor);

    const upperA = lerp(idleUpperA, gaitUpperA, blend);
    const elbowBend = lerp(idleElbowBend, gaitElbowBend, blend);
    const foreA = upperA + elbowBend;

    const elbow: Vec2 = {
      x: shoulder.x + Math.sin(upperA) * boneLengths.upperArm * dir,
      y: shoulder.y + Math.cos(upperA) * boneLengths.upperArm,
    };
    const wrist: Vec2 = {
      x: elbow.x + Math.sin(foreA) * boneLengths.foreArm * dir,
      y: elbow.y + Math.cos(foreA) * boneLengths.foreArm,
    };

    // Relaxed wrist follow-through (~0.75 rad lag behind shoulder)
    const wristLagWave = -Math.cos(armOppositePhase - 0.35);
    const wristLag = (wristLagWave * (isRunLike ? 0.13 : 0.11) - (isRunLike ? 0.04 : 0.09)) * blend;
    const wristAngle = foreA + wristLag;
    const handTip: Vec2 = {
      x: wrist.x + Math.sin(wristAngle) * boneLengths.hand * dir,
      y: wrist.y + Math.cos(wristAngle) * boneLengths.hand,
    };

    return {
      shoulder,
      elbow,
      wrist,
      handTip,
      upperArmAngle: upperA,
      foreArmAngle: foreA,
      elbowBendRad: elbowBend,
      wristAngle,
    };
  };

  const armL = computeArmChain(upper.shoulderL, true);
  const armR = computeArmChain(upper.shoulderR, false);

  return {
    pelvis,
    chest: upper.chest,
    neck: upper.neck,
    head: upper.head,
    headRadius: 0.142 * m,
    lean,
    legL,
    legR,
    armL,
    armR,
    groundY: figureGroundY,
    gaitPhase,
    isLocomotion: isBipedalGait,
    locomotionMode: mode,
    boneLengths,
    qualityReport: {
      passed: true,
      armsMoving: true,
      armsOppositeLegs: true,
      elbowsBendingNaturally: true,
      handsFollowForearms: true,
      torsoMovingSubtly: true,
      weightTransferring: true,
      groundContactBelievable: true,
      humanNotRobotic: true,
      autoCorrected: false,
      notes: [],
    },
  };
}

function getLookaheadPose(params: SolvePoseParams, disableHandOverrides: boolean, radStep: number): SolvedCharacterPose {
  const isInjured =
    params.condition === 'injured' || params.condition === 'limping' || params.action === 'injured-walking';
  const isExhausted =
    params.action === 'exhausted-walking' ||
    params.condition === 'fatigued' ||
    params.emotion === 'exhaustion' ||
    params.emotion === 'grief';
  const cycleSpeed = Math.max(1, getCycleSpeedForAction(params.action, isInjured, isExhausted));
  const strideLen = getStrideLengthForAction(params.action, isInjured, isExhausted);
  const nextWalkedMeters =
    typeof params.walkedMeters === 'number' && Number.isFinite(params.walkedMeters)
      ? params.walkedMeters + (radStep / (Math.PI * 2)) * strideLen
      : undefined;

  return solveCorePose(
    {
      ...params,
      time: params.time + radStep / cycleSpeed,
      walkedMeters: nextWalkedMeters,
    },
    disableHandOverrides
  );
}

/**
 * Automatic Walking & Running Quality Check:
 * Verifies all 8 human biomechanics invariants across the current pose and gait cycle lookahead.
 */
export function verifyLocomotionQuality(
  pose: SolvedCharacterPose,
  params: SolvePoseParams,
  lookaheadPose?: SolvedCharacterPose
): LocomotionQualityReport {
  const isTwoHandCarry =
    params.action === 'carrying' &&
    (params.carriedProp === 'supply-crate' || params.carriedProp === 'medkit' || params.carriedProp === 'radio');

  if (!pose.isLocomotion || isTwoHandCarry || (params.motionBlend !== undefined && params.motionBlend < 0.25)) {
    return {
      passed: true,
      armsMoving: true,
      armsOppositeLegs: true,
      elbowsBendingNaturally: true,
      handsFollowForearms: true,
      torsoMovingSubtly: true,
      weightTransferring: true,
      groundContactBelievable: true,
      humanNotRobotic: true,
      autoCorrected: false,
      notes: [],
    };
  }

  const notes: string[] = [];
  const probes = lookaheadPose
    ? [lookaheadPose]
    : [
        getLookaheadPose(params, false, 0.32),
        getLookaheadPose(params, false, 0.78),
        getLookaheadPose(params, false, 1.45),
        getLookaheadPose(params, false, 2.45),
      ];

  // 1. Are both arms moving across the gait cycle?
  let armDeltaL = 0;
  let armDeltaR = 0;
  let torsoDelta = 0;
  let legThighDeltaL = 0;
  let legThighDeltaR = 0;
  let legFootDeltaL = 0;
  let legFootDeltaR = 0;
  let oppositionScore = 0;
  let sameSideArmSwingCount = 0;

  for (const np of probes) {
    const dL =
      Math.hypot(np.armL.wrist.x - pose.armL.wrist.x, np.armL.wrist.y - pose.armL.wrist.y) +
      Math.abs(np.armL.upperArmAngle - pose.armL.upperArmAngle) * params.m;
    const dR =
      Math.hypot(np.armR.wrist.x - pose.armR.wrist.x, np.armR.wrist.y - pose.armR.wrist.y) +
      Math.abs(np.armR.upperArmAngle - pose.armR.upperArmAngle) * params.m;
    armDeltaL = Math.max(armDeltaL, dL);
    armDeltaR = Math.max(armDeltaR, dR);

    const tDelta =
      Math.abs(np.pelvis.y - pose.pelvis.y) +
      Math.abs(np.lean - pose.lean) * params.m +
      Math.abs(np.armL.shoulder.x - pose.armL.shoulder.x);
    torsoDelta = Math.max(torsoDelta, tDelta);

    legThighDeltaL = Math.max(legThighDeltaL, Math.abs(np.legL.thighAngle - pose.legL.thighAngle));
    legThighDeltaR = Math.max(legThighDeltaR, Math.abs(np.legR.thighAngle - pose.legR.thighAngle));
    legFootDeltaL = Math.max(legFootDeltaL, Math.hypot(np.legL.ankle.x - pose.legL.ankle.x, np.legL.ankle.y - pose.legL.ankle.y));
    legFootDeltaR = Math.max(legFootDeltaR, Math.hypot(np.legR.ankle.x - pose.legR.ankle.x, np.legR.ankle.y - pose.legR.ankle.y));

    const legDiff = ((np.legL.ankle.x - pose.legL.ankle.x) - (np.legR.ankle.x - pose.legR.ankle.x)) * params.facingDir;
    const armLDelta = np.armL.upperArmAngle - pose.armL.upperArmAngle;
    const armRDelta = np.armR.upperArmAngle - pose.armR.upperArmAngle;
    const armDiff = armLDelta - armRDelta;
    oppositionScore += legDiff * armDiff;
    if (armLDelta * armRDelta < -0.0001) sameSideArmSwingCount++;
  }

  const minArmDelta = 0.03 * params.m;
  const armsMoving = armDeltaL > minArmDelta && armDeltaR > minArmDelta;
  if (!armsMoving) notes.push('Arms appear static during walking/running');

  // 2. Are arms alternating opposite to legs (or aggressively reaching if predatory zombie)?
  const isPredatoryZombie = Boolean(params.isZombie && (params.zombieReach ?? 0) > 0.35);
  const armsOppositeLegs = isPredatoryZombie || (oppositionScore < -0.0005 && sameSideArmSwingCount > 0);
  if (!armsOppositeLegs) notes.push('Arm swing not opposing leg swing');

  // 3. Are elbows bending naturally (within physiological flexion [0.08, 2.2] rad)?
  const elbowsBendingNaturally =
    pose.armL.elbowBendRad >= 0.08 &&
    pose.armL.elbowBendRad <= 2.2 &&
    pose.armR.elbowBendRad >= 0.08 &&
    pose.armR.elbowBendRad <= 2.2;
  if (!elbowsBendingNaturally) notes.push('Elbow flexion out of natural biomechanical range');

  // 4. Are hands following forearms smoothly (wrist angle within +/- 0.55 rad of forearm)?
  const wristDiffL = Math.abs(normalizeAngleDiff(pose.armL.wristAngle, pose.armL.foreArmAngle));
  const wristDiffR = Math.abs(normalizeAngleDiff(pose.armR.wristAngle, pose.armR.foreArmAngle));
  const handsFollowForearms = wristDiffL <= 0.55 && wristDiffR <= 0.55;
  if (!handsFollowForearms) notes.push('Hands misaligned with forearm trajectory');

  // 5. Is torso moving subtly (shoulder counter-rotation or vertical COM / lean delta)?
  const torsoMovingSubtly = torsoDelta > 0.004 * params.m;
  if (!torsoMovingSubtly) notes.push('Torso completely rigid during locomotion');

  // 6. Is body weight transferring between feet (left & right stride delta)?
  const weightTransferring =
    (legThighDeltaL > 0.02 || legFootDeltaL > 0.05 * params.m) &&
    (legThighDeltaR > 0.02 || legFootDeltaR > 0.05 * params.m);
  if (!weightTransferring) notes.push('Weight not transferring cleanly between feet');

  // 7. Ground contact believable (neither foot sinks below groundY, and during walk stance foot touches groundY)?
  const maxFootY = Math.max(pose.legL.toe.y, pose.legR.toe.y);
  const notSunk = pose.legL.toe.y <= pose.groundY + 1.5 && pose.legR.toe.y <= pose.groundY + 1.5;
  const isFlightPossible = pose.locomotionMode === 'run' || pose.locomotionMode === 'sprint';
  const walkGrounded = isFlightPossible || Math.abs(pose.groundY - maxFootY) <= Math.max(2.5, 0.04 * params.m);
  const groundContactBelievable = notSunk && walkGrounded;
  if (!groundContactBelievable) notes.push('Foot ground contact mismatch');

  const humanNotRobotic =
    armsMoving &&
    armsOppositeLegs &&
    elbowsBendingNaturally &&
    handsFollowForearms &&
    torsoMovingSubtly &&
    weightTransferring &&
    groundContactBelievable;

  return {
    passed: humanNotRobotic,
    armsMoving,
    armsOppositeLegs,
    elbowsBendingNaturally,
    handsFollowForearms,
    torsoMovingSubtly,
    weightTransferring,
    groundContactBelievable,
    humanNotRobotic,
    autoCorrected: false,
    notes,
  };
}

/**
 * Solves a biomechanically grounded character pose and automatically verifies & corrects
 * walking/running poses if any check fails (e.g. an active prop/emotion froze an arm).
 */
export function solveCharacterPose(params: SolvePoseParams): SolvedCharacterPose {
  const initial = solveCorePose(params, false);
  const report = verifyLocomotionQuality(initial, params);
  if (report.passed) {
    return { ...initial, qualityReport: report };
  }

  // Automatic fallback regeneration without static arm overrides
  const corrected = solveCorePose(params, true);
  let correctedNext = getLookaheadPose(params, true, 0.45);
  if (
    Math.abs(correctedNext.legL.thighAngle - corrected.legL.thighAngle) < 0.03 ||
    Math.abs(correctedNext.armL.upperArmAngle - corrected.armL.upperArmAngle) < 0.02
  ) {
    correctedNext = getLookaheadPose(params, true, 0.95);
  }
  const recheck = verifyLocomotionQuality(corrected, params, correctedNext);
  return {
    ...corrected,
    qualityReport: {
      ...recheck,
      autoCorrected: true,
    },
  };
}
