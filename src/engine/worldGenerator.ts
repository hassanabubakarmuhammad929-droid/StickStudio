import type {
  AudioMixConfig,
  CameraComposition,
  CharacterAccessory,
  CharacterAction,
  CharacterBible,
  CharacterCondition,
  DistrictNode,
  DistrictZoneType,
  EmotionalState,
  EncounterType,
  EnvironmentalEventType,
  LandmarkSpec,
  LightingMood,
  ObstacleType,
  OutputQualityId,
  ProtagonistInteractionMode,
  SceneCharacterAppearance,
  SoundscapePresetId,
  StoryboardScene,
  StoryCharacter,
  StoryProject,
  VisualStyleId,
  WorldArchetype,
  WorldBlueprint,
} from '../types/studio';
import { createScaleReferenceForArchetype } from './scaleSystem';
import { detectTimeMarkersFromNarration } from './timeMarkerEngine';
import { buildWorldStateForProject } from './worldStateEngine';

export const VISUAL_STYLES: Array<{
  id: VisualStyleId;
  name: string;
  description: string;
}> = [
  {
    id: 'cinematic-stickman',
    name: 'Cinematic Stickman',
    description: 'Default. Clean dark stick-figure protagonist inside vast illustrated multi-layer environments with volumetric lighting.',
  },
  {
    id: 'classic-minimalist',
    name: 'Classic Minimalist Stickman',
    description: 'Crisp high-contrast silhouette figure against streamlined architectural layers and clean horizon geometry.',
  },
  {
    id: 'hand-drawn-2d',
    name: 'Hand-Drawn 2D Animation',
    description: 'Expressive inked contours, textured paper grain, and storybook environmental brushwork.',
  },
  {
    id: 'detailed-illustrated',
    name: 'Detailed Illustrated Environments',
    description: 'Dense architectural ruin detail, layered foliage, debris fields, and deep atmospheric perspective.',
  },
  {
    id: 'dark-atmospheric',
    name: 'Dark Atmospheric Survival',
    description: 'Deep moody shadows, strong rim highlights, flashlight beams, and dramatic storm/ash contrast.',
  },
];

export const SOUNDSCAPE_CATALOG: Array<{
  id: SoundscapePresetId;
  name: string;
  description: string;
}> = [
  { id: 'none', name: 'Narration Only', description: 'Keep uploaded narration clean without ambient bed' },
  { id: 'wasteland-wind', name: 'Nuclear Wasteland Wind', description: 'Hollow urban wind across concrete ruins and ash' },
  { id: 'flooded-rain', name: 'Coastal Rain & Surge', description: 'Steady rain over flooded streets and harbor water' },
  { id: 'arctic-gale', name: 'Frozen City Gale', description: 'High-altitude blizzard gusts across ice-locked towers' },
  { id: 'subterranean-drip', name: 'Subterranean Tunnel', description: 'Deep cavernous resonance and echoing water drips' },
  { id: 'cave-fire', name: 'Shelter Campfire', description: 'Warm crackling hearth and low protective ambience' },
  { id: 'jungle-drums', name: 'Primal Canopy Pulse', description: 'Low rhythmic pulse for prehistoric forest tension' },
];

export const CHARACTER_ACTIONS: Array<{ id: CharacterAction; label: string }> = [
  { id: 'walking', label: 'Walking' },
  { id: 'running', label: 'Running' },
  { id: 'sprinting', label: 'Sprinting' },
  { id: 'jumping', label: 'Jumping' },
  { id: 'climbing', label: 'Climbing' },
  { id: 'crawling', label: 'Crawling' },
  { id: 'crouching', label: 'Crouching' },
  { id: 'falling', label: 'Falling' },
  { id: 'sliding', label: 'Sliding' },
  { id: 'swimming', label: 'Swimming' },
  { id: 'hiding', label: 'Hiding' },
  { id: 'looking-around', label: 'Looking Around' },
  { id: 'turning', label: 'Turning' },
  { id: 'sitting', label: 'Sitting' },
  { id: 'sleeping', label: 'Sleeping' },
  { id: 'carrying', label: 'Carrying Object' },
  { id: 'opening-doors', label: 'Opening Doors' },
  { id: 'climbing-ladders', label: 'Climbing Ladders' },
  { id: 'pushing', label: 'Pushing Object' },
  { id: 'pulling', label: 'Pulling Object' },
  { id: 'collecting-supplies', label: 'Collecting Supplies' },
  { id: 'fighting', label: 'Fighting / Defending' },
  { id: 'escaping-danger', label: 'Escaping Danger' },
  { id: 'injured-walking', label: 'Injured Walking' },
  { id: 'exhausted-walking', label: 'Exhausted Walking' },
  { id: 'cycling', label: 'Cycling' },
  { id: 'fast-cycling', label: 'Fast Cycling' },
  { id: 'bike-crash', label: 'Bicycle Crash' },
  { id: 'inspecting-bike', label: 'Inspecting Jammed Bike' },
  { id: 'climbing-barrier', label: 'Climbing Barrier' },
  { id: 'climbing-window', label: 'Climbing Through Window' },
  { id: 'resting-knees', label: 'Exhausted (Hands on Knees)' },
  { id: 'signaling', label: 'Signaling Watchtower' },
];

export const CAMERA_COMPOSITIONS: Array<{ id: CameraComposition; label: string }> = [
  { id: 'wide-establishing', label: 'Wide Establishing Shot' },
  { id: 'side-tracking', label: 'Side-Scrolling Tracking' },
  { id: 'rear-view', label: 'Rear Over-Shoulder Shot' },
  { id: 'medium', label: 'Medium Shot' },
  { id: 'close-up', label: 'Dramatic Close-Up' },
  { id: 'high-angle', label: 'High-Angle Overview' },
  { id: 'low-angle', label: 'Low-Angle Scale Shot' },
  { id: 'slow-reveal', label: 'Slow Cinematic Reveal' },
  { id: 'static-observation', label: 'Static Observation Hold' },
  { id: 'zoom-in', label: 'Slow Zoom-In' },
  { id: 'zoom-out', label: 'Wide Zoom-Out' },
  { id: 'pan-left', label: 'Horizontal Pan Left' },
  { id: 'pan-right', label: 'Horizontal Pan Right' },
  { id: 'tilt-up-reveal', label: 'Upward Scale Reveal' },
  { id: 'tilt-down', label: 'Downward Reveal' },
  { id: 'dramatic-shake', label: 'Tremor Camera Shake' },
  { id: 'static-tension', label: 'Static Tension Hold' },
];

export const OBSTACLE_LIBRARY: Array<{ id: ObstacleType; label: string }> = [
  { id: 'none', label: 'Clear Path' },
  { id: 'collapsed-building', label: 'Collapsed Building' },
  { id: 'blocked-road', label: 'Blocked Roadway' },
  { id: 'broken-bridge', label: 'Broken Bridge Gap' },
  { id: 'abandoned-vehicle', label: 'Abandoned Vehicles' },
  { id: 'fallen-pole', label: 'Fallen Electricity Pole' },
  { id: 'flooded-tunnel', label: 'Flooded Tunnel' },
  { id: 'fire', label: 'Active Fire / Embers' },
  { id: 'broken-staircase', label: 'Broken Staircase' },
  { id: 'rubble', label: 'Concrete Rubble Pile' },
  { id: 'damaged-elevator', label: 'Damaged Elevator Shaft' },
  { id: 'locked-door', label: 'Locked Blast / Steel Door' },
  { id: 'underground-passage', label: 'Underground Passage' },
  { id: 'river', label: 'River / Floodwater' },
  { id: 'cliff', label: 'Sheer Cliff / Drop' },
  { id: 'forest-trees', label: 'Dense Overgrown Trees' },
  { id: 'snowdrift', label: 'Deep Snowdrift' },
  { id: 'falling-rocks', label: 'Falling Debris / Rocks' },
  { id: 'supply-crate', label: 'Abandoned Supply Crate' },
  { id: 'campfire', label: 'Survivor Campfire' },
  { id: 'sinkhole', label: 'Collapsed Road Sinkhole' },
  { id: 'broken-pipeline', label: 'Broken Water Pipeline' },
  { id: 'collapsed-railway', label: 'Collapsed Railway Tracks' },
  { id: 'traffic-light-barricade', label: 'Broken Traffic Light & Barriers' },
  { id: 'metal-barrier', label: 'Low Metal Barrier' },
  { id: 'concrete-barrier', label: 'Concrete Highway Barrier' },
  { id: 'fallen-branch', label: 'Fallen Forest Branch' },
  { id: 'shipping-containers', label: 'Shipping Containers' },
  { id: 'broken-window', label: 'Broken Window & Platform' },
  { id: 'staircase', label: 'Office Staircase' },
  { id: 'checkpoint-barrier', label: 'Checkpoint Structure' },
  { id: 'watchtower-gate', label: 'Settlement Watchtower & Gate' },
];

export const LIGHTING_MOODS: Array<{ id: LightingMood; label: string }> = [
  { id: 'ambient-day', label: 'Ambient Daylight' },
  { id: 'overcast-haze', label: 'Overcast Haze' },
  { id: 'golden-ash', label: 'Radioactive / Ash Glow' },
  { id: 'deep-shadow', label: 'Deep Shadow' },
  { id: 'emergency-red', label: 'Emergency Beacon Red' },
  { id: 'flashlight-dark', label: 'Flashlight Darkness' },
  { id: 'cold-moonlight', label: 'Cold Moonlight' },
  { id: 'fire-glow', label: 'Warm Firelight' },
];

export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRng(seed: number): () => number {
  let s = (seed || 1337) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function inferArchetypeFromTitle(title: string): WorldArchetype {
  const t = title.toLowerCase();
  if (t.includes('nuclear') || t.includes('blast') || t.includes('radiation') || t.includes('fallout')) {
    return 'inland-nuclear-wasteland';
  }
  if (t.includes('civilization') || t.includes('flood') || t.includes('ocean') || t.includes('coastal') || t.includes('collapsed')) {
    return 'coastal-flooded-metropolis';
  }
  if (t.includes('frozen') || t.includes('ice') || t.includes('snow') || t.includes('winter') || t.includes('blizzard')) {
    return 'frozen-arctic-city';
  }
  if (t.includes('underground') || t.includes('bunker') || t.includes('subway') || t.includes('tunnel') || t.includes('trapped')) {
    return 'underground-subterranean-city';
  }
  if (t.includes('prehistoric') || t.includes('forest') || t.includes('jungle') || t.includes('dinosaur') || t.includes('stone age')) {
    return 'prehistoric-jungle-basin';
  }
  if (t.includes('electricity') || t.includes('blackout') || t.includes('power') || t.includes('dark')) {
    return 'blackout-megacity';
  }
  if (t.includes('volcan') || t.includes('ash') || t.includes('catastrophe')) {
    return 'volcanic-ash-frontier';
  }
  return 'arid-canyon-ruins';
}

interface ArchetypeTemplate {
  geography: WorldBlueprint['geography'];
  architecturalMotif: WorldBlueprint['architecturalMotif'];
  destructionPattern: WorldBlueprint['destructionPattern'];
  atmosphere: WorldBlueprint['atmosphere'];
  defaultSoundscape: SoundscapePresetId;
  districtTemplates: Array<{
    name: string;
    zoneType: DistrictZoneType;
    isInterior: boolean;
    waterLevel: number;
    overgrowth: number;
    roadStyle: DistrictNode['roadStyle'];
    landmark: LandmarkSpec['silhouetteType'];
    landmarkName: string;
  }>;
}

const ARCHETYPE_TEMPLATES: Record<WorldArchetype, ArchetypeTemplate> = {
  'inland-nuclear-wasteland': {
    geography: 'inland-basin',
    architecturalMotif: 'brutalist-skyscrapers',
    destructionPattern: 'blast-cratered',
    defaultSoundscape: 'wasteland-wind',
    atmosphere: {
      skyTop: '#2B150E',
      skyMid: '#C2561C',
      skyHorizon: '#FDBA74',
      fogColor: '#E38B4F',
      fogDensity: 0.44,
      sunOrMoonColor: '#FEF08A',
      sunElevation: 0.34,
      keyLightColor: '#FDBA74',
      rimLightColor: '#FB923C',
      ambientColor: '#3A2318',
      groundBaseColor: '#1C1714',
      buildingSilhouetteNear: '#15110F',
      buildingSilhouetteFar: '#523224',
      weather: 'ash',
      weatherIntensity: 0.65,
    },
    districtTemplates: [
      { name: 'Blast Crater Financial Core', zoneType: 'financial-core', isInterior: false, waterLevel: 0.18, overgrowth: 0.08, roadStyle: 'asphalt-cracked', landmark: 'ferris-wheel', landmarkName: 'Shattered Riverside Wheel' },
      { name: 'Ash-Covered Residential Row', zoneType: 'residential-district', isInterior: false, waterLevel: 0, overgrowth: 0.16, roadStyle: 'asphalt-cracked', landmark: 'water-tower', landmarkName: 'Collapsed Terrace Row' },
      { name: 'Abandoned Metro Supermarket', zoneType: 'shopping-mall', isInterior: false, waterLevel: 0, overgrowth: 0.08, roadStyle: 'asphalt-cracked', landmark: 'dome-mall', landmarkName: 'Shattered Atrium Market' },
      { name: 'Route 9 Abandoned Petrol Station', zoneType: 'petrol-station', isInterior: false, waterLevel: 0, overgrowth: 0.1, roadStyle: 'asphalt-cracked', landmark: 'water-tower', landmarkName: 'Collapsed Canopy Station' },
      { name: 'Collapsed Elevated Expressway', zoneType: 'collapsed-highway', isInterior: false, waterLevel: 0.1, overgrowth: 0.06, roadStyle: 'asphalt-cracked', landmark: 'broken-bridge', landmarkName: 'I-95 Shattered Viaduct' },
      { name: 'Abandoned Mercy Hospital', zoneType: 'abandoned-hospital', isInterior: false, waterLevel: 0, overgrowth: 0.05, roadStyle: 'concrete-corridor', landmark: 'tilted-skyscraper', landmarkName: 'Mercy Triage Wing' },
      { name: 'Subway Line 4 Underground Station', zoneType: 'subway-network', isInterior: true, waterLevel: 0.14, overgrowth: 0, roadStyle: 'subway-tracks', landmark: 'bunker-blast-door', landmarkName: 'Subway Platform B' },
      { name: 'Overgrown Botanical Park', zoneType: 'overgrown-park', isInterior: false, waterLevel: 0.05, overgrowth: 0.72, roadStyle: 'dirt-trail', landmark: 'monument-arch', landmarkName: 'Reclaimed Memorial Gate' },
      { name: 'Sector 7 Industrial Refinery', zoneType: 'industrial-facility', isInterior: false, waterLevel: 0.06, overgrowth: 0.04, roadStyle: 'asphalt-cracked', landmark: 'cooling-towers', landmarkName: 'Twin Cooling Towers' },
      { name: 'Outer Ridge Watch Settlement', zoneType: 'remote-settlement', isInterior: false, waterLevel: 0, overgrowth: 0.2, roadStyle: 'dirt-trail', landmark: 'control-tower', landmarkName: 'Beacon Watchtower' },
    ],
  },
  'coastal-flooded-metropolis': {
    geography: 'coastal-harbor',
    architecturalMotif: 'coastal-glass-towers',
    destructionPattern: 'flooded-submerged',
    defaultSoundscape: 'flooded-rain',
    atmosphere: {
      skyTop: '#0B242B',
      skyMid: '#1B4954',
      skyHorizon: '#6FA3A6',
      fogColor: '#4E7D82',
      fogDensity: 0.42,
      sunOrMoonColor: '#CFFAFE',
      sunElevation: 0.42,
      keyLightColor: '#A5F3FC',
      rimLightColor: '#34D399',
      ambientColor: '#13313A',
      groundBaseColor: '#112228',
      buildingSilhouetteNear: '#0F2026',
      buildingSilhouetteFar: '#264B54',
      weather: 'rain',
      weatherIntensity: 0.55,
    },
    districtTemplates: [
      { name: 'Flooded Harbor Pier & Cranes', zoneType: 'flooded-port', isInterior: false, waterLevel: 0.42, overgrowth: 0.35, roadStyle: 'flooded-street', landmark: 'crane-harbor', landmarkName: 'Sunken Cargo Gantry' },
      { name: 'Submerged Downtown Promenade', zoneType: 'financial-core', isInterior: false, waterLevel: 0.36, overgrowth: 0.52, roadStyle: 'flooded-street', landmark: 'tilted-skyscraper', landmarkName: 'Vine-Draped Glass Spire' },
      { name: 'Abandoned International Airport', zoneType: 'international-airport', isInterior: false, waterLevel: 0.14, overgrowth: 0.65, roadStyle: 'asphalt-cracked', landmark: 'control-tower', landmarkName: 'Overgrown ATC Control Tower' },
      { name: 'Flooded Grand Coastal Hotel', zoneType: 'coastal-hotel', isInterior: true, waterLevel: 0.25, overgrowth: 0.45, roadStyle: 'flooded-street', landmark: 'dome-mall', landmarkName: 'Broken Oceanview Lobby' },
      { name: 'Collapsed Bay Suspension Bridge', zoneType: 'massive-bridge', isInterior: false, waterLevel: 0.48, overgrowth: 0.28, roadStyle: 'asphalt-cracked', landmark: 'broken-bridge', landmarkName: 'Twin Bay Span Wreckage' },
      { name: 'Submerged Metro Concourse', zoneType: 'subway-network', isInterior: true, waterLevel: 0.38, overgrowth: 0.22, roadStyle: 'subway-tracks', landmark: 'bunker-blast-door', landmarkName: 'Tidal Floodgate' },
      { name: 'Overgrown Cliffside Suburbs', zoneType: 'residential-district', isInterior: false, waterLevel: 0.08, overgrowth: 0.85, roadStyle: 'dirt-trail', landmark: 'water-tower', landmarkName: 'Moss-Covered Estates' },
      { name: 'Waterfront Refinery & Drydock', zoneType: 'industrial-facility', isInterior: false, waterLevel: 0.32, overgrowth: 0.4, roadStyle: 'flooded-street', landmark: 'crane-harbor', landmarkName: 'Rusted Shipyard Drydock' },
    ],
  },
  'frozen-arctic-city': {
    geography: 'mountain-valley',
    architecturalMotif: 'brutalist-skyscrapers',
    destructionPattern: 'frozen-encrusted',
    defaultSoundscape: 'arctic-gale',
    atmosphere: {
      skyTop: '#0A1324',
      skyMid: '#243B5A',
      skyHorizon: '#9EC5E6',
      fogColor: '#8FB4D4',
      fogDensity: 0.52,
      sunOrMoonColor: '#E0F2FE',
      sunElevation: 0.34,
      keyLightColor: '#BAE6FD',
      rimLightColor: '#7DD3FC',
      ambientColor: '#17253B',
      groundBaseColor: '#CBD5E1',
      buildingSilhouetteNear: '#1A2433',
      buildingSilhouetteFar: '#465D7A',
      weather: 'snow',
      weatherIntensity: 0.78,
    },
    districtTemplates: [
      { name: 'Glacier-Locked Civic Plaza', zoneType: 'frozen-plaza', isInterior: false, waterLevel: 0, overgrowth: 0, roadStyle: 'snow-road', landmark: 'monument-arch', landmarkName: 'Frozen Victory Arch' },
      { name: 'Ice-Sheared Skyscraper Avenue', zoneType: 'financial-core', isInterior: false, waterLevel: 0, overgrowth: 0, roadStyle: 'snow-road', landmark: 'tilted-skyscraper', landmarkName: 'Icicle Clocktower' },
      { name: 'Buried Rail & Subway Line', zoneType: 'subway-network', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'subway-tracks', landmark: 'bunker-blast-door', landmarkName: 'Frozen Station Platform' },
      { name: 'Abandoned Thermal Generator', zoneType: 'industrial-facility', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'cooling-towers', landmarkName: 'Dead Geothermal Stack' },
      { name: 'Snow-Buried Shopping Arcade', zoneType: 'shopping-mall', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'dome-mall', landmarkName: 'Collapsed Ice Skylight' },
      { name: 'Mountain Gorge Suspension Span', zoneType: 'massive-bridge', isInterior: false, waterLevel: 0, overgrowth: 0, roadStyle: 'snow-road', landmark: 'broken-bridge', landmarkName: 'Frostbitten Gorge Bridge' },
      { name: 'Abandoned Alpine Hospital', zoneType: 'abandoned-hospital', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'water-tower', landmarkName: 'Frozen Triage Wing' },
      { name: 'Deep Geothermal Bunker', zoneType: 'underground-shelter', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'bunker-blast-door', landmarkName: 'Sub-Zero Vault Door' },
    ],
  },
  'underground-subterranean-city': {
    geography: 'subterranean-cavern',
    architecturalMotif: 'subterranean-concrete-vaults',
    destructionPattern: 'collapsed-seismic',
    defaultSoundscape: 'subterranean-drip',
    atmosphere: {
      skyTop: '#07080C',
      skyMid: '#141720',
      skyHorizon: '#2A2F3D',
      fogColor: '#1E2430',
      fogDensity: 0.55,
      sunOrMoonColor: '#F59E0B',
      sunElevation: 0.65,
      keyLightColor: '#FDE68A',
      rimLightColor: '#F59E0B',
      ambientColor: '#11131A',
      groundBaseColor: '#1B1E26',
      buildingSilhouetteNear: '#101218',
      buildingSilhouetteFar: '#262B38',
      weather: 'spores',
      weatherIntensity: 0.35,
    },
    districtTemplates: [
      { name: 'Lower Cavern Concrete Sector', zoneType: 'underground-shelter', isInterior: true, waterLevel: 0, overgrowth: 0.1, roadStyle: 'concrete-corridor', landmark: 'bunker-blast-door', landmarkName: 'Sector 1 Pressure Gate' },
      { name: 'Collapsed Maglev Subway Line', zoneType: 'subway-network', isInterior: true, waterLevel: 0.14, overgrowth: 0.05, roadStyle: 'subway-tracks', landmark: 'broken-bridge', landmarkName: 'Derailment Viaduct' },
      { name: 'Subterranean Generator Cavern', zoneType: 'industrial-facility', isInterior: true, waterLevel: 0, overgrowth: 0.04, roadStyle: 'concrete-corridor', landmark: 'cooling-towers', landmarkName: 'Reactor Turbine Shaft' },
      { name: 'Flooded Cistern Passage', zoneType: 'flooded-port', isInterior: true, waterLevel: 0.45, overgrowth: 0.25, roadStyle: 'flooded-street', landmark: 'water-tower', landmarkName: 'Broken Reservoir Lock' },
      { name: 'Abandoned Vault Habitation Block', zoneType: 'residential-district', isInterior: true, waterLevel: 0, overgrowth: 0.12, roadStyle: 'concrete-corridor', landmark: 'monument-arch', landmarkName: 'Tiered Balcony Atrium' },
      { name: 'Medical Quarantine Level', zoneType: 'abandoned-hospital', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'dome-mall', landmarkName: 'Central Bio-Dome' },
      { name: 'Collapsed Surface Elevator Shaft', zoneType: 'canyon-pass', isInterior: true, waterLevel: 0, overgrowth: 0.08, roadStyle: 'concrete-corridor', landmark: 'control-tower', landmarkName: 'Vertical Hoist Tower' },
      { name: 'Surface Breach Exit Tunnel', zoneType: 'underground-shelter', isInterior: false, waterLevel: 0, overgrowth: 0.3, roadStyle: 'dirt-trail', landmark: 'bunker-blast-door', landmarkName: 'Daylight Ventilation Shaft' },
    ],
  },
  'prehistoric-jungle-basin': {
    geography: 'river-delta',
    architecturalMotif: 'prehistoric-canopy-cliffs',
    destructionPattern: 'overgrown-vine',
    defaultSoundscape: 'jungle-drums',
    atmosphere: {
      skyTop: '#0B2018',
      skyMid: '#1C4B38',
      skyHorizon: '#8CC49E',
      fogColor: '#4D8066',
      fogDensity: 0.38,
      sunOrMoonColor: '#FEF08A',
      sunElevation: 0.48,
      keyLightColor: '#D9F99D',
      rimLightColor: '#4ADE80',
      ambientColor: '#102A20',
      groundBaseColor: '#1E2D1E',
      buildingSilhouetteNear: '#0D1C14',
      buildingSilhouetteFar: '#274736',
      weather: 'spores',
      weatherIntensity: 0.5,
    },
    districtTemplates: [
      { name: 'Towering Fern Canopy Valley', zoneType: 'dense-forest', isInterior: false, waterLevel: 0, overgrowth: 0.95, roadStyle: 'dirt-trail', landmark: 'ancient-megalith', landmarkName: 'Giant Sequoia Arch' },
      { name: 'Rapids Gorge Crossing', zoneType: 'massive-bridge', isInterior: false, waterLevel: 0.4, overgrowth: 0.75, roadStyle: 'flooded-street', landmark: 'broken-bridge', landmarkName: 'Fallen Trunk Bridge' },
      { name: 'Limestone Cliff Overhang', zoneType: 'canyon-pass', isInterior: false, waterLevel: 0, overgrowth: 0.5, roadStyle: 'dirt-trail', landmark: 'ancient-megalith', landmarkName: 'Obsidian Ridge Crag' },
      { name: 'Torchlit Shelter Cavern', zoneType: 'underground-shelter', isInterior: true, waterLevel: 0, overgrowth: 0.2, roadStyle: 'dirt-trail', landmark: 'bunker-blast-door', landmarkName: 'Painted Cave Mouth' },
      { name: 'Flooded Mangrove Basin', zoneType: 'flooded-port', isInterior: false, waterLevel: 0.46, overgrowth: 0.9, roadStyle: 'flooded-street', landmark: 'ancient-megalith', landmarkName: 'Sunken Root Maze' },
      { name: 'Highland Savanna Ridge', zoneType: 'canyon-pass', isInterior: false, waterLevel: 0, overgrowth: 0.45, roadStyle: 'dirt-trail', landmark: 'ancient-megalith', landmarkName: 'Standing Stones' },
    ],
  },
  'blackout-megacity': {
    geography: 'inland-basin',
    architecturalMotif: 'transit-megastructures',
    destructionPattern: 'blackout-abandoned',
    defaultSoundscape: 'wasteland-wind',
    atmosphere: {
      skyTop: '#090D16',
      skyMid: '#1C2436',
      skyHorizon: '#4A5568',
      fogColor: '#2D3748',
      fogDensity: 0.35,
      sunOrMoonColor: '#F1F5F9',
      sunElevation: 0.58,
      keyLightColor: '#CBD5E1',
      rimLightColor: '#F59E0B',
      ambientColor: '#131822',
      groundBaseColor: '#1B1F26',
      buildingSilhouetteNear: '#0F131A',
      buildingSilhouetteFar: '#2A3342',
      weather: 'fog',
      weatherIntensity: 0.45,
    },
    districtTemplates: [
      { name: 'Gridlock Central Expressway', zoneType: 'collapsed-highway', isInterior: false, waterLevel: 0, overgrowth: 0.12, roadStyle: 'asphalt-cracked', landmark: 'broken-bridge', landmarkName: 'Stalled Overpass' },
      { name: 'Dark Financial Skyscrapers', zoneType: 'financial-core', isInterior: false, waterLevel: 0, overgrowth: 0.08, roadStyle: 'asphalt-cracked', landmark: 'tilted-skyscraper', landmarkName: 'Unlit Corporate Monolith' },
      { name: 'Stalled Subway Concourse', zoneType: 'subway-network', isInterior: true, waterLevel: 0.05, overgrowth: 0, roadStyle: 'subway-tracks', landmark: 'bunker-blast-door', landmarkName: 'Darkened Turnstile Hall' },
      { name: 'Backup-Generator Hospital', zoneType: 'abandoned-hospital', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'water-tower', landmarkName: 'Emergency Stairwell' },
      { name: 'Abandoned Shopping Center', zoneType: 'shopping-mall', isInterior: true, waterLevel: 0, overgrowth: 0.1, roadStyle: 'concrete-corridor', landmark: 'dome-mall', landmarkName: 'Silent Escalator Court' },
      { name: 'Darkened Hydro Substation', zoneType: 'industrial-facility', isInterior: false, waterLevel: 0.1, overgrowth: 0.15, roadStyle: 'asphalt-cracked', landmark: 'cooling-towers', landmarkName: 'Silent Transformer Yard' },
      { name: 'Suburban Cul-de-Sac', zoneType: 'residential-district', isInterior: false, waterLevel: 0, overgrowth: 0.35, roadStyle: 'asphalt-cracked', landmark: 'water-tower', landmarkName: 'Darkened Neighborhood' },
    ],
  },
  'arid-canyon-ruins': {
    geography: 'desert-canyon',
    architecturalMotif: 'industrial-refineries',
    destructionPattern: 'blast-cratered',
    defaultSoundscape: 'wasteland-wind',
    atmosphere: {
      skyTop: '#2D160C',
      skyMid: '#8C3F21',
      skyHorizon: '#F59E0B',
      fogColor: '#B45309',
      fogDensity: 0.38,
      sunOrMoonColor: '#FDE68A',
      sunElevation: 0.32,
      keyLightColor: '#FDE68A',
      rimLightColor: '#F97316',
      ambientColor: '#451A03',
      groundBaseColor: '#42281A',
      buildingSilhouetteNear: '#271710',
      buildingSilhouetteFar: '#6E3B23',
      weather: 'dust',
      weatherIntensity: 0.7,
    },
    districtTemplates: [
      { name: 'Sand-Buried Highway', zoneType: 'collapsed-highway', isInterior: false, waterLevel: 0, overgrowth: 0.02, roadStyle: 'dirt-trail', landmark: 'broken-bridge', landmarkName: 'Half-Buried Overpass' },
      { name: 'Desert Solar Refinery', zoneType: 'industrial-facility', isInterior: false, waterLevel: 0, overgrowth: 0, roadStyle: 'asphalt-cracked', landmark: 'cooling-towers', landmarkName: 'Shattered Mirror Array' },
      { name: 'Canyon Dam & Reservoir', zoneType: 'massive-bridge', isInterior: false, waterLevel: 0.15, overgrowth: 0.05, roadStyle: 'concrete-corridor', landmark: 'broken-bridge', landmarkName: 'Cracked Concrete Dam' },
      { name: 'Abandoned Border Outpost', zoneType: 'residential-district', isInterior: false, waterLevel: 0, overgrowth: 0.03, roadStyle: 'dirt-trail', landmark: 'water-tower', landmarkName: 'Rusted Water Tank' },
      { name: 'Dry Airfield Hangars', zoneType: 'international-airport', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'control-tower', landmarkName: 'Deserted Radar Tower' },
      { name: 'Deep Canyon Bunker', zoneType: 'underground-shelter', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'bunker-blast-door', landmarkName: 'Sub-Canyon Vault' },
    ],
  },
  'volcanic-ash-frontier': {
    geography: 'mountain-valley',
    architecturalMotif: 'industrial-refineries',
    destructionPattern: 'collapsed-seismic',
    defaultSoundscape: 'cave-fire',
    atmosphere: {
      skyTop: '#160B09',
      skyMid: '#4A1B14',
      skyHorizon: '#DC2626',
      fogColor: '#7F1D1D',
      fogDensity: 0.48,
      sunOrMoonColor: '#FCA5A5',
      sunElevation: 0.22,
      keyLightColor: '#FCA5A5',
      rimLightColor: '#EF4444',
      ambientColor: '#2A0F0D',
      groundBaseColor: '#231715',
      buildingSilhouetteNear: '#170E0D',
      buildingSilhouetteFar: '#45221E',
      weather: 'embers',
      weatherIntensity: 0.72,
    },
    districtTemplates: [
      { name: 'Ash-Choked City Ring', zoneType: 'financial-core', isInterior: false, waterLevel: 0, overgrowth: 0, roadStyle: 'asphalt-cracked', landmark: 'tilted-skyscraper', landmarkName: 'Cracked Spire' },
      { name: 'Seismic Rift Highway', zoneType: 'collapsed-highway', isInterior: false, waterLevel: 0, overgrowth: 0, roadStyle: 'asphalt-cracked', landmark: 'broken-bridge', landmarkName: 'Fissure Span' },
      { name: 'Magma Ridge Pass', zoneType: 'canyon-pass', isInterior: false, waterLevel: 0, overgrowth: 0, roadStyle: 'dirt-trail', landmark: 'ancient-megalith', landmarkName: 'Basalt Ridge' },
      { name: 'Reinforced Seismic Shelter', zoneType: 'underground-shelter', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'bunker-blast-door', landmarkName: 'Thermal Vault Gate' },
      { name: 'Collapsed Rail Tunnel', zoneType: 'subway-network', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'subway-tracks', landmark: 'bunker-blast-door', landmarkName: 'Sub-Surface Junction' },
      { name: 'Abandoned Observatory', zoneType: 'abandoned-hospital', isInterior: true, waterLevel: 0, overgrowth: 0, roadStyle: 'concrete-corridor', landmark: 'dome-mall', landmarkName: 'Shattered Dome' },
    ],
  },
};

export function buildUniqueWorldBlueprint(
  title: string,
  seed: number,
  archetypeOverride?: WorldArchetype
): WorldBlueprint {
  const archetype = archetypeOverride || inferArchetypeFromTitle(title);
  const template = ARCHETYPE_TEMPLATES[archetype];
  const rng = createSeededRng(seed);

  // Shuffle / vary district order and generate unique map layout coordinates
  const pool = [...template.districtTemplates];
  const count = pool.length;
  const districts: DistrictNode[] = [];
  const routeOrder: string[] = [];

  for (let i = 0; i < count; i++) {
    const t = pool[i];
    const id = `dist-${seed}-${i + 1}`;
    routeOrder.push(id);

    // Coherent winding path across the city map (left-to-right with organic altitude/latitude curves)
    const progress = count > 1 ? i / (count - 1) : 0.5;
    const mapX = Number((0.1 + progress * 0.8 + (rng() - 0.5) * 0.06).toFixed(3));
    const mapY = Number((0.24 + Math.sin(progress * Math.PI * 2 + rng() * 0.9) * 0.28 + 0.22).toFixed(3));

    const landmark: LandmarkSpec = {
      id: `lm-${seed}-${i + 1}`,
      name: t.landmarkName,
      silhouetteType: t.landmark,
      scale: Number((0.95 + rng() * 0.65).toFixed(2)),
      damage: Number((0.35 + rng() * 0.55).toFixed(2)),
    };

    districts.push({
      id,
      name: t.name,
      zoneType: t.zoneType,
      mapX: Math.max(0.08, Math.min(0.92, mapX)),
      mapY: Math.max(0.14, Math.min(0.86, mapY)),
      elevation: t.isInterior ? -1 : Number((rng() * 1.6).toFixed(2)),
      isInterior: t.isInterior,
      waterLevel: t.waterLevel,
      overgrowth: t.overgrowth,
      destructionLevel: Number((0.45 + rng() * 0.45).toFixed(2)),
      buildingDensity: Number((0.45 + rng() * 0.5).toFixed(2)),
      roadStyle: t.roadStyle,
      connectedTo: [],
      landmarks: [landmark],
      accentTint: template.atmosphere.rimLightColor,
      description: `${t.name} featuring ${t.landmarkName} (${t.isInterior ? 'Interior Sector' : 'Exterior District'}).`,
    });
  }

  for (let i = 0; i < districts.length; i++) {
    const links: string[] = [];
    if (i > 0) links.push(districts[i - 1].id);
    if (i < districts.length - 1) links.push(districts[i + 1].id);
    // Add occasional cross-district shortcut link for realistic city network
    if (i + 2 < districts.length && rng() > 0.55) {
      links.push(districts[i + 2].id);
    }
    districts[i].connectedTo = links;
  }

  const worldLabels: Record<WorldArchetype, string> = {
    'inland-nuclear-wasteland': 'Cratered Metro Sector',
    'coastal-flooded-metropolis': 'Sunken Coastal Metropolis',
    'frozen-arctic-city': 'Glacial Spire Basin',
    'underground-subterranean-city': 'Sub-Level Concrete Grid',
    'prehistoric-jungle-basin': 'Primeval River Valley',
    'blackout-megacity': 'Blackout Megalopolis',
    'arid-canyon-ruins': 'Red Canyon Frontier',
    'volcanic-ash-frontier': 'Caldera Ash Belt',
  };

  return {
    id: `world-${seed}`,
    seed,
    worldName: `${worldLabels[archetype]} #${(seed % 899) + 100}`,
    archetype,
    geography: template.geography,
    architecturalMotif: template.architecturalMotif,
    destructionPattern: template.destructionPattern,
    summary: `Procedurally mapped ${template.geography.replace('-', ' ')} with ${districts.length} connected districts and ${template.destructionPattern.replace('-', ' ')} architecture.`,
    scaleReference: createScaleReferenceForArchetype(archetype),
    atmosphere: { ...template.atmosphere },
    districts,
    routeOrder,
  };
}

export function getDefaultSoundscapeForArchetype(archetype: WorldArchetype): SoundscapePresetId {
  return ARCHETYPE_TEMPLATES[archetype]?.defaultSoundscape || 'wasteland-wind';
}

export function createInitialCharacterBible(archetype: WorldArchetype): CharacterBible {
  const isArctic = archetype === 'frozen-arctic-city';
  const isNuclear = archetype === 'inland-nuclear-wasteland';
  const isUnderground = archetype === 'underground-subterranean-city';

  return {
    name: 'The Survivor',
    role: 'Lone Protagonist',
    strokeWidth: 5.2,
    heightScale: 1.0,
    bodyColor: '#050608',
    outlineRimColor: isArctic ? '#E0F2FE' : isNuclear ? '#FED7AA' : '#E2E8F0',
    clothingStyle: 'minimalist',
    accessories: isUnderground ? ['backpack', 'flashlight'] : ['backpack'],
    inventory: isUnderground ? ['Backpack', 'Flashlight', 'Bottled Water'] : ['Backpack', 'Bottled Water', 'Spare Bandages'],
    condition: 'healthy',
    notes: 'Clean black stick-figure protagonist with survival backpack contrasting against vast illustrated post-apocalyptic ruins.',
  };
}

export function getCharacterStateAtScene(
  bible: CharacterBible,
  scenes: StoryboardScene[],
  targetSceneIndex: number
): {
  accessories: CharacterAccessory[];
  inventory: string[];
  condition: CharacterCondition;
  looseBackpackStrap: boolean;
} {
  const accSet = new Set<CharacterAccessory>(bible.accessories);
  const invSet = new Set<string>(bible.inventory);
  let condition: CharacterCondition = bible.condition;
  let looseBackpackStrap = false;

  for (let i = 0; i <= Math.min(targetSceneIndex, scenes.length - 1); i++) {
    const s = scenes[i];
    if (s.acquiredAccessories) {
      for (const a of s.acquiredAccessories) accSet.add(a);
    }
    if (s.props) {
      for (const p of s.props) {
        if (p && p.trim().length > 0 && p.toLowerCase() !== 'none') invSet.add(p);
      }
    }
    if (s.inventoryDelta) {
      for (const delta of s.inventoryDelta) {
        const trimmed = delta.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith('-')) {
          const itemToRemove = trimmed.slice(1).trim().toLowerCase();
          for (const existingItem of Array.from(invSet)) {
            if (existingItem.toLowerCase() === itemToRemove) {
              invSet.delete(existingItem);
            }
          }
        } else {
          invSet.add(trimmed.startsWith('+') ? trimmed.slice(1).trim() : trimmed);
        }
      }
    }
    if (s.carriedProp && s.carriedProp !== 'none') {
      accSet.add(s.carriedProp === 'flashlight' ? 'flashlight' : accSet.has('backpack') ? 'backpack' : 'satchel');
    }
    if (s.conditionAfter) {
      condition = s.conditionAfter;
    }
    if (s.looseBackpackStrap) {
      looseBackpackStrap = true;
    }
  }

  return {
    accessories: Array.from(accSet),
    inventory: Array.from(invSet).slice(0, 8),
    condition,
    looseBackpackStrap,
  };
}

export function createDefaultSupportingCharacters(
  seed: number,
  world: WorldBlueprint
): StoryCharacter[] {
  const d7 = world.districts[Math.min(world.districts.length - 1, 6)]?.id;
  const d9 = world.districts[Math.min(world.districts.length - 1, 8)]?.id;
  return [
    {
      id: `char-${seed}-maya`,
      name: 'Maya',
      role: 'Scavenger',
      relationship: 'ally',
      heightScale: 0.94,
      strokeWidthScale: 0.95,
      bodyColor: '#050608',
      jacketColor: '#B91C1C', // Red jacket preserved across every scene she appears in
      clothingStyle: 'survivor-jacket',
      headwear: 'beanie',
      accessories: ['satchel'],
      condition: 'healthy',
      currentDistrictId: d7,
      notes: 'Resourceful survivor wearing a faded red jacket, beanie, and messenger satchel.',
    },
    {
      id: `char-${seed}-marcus`,
      name: 'Marcus',
      role: 'Outpost Scout',
      relationship: 'settlement-resident',
      heightScale: 1.06,
      strokeWidthScale: 1.1,
      bodyColor: '#050608',
      jacketColor: '#3F6212',
      clothingStyle: 'tattered-coat',
      headwear: 'cap',
      accessories: ['backpack'],
      condition: 'healthy',
      currentDistrictId: d9,
      notes: 'Tall scout in an olive coat and cap carrying a heavy patrol backpack.',
    },
    {
      id: `char-${seed}-elena`,
      name: 'Elena',
      role: 'Injured Medic',
      relationship: 'injured-survivor',
      heightScale: 0.96,
      strokeWidthScale: 0.92,
      bodyColor: '#050608',
      jacketColor: '#334155',
      clothingStyle: 'survivor-jacket',
      headwear: 'hood',
      accessories: ['scarf'],
      condition: 'injured',
      currentDistrictId: d9,
      notes: 'Former field medic wearing a slate hooded jacket and scarf.',
    },
    {
      id: `char-${seed}-leo`,
      name: 'Leo',
      role: 'Perimeter Guard',
      relationship: 'rescuer',
      heightScale: 1.02,
      strokeWidthScale: 1.05,
      bodyColor: '#050608',
      jacketColor: '#B45309',
      clothingStyle: 'survivor-jacket',
      headwear: 'helmet',
      accessories: ['flashlight'],
      condition: 'healthy',
      currentDistrictId: d9,
      notes: 'Settlement watchman wearing an amber safety vest and hard helmet.',
    },
  ];
}

interface ChapterBlueprint {
  action: CharacterAction;
  camera: CameraComposition;
  emotion: EmotionalState;
  envEvents: EnvironmentalEventType[];
  obstacle: ObstacleType;
  mood: LightingMood;
  sfx: StoryboardScene['sfxCue'];
  carriedProp: StoryboardScene['carriedProp'];
  transition: StoryboardScene['transition'];
  encounterType?: EncounterType;
  protagonistInteraction?: ProtagonistInteractionMode;
  interactionOutcome?: string;
  inventoryDelta?: string[];
  otherCharactersBuilder?: (chars: StoryCharacter[]) => SceneCharacterAppearance[];
  narration: (title: string, districtName: string) => string;
  development: (districtName: string) => string;
  scaleNote: string;
}

const SURVIVAL_CHAPTER_ARC: ChapterBlueprint[] = [
  {
    action: 'walking',
    camera: 'side-tracking',
    emotion: 'shock',
    envEvents: ['drifting-clouds', 'distant-smoke'],
    obstacle: 'traffic-light-barricade',
    mood: 'golden-ash',
    sfx: 'wind-gust',
    carriedProp: 'none',
    transition: 'cut',
    narration: (_t, d) =>
      `Day 1 after the collapse. Walking through ${d}, the survivor navigates around broken traffic barriers and 4.5-meter abandoned sedans while smoke drifts across shattered towers.`,
    development: (d) => `Close character-focused tracking walk through ${d}`,
    scaleNote: '1.75m character framed at ~30% height beside 1.5m sedans and 4.6m traffic pole',
  },
  {
    action: 'looking-around',
    camera: 'medium',
    emotion: 'loneliness',
    envEvents: ['wind-grass', 'crows-taking-flight'],
    obstacle: 'abandoned-vehicle',
    mood: 'overcast-haze',
    sfx: 'distant-siren',
    carriedProp: 'none',
    transition: 'crossfade',
    narration: (_t, d) =>
      `Day 7 across ${d}. Pausing beside rusted cars as a faint emergency siren echoes blocks away and startled crows lift off nearby rooftops.`,
    development: (d) => `Medium shot showing cautious reaction to distant siren in ${d}`,
    scaleNote: '1.75m character at ~42% medium framing beside 1.5m abandoned sedan',
  },
  {
    action: 'running',
    camera: 'side-tracking',
    emotion: 'fear',
    envEvents: ['rain-puddles', 'storm-lightning'],
    obstacle: 'broken-pipeline',
    mood: 'deep-shadow',
    sfx: 'distant-thunder',
    carriedProp: 'flashlight',
    transition: 'crossfade',
    narration: (_t, d) =>
      `Lightning cracks above ${d}; sprinting across rain-slicked pavement and leaping past a ruptured water main as thunder shakes the street.`,
    development: (d) => `Dynamic running track through storm-swept ${d}`,
    scaleNote: 'Forward-leaning sprint framed at ~32% height beside 0.9m burst pipe',
  },
  {
    action: 'collecting-supplies',
    camera: 'close-up',
    emotion: 'curiosity',
    envEvents: ['dust-gusts'],
    obstacle: 'supply-crate',
    mood: 'overcast-haze',
    sfx: 'door-creak',
    carriedProp: 'medkit',
    transition: 'crossfade',
    narration: (_t, d) =>
      `After three weeks in ${d}, kneeling beside a weathered supply crate to examine a salvaged field medkit and 7 kilograms of rations.`,
    development: (d) => `Intimate close-up examining salvaged medical supplies in ${d}`,
    scaleNote: 'Close-up framing (~58% figure height) interacting with 0.75m supply crate',
  },
  {
    action: 'walking',
    camera: 'wide-establishing',
    emotion: 'desperation',
    envEvents: ['distant-smoke', 'flowing-water', 'swaying-cables'],
    obstacle: 'broken-bridge',
    mood: 'fire-glow',
    sfx: 'metal-creak',
    carriedProp: 'none',
    transition: 'pan-wipe',
    narration: (_t, d) =>
      `An enormous view across ${d} reveals the sheared concrete highway bridge dangling over rushing water, flanked by stalled buses and ruined skyscrapers.`,
    development: (d) => `Occasional wide establishing shot revealing destroyed city & sheared bridge at ${d}`,
    scaleNote: 'Wide establishing framing (~14% figure height) showing 3.25m bus and monumental ruins',
  },
  {
    action: 'walking',
    camera: 'side-tracking',
    emotion: 'determination',
    envEvents: ['flowing-water', 'falling-debris'],
    obstacle: 'collapsed-railway',
    mood: 'flashlight-dark',
    sfx: 'splash',
    carriedProp: 'flashlight',
    transition: 'tunnel-enter',
    narration: (_t, d) =>
      `Returning to street level along ${d}, sweeping a flashlight beam across buckled railway tracks and dark passageways.`,
    development: (d) => `Returns to close character-focused tracking along buckled tracks in ${d}`,
    scaleNote: '30% tracking shot returning focus to protagonist with flashlight beam',
  },
  {
    action: 'looking-around',
    camera: 'medium',
    emotion: 'shock',
    envEvents: ['wind-grass', 'birds-skyline'],
    obstacle: 'none',
    mood: 'ambient-day',
    sfx: 'birds',
    carriedProp: 'none',
    transition: 'crossfade',
    encounterType: 'first-encounter',
    protagonistInteraction: 'approach-cautious',
    interactionOutcome: 'Maya waves from the curb and shares route coordinates.',
    otherCharactersBuilder: (chars) =>
      chars[0]
        ? [
            {
              characterId: chars[0].id,
              action: 'looking-around',
              emotionalState: 'curiosity',
              positionRole: 'approaching',
              behavior: 'calling-for-help',
              carriedProp: 'none',
              distanceMeters: 3.1,
            },
          ]
        : [],
    narration: (_t, d) =>
      `Day 30 in ${d}. Footsteps freeze—across the broken boulevard stands another survivor in a faded red jacket, calling out cautiously before stepping closer.`,
    development: (d) => `First human encounter with survivor in red jacket in ${d}`,
    scaleNote: 'Two 1.75m-scale humans framed cleanly across street in medium encounter shot',
  },
  {
    action: 'looking-around',
    camera: 'medium',
    emotion: 'relief',
    envEvents: ['drifting-clouds', 'wind-grass'],
    obstacle: 'abandoned-vehicle',
    mood: 'ambient-day',
    sfx: 'none',
    carriedProp: 'medkit',
    transition: 'crossfade',
    encounterType: 'helping',
    protagonistInteraction: 'offer-supplies',
    interactionOutcome: 'Offered spare bandages and shared water beside the wrecked sedan.',
    inventoryDelta: ['-Spare Bandages'],
    otherCharactersBuilder: (chars) =>
      chars[2]
        ? [
            {
              characterId: chars[2].id,
              action: 'sitting',
              emotionalState: 'exhaustion',
              positionRole: 'kneeling-injured',
              behavior: 'injured-by-vehicle',
              carriedProp: 'none',
              distanceMeters: 1.55,
            },
          ]
        : chars[0]
        ? [
            {
              characterId: chars[0].id,
              action: 'looking-around',
              emotionalState: 'hope',
              positionRole: 'facing-protagonist',
              carriedProp: 'none',
              distanceMeters: 1.45,
            },
          ]
        : [],
    narration: (_t, d) =>
      `Beside a shattered vehicle in ${d}, the protagonist kneels to examine an injured medic, offering spare bandages and water from his backpack before helping her move.`,
    development: (d) => `Kneeling to treat and share supplies with injured survivor beside vehicle in ${d}`,
    scaleNote: 'Medium two-shot (~40% character height) showing compassionate medical interaction beside 1.5m vehicle',
  },
  {
    action: 'sitting',
    camera: 'side-tracking',
    emotion: 'hope',
    envEvents: ['distant-settlement-lights', 'floating-embers'],
    obstacle: 'campfire',
    mood: 'fire-glow',
    sfx: 'fire',
    carriedProp: 'none',
    transition: 'crossfade',
    encounterType: 'group-encounter',
    protagonistInteraction: 'help-stand',
    interactionOutcome: 'Guided injured Elena into the warm shelter circle around Leo and Marcus.',
    otherCharactersBuilder: (chars) =>
      chars.slice(0, 4).map((c, idx) => ({
        characterId: c.id,
        action: idx === 2 ? 'sitting' : idx === 3 ? 'looking-around' : 'carrying',
        emotionalState: idx === 2 ? 'exhaustion' : 'relief',
        positionRole: 'around-fire' as const,
        behavior: idx === 2 ? ('exhausted-wall-sit' as const) : ('shelter-group' as const),
        carriedProp: idx === 1 ? 'supply-crate' : idx === 3 ? 'flashlight' : 'none',
        distanceMeters: 1.4 + idx * 1.15,
      })),
    narration: (_t, d) =>
      `Reaching ${d} at dusk, Maya and outpost scout Marcus welcome the survivors around a warm makeshift shelter fire while watchman Leo keeps perimeter lookout.`,
    development: (d) => `Multi-character shelter gathering in ${d}`,
    scaleNote: 'Group framing (~30% character height) keeping all 5 survivors distinct and legible',
  },
  {
    action: 'looking-around',
    camera: 'close-up',
    emotion: 'hope',
    envEvents: ['distant-settlement-lights', 'drifting-clouds'],
    obstacle: 'none',
    mood: 'golden-ash',
    sfx: 'wind-gust',
    carriedProp: 'radio',
    transition: 'crossfade',
    narration: (_t, d) =>
      `One year after the blast, standing beside the watchtower of ${d} with the radio in hand—no longer alone in a ruined world.`,
    development: (d) => `Emotional close-up finale in ${d} looking toward a shared future`,
    scaleNote: '58% emotional close-up framing head, backpack, and radio against lantern glow',
  },
];

export function buildFallbackScenesForWorld(
  world: WorldBlueprint,
  durationSeconds: number,
  title: string,
  supportingCharacters: StoryCharacter[] = []
): StoryboardScene[] {
  const safeDur = Math.max(12, durationSeconds);
  const districts = world.districts;
  const targetCount =
    safeDur >= 540
      ? Math.min(25, Math.max(10, Math.round(safeDur / 60)))
      : Math.max(6, Math.min(12, Math.round(safeDur / 10)));
  const segDur = safeDur / targetCount;

  const scenes: StoryboardScene[] = [];
  for (let i = 0; i < targetCount; i++) {
    const dIdx = Math.min(districts.length - 1, Math.floor((i / targetCount) * districts.length));
    const district = districts[dIdx];
    const chapter = SURVIVAL_CHAPTER_ARC[i % SURVIVAL_CHAPTER_ARC.length];
    const startTime = Number((i * segDur).toFixed(2));
    const endTime = Number((i === targetCount - 1 ? safeDur : (i + 1) * segDur).toFixed(2));

    let action = chapter.action;
    if (district.waterLevel > 0.35 && action === 'running') action = 'swimming';
    if (i === 0) action = 'walking';

    const carriedProp =
      chapter.carriedProp === ('backpack' as unknown) ? 'none' : chapter.carriedProp;

    const mood: LightingMood = district.isInterior
      ? 'flashlight-dark'
      : world.archetype === 'frozen-arctic-city' && chapter.mood === 'golden-ash'
      ? 'cold-moonlight'
      : chapter.mood;

    const otherCharacters =
      chapter.otherCharactersBuilder && supportingCharacters.length > 0
        ? chapter.otherCharactersBuilder(supportingCharacters)
        : undefined;

    scenes.push({
      id: `scene-${world.seed}-${i + 1}`,
      sceneNumber: i + 1,
      startTime,
      endTime,
      narrationExcerpt: chapter.narration(title, district.name),
      districtId: district.id,
      locationName: district.name,
      isInterior: district.isInterior,
      environmentDescription: district.description,
      action,
      emotionalState: chapter.emotion,
      environmentalActivity: chapter.envEvents,
      newVisualDevelopment: chapter.development(district.name),
      scaleNotes: chapter.scaleNote,
      camera: chapter.camera,
      obstacles: [chapter.obstacle],
      props: i === 2 ? ['Flashlight'] : i === 3 ? ['Supply Kit'] : [],
      carriedProp: district.isInterior ? 'flashlight' : carriedProp,
      acquiredAccessories: i === 2 ? ['flashlight'] : undefined,
      conditionAfter:
        i === 5
          ? 'fatigued'
          : i === 7
          ? 'healthy'
          : undefined,
      encounterType: otherCharacters && otherCharacters.length > 0 ? chapter.encounterType : 'none',
      protagonistInteraction: chapter.protagonistInteraction,
      interactionOutcome: chapter.interactionOutcome,
      inventoryDelta: chapter.inventoryDelta,
      otherCharacters,
      animationInstructions: `Character performs ${action.replace('-', ' ')} (${chapter.emotion}) through ${district.name}.`,
      sfxCue: district.waterLevel > 0.3 ? 'splash' : district.isInterior ? 'door-creak' : chapter.sfx,
      transition: i === 0 ? 'cut' : chapter.transition,
      lightingMood: mood,
      emotionalIntensity: Number((0.42 + ((i % 5) * 0.13)).toFixed(2)),
      approved: true,
    });
  }

  return scenes;
}

export function createStarterProject(
  title = '30 Days After a Nuclear Blast',
  seed = 4072,
  duration = 600
): StoryProject {
  const world = buildUniqueWorldBlueprint(title, seed);
  const bible = createInitialCharacterBible(world.archetype);
  const supportingCharacters = createDefaultSupportingCharacters(seed, world);
  const scenes = buildFallbackScenesForWorld(world, duration, title, supportingCharacters);
  const soundscapeId = getDefaultSoundscapeForArchetype(world.archetype);

  const transcriptSegments = scenes.map((s) => ({
    startTime: s.startTime,
    endTime: s.endTime,
    text: s.narrationExcerpt,
  }));

  const timeMarkers = detectTimeMarkersFromNarration(transcriptSegments, scenes, duration);
  const worldState = buildWorldStateForProject(world, scenes, seed);

  const audioMix: AudioMixConfig = {
    soundscapeId,
    customBgmName: '',
    bgmVolume: 0.32,
    bgmMuted: false,
    sfxVolume: 0.65,
    sfxMuted: false,
    narrationVolume: 1.0,
    narrationMuted: false,
    voiceFx: 'natural',
  };

  return {
    id: `proj-${seed}`,
    title,
    createdAt: Date.now() - 3600_000,
    updatedAt: Date.now(),
    visualStyle: 'cinematic-stickman',
    aspectRatio: '16:9',
    outputQuality: '1080p',
    audioName: 'No narration uploaded yet (Demo Preview)',
    audioMimeType: 'audio/wav',
    duration,
    peaks: Array.from({ length: 160 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.23))),
    energyEnvelope: Array.from({ length: 720 }, (_, i) => 0.35 + 0.45 * Math.abs(Math.sin(i * 0.11))),
    transcriptSegments,
    fullTranscript: scenes.map((s) => s.narrationExcerpt).join(' '),
    worldBlueprint: world,
    characterBible: bible,
    supportingCharacters,
    scenes,
    worldState,
    timeMarkers,
    audioMix,
    renderStatus: {
      status: 'idle',
      progress: 0,
      completedScenes: 0,
      totalScenes: scenes.length,
      updatedAt: Date.now(),
    },
  };
}

export function getResolutionForProject(
  aspectRatio: StoryProject['aspectRatio'],
  quality: OutputQualityId
): { width: number; height: number } {
  if (aspectRatio === '9:16') {
    if (quality === '1080p') return { width: 1080, height: 1920 };
    if (quality === '720p') return { width: 720, height: 1280 };
    return { width: 540, height: 960 };
  }
  if (quality === '1080p') return { width: 1920, height: 1080 };
  if (quality === '720p') return { width: 1280, height: 720 };
  return { width: 854, height: 480 };
}
