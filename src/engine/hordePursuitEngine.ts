import { hashString } from './worldGenerator';
import { ensureWorldStateForProject } from './worldStateEngine';
import type {
  AnimationValidationIssue,
  CharacterAction,
  ObstacleType,
  SceneSetPiece,
  SceneWorldObstacleBox,
  SceneZombieUnit,
  SfxCueType,
  SimulatedZombieMember,
  StoryboardScene,
  StoryProject,
  WorldObjectRecord,
  HordeSimulationState,
} from '../types/studio';

export const HARD_STOP_OBSTACLES = new Set<ObstacleType>([
  'broken-bridge',
  'cliff',
  'sinkhole',
  'locked-door',
  'damaged-elevator',
  'collapsed-building',
  'fire',
  'river',
]);

export const STEP_OVER_OBSTACLES = new Set<ObstacleType>([
  'rubble',
  'fallen-pole',
  'traffic-light-barricade',
  'broken-pipeline',
  'blocked-road',
  'fallen-branch',
]);

export const SIREN_CUES = new Set<SfxCueType>([
  'distant-siren',
  'warning-alarm',
  'car-alarm',
]);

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

/**
 * Returns real-world ground speed in METERS/SECOND.
 * Stationary observation/resting states strictly return 0 so there is zero sliding or skating.
 */
export function getActionMetersPerSecond(action: CharacterAction): number {
  switch (action) {
    case 'fast-cycling':
      return 8.2;
    case 'cycling':
      return 5.8;
    case 'sprinting':
    case 'escaping-danger':
      return 5.4;
    case 'running':
      return 3.8;
    case 'walking':
    case 'carrying':
      return 1.45;
    case 'injured-walking':
      return 0.85;
    case 'exhausted-walking':
      return 0.95;
    case 'swimming':
      return 1.1;
    case 'crawling':
      return 0.65;
    case 'jumping':
    case 'sliding':
    case 'falling':
      return 2.6;
    case 'bike-crash':
      return 1.4;
    case 'climbing-barrier':
      return 1.1;
    case 'climbing-window':
      return 0.7;
    case 'climbing':
    case 'climbing-ladders':
    case 'pushing':
    case 'pulling':
      return 0.4;
    case 'inspecting-bike':
    case 'resting-knees':
    case 'signaling':
    case 'crouching':
    case 'sitting':
    case 'sleeping':
    case 'hiding':
    case 'looking-around':
    case 'turning':
    case 'opening-doors':
    case 'collecting-supplies':
    case 'fighting':
    default:
      return 0;
  }
}

export function computeSceneWalkSeconds(
  scene: StoryboardScene,
  upToLocalT: number
): {
  walkedSeconds: number;
  totalWalkSeconds: number;
  isHaltedAtObstacle: boolean;
  isSirenPaused: boolean;
  speedFactor: number;
} {
  const dur = Math.max(0.1, scene.endTime - scene.startTime);
  const speed = getActionMetersPerSecond(scene.action);
  if (speed <= 0.01) {
    return {
      walkedSeconds: 0,
      totalWalkSeconds: 0,
      isHaltedAtObstacle: false,
      isSirenPaused: false,
      speedFactor: 0,
    };
  }

  const primaryObs = scene.obstacles[0] || 'none';
  const hasHardStop = HARD_STOP_OBSTACLES.has(primaryObs);
  const hasEncounterStop =
    scene.encounterType === 'first-encounter' ||
    scene.encounterType === 'helping' ||
    scene.encounterType === 'dangerous';
  const hasSirenPause = SIREN_CUES.has(scene.sfxCue) && dur >= 5;
  const isCrashStop = scene.action === 'bike-crash';
  const stopT = isCrashStop ? 0.38 : hasEncounterStop ? 0.36 : hasHardStop ? 0.62 : 1.0;
  const rampFrac = Math.min(0.045, 0.35 / dur);

  const evalVelocityFactor = (tRaw: number): number => {
    const t = clamp(tRaw, 0, 1);
    let f = 1.0;
    if (hasHardStop || hasEncounterStop || isCrashStop) {
      if (t >= stopT) return 0;
      if (t > stopT - rampFrac) {
        f = Math.min(f, clamp((stopT - t) / Math.max(1e-4, rampFrac), 0, 1));
      }
    }
    if (hasSirenPause) {
      const pStart = 0.22;
      const pEnd = 0.38;
      if (t >= pStart && t <= pEnd) return 0;
      if (t > pStart - rampFrac && t < pStart) {
        f = Math.min(f, clamp((pStart - t) / Math.max(1e-4, rampFrac), 0, 1));
      } else if (t > pEnd && t < pEnd + rampFrac) {
        f = Math.min(f, clamp((t - pEnd) / Math.max(1e-4, rampFrac), 0, 1));
      }
    }
    return f;
  };

  const integrateTrap = (start: number, end: number, steps = 16): number => {
    if (end <= start) return 0;
    const h = (end - start) / steps;
    let sum = 0.5 * (evalVelocityFactor(start) + evalVelocityFactor(end));
    for (let i = 1; i < steps; i++) {
      sum += evalVelocityFactor(start + i * h);
    }
    return sum * h;
  };

  const clampedT = clamp(upToLocalT, 0, 1);
  const walkedFrac = integrateTrap(0, clampedT, 20);
  const totalFrac = integrateTrap(0, 1.0, 24);
  const speedFactor = evalVelocityFactor(clampedT);
  const isHaltedAtObstacle = (hasHardStop || hasEncounterStop) && upToLocalT >= stopT - 0.002;
  const isSirenPaused = hasSirenPause && upToLocalT >= 0.22 && upToLocalT <= 0.38 && !isHaltedAtObstacle;

  return {
    walkedSeconds: walkedFrac * dur,
    totalWalkSeconds: totalFrac * dur,
    isHaltedAtObstacle,
    isSirenPaused,
    speedFactor,
  };
}

export interface SceneTimelineAnchor {
  sceneStartWorldMeters: number;
  sceneTotalWalkMeters: number;
  sceneEndWorldMeters: number;
}

export function computeSceneTimelineAnchors(
  scenes: StoryboardScene[],
  worldSeed: number
): SceneTimelineAnchor[] {
  let cursor = (worldSeed % 97) * 2.5;
  return scenes.map((s) => {
    const info = computeSceneWalkSeconds(s, 1.0);
    const totalM = info.walkedSeconds * getActionMetersPerSecond(s.action);
    const anchor: SceneTimelineAnchor = {
      sceneStartWorldMeters: cursor,
      sceneTotalWalkMeters: totalM,
      sceneEndWorldMeters: cursor + totalM,
    };
    cursor += totalM;
    return anchor;
  });
}

/**
 * Computes the exact FIXED world-space meter coordinate of the primary scene obstacle.
 * Because it is purely a function of scene parameters (never time/localT), obstacles remain
 * 100% stationary in world space while the protagonist and camera advance past them.
 */
export function resolveObstacleWorldMeters(
  scene: StoryboardScene,
  primaryObstacle: ObstacleType,
  sceneStartWorldMeters: number,
  sceneTotalWalkMeters: number
): number {
  const speed = getActionMetersPerSecond(scene.action);
  if (HARD_STOP_OBSTACLES.has(primaryObstacle)) {
    const halfSpanM = primaryObstacle === 'broken-bridge' || primaryObstacle === 'sinkhole' ? 1.55 : 0.78;
    return sceneStartWorldMeters + sceneTotalWalkMeters + 1.15 + halfSpanM;
  }
  if (primaryObstacle === 'campfire' && scene.encounterType === 'group-encounter') {
    return sceneStartWorldMeters + sceneTotalWalkMeters + 1.85;
  }
  if (
    scene.action === 'opening-doors' ||
    scene.action === 'collecting-supplies' ||
    scene.action === 'hiding' ||
    speed <= 0.01
  ) {
    return sceneStartWorldMeters + 1.05;
  }
  const midWalkInfo = computeSceneWalkSeconds(scene, 0.52);
  return sceneStartWorldMeters + midWalkInfo.walkedSeconds * speed;
}

/**
 * Computes the exact FIXED world-space meter coordinate of a persistent scene vehicle.
 * Vehicles never attach to charX or follow the protagonist—they remain anchored on asphalt
 * and scroll naturally across the viewport from right to left as the protagonist advances.
 */
export function resolveVehicleWorldMeters(
  scene: StoryboardScene,
  sceneStartWorldMeters: number,
  sceneTotalWalkMeters: number,
  vObj: WorldObjectRecord,
  indexInScene: number
): number {
  const hasVehicleSurvivor = Boolean(
    scene.otherCharacters?.some(
      (c) =>
        c.behavior === 'trapped-in-car' ||
        c.behavior === 'injured-by-vehicle' ||
        c.behavior === 'child-hiding'
    )
  );
  if (sceneTotalWalkMeters <= 0.05) {
    return sceneStartWorldMeters + vObj.worldMetersX;
  }
  if (
    hasVehicleSurvivor ||
    scene.obstacles[0] === 'abandoned-vehicle' ||
    scene.setPiece === 'maintenance-vehicle'
  ) {
    const centerAnchor = sceneStartWorldMeters + Math.min(sceneTotalWalkMeters * 0.44, 7.5);
    return indexInScene === 0
      ? centerAnchor + (vObj.worldMetersX >= 0 ? Math.min(vObj.worldMetersX, 3.2) : 1.4)
      : centerAnchor + vObj.worldMetersX;
  }
  // Anchor inside early-to-mid travel span so the protagonist approaches from left, runs past it,
  // and exits leaving the vehicle behind for the pursuing horde to weave around.
  const passAnchor = Math.min(sceneTotalWalkMeters * 0.42, 11.5);
  return sceneStartWorldMeters + passAnchor + vObj.worldMetersX;
}

/**
 * Computes fixed world-space meter anchor for scene-specific set-pieces so landmarks stay rooted on ground.
 */
export function resolveSetPieceWorldMeters(
  scene: StoryboardScene,
  sp: SceneSetPiece,
  sceneStartWorldMeters: number,
  sceneTotalWalkMeters: number,
  obsWorldMeters: number
): number {
  const speed = getActionMetersPerSecond(scene.action);
  const travelAnchor = sceneTotalWalkMeters > 0.1 ? Math.min(sceneTotalWalkMeters * 0.42, 11.0) : 0;

  switch (sp) {
    case 'swinging-traffic-light':
      return obsWorldMeters + 1.8;
    case 'abandoned-bus-cars':
      return sceneStartWorldMeters + Math.min(sceneTotalWalkMeters * 0.44, 13.0) + 2.4;
    case 'swinging-road-sign':
      return sceneStartWorldMeters + Math.min(sceneTotalWalkMeters * 0.42, 12.0) + 2.6;
    case 'delivery-truck-overturned-car':
      return sceneStartWorldMeters + travelAnchor + 2.2;
    case 'supermarket-entrance':
      return sceneStartWorldMeters + travelAnchor - 0.8;
    case 'metal-debris-crash':
      return scene.action === 'bike-crash'
        ? sceneStartWorldMeters + sceneTotalWalkMeters
        : sceneStartWorldMeters + Math.max(2.0, sceneTotalWalkMeters - 2.2);
    case 'residential-alley-containers':
      return sceneStartWorldMeters + sceneTotalWalkMeters * 0.5;
    case 'low-metal-barrier':
      return scene.action === 'climbing-barrier'
        ? sceneStartWorldMeters + sceneTotalWalkMeters * 0.5
        : sceneStartWorldMeters - 1.4;
    case 'collapsed-highway-water':
      return obsWorldMeters;
    case 'highway-ramp':
      return sceneStartWorldMeters + Math.min(sceneTotalWalkMeters * 0.35, 7.5);
    case 'maintenance-vehicle':
      return sceneStartWorldMeters + Math.min(sceneTotalWalkMeters * 0.42, 8.0) + 1.8;
    case 'office-entrance-door':
      if (speed > 0.5) return sceneStartWorldMeters + sceneTotalWalkMeters + 0.85;
      return sceneStartWorldMeters - 1.4;
    case 'office-staircase':
      return sceneStartWorldMeters + 1.8;
    case 'broken-window-platform':
      return scene.action === 'climbing-window'
        ? sceneStartWorldMeters + sceneTotalWalkMeters * 0.48 + 0.8
        : sceneStartWorldMeters - 1.2;
    case 'industrial-containers':
    case 'creaking-factory-sign':
      return sceneStartWorldMeters + travelAnchor + 2.0;
    case 'downhill-checkpoint':
      return sceneStartWorldMeters + Math.min(sceneTotalWalkMeters * 0.58, 9.0);
    case 'concrete-hiding-structure':
      return sceneStartWorldMeters + 0.5;
    case 'settlement-watchtower-gate':
      return sceneStartWorldMeters + (speed > 0.1 ? sceneTotalWalkMeters + 4.4 : 4.4);
    default:
      return sceneStartWorldMeters + travelAnchor;
  }
}

function getVehicleDimensionsMeters(variant: string): { halfWidth: number; height: number } {
  if (variant === 'overturned-city-bus' || variant === 'school-bus') {
    return { halfWidth: 5.4, height: 3.1 };
  }
  if (variant === 'blocking-truck') {
    return { halfWidth: 4.8, height: 3.4 };
  }
  if (variant === 'crushed-delivery-van' || variant === 'damaged-ambulance' || variant === 'burned-military-vehicle') {
    return { halfWidth: 2.6, height: 2.35 };
  }
  if (variant === 'construction-excavator') {
    return { halfWidth: 2.4, height: 2.6 };
  }
  if (variant === 'wrecked-motorcycle' || variant === 'roadside-bicycle') {
    return { halfWidth: 0.75, height: 0.9 };
  }
  return { halfWidth: 2.2, height: 1.5 };
}

export function buildSceneObstacleBoxes(
  scene: StoryboardScene,
  sceneWorldObjects: WorldObjectRecord[],
  sceneStartWorldMeters: number,
  sceneTotalWalkMeters: number
): SceneWorldObstacleBox[] {
  const boxes: SceneWorldObstacleBox[] = [];
  const primaryObstacle = scene.obstacles[0] || 'none';
  const obsWorldMeters = resolveObstacleWorldMeters(
    scene,
    primaryObstacle,
    sceneStartWorldMeters,
    sceneTotalWalkMeters
  );
  const sp: SceneSetPiece = scene.setPiece || 'none';
  const spWorldMeters = resolveSetPieceWorldMeters(
    scene,
    sp,
    sceneStartWorldMeters,
    sceneTotalWalkMeters,
    obsWorldMeters
  );

  const vehicleObjs = sceneWorldObjects.filter((o) => o.category === 'vehicle');
  const skipVehicleBox =
    sp === 'abandoned-bus-cars' ||
    sp === 'delivery-truck-overturned-car' ||
    sp === 'maintenance-vehicle';

  if (!skipVehicleBox && primaryObstacle !== 'abandoned-vehicle') {
    vehicleObjs.forEach((vObj, idx) => {
      const dims = getVehicleDimensionsMeters(vObj.variant);
      const center = resolveVehicleWorldMeters(
        scene,
        sceneStartWorldMeters,
        sceneTotalWalkMeters,
        vObj,
        idx
      );
      boxes.push({
        id: vObj.id,
        kind: 'vehicle',
        centerWorldMeters: center,
        halfWidthMeters: dims.halfWidth,
        heightMeters: dims.height,
        isLowBarrier: dims.height <= 1.0,
        isSolidBlock: dims.height > 1.0,
      });
    });
  }

  if (sp === 'abandoned-bus-cars') {
    boxes.push({
      id: `sp-bus-${scene.id}`,
      kind: 'vehicle',
      centerWorldMeters: spWorldMeters,
      halfWidthMeters: 5.2,
      heightMeters: 3.1,
      isLowBarrier: false,
      isSolidBlock: true,
    });
    if (vehicleObjs[1]) {
      boxes.push({
        id: vehicleObjs[1].id,
        kind: 'vehicle',
        centerWorldMeters: spWorldMeters - 9.2,
        halfWidthMeters: 2.2,
        heightMeters: 1.5,
        isLowBarrier: false,
        isSolidBlock: true,
      });
    }
  } else if (sp === 'delivery-truck-overturned-car') {
    boxes.push({
      id: `sp-truck-${scene.id}`,
      kind: 'vehicle',
      centerWorldMeters: spWorldMeters,
      halfWidthMeters: 2.7,
      heightMeters: 2.35,
      isLowBarrier: false,
      isSolidBlock: true,
    });
    if (vehicleObjs[1]) {
      boxes.push({
        id: vehicleObjs[1].id,
        kind: 'vehicle',
        centerWorldMeters: spWorldMeters - 6.8,
        halfWidthMeters: 2.2,
        heightMeters: 1.5,
        isLowBarrier: false,
        isSolidBlock: true,
      });
    }
  } else if (sp === 'maintenance-vehicle') {
    boxes.push({
      id: `sp-maint-${scene.id}`,
      kind: 'vehicle',
      centerWorldMeters: spWorldMeters,
      halfWidthMeters: 2.6,
      heightMeters: 2.35,
      isLowBarrier: false,
      isSolidBlock: true,
    });
  } else if (sp === 'low-metal-barrier') {
    boxes.push({
      id: `sp-barrier-${scene.id}`,
      kind: 'barrier',
      centerWorldMeters: spWorldMeters,
      halfWidthMeters: 0.85,
      heightMeters: 0.9,
      isLowBarrier: true,
      isSolidBlock: false,
    });
  } else if (sp === 'industrial-containers') {
    boxes.push({
      id: `sp-cont-${scene.id}`,
      kind: 'container',
      centerWorldMeters: spWorldMeters + 2.7,
      halfWidthMeters: 2.7,
      heightMeters: 2.6,
      isLowBarrier: false,
      isSolidBlock: true,
    });
  }

  if (primaryObstacle !== 'none') {
    if (primaryObstacle === 'broken-bridge' || primaryObstacle === 'cliff' || primaryObstacle === 'sinkhole') {
      boxes.push({
        id: `obs-chasm-${scene.id}`,
        kind: 'chasm',
        centerWorldMeters: obsWorldMeters,
        halfWidthMeters: 1.55,
        heightMeters: 3.0,
        isLowBarrier: false,
        isSolidBlock: false,
      });
    } else if (
      primaryObstacle === 'metal-barrier' ||
      primaryObstacle === 'concrete-barrier' ||
      primaryObstacle === 'checkpoint-barrier' ||
      primaryObstacle === 'fallen-branch' ||
      primaryObstacle === 'rubble' ||
      primaryObstacle === 'fallen-pole' ||
      primaryObstacle === 'traffic-light-barricade'
    ) {
      boxes.push({
        id: `obs-low-${scene.id}`,
        kind: primaryObstacle === 'rubble' || primaryObstacle === 'fallen-branch' ? 'rubble' : 'barrier',
        centerWorldMeters: obsWorldMeters,
        halfWidthMeters: primaryObstacle === 'rubble' ? 1.1 : 0.85,
        heightMeters: 0.85,
        isLowBarrier: true,
        isSolidBlock: false,
      });
    } else if (primaryObstacle === 'abandoned-vehicle') {
      const lead = vehicleObjs[0];
      const dims = getVehicleDimensionsMeters(lead?.variant || 'missing-door-sedan');
      boxes.push({
        id: `obs-veh-${scene.id}`,
        kind: 'vehicle',
        centerWorldMeters: obsWorldMeters,
        halfWidthMeters: dims.halfWidth,
        heightMeters: dims.height,
        isLowBarrier: false,
        isSolidBlock: true,
      });
    } else if (primaryObstacle === 'shipping-containers') {
      boxes.push({
        id: `obs-ship-${scene.id}`,
        kind: 'container',
        centerWorldMeters: obsWorldMeters,
        halfWidthMeters: 2.4,
        heightMeters: 2.5,
        isLowBarrier: false,
        isSolidBlock: true,
      });
    }
  }

  return boxes;
}

/**
 * Checks whether a front-positioned zombie (distanceMeters > 0) is explicitly justified
 * by the story/narration (e.g. ambush from side street/car/containers, interior staircase, hiding stealth).
 */
export function isFrontZombieJustified(
  scene: StoryboardScene,
  zombie?: SceneZombieUnit
): boolean {
  if (scene.hordeConfig?.allowFrontAmbush) return true;
  if (scene.action === 'hiding' || scene.isInterior) return true;
  if (
    zombie &&
    (zombie.behavior === 'motionless' ||
      zombie.behavior === 'behind-door-glass' ||
      zombie.behavior === 'staircase-descent')
  ) {
    return true;
  }
  if (
    scene.obstacles.some(
      (o) =>
        o === 'shipping-containers' ||
        o === 'staircase' ||
        o === 'locked-door' ||
        o === 'broken-window' ||
        o === 'checkpoint-barrier'
    )
  ) {
    return true;
  }
  const txt = `${scene.narrationExcerpt} ${scene.newVisualDevelopment || ''} ${scene.animationInstructions || ''}`;
  return /dead ahead|boxed in|between two|lunges from|behind (?:a |the |parked )?car|side street|intersecting|side entrance|searching|past the gate|springing from|brush|ambush|stairs|top of the stairs/i.test(
    txt
  );
}

const SWARM_TINTS = ['#7F1D1D', '#991B1B', '#334155', '#3F6212', '#44403C', '#1E293B', '#57534E', '#312E81'];

function classifySceneHordeMode(
  scene: StoryboardScene,
  isInterior: boolean
): 'none' | 'isolated-encounter' | 'pursuit-horde' {
  const zList = scene.zombies || [];
  if (scene.hordeSwarmCount && scene.hordeSwarmCount > 0) return 'pursuit-horde';
  if (scene.hordeConfig?.minSwarmSize && scene.hordeConfig.minSwarmSize > 0) return 'pursuit-horde';
  if (zList.length === 0) return 'none';

  if (scene.hordeConfig?.isolatedEncounter) return 'isolated-encounter';
  if (isInterior || scene.action === 'hiding') return 'isolated-encounter';

  // Isolated motionless pre-chase sighting (e.g. Scene 2 single motionless zombie)
  const allStatic = zList.every(
    (z) =>
      z.behavior === 'motionless' ||
      z.behavior === 'behind-door-glass' ||
      z.behavior === 'staircase-descent'
  );
  if (allStatic) return 'isolated-encounter';

  // Isolated boxed-in alley encounter (Scene 21-22)
  if (
    scene.setPiece === 'residential-alley-containers' &&
    (scene.action === 'walking' || scene.action === 'looking-around')
  ) {
    return 'isolated-encounter';
  }

  // Otherwise, any exterior pursuit/chase scene with running/swarming/reaching/stumbling/limping/emerging zombies
  const hasPursuitBehavior = zList.some(
    (z) =>
      z.behavior === 'running' ||
      z.behavior === 'swarming' ||
      z.behavior === 'reaching' ||
      z.behavior === 'stumbling' ||
      z.behavior === 'limping' ||
      z.behavior === 'climbing-barrier' ||
      (z.behavior === 'emerging' && z.distanceMeters < 0)
  );
  return hasPursuitBehavior ? 'pursuit-horde' : 'isolated-encounter';
}

function getTargetSwarmSizeForScene(
  scene: StoryboardScene,
  sceneIndex: number,
  totalScenes: number
): number {
  if (scene.hordeSwarmCount && scene.hordeSwarmCount > 0) {
    return Math.max(scene.hordeSwarmCount, 42);
  }
  if (scene.hordeConfig?.minSwarmSize && scene.hordeConfig.minSwarmSize > 0) {
    return scene.hordeConfig.minSwarmSize;
  }
  const storyProg = totalScenes > 1 ? sceneIndex / (totalScenes - 1) : 0.5;
  // Early opening outbreak (< 55s): still render a genuine threatening pack (14-18)
  if (scene.startTime < 55 && storyProg < 0.12) {
    return scene.camera === 'rear-view' ? 18 : 14;
  }
  const base = Math.round(lerp(20, 44, storyProg));
  const camBonus =
    scene.camera === 'rear-view' || scene.camera === 'wide-establishing'
      ? 10
      : scene.camera === 'close-up'
      ? -4
      : 0;
  return clamp(base + camBonus, 16, 58);
}

/**
 * Resolves obstacle interaction for a single zombie at a given world X position.
 */
function solveObstacleAvoidance(
  zombieWorldM: number,
  seed: number,
  time: number,
  obstacleBoxes: SceneWorldObstacleBox[],
  baseLaneDepthM: number
): {
  adjustedWorldM: number;
  laneDepthOffsetM: number;
  yOffsetMeters: number;
  stumble: boolean;
  speedMultiplier: number;
  obstacleAction: SimulatedZombieMember['obstacleAction'];
} {
  let adjustedWorldM = zombieWorldM;
  let laneDepthOffsetM = baseLaneDepthM;
  let yOffsetMeters = 0;
  let stumble = false;
  let speedMultiplier = 1.0;
  let obstacleAction: SimulatedZombieMember['obstacleAction'] = 'none';

  for (const box of obstacleBoxes) {
    const dx = adjustedWorldM - box.centerWorldMeters;
    const margin = box.halfWidthMeters + 0.55;
    if (Math.abs(dx) > margin) continue;

    const u = 1 - Math.abs(dx) / margin; // 0 at edge, 1 at center
    const smoothCurve = Math.sin(clamp(u, 0, 1) * Math.PI * 0.5);

    if (box.kind === 'chasm') {
      // Stop on the near brink instead of walking on empty air
      const brinkX = box.centerWorldMeters - box.halfWidthMeters - 0.35;
      if (adjustedWorldM > brinkX) {
        adjustedWorldM = brinkX - (seed % 5) * 0.25;
        speedMultiplier = 0.15;
        obstacleAction = 'brink-hold';
      }
      continue;
    }

    if (box.isLowBarrier) {
      const modePick = seed % 10;
      if (modePick < 5) {
        // Climb over low barrier / wreckage
        yOffsetMeters -= smoothCurve * Math.min(0.95, box.heightMeters * 0.88);
        speedMultiplier *= 0.65;
        obstacleAction = 'climb';
      } else if (modePick < 8) {
        // Stumble & recover over rubble/barrier
        stumble = u > 0.22 && Math.sin(time * 3.1 + seed) > -0.35;
        yOffsetMeters -= smoothCurve * 0.24;
        speedMultiplier *= stumble ? 0.52 : 0.78;
        obstacleAction = 'stumble';
      } else {
        // Detour laterally around end of barrier
        const side = seed % 2 === 0 ? 1 : -1;
        laneDepthOffsetM += side * smoothCurve * 0.65;
        obstacleAction = side > 0 ? 'detour-front' : 'detour-back';
      }
    } else if (box.isSolidBlock) {
      // Swerve clearly into foreground or background lane around buses, trucks, cars, containers
      const laneSide = seed % 2 === 0 ? 1 : -1;
      const pushMag = box.halfWidthMeters > 3.2 ? 0.95 : 0.78;
      laneDepthOffsetM = lerp(baseLaneDepthM, laneSide * pushMag, smoothCurve);
      speedMultiplier *= 0.86;
      obstacleAction = laneSide > 0 ? 'detour-front' : 'detour-back';
    }
  }

  return {
    adjustedWorldM,
    laneDepthOffsetM,
    yOffsetMeters,
    stumble,
    speedMultiplier,
    obstacleAction,
  };
}

/**
 * Evaluates the full persistent horde & obstacle state at any frame timestamp.
 */
export function evaluateSceneHordeAtTime(params: {
  scene: StoryboardScene;
  sceneIndex: number;
  totalScenes: number;
  localT: number;
  time: number;
  protagonistWorldMeters: number;
  sceneStartWorldMeters: number;
  sceneTotalWalkMeters: number;
  isInterior: boolean;
  obstacleBoxes: SceneWorldObstacleBox[];
}): HordeSimulationState {
  const {
    scene,
    sceneIndex,
    totalScenes,
    localT,
    time,
    protagonistWorldMeters,
    sceneStartWorldMeters,
    sceneTotalWalkMeters,
    isInterior,
    obstacleBoxes,
  } = params;

  const pursuitStart = scene.hordeConfig?.pursuitStartTime;
  const beforePursuitStart = typeof pursuitStart === 'number' && time < pursuitStart;
  const mode = beforePursuitStart ? 'none' : classifySceneHordeMode(scene, isInterior);
  const members: SimulatedZombieMember[] = [];
  const effectiveLocalT =
    typeof pursuitStart === 'number' && !beforePursuitStart
      ? clamp((time - pursuitStart) / Math.max(0.5, scene.endTime - pursuitStart), 0, 1)
      : localT;
  const surgeCurve = easeInOut(clamp(effectiveLocalT, 0, 1));

  if (mode === 'none') {
    return {
      sceneId: scene.id,
      sceneNumber: scene.sceneNumber,
      mode,
      protagonistWorldMeters,
      pursuitDirection: 1,
      hordeCentroidMeters: protagonistWorldMeters - 20,
      closestZombieGapMeters: -20,
      hordeCount: 0,
      hordeSpeedMps: 0,
      obstacleBoxes,
      members,
    };
  }

  const authored = scene.zombies || [];
  const buildMember = (
    z: SceneZombieUnit,
    isProceduralSwarm: boolean,
    baseLaneM: number
  ): SimulatedZombieMember => {
    const seed = hashString(z.id);
    const phaseOffset = (seed % 100) * 0.07;
    const spScale = z.speedScale ?? (0.9 + (seed % 26) * 0.012);

    // Enforce strict pursuit behind protagonist unless front ambush is justified
    let rawDist = z.distanceMeters;
    if (rawDist > 0 && !isFrontZombieJustified(scene, z)) {
      rawDist = -Math.max(2.1, Math.abs(rawDist));
    }

    let distM = rawDist;
    let resolvedAction: CharacterAction = 'walking';
    let resolvedStumble = false;
    let resolvedReach = 0.68;
    let extraYOffM = z.yOffsetMeters ?? 0;

    if (z.behavior === 'motionless') {
      resolvedAction = 'looking-around';
      resolvedReach = 0.1;
    } else if (z.behavior === 'emerging') {
      const em = easeInOut(clamp(effectiveLocalT * 1.5, 0, 1));
      const dir = rawDist <= 0 ? 1 : -1;
      distM = lerp(rawDist - 1.15 * dir, rawDist, em);
      resolvedAction = effectiveLocalT > 0.08 ? 'running' : 'walking';
    } else if (z.behavior === 'running' || z.behavior === 'swarming') {
      const dir = rawDist <= 0 ? 1 : -1;
      const catchup = lerp(-0.55, 0.9, surgeCurve) * spScale;
      const stride = Math.sin(time * 2.9 + phaseOffset) * 0.15;
      distM += (catchup + stride) * dir;
      resolvedAction = 'running';
      resolvedReach = 0.88 + (seed % 3) * 0.05;
    } else if (z.behavior === 'limping') {
      const dir = rawDist <= 0 ? 1 : -1;
      distM += lerp(-0.28, 0.36, surgeCurve) * dir;
      resolvedAction = 'injured-walking';
      resolvedReach = 0.64;
    } else if (z.behavior === 'stumbling') {
      const dir = rawDist <= 0 ? 1 : -1;
      // Independent stumble + fall + recovery cadence per zombie
      const stumbleWave = Math.sin(time * 2.1 + phaseOffset * 1.4);
      resolvedStumble = (localT > 0.28 && localT < 0.64 && seed % 2 === 0) || stumbleWave > 0.68;
      distM += lerp(-0.4, resolvedStumble ? 0.08 : 0.72, surgeCurve) * dir;
      resolvedAction = resolvedStumble ? 'exhausted-walking' : 'running';
      resolvedReach = 0.76;
    } else if (z.behavior === 'reaching') {
      const dir = rawDist <= 0 ? 1 : -1;
      distM += lerp(-0.35, 0.55, surgeCurve) * dir;
      resolvedAction = 'running';
      resolvedReach = 1.0;
    } else if (z.behavior === 'climbing-barrier') {
      resolvedAction = 'climbing-barrier';
      extraYOffM -= Math.sin(clamp(localT, 0, 1) * Math.PI) * 0.75;
    } else if (z.behavior === 'staircase-descent') {
      const desc = easeInOut(clamp(localT, 0, 1));
      distM = lerp(rawDist + 1.8, rawDist - 0.4, desc);
      extraYOffM = -lerp(2.4, 0.35, desc);
      resolvedAction = 'walking';
    } else if (z.behavior === 'behind-door-glass') {
      resolvedAction = 'looking-around';
      extraYOffM = -0.1;
      resolvedReach = 0.9;
    } else if (z.behavior === 'searching') {
      distM += Math.sin(time * 1.4 + phaseOffset) * 0.9;
      resolvedAction = 'walking';
      resolvedReach = 0.65;
    }

    // Clamp procedural/pursuing zombies strictly behind protagonist (never pop ahead of him)
    if (rawDist <= 0 && distM > -0.95 && z.behavior !== 'behind-door-glass') {
      distM = -0.95 - (seed % 7) * 0.08;
    }

    const initialWorldM = protagonistWorldMeters + distM;
    const obsSolve =
      z.behavior === 'motionless' ||
      z.behavior === 'behind-door-glass' ||
      z.behavior === 'staircase-descent'
        ? {
            adjustedWorldM: initialWorldM,
            laneDepthOffsetM: baseLaneM,
            yOffsetMeters: 0,
            stumble: false,
            speedMultiplier: 1,
            obstacleAction: 'none' as const,
          }
        : solveObstacleAvoidance(initialWorldM, seed, time, obstacleBoxes, baseLaneM);

    const finalRelDistM = obsSolve.adjustedWorldM - protagonistWorldMeters;
    const facingDir: 1 | -1 = finalRelDistM <= 0 ? 1 : -1;
    const isClimbing = obsSolve.obstacleAction === 'climb';
    const finalAction: CharacterAction = isClimbing
      ? 'climbing-barrier'
      : obsSolve.stumble
      ? 'exhausted-walking'
      : resolvedAction;

    const selfSpeed =
      finalAction === 'running'
        ? 3.45 * spScale * obsSolve.speedMultiplier
        : finalAction === 'injured-walking'
        ? 1.15 * spScale
        : 1.55 * spScale * obsSolve.speedMultiplier;

    const walkedMeters = Math.abs(
      protagonistWorldMeters * 0.44 + time * selfSpeed + phaseOffset * 2.1
    );

    return {
      ...z,
      distanceMeters: Number(finalRelDistM.toFixed(3)),
      worldMetersX: Number(obsSolve.adjustedWorldM.toFixed(3)),
      relDistMeters: Number(finalRelDistM.toFixed(3)),
      facingDir,
      laneDepthOffsetM: obsSolve.laneDepthOffsetM,
      obstacleAction: obsSolve.obstacleAction,
      isProceduralSwarm,
      resolvedAction: finalAction,
      resolvedReach,
      resolvedStumble: resolvedStumble || obsSolve.stumble,
      resolvedYOffsetMeters: extraYOffM + obsSolve.yOffsetMeters,
      walkedMeters,
    };
  };

  for (let i = 0; i < authored.length; i++) {
    const baseLane = ((i % 3) - 1) * 0.14;
    members.push(buildMember(authored[i], false, baseLane));
  }

  // Expand massive multi-depth horde behind the protagonist during active pursuit scenes
  if (mode === 'pursuit-horde') {
    const targetSwarmSize = getTargetSwarmSizeForScene(scene, sceneIndex, totalScenes);
    const needed = Math.max(0, targetSwarmSize - members.length);
    const sceneSeed = hashString(`${scene.id}:${scene.districtId}:swarm`);

    for (let i = 0; i < needed; i++) {
      const h = hashString(`swarm-${scene.id}-${i}-${sceneSeed}`);
      const layerRoll = i / Math.max(1, needed);
      // 22% near wave, 38% mid wave, 40% deep far wave + alley emergers
      const depthLayer: SceneZombieUnit['depthLayer'] =
        layerRoll < 0.22 ? 'near' : layerRoll < 0.6 ? 'mid' : 'far';

      // Spread densely inside visible tracking corridor strictly BEHIND protagonist
      const laneJitter = ((h % 19) - 9) * 0.08;
      const wideSpanBoost =
        scene.camera === 'wide-establishing' || scene.camera === 'high-angle' ? 1.85 : 1.0;
      let distMeters = -2.2;
      let yOffsetMeters = 0;
      if (depthLayer === 'near') {
        distMeters = -1.35 - (i % 6) * 0.38 - ((h % 11) / 28);
      } else if (depthLayer === 'mid') {
        distMeters = -1.85 - (i % 10) * 0.28 * wideSpanBoost - ((h % 13) / 24);
        yOffsetMeters = -0.09 - (h % 4) * 0.03;
      } else {
        distMeters = -2.25 - (i % 14) * 0.25 * wideSpanBoost - ((h % 17) / 22);
        yOffsetMeters = -0.22 - (h % 6) * 0.04;
      }

      const behRoll = h % 10;
      const behavior: SceneZombieUnit['behavior'] =
        scene.startTime < 45 && behRoll < 3
          ? 'emerging'
          : behRoll < 5
          ? 'running'
          : behRoll < 7
          ? 'swarming'
          : behRoll === 7
          ? 'stumbling'
          : behRoll === 8
          ? 'limping'
          : 'reaching';

      const unit: SceneZombieUnit = {
        id: `swarm-${scene.id}-${i}`,
        behavior,
        distanceMeters: Number(distMeters.toFixed(2)),
        depthLayer,
        yOffsetMeters,
        heightScale: Number((0.88 + ((h >> 3) % 21) * 0.01).toFixed(2)),
        clothingTint: SWARM_TINTS[h % SWARM_TINTS.length],
        jawOpen: true,
        speedScale: Number((0.86 + ((h >> 5) % 34) * 0.01).toFixed(2)),
      };

      // Stagger lateral lane offsets so runners visibly weave, crowd, and jostle
      const baseLane = laneJitter + ((i % 5) - 2) * 0.14;
      members.push(buildMember(unit, true, baseLane));
    }
  }

  // Sort back-to-front by depthLayer and laneDepthOffsetM so foreground runners cleanly overlap rear runners
  const depthRank = (m: SimulatedZombieMember): number => {
    const base = m.depthLayer === 'far' ? 0 : m.depthLayer === 'mid' ? 10 : 20;
    return base + m.laneDepthOffsetM;
  };
  members.sort((a, b) => depthRank(a) - depthRank(b));

  const behindMembers = members.filter((m) => m.relDistMeters <= 0);
  const closestGap =
    behindMembers.length > 0
      ? Math.max(...behindMembers.map((m) => m.relDistMeters))
      : -30;
  const centroid =
    behindMembers.length > 0
      ? behindMembers.reduce((acc, m) => acc + m.worldMetersX, 0) / behindMembers.length
      : protagonistWorldMeters - 12;
  const avgSpeed =
    members.length > 0
      ? members.reduce((acc, m) => acc + (m.speedScale ?? 1.0) * 3.4, 0) / members.length
      : 0;

  return {
    sceneId: scene.id,
    sceneNumber: scene.sceneNumber,
    mode,
    protagonistWorldMeters,
    pursuitDirection: 1,
    hordeCentroidMeters: Number(centroid.toFixed(2)),
    closestZombieGapMeters: Number(closestGap.toFixed(2)),
    hordeCount: members.length,
    hordeSpeedMps: Number(avgSpeed.toFixed(2)),
    obstacleBoxes,
    members,
  };
}

/**
 * Automatic Animation Validation System.
 * Audits every scene across all 9 spatial, directional, swarm-density, static-world,
 * camera-separation, and obstacle-collision requirements.
 */
export function validateProjectAnimation(project: StoryProject): AnimationValidationIssue[] {
  const issues: AnimationValidationIssue[] = [];
  const ws = ensureWorldStateForProject(project);
  const anchors = computeSceneTimelineAnchors(project.scenes, project.worldBlueprint.seed || 4072);

  for (let i = 0; i < project.scenes.length; i++) {
    const sc = project.scenes[i];
    const anchor = anchors[i];
    const district =
      project.worldBlueprint.districts.find((d) => d.id === sc.districtId) ||
      project.worldBlueprint.districts[0];
    const isInterior = Boolean(district?.isInterior || sc.isInterior);
    const sceneEnv = ws.sceneEnvironments[sc.id];
    const sceneWorldObjects = sceneEnv
      ? ws.objects.filter((o) => sceneEnv.objectIds.includes(o.id))
      : [];

    const obstacleBoxes = buildSceneObstacleBoxes(
      sc,
      sceneWorldObjects,
      anchor.sceneStartWorldMeters,
      anchor.sceneTotalWalkMeters
    );

    const startWalk = computeSceneWalkSeconds(sc, 0);
    const endWalk = computeSceneWalkSeconds(sc, 1.0);
    const speed = getActionMetersPerSecond(sc.action);
    const pStartM = anchor.sceneStartWorldMeters + startWalk.walkedSeconds * speed;
    const pEndM = anchor.sceneStartWorldMeters + endWalk.walkedSeconds * speed;

    // Rule 6 & 7: Forward world progression past stationary vehicles & landmarks
    if (speed > 0.5 && anchor.sceneTotalWalkMeters > 0.5) {
      if (!(pEndM > pStartM)) {
        issues.push({
          id: `val-prog-${sc.id}`,
          rule: 'forward-world-progression',
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          message: `Scene ${sc.sceneNumber}: Protagonist did not advance in world coordinates during moving action "${sc.action}".`,
        });
      }
      for (const box of obstacleBoxes) {
        if (!Number.isFinite(box.centerWorldMeters)) {
          issues.push({
            id: `val-static-${sc.id}-${box.id}`,
            rule: 'static-world-objects',
            severity: 'warning',
            sceneId: sc.id,
            sceneNumber: sc.sceneNumber,
            message: `Scene ${sc.sceneNumber}: Environmental object "${box.id}" has non-finite world coordinate.`,
          });
        }
      }
    }

    // Rule 4 & 5: Authored front zombies must have explicit narrative justification
    for (const z of sc.zombies || []) {
      if (z.distanceMeters > 0 && !isFrontZombieJustified(sc, z)) {
        issues.push({
          id: `val-front-${sc.id}-${z.id}`,
          rule: 'no-unmotivated-front-spawn',
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          message: `Scene ${sc.sceneNumber}: Zombie "${z.id}" spawned ahead (+${z.distanceMeters}m) without story ambush/blockade justification.`,
        });
      }
    }

    // Evaluate simulated horde mid-scene
    const sim = evaluateSceneHordeAtTime({
      scene: sc,
      sceneIndex: i,
      totalScenes: project.scenes.length,
      localT: 0.5,
      time: (sc.startTime + sc.endTime) * 0.5,
      protagonistWorldMeters: (pStartM + pEndM) * 0.5,
      sceneStartWorldMeters: anchor.sceneStartWorldMeters,
      sceneTotalWalkMeters: anchor.sceneTotalWalkMeters,
      isInterior,
      obstacleBoxes,
    });

    if (sim.mode === 'pursuit-horde') {
      // Rule 1 & 2: Pursuing zombies behind protagonist & facing right (+1)
      const invalidBehind = sim.members.filter(
        (m) => m.isProceduralSwarm && (m.relDistMeters >= 0 || m.facingDir !== 1)
      );
      if (invalidBehind.length > 0) {
        issues.push({
          id: `val-dir-${sc.id}`,
          rule: 'horde-behind-protagonist',
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          message: `Scene ${sc.sceneNumber}: ${invalidBehind.length} swarm zombie(s) drifted ahead of protagonist or inverted chase direction.`,
        });
      }

      // Rule 3: Minimum horde density for pursuit scenes
      const minExpected = sc.startTime < 55 ? 6 : 14;
      if (sim.hordeCount < minExpected) {
        issues.push({
          id: `val-dense-${sc.id}`,
          rule: 'horde-minimum-density',
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          message: `Scene ${sc.sceneNumber}: Horde count (${sim.hordeCount}) below minimum pursuit swarm (${minExpected}).`,
        });
      }

      // Rule 8: Ensure solid obstacle boxes never overlap zombies without detour/climb resolution
      for (const box of obstacleBoxes) {
        if (!box.isSolidBlock) continue;
        const rawCollisions = sim.members.filter(
          (m) =>
            Math.abs(m.worldMetersX - box.centerWorldMeters) < box.halfWidthMeters * 0.8 &&
            m.obstacleAction === 'none'
        );
        if (rawCollisions.length > 0) {
          issues.push({
            id: `val-obs-${sc.id}-${box.id}`,
            rule: 'obstacle-collision-plausibility',
            severity: 'warning',
            sceneId: sc.id,
            sceneNumber: sc.sceneNumber,
            message: `Scene ${sc.sceneNumber}: ${rawCollisions.length} zombie(s) passed through solid obstacle "${box.id}" without detour.`,
          });
        }
      }
    }
  }

  return issues;
}

/**
 * Automatically corrects storyboard zombie directions and pursuit swarm settings
 * if any unmotivated front spawns or sparse chase hordes are detected.
 */
export function autoCorrectStoryboardForPursuit(project: StoryProject): StoryboardScene[] {
  const storyHasAnyZombies = project.scenes.some(
    (s) => (s.zombies && s.zombies.length > 0) || Boolean(s.hordeSwarmCount)
  );

  return project.scenes.map((sc, idx) => {
    const txt = `${sc.narrationExcerpt} ${sc.environmentDescription}`.toLowerCase();
    const describesLargePursuit =
      /horde|swarm|pack|dozens|crowd|massive|pouring|flood|chasing|pursuing/i.test(txt);

    let nextZombies = sc.zombies;
    if (sc.zombies && sc.zombies.length > 0) {
      nextZombies = sc.zombies.map((z, zi) => {
        if (z.distanceMeters > 0 && !isFrontZombieJustified(sc, z)) {
          return {
            ...z,
            distanceMeters: -Number((2.4 + zi * 1.15).toFixed(2)),
          };
        }
        return z;
      });
    } else if (idx === 0 && storyHasAnyZombies && !sc.isInterior) {
      nextZombies = [
        {
          id: `z-open-1`,
          behavior: 'running',
          distanceMeters: -2.6,
          depthLayer: 'near',
          clothingTint: '#7F1D1D',
          jawOpen: true,
        },
        {
          id: `z-open-2`,
          behavior: 'swarming',
          distanceMeters: -4.2,
          depthLayer: 'mid',
          clothingTint: '#334155',
          jawOpen: true,
        },
      ];
    }

    let nextHordeConfig = sc.hordeConfig;
    if (idx === 0 && storyHasAnyZombies && !sc.isInterior) {
      nextHordeConfig = {
        ...nextHordeConfig,
        minSwarmSize: Math.max(nextHordeConfig?.minSwarmSize || 0, 16),
        pursuitStartTime: nextHordeConfig?.pursuitStartTime ?? 1.0,
      };
    } else if (
      describesLargePursuit &&
      !sc.isInterior &&
      sc.action !== 'hiding' &&
      sc.startTime >= 55 &&
      !sc.hordeSwarmCount &&
      (!nextZombies || nextZombies.length > 0)
    ) {
      const target = idx > project.scenes.length * 0.7 ? 36 : 24;
      nextHordeConfig = {
        ...nextHordeConfig,
        minSwarmSize: Math.max(nextHordeConfig?.minSwarmSize || 0, target),
      };
    }

    if (nextZombies === sc.zombies && nextHordeConfig === sc.hordeConfig) {
      return sc;
    }

    return {
      ...sc,
      zombies: nextZombies,
      hordeConfig: nextHordeConfig,
    };
  });
}
