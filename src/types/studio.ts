export type StudioView = 'studio' | 'storyboard' | 'world' | 'dashboard' | 'export';

export type VisualStyleId =
  | 'cinematic-stickman'
  | 'classic-minimalist'
  | 'hand-drawn-2d'
  | 'detailed-illustrated'
  | 'dark-atmospheric';

export type AspectRatioId = '16:9' | '9:16';

export type OutputQualityId = '1080p' | '720p' | 'draft';

export type WorldArchetype =
  | 'inland-nuclear-wasteland'
  | 'coastal-flooded-metropolis'
  | 'frozen-arctic-city'
  | 'underground-subterranean-city'
  | 'prehistoric-jungle-basin'
  | 'blackout-megacity'
  | 'arid-canyon-ruins'
  | 'volcanic-ash-frontier';

export type GeographyType =
  | 'inland-basin'
  | 'coastal-harbor'
  | 'mountain-valley'
  | 'subterranean-cavern'
  | 'river-delta'
  | 'desert-canyon';

export type ArchitecturalMotif =
  | 'brutalist-skyscrapers'
  | 'coastal-glass-towers'
  | 'industrial-refineries'
  | 'subterranean-concrete-vaults'
  | 'prehistoric-canopy-cliffs'
  | 'suburban-neighborhoods'
  | 'transit-megastructures';

export type DestructionPattern =
  | 'blast-cratered'
  | 'flooded-submerged'
  | 'overgrown-vine'
  | 'frozen-encrusted'
  | 'collapsed-seismic'
  | 'blackout-abandoned';

export type WeatherParticleType =
  | 'none'
  | 'ash'
  | 'rain'
  | 'snow'
  | 'dust'
  | 'embers'
  | 'fog'
  | 'spores';

export type DistrictZoneType =
  | 'financial-core'
  | 'collapsed-highway'
  | 'subway-network'
  | 'shopping-mall'
  | 'residential-district'
  | 'industrial-facility'
  | 'abandoned-hospital'
  | 'massive-bridge'
  | 'underground-shelter'
  | 'flooded-port'
  | 'international-airport'
  | 'coastal-hotel'
  | 'dense-forest'
  | 'canyon-pass'
  | 'frozen-plaza'
  | 'petrol-station'
  | 'abandoned-school'
  | 'railway-station'
  | 'military-checkpoint'
  | 'remote-settlement'
  | 'overgrown-park';

export interface WorldScaleReference {
  humanHeightMeters: number; // 1.6 - 1.9m (default 1.75m)
  passengerCarLengthMeters: number; // 4.0 - 5.0m (default 4.5m)
  passengerCarHeightMeters: number; // 1.4 - 1.6m (default 1.5m)
  suvHeightMeters: number; // 1.7 - 2.0m (default 1.85m)
  busHeightMeters: number; // 3.0 - 3.5m (default 3.25m)
  busLengthMeters: number; // 10.5 - 12.5m (default 11.5m)
  truckHeightMeters: number; // 3.0 - 4.0m (default 3.6m)
  doorwayHeightMeters: number; // 2.0 - 2.1m (default 2.08m)
  floorHeightMeters: number; // 2.7 - 3.2m (default 3.0m)
  streetlightHeightMeters: number; // 6.0 - 12.0m (default 8.0m)
  largeTreeHeightMeters: number; // 5.0 - 20.0m (default 11.5m)
  roadLaneWidthMeters: number; // 3.0 - 3.7m (default 3.4m)
}

export interface LandmarkSpec {
  id: string;
  name: string;
  silhouetteType:
    | 'tilted-skyscraper'
    | 'broken-bridge'
    | 'cooling-towers'
    | 'control-tower'
    | 'dome-mall'
    | 'water-tower'
    | 'monument-arch'
    | 'crane-harbor'
    | 'bunker-blast-door'
    | 'ancient-megalith'
    | 'ferris-wheel';
  scale: number; // 0.8 - 1.8
  damage: number; // 0 - 1
}

export interface DistrictNode {
  id: string;
  name: string;
  zoneType: DistrictZoneType;
  mapX: number; // 0.08 - 0.92 normalized map coordinates
  mapY: number; // 0.12 - 0.88
  elevation: number; // -1 (underground) to 2 (highridge)
  isInterior: boolean;
  waterLevel: number; // 0 - 0.65
  overgrowth: number; // 0 - 1
  destructionLevel: number; // 0 - 1
  buildingDensity: number; // 0.2 - 1
  roadStyle: 'asphalt-cracked' | 'flooded-street' | 'subway-tracks' | 'snow-road' | 'dirt-trail' | 'concrete-corridor';
  connectedTo: string[];
  landmarks: LandmarkSpec[];
  accentTint: string;
  description: string;
}

export interface WorldAtmosphere {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number; // 0 - 0.85
  sunOrMoonColor: string;
  sunElevation: number; // 0.08 - 0.85
  keyLightColor: string;
  rimLightColor: string;
  ambientColor: string;
  groundBaseColor: string;
  buildingSilhouetteNear: string;
  buildingSilhouetteFar: string;
  weather: WeatherParticleType;
  weatherIntensity: number; // 0 - 1
}

export interface WorldBlueprint {
  id: string;
  seed: number;
  worldName: string;
  archetype: WorldArchetype;
  geography: GeographyType;
  architecturalMotif: ArchitecturalMotif;
  destructionPattern: DestructionPattern;
  summary: string;
  scaleReference?: WorldScaleReference;
  atmosphere: WorldAtmosphere;
  districts: DistrictNode[];
  routeOrder: string[]; // district IDs in story order
}

export type CharacterAction =
  | 'walking'
  | 'running'
  | 'sprinting'
  | 'jumping'
  | 'climbing'
  | 'crawling'
  | 'crouching'
  | 'falling'
  | 'sliding'
  | 'swimming'
  | 'hiding'
  | 'looking-around'
  | 'turning'
  | 'sitting'
  | 'sleeping'
  | 'carrying'
  | 'opening-doors'
  | 'climbing-ladders'
  | 'pushing'
  | 'pulling'
  | 'collecting-supplies'
  | 'fighting'
  | 'escaping-danger'
  | 'injured-walking'
  | 'exhausted-walking'
  | 'cycling'
  | 'fast-cycling'
  | 'bike-crash'
  | 'inspecting-bike'
  | 'climbing-barrier'
  | 'climbing-window'
  | 'resting-knees'
  | 'signaling';

export type EmotionalState =
  | 'shock'
  | 'fear'
  | 'confusion'
  | 'loneliness'
  | 'curiosity'
  | 'desperation'
  | 'exhaustion'
  | 'discovery'
  | 'hope'
  | 'relief'
  | 'grief'
  | 'determination'
  | 'acceptance';

export type EnvironmentalEventType =
  | 'drifting-clouds'
  | 'distant-smoke'
  | 'flickering-fire'
  | 'floating-embers'
  | 'dust-gusts'
  | 'birds-skyline'
  | 'crows-taking-flight'
  | 'wildlife-deer'
  | 'scurrying-rats'
  | 'wind-grass'
  | 'swaying-cables'
  | 'swaying-signs'
  | 'rain-puddles'
  | 'storm-lightning'
  | 'flowing-water'
  | 'falling-debris'
  | 'distant-settlement-lights';

export type CharacterAccessory =
  | 'backpack'
  | 'flashlight'
  | 'scarf'
  | 'hood'
  | 'gas-mask'
  | 'satchel';

export type ClothingStyle =
  | 'minimalist'
  | 'survivor-jacket'
  | 'tattered-coat'
  | 'hazmat-hood'
  | 'arctic-parka';

export type CharacterCondition = 'healthy' | 'fatigued' | 'injured' | 'limping';

export type CarriedProp =
  | 'none'
  | 'flashlight'
  | 'supply-crate'
  | 'crowbar'
  | 'torch'
  | 'spear'
  | 'medkit'
  | 'radio';

export type CharacterRelationship =
  | 'stranger'
  | 'ally'
  | 'family'
  | 'rescuer'
  | 'hostile'
  | 'settlement-resident'
  | 'injured-survivor';

export type EncounterType =
  | 'none'
  | 'first-encounter'
  | 'conversation'
  | 'helping'
  | 'dangerous'
  | 'group-encounter'
  | 'separation'
  | 'distant-watcher';

export type CharacterHeadwear = 'none' | 'hood' | 'cap' | 'beanie' | 'helmet' | 'ponytail';

export interface StoryCharacter {
  id: string;
  name: string;
  role: string;
  relationship: CharacterRelationship;
  heightScale: number; // 0.72 - 1.12 relative to 1.75m adult
  strokeWidthScale: number; // 0.88 - 1.18
  bodyColor: string;
  jacketColor?: string;
  clothingStyle: ClothingStyle;
  headwear: CharacterHeadwear;
  accessories: CharacterAccessory[];
  condition: CharacterCondition;
  currentDistrictId?: string;
  notes: string;
}

export type SurvivorEncounterBehavior =
  | 'injured-by-vehicle'
  | 'trapped-in-car'
  | 'exhausted-wall-sit'
  | 'rooftop-waver'
  | 'carrying-injured'
  | 'child-hiding'
  | 'arguing-pair'
  | 'limping-road'
  | 'fleeing-swarm'
  | 'calling-for-help'
  | 'shelter-group';

export type ProtagonistInteractionMode =
  | 'stop-and-look'
  | 'approach-cautious'
  | 'kneel-examine'
  | 'offer-supplies'
  | 'help-stand'
  | 'support-walking'
  | 'free-trapped'
  | 'hesitate-zombies'
  | 'reluctant-leave'
  | 'failed-rescue';

export interface SceneCharacterAppearance {
  characterId: string;
  action: CharacterAction;
  emotionalState?: EmotionalState;
  positionRole:
    | 'facing-protagonist'
    | 'walking-beside'
    | 'approaching'
    | 'kneeling-injured'
    | 'departing'
    | 'around-fire'
    | 'distant-rooftop'
    | 'confronting';
  behavior?: SurvivorEncounterBehavior;
  carriedProp?: CarriedProp;
  distanceMeters?: number;
}

export interface CharacterBible {
  name: string;
  role: string;
  strokeWidth: number; // 3.5 - 9
  heightScale: number; // 0.85 - 1.2
  bodyColor: string;
  outlineRimColor: string;
  clothingStyle: ClothingStyle;
  accessories: CharacterAccessory[];
  inventory: string[];
  condition: CharacterCondition;
  notes: string;
}

export type CameraComposition =
  | 'side-tracking'
  | 'wide-establishing'
  | 'rear-view'
  | 'medium'
  | 'close-up'
  | 'high-angle'
  | 'low-angle'
  | 'slow-reveal'
  | 'static-observation'
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'tilt-up-reveal'
  | 'tilt-down'
  | 'dramatic-shake'
  | 'static-tension';

export type ObstacleType =
  | 'none'
  | 'collapsed-building'
  | 'blocked-road'
  | 'broken-bridge'
  | 'abandoned-vehicle'
  | 'fallen-pole'
  | 'flooded-tunnel'
  | 'fire'
  | 'broken-staircase'
  | 'rubble'
  | 'damaged-elevator'
  | 'locked-door'
  | 'underground-passage'
  | 'river'
  | 'cliff'
  | 'forest-trees'
  | 'snowdrift'
  | 'falling-rocks'
  | 'supply-crate'
  | 'campfire'
  | 'sinkhole'
  | 'broken-pipeline'
  | 'collapsed-railway'
  | 'traffic-light-barricade'
  | 'metal-barrier'
  | 'concrete-barrier'
  | 'fallen-branch'
  | 'shipping-containers'
  | 'broken-window'
  | 'staircase'
  | 'checkpoint-barrier'
  | 'watchtower-gate';

export type SceneTransition = 'cut' | 'crossfade' | 'pan-wipe' | 'fade-black' | 'tunnel-enter';

export type LightingMood =
  | 'ambient-day'
  | 'overcast-haze'
  | 'golden-ash'
  | 'deep-shadow'
  | 'emergency-red'
  | 'flashlight-dark'
  | 'cold-moonlight'
  | 'fire-glow';

export type SfxCueType =
  | 'none'
  | 'footsteps'
  | 'roar'
  | 'splash'
  | 'fire'
  | 'whoosh'
  | 'rumble'
  | 'door-creak'
  | 'wind-gust'
  | 'distant-siren'
  | 'warning-alarm'
  | 'car-alarm'
  | 'metal-creak'
  | 'distant-thunder'
  | 'birds'
  | 'bicycle'
  | 'bike-crash'
  | 'zombie-growl'
  | 'heavy-breathing'
  | 'breaking-glass'
  | 'distant-scream';

export type ZombieBehavior =
  | 'motionless'
  | 'emerging'
  | 'walking'
  | 'running'
  | 'limping'
  | 'stumbling'
  | 'climbing-barrier'
  | 'searching'
  | 'reaching'
  | 'staircase-descent'
  | 'behind-door-glass'
  | 'swarming';

export interface SceneZombieUnit {
  id: string;
  behavior: ZombieBehavior;
  distanceMeters: number; // negative = behind protagonist, positive = ahead
  depthLayer: 'near' | 'mid' | 'far';
  heightScale?: number;
  clothingTint?: string;
  jawOpen?: boolean;
  yOffsetMeters?: number;
  speedScale?: number;
}

export type SceneSetPiece =
  | 'none'
  | 'swinging-traffic-light'
  | 'abandoned-bus-cars'
  | 'swinging-road-sign'
  | 'delivery-truck-overturned-car'
  | 'supermarket-entrance'
  | 'metal-debris-crash'
  | 'residential-alley-containers'
  | 'low-metal-barrier'
  | 'collapsed-highway-water'
  | 'highway-ramp'
  | 'dark-underpass-flicker'
  | 'maintenance-vehicle'
  | 'office-entrance-door'
  | 'office-corridor-dust'
  | 'office-staircase'
  | 'broken-window-platform'
  | 'industrial-containers'
  | 'concrete-barrier'
  | 'creaking-factory-sign'
  | 'forest-overgrown-curve'
  | 'hilltop-overlook'
  | 'downhill-checkpoint'
  | 'concrete-hiding-structure'
  | 'settlement-watchtower-gate';

export type ProceduralVehicleVariant =
  | 'overturned-city-bus'
  | 'school-bus'
  | 'crushed-delivery-van'
  | 'burned-taxi'
  | 'missing-door-sedan'
  | 'trapped-under-rubble'
  | 'police-cruiser'
  | 'damaged-ambulance'
  | 'wrecked-motorcycle'
  | 'roadside-bicycle'
  | 'blocking-truck'
  | 'flooded-car'
  | 'shopfront-crash-car'
  | 'burned-military-vehicle'
  | 'construction-excavator';

export type WorldObjectCategory =
  | 'vehicle'
  | 'building'
  | 'signage'
  | 'rubble-pile'
  | 'infrastructure'
  | 'prop';

export type WorldObjectDamage =
  | 'intact'
  | 'dented'
  | 'missing-doors'
  | 'crushed-roof'
  | 'burned-out'
  | 'overturned'
  | 'submerged'
  | 'collapsed-under-debris'
  | 'shattered-glass';

export interface WorldObjectRecord {
  id: string;
  category: WorldObjectCategory;
  variant: ProceduralVehicleVariant | string;
  label: string;
  primaryColor: string;
  secondaryColor: string;
  damageCondition: WorldObjectDamage;
  damageNotes: string;
  districtId: string;
  sceneNumber: number;
  worldMetersX: number;
  tiltRad: number;
  submerged: boolean;
  burning: boolean;
  facingDir: 1 | -1;
  hasAppeared: boolean;
  interacted: boolean;
  interactionOutcome?: string;
  movedOrChanged: boolean;
  persistInWorld: boolean;
  uniqueSignText?: string;
}

export type SceneBuildingProfile =
  | 'narrow-tenement'
  | 'glass-office'
  | 'brick-warehouse'
  | 'suburban-gable'
  | 'strip-plaza'
  | 'hospital-wing'
  | 'factory-silo'
  | 'elevated-deck'
  | 'bunker-block'
  | 'forest-pines'
  | 'collapsed-shell';

export type SceneRubbleProfile =
  | 'jagged-slabs'
  | 'rebar-mound'
  | 'shattered-masonry'
  | 'twisted-girders'
  | 'fallen-timber'
  | 'crate-spill'
  | 'tire-barricade'
  | 'none';

export interface SceneEnvironmentSpec {
  sceneId: string;
  sceneNumber: number;
  districtId: string;
  zoneType: DistrictZoneType;
  layoutSeed: number;
  buildingProfile: SceneBuildingProfile;
  streetLayoutVariant: number;
  rubbleProfile: SceneRubbleProfile;
  objectIds: string[];
  uniqueSignage?: string;
  compositionSignature: string;
  validatedDistinct: boolean;
}

export interface WorldStateDatabase {
  objects: WorldObjectRecord[];
  sceneEnvironments: Record<string, SceneEnvironmentSpec>;
  usedDistinctObjectSignatures: string[];
  forbiddenGraffitiCleared: boolean;
}

export interface StoryboardScene {
  id: string;
  sceneNumber: number;
  startTime: number;
  endTime: number;
  narrationExcerpt: string;
  districtId: string;
  locationName: string;
  isInterior: boolean;
  environmentDescription: string;
  action: CharacterAction;
  secondaryAction?: CharacterAction;
  emotionalState?: EmotionalState;
  environmentalActivity?: EnvironmentalEventType[];
  newVisualDevelopment?: string;
  scaleNotes?: string;
  camera: CameraComposition;
  obstacles: ObstacleType[];
  props: string[];
  carriedProp: CarriedProp;
  acquiredAccessories?: CharacterAccessory[];
  conditionAfter?: CharacterCondition;
  encounterType?: EncounterType;
  protagonistInteraction?: ProtagonistInteractionMode;
  interactionOutcome?: string;
  inventoryDelta?: string[];
  otherCharacters?: SceneCharacterAppearance[];
  animationInstructions: string;
  sfxCue: SfxCueType;
  transition: SceneTransition;
  lightingMood: LightingMood;
  emotionalIntensity: number; // 0.1 - 1.0
  approved: boolean;
  looseBackpackStrap?: boolean;
  bicycleState?: 'riding' | 'crashing' | 'broken-ground' | 'abandoned-behind' | 'none';
  lookBehind?: boolean;
  headLowered?: boolean;
  setPiece?: SceneSetPiece;
  zombies?: SceneZombieUnit[];
  hordeSwarmCount?: number;
  hordeConfig?: {
    minSwarmSize?: number;
    allowFrontAmbush?: boolean;
    isolatedEncounter?: boolean;
    pursuitStartTime?: number;
  };
  watchtowerFigures?: number;
  gateOpeningProgress?: number;
  endTitleCard?: string;
}

export interface SceneWorldObstacleBox {
  id: string;
  kind: 'vehicle' | 'barrier' | 'rubble' | 'container' | 'chasm';
  centerWorldMeters: number;
  halfWidthMeters: number;
  heightMeters: number;
  isLowBarrier: boolean;
  isSolidBlock: boolean;
}

export interface SimulatedZombieMember extends SceneZombieUnit {
  worldMetersX: number;
  relDistMeters: number;
  facingDir: 1 | -1;
  laneDepthOffsetM: number; // negative = behind vehicles (farther), positive = foreground lane
  obstacleAction: 'none' | 'detour-front' | 'detour-back' | 'climb' | 'stumble' | 'brink-hold';
  isProceduralSwarm: boolean;
  resolvedAction: CharacterAction;
  resolvedReach: number;
  resolvedStumble: boolean;
  resolvedYOffsetMeters: number;
  walkedMeters: number;
}

export interface HordeSimulationState {
  sceneId: string;
  sceneNumber: number;
  mode: 'none' | 'isolated-encounter' | 'pursuit-horde';
  protagonistWorldMeters: number;
  pursuitDirection: 1;
  hordeCentroidMeters: number;
  closestZombieGapMeters: number;
  hordeCount: number;
  hordeSpeedMps: number;
  obstacleBoxes: SceneWorldObstacleBox[];
  members: SimulatedZombieMember[];
}

export type AnimationValidationRule =
  | 'horde-behind-protagonist'
  | 'horde-minimum-density'
  | 'chase-direction-consistency'
  | 'no-unmotivated-front-spawn'
  | 'static-world-objects'
  | 'forward-world-progression'
  | 'camera-world-separation'
  | 'obstacle-collision-plausibility';

export interface AnimationValidationIssue {
  id: string;
  rule: AnimationValidationRule;
  severity: 'warning' | 'info';
  sceneId: string;
  sceneNumber: number;
  message: string;
  autoCorrected?: boolean;
}

export type TimeMarkerPosition = 'upper-center' | 'center' | 'top-left' | 'bottom-left';

export interface TimeMarker {
  id: string;
  label: string; // e.g., "DAY 1", "DAY 30", "3 WEEKS LATER"
  matchedPhrase: string;
  triggerTime: number; // original spoken timestamp in seconds
  startTime: number; // actual non-overlapping display start in seconds
  duration: number; // default 4.0 seconds
  position: TimeMarkerPosition;
  enabled: boolean;
  source: 'auto' | 'manual';
}

export interface StoryboardAuditIssue {
  id: string;
  severity: 'warning' | 'info';
  sceneId?: string;
  sceneNumber?: number;
  category:
    | 'repetition'
    | 'camera'
    | 'environment'
    | 'movement'
    | 'emotion'
    | 'time-markers'
    | 'characters'
    | 'pursuit';
  message: string;
}

export interface TranscriptSegment {
  startTime: number;
  endTime: number;
  text: string;
}

export type VoiceFxPreset = 'natural' | 'deep' | 'radio' | 'robot' | 'cavern';

export type SoundscapePresetId =
  | 'none'
  | 'wasteland-wind'
  | 'flooded-rain'
  | 'arctic-gale'
  | 'subterranean-drip'
  | 'cave-fire'
  | 'jungle-drums'
  | 'custom';

export interface AudioMixConfig {
  soundscapeId: SoundscapePresetId;
  customBgmName: string;
  bgmVolume: number;
  bgmMuted: boolean;
  sfxVolume: number;
  sfxMuted: boolean;
  narrationVolume: number;
  narrationMuted: boolean;
  voiceFx: VoiceFxPreset;
}

export interface RenderCheckpoint {
  status: 'idle' | 'rendering' | 'paused' | 'completed' | 'error';
  progress: number; // 0 - 1
  completedScenes: number;
  totalScenes: number;
  lastError?: string;
  updatedAt: number;
}

export interface StoryProject {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  visualStyle: VisualStyleId;
  aspectRatio: AspectRatioId;
  outputQuality: OutputQualityId;
  audioName: string;
  audioMimeType: string;
  duration: number; // exact audio duration in seconds
  peaks: number[];
  energyEnvelope: number[];
  transcriptSegments: TranscriptSegment[];
  fullTranscript: string;
  worldBlueprint: WorldBlueprint;
  characterBible: CharacterBible;
  supportingCharacters?: StoryCharacter[];
  scenes: StoryboardScene[];
  worldState?: WorldStateDatabase;
  timeMarkers?: TimeMarker[];
  audioMix: AudioMixConfig;
  renderStatus: RenderCheckpoint;
}

// Legacy compatibility aliases for audio engine helpers
export type EnvironmentPresetId =
  | 'savanna-dawn'
  | 'ancient-forest'
  | 'desert-dunes'
  | 'jungle-canopy'
  | 'mammoth-tundra'
  | 'tar-canyon'
  | 'river-rapids'
  | 'torchlit-cave';

export type PredatorType = 'sabertooth' | 'mammoth' | 'cave-bear' | 'dire-wolves' | 'woolly-rhino' | 'terror-bird' | 'none';
export type SfxType = 'roar' | 'footsteps' | 'splash' | 'fire' | 'whoosh';
export type StoryActionType = 'sprint' | 'hurdle-log' | 'vault-boulder' | 'duck-branch' | 'leap-chasm' | 'wade-river' | 'cliff-climb' | 'campfire-rest';
