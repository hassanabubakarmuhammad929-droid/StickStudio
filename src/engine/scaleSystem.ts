import type { WorldArchetype, WorldScaleReference } from '../types/studio';

export const DEFAULT_SCALE_REFERENCE: WorldScaleReference = {
  humanHeightMeters: 1.75,
  passengerCarLengthMeters: 4.5,
  passengerCarHeightMeters: 1.5,
  suvHeightMeters: 1.85,
  busHeightMeters: 3.25,
  busLengthMeters: 11.2,
  truckHeightMeters: 3.6,
  doorwayHeightMeters: 2.08,
  floorHeightMeters: 3.0,
  streetlightHeightMeters: 8.2,
  largeTreeHeightMeters: 12.0,
  roadLaneWidthMeters: 3.4,
};

// Base world unit: pixels per 1.0 real-world meter at 1.0x camera zoom on a 540px tall reference frame.
// At 540p: 1m = 42px -> 1.75m adult human = 73.5px tall, 4.5m car = 189px long x 63px tall,
// 3.25m bus = 136.5px tall x 470px long, 8.2m streetlight = 344px tall, 3.0m floor = 126px.
export function getBasePixelsPerMeter(canvasHeight: number): number {
  return (canvasHeight / 540) * 42;
}

export function metersToPx(
  meters: number,
  pxPerMeter: number,
  perspectiveDistanceFactor = 1.0
): number {
  return meters * pxPerMeter * perspectiveDistanceFactor;
}

export function createScaleReferenceForArchetype(archetype: WorldArchetype): WorldScaleReference {
  if (archetype === 'prehistoric-jungle-basin') {
    return {
      ...DEFAULT_SCALE_REFERENCE,
      largeTreeHeightMeters: 16.5,
    };
  }
  if (archetype === 'underground-subterranean-city') {
    return {
      ...DEFAULT_SCALE_REFERENCE,
      floorHeightMeters: 3.4,
      doorwayHeightMeters: 2.15,
    };
  }
  return { ...DEFAULT_SCALE_REFERENCE };
}

export function resolveScaleReference(scale?: Partial<WorldScaleReference>): WorldScaleReference {
  return {
    humanHeightMeters: clampRange(scale?.humanHeightMeters, 1.6, 1.9, DEFAULT_SCALE_REFERENCE.humanHeightMeters),
    passengerCarLengthMeters: clampRange(
      scale?.passengerCarLengthMeters,
      4.0,
      5.0,
      DEFAULT_SCALE_REFERENCE.passengerCarLengthMeters
    ),
    passengerCarHeightMeters: clampRange(
      scale?.passengerCarHeightMeters,
      1.4,
      1.6,
      DEFAULT_SCALE_REFERENCE.passengerCarHeightMeters
    ),
    suvHeightMeters: clampRange(scale?.suvHeightMeters, 1.7, 2.0, DEFAULT_SCALE_REFERENCE.suvHeightMeters),
    busHeightMeters: clampRange(scale?.busHeightMeters, 3.0, 3.5, DEFAULT_SCALE_REFERENCE.busHeightMeters),
    busLengthMeters: clampRange(scale?.busLengthMeters, 10.0, 13.0, DEFAULT_SCALE_REFERENCE.busLengthMeters),
    truckHeightMeters: clampRange(scale?.truckHeightMeters, 3.0, 4.0, DEFAULT_SCALE_REFERENCE.truckHeightMeters),
    doorwayHeightMeters: clampRange(scale?.doorwayHeightMeters, 2.0, 2.15, DEFAULT_SCALE_REFERENCE.doorwayHeightMeters),
    floorHeightMeters: clampRange(scale?.floorHeightMeters, 2.7, 3.4, DEFAULT_SCALE_REFERENCE.floorHeightMeters),
    streetlightHeightMeters: clampRange(
      scale?.streetlightHeightMeters,
      6.0,
      12.0,
      DEFAULT_SCALE_REFERENCE.streetlightHeightMeters
    ),
    largeTreeHeightMeters: clampRange(
      scale?.largeTreeHeightMeters,
      5.0,
      20.0,
      DEFAULT_SCALE_REFERENCE.largeTreeHeightMeters
    ),
    roadLaneWidthMeters: clampRange(
      scale?.roadLaneWidthMeters,
      3.0,
      3.7,
      DEFAULT_SCALE_REFERENCE.roadLaneWidthMeters
    ),
  };
}

function clampRange(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}
