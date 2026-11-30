import type {
  DistrictNode,
  DistrictZoneType,
  ProceduralVehicleVariant,
  SceneBuildingProfile,
  SceneEnvironmentSpec,
  SceneRubbleProfile,
  StoryboardAuditIssue,
  StoryboardScene,
  StoryProject,
  WorldBlueprint,
  WorldObjectDamage,
  WorldObjectRecord,
  WorldStateDatabase,
} from '../types/studio';

export const FORBIDDEN_GRAFFITI_PHRASES = [
  'STAY ALIVE',
  'RUN',
  'HELP',
  'SURVIVORS',
  'SAFE ZONE',
] as const;

export const ALL_PROCEDURAL_VEHICLES: ProceduralVehicleVariant[] = [
  'overturned-city-bus',
  'school-bus',
  'crushed-delivery-van',
  'burned-taxi',
  'missing-door-sedan',
  'trapped-under-rubble',
  'police-cruiser',
  'damaged-ambulance',
  'wrecked-motorcycle',
  'roadside-bicycle',
  'blocking-truck',
  'flooded-car',
  'shopfront-crash-car',
  'burned-military-vehicle',
  'construction-excavator',
];

function hashStr(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function containsForbiddenGraffiti(text?: string, isSignText = false): boolean {
  if (!text) return false;
  if (isSignText) {
    return FORBIDDEN_GRAFFITI_PHRASES.some((phrase) => {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
    });
  }
  if (/\b(?:STAY ALIVE|SAFE ZONE)\b/i.test(text)) return true;
  if (/\b(?:RUN|HELP|SURVIVORS)\b/.test(text)) return true;
  if (/(?:graffiti|painted|spray[- ]?painted|chalk|scrawled|wall message|sign reading)\b[^.]{0,36}\b(?:run|help|survivors)\b/i.test(text)) {
    return true;
  }
  return false;
}

function getZoneVehiclePool(zone: DistrictZoneType, waterLevel: number): ProceduralVehicleVariant[] {
  if (waterLevel > 0.2) {
    return ['flooded-car', 'crushed-delivery-van', 'overturned-city-bus', 'blocking-truck', 'police-cruiser'];
  }
  switch (zone) {
    case 'financial-core':
      return ['burned-taxi', 'overturned-city-bus', 'police-cruiser', 'missing-door-sedan', 'shopfront-crash-car', 'trapped-under-rubble'];
    case 'shopping-mall':
      return ['shopfront-crash-car', 'crushed-delivery-van', 'burned-taxi', 'missing-door-sedan', 'roadside-bicycle'];
    case 'residential-district':
      return ['missing-door-sedan', 'school-bus', 'roadside-bicycle', 'wrecked-motorcycle', 'trapped-under-rubble'];
    case 'abandoned-hospital':
      return ['damaged-ambulance', 'police-cruiser', 'crushed-delivery-van', 'trapped-under-rubble'];
    case 'industrial-facility':
      return ['blocking-truck', 'construction-excavator', 'crushed-delivery-van', 'burned-military-vehicle'];
    case 'collapsed-highway':
    case 'massive-bridge':
      return ['overturned-city-bus', 'blocking-truck', 'burned-taxi', 'police-cruiser', 'trapped-under-rubble', 'wrecked-motorcycle'];
    case 'flooded-port':
      return ['flooded-car', 'crushed-delivery-van', 'blocking-truck', 'construction-excavator'];
    case 'military-checkpoint':
    case 'remote-settlement':
      return ['burned-military-vehicle', 'police-cruiser', 'blocking-truck', 'construction-excavator'];
    case 'dense-forest':
    case 'overgrown-park':
    case 'canyon-pass':
      return ['wrecked-motorcycle', 'roadside-bicycle', 'missing-door-sedan', 'school-bus', 'burned-military-vehicle'];
    case 'petrol-station':
      return ['burned-taxi', 'blocking-truck', 'wrecked-motorcycle', 'crushed-delivery-van'];
    case 'abandoned-school':
      return ['school-bus', 'roadside-bicycle', 'missing-door-sedan', 'police-cruiser'];
    case 'international-airport':
    case 'railway-station':
      return ['overturned-city-bus', 'damaged-ambulance', 'burned-taxi', 'blocking-truck'];
    case 'coastal-hotel':
      return ['flooded-car', 'burned-taxi', 'missing-door-sedan', 'wrecked-motorcycle'];
    case 'frozen-plaza':
      return ['police-cruiser', 'trapped-under-rubble', 'crushed-delivery-van', 'blocking-truck'];
    default:
      return ['missing-door-sedan', 'crushed-delivery-van', 'police-cruiser', 'wrecked-motorcycle'];
  }
}

function getZoneBuildingProfiles(zone: DistrictZoneType): SceneBuildingProfile[] {
  switch (zone) {
    case 'financial-core':
      return ['glass-office', 'collapsed-shell', 'elevated-deck', 'narrow-tenement'];
    case 'shopping-mall':
      return ['strip-plaza', 'glass-office', 'collapsed-shell'];
    case 'residential-district':
      return ['suburban-gable', 'narrow-tenement', 'collapsed-shell'];
    case 'abandoned-hospital':
      return ['hospital-wing', 'glass-office', 'collapsed-shell'];
    case 'industrial-facility':
      return ['factory-silo', 'brick-warehouse', 'elevated-deck'];
    case 'collapsed-highway':
    case 'massive-bridge':
      return ['elevated-deck', 'collapsed-shell', 'factory-silo'];
    case 'dense-forest':
    case 'overgrown-park':
      return ['forest-pines', 'suburban-gable'];
    case 'military-checkpoint':
    case 'remote-settlement':
      return ['bunker-block', 'brick-warehouse', 'forest-pines'];
    default:
      return ['brick-warehouse', 'narrow-tenement', 'collapsed-shell', 'strip-plaza'];
  }
}

const RUBBLE_BY_ZONE: Record<string, SceneRubbleProfile[]> = {
  urban: ['jagged-slabs', 'shattered-masonry', 'rebar-mound', 'crate-spill', 'tire-barricade', 'none'],
  industrial: ['twisted-girders', 'crate-spill', 'rebar-mound', 'tire-barricade', 'jagged-slabs', 'none'],
  nature: ['fallen-timber', 'shattered-masonry', 'none'],
  checkpoint: ['tire-barricade', 'crate-spill', 'rebar-mound', 'none'],
};

const VEHICLE_PALETTES: Record<ProceduralVehicleVariant, Array<{ primary: string; secondary: string; label: string }>> = {
  'overturned-city-bus': [
    { primary: '#3A4A5A', secondary: '#94A3B8', label: 'Overturned City Transit Bus' },
    { primary: '#4D3228', secondary: '#C2410C', label: 'Overturned Metro Coach' },
    { primary: '#2F4838', secondary: '#A3E635', label: 'Overturned Crosstown Bus' },
  ],
  'school-bus': [
    { primary: '#CA8A04', secondary: '#1E293B', label: 'Abandoned Yellow School Bus' },
    { primary: '#B45309', secondary: '#0F172A', label: 'Scorched District School Bus' },
    { primary: '#A16207', secondary: '#334155', label: 'Sidelined Transit School Bus' },
  ],
  'crushed-delivery-van': [
    { primary: '#475569', secondary: '#CBD5E1', label: 'Crushed Box Delivery Van' },
    { primary: '#3B4252', secondary: '#D97706', label: 'Caved-In Parcel Van' },
    { primary: '#57534E', secondary: '#E7E5E4', label: 'Wrecked Freight Van' },
    { primary: '#334155', secondary: '#94A3B8', label: 'Overturned Supply Van' },
  ],
  'burned-taxi': [
    { primary: '#B45309', secondary: '#1C1917', label: 'Burned-Out City Taxi' },
    { primary: '#A16207', secondary: '#0F172A', label: 'Charred Yellow Cab' },
    { primary: '#78350F', secondary: '#27272A', label: 'Gutted Metro Cab' },
  ],
  'missing-door-sedan': [
    { primary: '#334155', secondary: '#64748B', label: 'Stripped Slate Sedan' },
    { primary: '#3F2D27', secondary: '#78716C', label: 'Missing-Door Maroon Coupe' },
    { primary: '#2B4141', secondary: '#94A3B8', label: 'Open-Cabin Teal Sedan' },
    { primary: '#4A4E5A', secondary: '#A1A1AA', label: 'Salvaged Silver Hatchback' },
  ],
  'trapped-under-rubble': [
    { primary: '#3B2F2F', secondary: '#57534E', label: 'Sedan Crushed Under Concrete Slab' },
    { primary: '#2E3B4E', secondary: '#64748B', label: 'SUV Pinned Beneath Masonry' },
    { primary: '#44403C', secondary: '#78716C', label: 'Compact Car Buried Under Roof Slab' },
  ],
  'police-cruiser': [
    { primary: '#1E293B', secondary: '#E2E8F0', label: 'Abandoned Police Cruiser' },
    { primary: '#0F172A', secondary: '#CBD5E1', label: 'Shattered Patrol Interceptor' },
    { primary: '#27303F', secondary: '#94A3B8', label: 'Wrecked Precinct Cruiser' },
  ],
  'damaged-ambulance': [
    { primary: '#CBD5E1', secondary: '#B91C1C', label: 'Damaged Emergency Ambulance' },
    { primary: '#94A3B8', secondary: '#991B1B', label: 'Looted Paramedic Rig' },
    { primary: '#E2E8F0', secondary: '#DC2626', label: 'Abandoned Trauma Unit' },
  ],
  'wrecked-motorcycle': [
    { primary: '#7C2D12', secondary: '#94A3B8', label: 'Toppled Street Motorcycle' },
    { primary: '#1E293B', secondary: '#CBD5E1', label: 'Wrecked Dual-Sport Bike' },
    { primary: '#3F6212', secondary: '#94A3B8', label: 'Downed Courier Motorbike' },
  ],
  'roadside-bicycle': [
    { primary: '#475569', secondary: '#94A3B8', label: 'Roadside Abandoned Bicycle' },
    { primary: '#991B1B', secondary: '#CBD5E1', label: 'Bent Commuter Bicycle' },
    { primary: '#1E3A8A', secondary: '#94A3B8', label: 'Rusting Frame Bicycle' },
  ],
  'blocking-truck': [
    { primary: '#2A333E', secondary: '#78350F', label: 'Jackknifed Cargo Truck' },
    { primary: '#363D47', secondary: '#475569', label: 'Stalled Utility Hauler' },
    { primary: '#3F2E28', secondary: '#9A3412', label: 'Rusted Flatbed Rig' },
    { primary: '#2D3A35', secondary: '#64748B', label: 'Overturned Municipal Truck' },
  ],
  'flooded-car': [
    { primary: '#2C3E50', secondary: '#64748B', label: 'Half-Submerged Sedan' },
    { primary: '#423835', secondary: '#78716C', label: 'Flooded Station Wagon' },
  ],
  'shopfront-crash-car': [
    { primary: '#5B2323', secondary: '#94A3B8', label: 'Sedan Crashed Into Shopfront' },
    { primary: '#2D4039', secondary: '#CBD5E1', label: 'Pickup Slammed Into Store Glass' },
  ],
  'burned-military-vehicle': [
    { primary: '#36412F', secondary: '#1C1917', label: 'Burned Armored Utility Truck' },
    { primary: '#4B4E3D', secondary: '#27272A', label: 'Scorched Recon Humvee' },
  ],
  'construction-excavator': [
    { primary: '#B45309', secondary: '#1E293B', label: 'Abandoned Tracked Excavator' },
    { primary: '#A16207', secondary: '#27272A', label: 'Rusted Hydraulic Loader' },
  ],
};

// Realistic, non-repetitive signage strictly tied to a single unique physical site
const ZONE_UNIQUE_SIGNAGE: Partial<Record<DistrictZoneType, string[]>> = {
  'abandoned-hospital': ['ST. JUDE ER', 'TRIAGE BAY 2'],
  'collapsed-highway': ['EXIT 14 WEST', 'I-95 NORTH'],
  'massive-bridge': ['RIVER SPAN', 'LOAD LIMIT'],
  'petrol-station': ['FUEL #4', 'DIESEL'],
  'shopping-mall': ['ARCADE 2F', 'HARDWARE'],
  'abandoned-school': ['OAKRIDGE', 'BUS LANE'],
  'industrial-facility': ['BAY 07', 'COOLING B'],
  'railway-station': ['TRACK 3', 'WESTBOUND'],
  'flooded-port': ['PIER 11', 'CARGO DOCK'],
  'military-checkpoint': ['SECTOR GATE', 'HOLD LINE'],
  'international-airport': ['TERMINAL B', 'GATE 19'],
  'financial-core': ['4TH & PINE', 'METRO B'],
};

function inferRequestedVehicleFromScene(scene: StoryboardScene, district: DistrictNode): ProceduralVehicleVariant | null {
  const txt = `${scene.narrationExcerpt} ${scene.environmentDescription} ${scene.newVisualDevelopment || ''}`.toLowerCase();
  if (scene.setPiece === 'delivery-truck-overturned-car') return 'crushed-delivery-van';
  if (scene.setPiece === 'abandoned-bus-cars') return 'overturned-city-bus';
  if (scene.setPiece === 'maintenance-vehicle') return 'crushed-delivery-van';
  if (txt.includes('school bus')) return 'school-bus';
  if (txt.includes('ambulance')) return 'damaged-ambulance';
  if (txt.includes('police') || txt.includes('cruiser') || txt.includes('patrol')) return 'police-cruiser';
  if (txt.includes('excavator') || txt.includes('construction') || txt.includes('loader')) return 'construction-excavator';
  if (txt.includes('military') || txt.includes('humvee') || txt.includes('armored')) return 'burned-military-vehicle';
  if (txt.includes('taxi') || txt.includes('cab')) return 'burned-taxi';
  if (txt.includes('motorcycle') || txt.includes('motorbike')) return 'wrecked-motorcycle';
  if (txt.includes('delivery truck') || txt.includes('delivery van') || txt.includes('truck')) return 'blocking-truck';
  if (txt.includes('overturned') && txt.includes('bus')) return 'overturned-city-bus';
  if (txt.includes('bus')) return district.zoneType === 'abandoned-school' ? 'school-bus' : 'overturned-city-bus';
  if (txt.includes('shopfront') || txt.includes('storefront')) return 'shopfront-crash-car';
  if (district.waterLevel > 0.25 && (txt.includes('car') || txt.includes('flood'))) return 'flooded-car';
  if (scene.otherCharacters?.some((c) => c.behavior === 'trapped-in-car')) return 'missing-door-sedan';
  return null;
}

function chooseDamageForVariant(variant: ProceduralVehicleVariant, rng: () => number): {
  damage: WorldObjectDamage;
  notes: string;
  tiltRad: number;
  submerged: boolean;
  burning: boolean;
} {
  switch (variant) {
    case 'overturned-city-bus':
      return {
        damage: 'overturned',
        notes: 'Rolled onto flank with shattered side glass and buckled roof ribs.',
        tiltRad: -0.28 - rng() * 0.24,
        submerged: false,
        burning: false,
      };
    case 'school-bus':
      return {
        damage: rng() > 0.5 ? 'shattered-glass' : 'dented',
        notes: 'Faded warning lights with rear emergency door swung ajar.',
        tiltRad: (rng() - 0.5) * 0.08,
        submerged: false,
        burning: false,
      };
    case 'crushed-delivery-van':
      return {
        damage: 'crushed-roof',
        notes: 'Cargo box buckled inward with spilled empty pallets beside rear doors.',
        tiltRad: (rng() - 0.5) * 0.1,
        submerged: false,
        burning: false,
      };
    case 'burned-taxi':
      return {
        damage: 'burned-out',
        notes: 'Soot-blackened hood, melted tires, and blown windshield.',
        tiltRad: -0.04,
        submerged: false,
        burning: rng() > 0.6,
      };
    case 'missing-door-sedan':
      return {
        damage: 'missing-doors',
        notes: 'Driver door ripped off hinges exposing hollowed cabin and tilted steering column.',
        tiltRad: (rng() - 0.5) * 0.06,
        submerged: false,
        burning: false,
      };
    case 'trapped-under-rubble':
      return {
        damage: 'collapsed-under-debris',
        notes: 'Roof compressed flat beneath sheared masonry and twisted steel rebar.',
        tiltRad: -0.1,
        submerged: false,
        burning: false,
      };
    case 'police-cruiser':
      return {
        damage: 'shattered-glass',
        notes: 'Cracked lightbar, open trunk lid, and punctured front quarter panel.',
        tiltRad: (rng() - 0.5) * 0.05,
        submerged: false,
        burning: false,
      };
    case 'damaged-ambulance':
      return {
        damage: 'missing-doors',
        notes: 'Rear medical doors hanging open beside scattered empty supply trays.',
        tiltRad: 0.03,
        submerged: false,
        burning: false,
      };
    case 'wrecked-motorcycle':
      return {
        damage: 'overturned',
        notes: 'Laid down on asphalt with twisted forks and cracked fairing.',
        tiltRad: 0.85,
        submerged: false,
        burning: false,
      };
    case 'roadside-bicycle':
      return {
        damage: 'dented',
        notes: 'Discarded frame leaning in roadside weeds with bent front rim.',
        tiltRad: 0.58,
        submerged: false,
        burning: false,
      };
    case 'blocking-truck':
      return {
        damage: 'dented',
        notes: 'Jackknifed trailer angled across traffic lanes.',
        tiltRad: -0.03,
        submerged: false,
        burning: false,
      };
    case 'flooded-car':
      return {
        damage: 'submerged',
        notes: 'Nose angled deep in murky floodwater with algae line along doors.',
        tiltRad: 0.16,
        submerged: true,
        burning: false,
      };
    case 'shopfront-crash-car':
      return {
        damage: 'dented',
        notes: 'Front bumper buried into shattered display window frame.',
        tiltRad: -0.07,
        submerged: false,
        burning: false,
      };
    case 'burned-military-vehicle':
      return {
        damage: 'burned-out',
        notes: 'Charred olive armor plating with blown-out run-flat tires.',
        tiltRad: -0.04,
        submerged: false,
        burning: rng() > 0.55,
      };
    case 'construction-excavator':
      return {
        damage: 'dented',
        notes: 'Frozen hydraulic boom arm slumped across rusted steel treads.',
        tiltRad: 0.02,
        submerged: false,
        burning: false,
      };
  }
}

export function buildWorldStateForProject(
  world: WorldBlueprint,
  scenes: StoryboardScene[],
  seed: number
): WorldStateDatabase {
  const objects: WorldObjectRecord[] = [];
  const sceneEnvironments: Record<string, SceneEnvironmentSpec> = {};
  const usedSignatures = new Set<string>();
  const usedRecentVehicles: string[] = [];
  const usedRecentVehicleCombos: string[] = [];
  const usedSigns = new Set<string>();

  for (let idx = 0; idx < scenes.length; idx++) {
    const sc = scenes[idx];
    const district =
      world.districts.find((d) => d.id === sc.districtId) ||
      world.districts[idx % Math.max(1, world.districts.length)];

    let attempt = 0;
    let chosenEnv: SceneEnvironmentSpec | null = null;
    let chosenObjects: WorldObjectRecord[] = [];

    const hasTrappedOrVehicleSurvivor = Boolean(
      sc.otherCharacters?.some(
        (c) => c.behavior === 'trapped-in-car' || c.behavior === 'injured-by-vehicle' || c.behavior === 'child-hiding'
      )
    );
    const shouldHaveVehicle =
      !district.isInterior &&
      !sc.isInterior &&
      sc.setPiece !== 'settlement-watchtower-gate' &&
      !sc.endTitleCard &&
      (sc.obstacles[0] === 'abandoned-vehicle' ||
        sc.obstacles[0] === 'blocked-road' ||
        sc.setPiece === 'abandoned-bus-cars' ||
        sc.setPiece === 'delivery-truck-overturned-car' ||
        sc.setPiece === 'maintenance-vehicle' ||
        hasTrappedOrVehicleSurvivor ||
        (district.zoneType !== 'dense-forest' && district.zoneType !== 'overgrown-park' && idx % 2 === 0));

    while (attempt < 14) {
      const layoutSeed = hashStr(`${world.id}:${sc.id}:${seed}:${idx}:${attempt}`);
      const rng = makeRng(layoutSeed);

      const buildingPool = getZoneBuildingProfiles(district.zoneType);
      const buildingProfile = buildingPool[(idx + attempt + Math.floor(rng() * buildingPool.length)) % buildingPool.length];
      const streetLayoutVariant = (idx + attempt + Math.floor(rng() * 5)) % 5;

      const rubbleCategory =
        district.zoneType === 'dense-forest' || district.zoneType === 'overgrown-park'
          ? 'nature'
          : district.zoneType === 'industrial-facility'
          ? 'industrial'
          : district.zoneType === 'military-checkpoint' || district.zoneType === 'remote-settlement'
          ? 'checkpoint'
          : 'urban';
      const rubblePool = RUBBLE_BY_ZONE[rubbleCategory];
      const rubbleProfile = sc.camera === 'close-up' ? 'none' : rubblePool[(idx + attempt) % rubblePool.length];

      // Rare unique signage: at most ~18% of exterior scenes and NEVER duplicated across the world
      let uniqueSignage: string | undefined;
      const signCandidates = ZONE_UNIQUE_SIGNAGE[district.zoneType] || [];
      if (!district.isInterior && signCandidates.length > 0 && (idx % 5 === 2 || sc.setPiece === 'supermarket-entrance')) {
        const candidate = signCandidates.find((s) => !usedSigns.has(s) && !containsForbiddenGraffiti(s, true));
        if (candidate) uniqueSignage = candidate;
      }

      const sceneObjs: WorldObjectRecord[] = [];
      let primaryVehicleSig = 'none';

      if (shouldHaveVehicle) {
        const pool = getZoneVehiclePool(district.zoneType, district.waterLevel);
        const requested = attempt === 0 ? inferRequestedVehicleFromScene(sc, district) : null;
        let variant: ProceduralVehicleVariant =
          requested || pool[(idx + attempt + Math.floor(rng() * pool.length)) % pool.length];

        // Avoid repeating the same variant in consecutive or recent scenes unless explicitly anchored to same block
        if (usedRecentVehicles.slice(-4).includes(variant)) {
          const fresh = pool.find((v) => !usedRecentVehicles.slice(-4).includes(v));
          if (fresh && (!requested || usedRecentVehicles.slice(-3).includes(variant))) {
            variant = fresh;
          } else if (!requested) {
            const globalFresh = ALL_PROCEDURAL_VEHICLES.find((v) => !usedRecentVehicles.slice(-6).includes(v));
            if (globalFresh) variant = globalFresh;
          }
        }

        const palettes = VEHICLE_PALETTES[variant];
        let pal = palettes[(idx + attempt + Math.floor(rng() * palettes.length)) % palettes.length];
        const dmg = chooseDamageForVariant(variant, rng);
        const recentCombos = usedRecentVehicleCombos.slice(-5);
        if (recentCombos.includes(`${variant}|${pal.primary}|${dmg.damage}`)) {
          const altPal = palettes.find((p) => !recentCombos.includes(`${variant}|${p.primary}|${dmg.damage}`));
          if (altPal) pal = altPal;
        }
        const interacted =
          sc.action === 'collecting-supplies' ||
          sc.action === 'opening-doors' ||
          sc.action === 'pushing' ||
          sc.protagonistInteraction === 'free-trapped' ||
          Boolean(sc.inventoryDelta && sc.inventoryDelta.length > 0);

        const worldMetersX = hasTrappedOrVehicleSurvivor
          ? 2.2
          : sc.obstacles[0] === 'abandoned-vehicle'
          ? 1.4
          : sc.camera === 'rear-view'
          ? 3.8 + rng() * 2.4
          : (rng() > 0.45 ? 1 : -1) * (2.6 + rng() * 3.8);

        const obj: WorldObjectRecord = {
          id: `obj-${seed}-s${sc.sceneNumber}-v1`,
          category: 'vehicle',
          variant,
          label: pal.label,
          primaryColor: pal.primary,
          secondaryColor: pal.secondary,
          damageCondition: dmg.damage,
          damageNotes: dmg.notes,
          districtId: district.id,
          sceneNumber: sc.sceneNumber,
          worldMetersX: Number(worldMetersX.toFixed(2)),
          tiltRad: Number(dmg.tiltRad.toFixed(3)),
          submerged: dmg.submerged || district.waterLevel > 0.3,
          burning: dmg.burning || (sc.environmentalActivity?.includes('flickering-fire') ?? false),
          facingDir: rng() > 0.4 ? 1 : -1,
          hasAppeared: true,
          interacted,
          interactionOutcome: interacted
            ? sc.interactionOutcome || 'Searched cabin and pried open storage compartment.'
            : undefined,
          movedOrChanged: interacted || sc.action === 'pushing' || sc.protagonistInteraction === 'free-trapped',
          persistInWorld: true,
        };
        sceneObjs.push(obj);
        primaryVehicleSig = `${variant}:${pal.primary}:${dmg.damage}`;

        // Add a secondary smaller roadside object occasionally in wide/tracking scenes
        if (
          (sc.camera === 'wide-establishing' || sc.setPiece === 'abandoned-bus-cars' || sc.setPiece === 'delivery-truck-overturned-car') &&
          variant !== 'roadside-bicycle' &&
          variant !== 'wrecked-motorcycle'
        ) {
          const secVariant: ProceduralVehicleVariant =
            pool.find((v) => v !== variant && !usedRecentVehicles.slice(-3).includes(v)) || 'wrecked-motorcycle';
          const secPal = VEHICLE_PALETTES[secVariant][0];
          const secDmg = chooseDamageForVariant(secVariant, rng);
          sceneObjs.push({
            id: `obj-${seed}-s${sc.sceneNumber}-v2`,
            category: 'vehicle',
            variant: secVariant,
            label: secPal.label,
            primaryColor: secPal.primary,
            secondaryColor: secPal.secondary,
            damageCondition: secDmg.damage,
            damageNotes: secDmg.notes,
            districtId: district.id,
            sceneNumber: sc.sceneNumber,
            worldMetersX: Number((worldMetersX > 0 ? -4.2 - rng() * 2.2 : 4.4 + rng() * 2.2).toFixed(2)),
            tiltRad: Number(secDmg.tiltRad.toFixed(3)),
            submerged: secDmg.submerged,
            burning: false,
            facingDir: -1,
            hasAppeared: true,
            interacted: false,
            movedOrChanged: false,
            persistInWorld: true,
          });
        }
      }

      if (uniqueSignage) {
        sceneObjs.push({
          id: `obj-${seed}-s${sc.sceneNumber}-sign`,
          category: 'signage',
          variant: 'district-marker',
          label: `Signage "${uniqueSignage}"`,
          primaryColor: '#334155',
          secondaryColor: '#D97706',
          damageCondition: 'dented',
          damageNotes: 'Weathered location sign unique to this block.',
          districtId: district.id,
          sceneNumber: sc.sceneNumber,
          worldMetersX: 3.1,
          tiltRad: 0.08,
          submerged: false,
          burning: false,
          facingDir: 1,
          hasAppeared: true,
          interacted: false,
          movedOrChanged: false,
          persistInWorld: true,
          uniqueSignText: uniqueSignage,
        });
      }

      const compositionSignature = `${district.zoneType}|${buildingProfile}|L${streetLayoutVariant}|R:${rubbleProfile}|V:${primaryVehicleSig}|C:${sc.camera}`;
      const isUnique = !usedSignatures.has(compositionSignature);

      if (isUnique || attempt === 13) {
        usedSignatures.add(compositionSignature);
        if (uniqueSignage) usedSigns.add(uniqueSignage);
        for (const obj of sceneObjs) {
          if (obj.category === 'vehicle') {
            usedRecentVehicles.push(obj.variant);
            usedRecentVehicleCombos.push(`${obj.variant}|${obj.primaryColor}|${obj.damageCondition}`);
          }
        }
        chosenObjects = sceneObjs;
        chosenEnv = {
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          districtId: district.id,
          zoneType: district.zoneType,
          layoutSeed,
          buildingProfile,
          streetLayoutVariant,
          rubbleProfile,
          objectIds: sceneObjs.map((o) => o.id),
          uniqueSignage,
          compositionSignature,
          validatedDistinct: isUnique,
        };
        break;
      }
      attempt++;
    }

    if (chosenEnv) {
      sceneEnvironments[sc.id] = chosenEnv;
      objects.push(...chosenObjects);
    }
  }

  return {
    objects,
    sceneEnvironments,
    usedDistinctObjectSignatures: Array.from(usedSignatures),
    forbiddenGraffitiCleared: true,
  };
}

const fallbackWorldStateCache = new WeakMap<StoryboardScene[], WorldStateDatabase>();

export function ensureWorldStateForProject(project: StoryProject): WorldStateDatabase {
  const existing = project.worldState;
  if (
    existing &&
    existing.forbiddenGraffitiCleared &&
    Object.keys(existing.sceneEnvironments).length === project.scenes.length &&
    project.scenes.every((s) => Boolean(existing.sceneEnvironments[s.id]))
  ) {
    return existing;
  }
  const cached = fallbackWorldStateCache.get(project.scenes);
  if (
    cached &&
    Object.keys(cached.sceneEnvironments).length === project.scenes.length &&
    project.scenes.every((s) => Boolean(cached.sceneEnvironments[s.id]))
  ) {
    return cached;
  }
  const built = buildWorldStateForProject(project.worldBlueprint, project.scenes, project.worldBlueprint.seed || 4072);
  fallbackWorldStateCache.set(project.scenes, built);
  return built;
}

export function auditWorldStateVariety(project: StoryProject): StoryboardAuditIssue[] {
  const issues: StoryboardAuditIssue[] = [];
  const ws = ensureWorldStateForProject(project);

  const seenSignatures = new Map<string, number>();
  const seenSigns = new Map<string, number>();
  const seenVehicleCombo = new Map<string, number>();

  for (const sc of project.scenes) {
    if (containsForbiddenGraffiti(sc.environmentDescription) || containsForbiddenGraffiti(sc.newVisualDevelopment)) {
      issues.push({
        id: `audit-graffiti-${sc.id}`,
        severity: 'warning',
        sceneId: sc.id,
        sceneNumber: sc.sceneNumber,
        category: 'environment',
        message: `Scene ${sc.sceneNumber}: References generic repetitive graffiti phrase (STAY ALIVE / RUN / HELP / SAFE ZONE).`,
      });
    }

    const env = ws.sceneEnvironments[sc.id];
    if (!env) continue;

    const prevSigScene = seenSignatures.get(env.compositionSignature);
    if (prevSigScene !== undefined) {
      issues.push({
        id: `audit-env-dup-${sc.id}`,
        severity: 'warning',
        sceneId: sc.id,
        sceneNumber: sc.sceneNumber,
        category: 'repetition',
        message: `Scene ${sc.sceneNumber}: Environment composition matches Scene ${prevSigScene}; regenerate layout for unique visual storytelling.`,
      });
    } else {
      seenSignatures.set(env.compositionSignature, sc.sceneNumber);
    }

    if (env.uniqueSignage) {
      if (containsForbiddenGraffiti(env.uniqueSignage, true)) {
        issues.push({
          id: `audit-sign-forbidden-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'environment',
          message: `Scene ${sc.sceneNumber}: Forbidden survival graffiti "${env.uniqueSignage}".`,
        });
      }
      const prevSignScene = seenSigns.get(env.uniqueSignage);
      if (prevSignScene !== undefined) {
        issues.push({
          id: `audit-sign-dup-${sc.id}`,
          severity: 'warning',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'repetition',
          message: `Scene ${sc.sceneNumber}: Signage "${env.uniqueSignage}" repeated from Scene ${prevSignScene}.`,
        });
      } else {
        seenSigns.set(env.uniqueSignage, sc.sceneNumber);
      }
    }

    const sceneVehicles = ws.objects.filter((o) => env.objectIds.includes(o.id) && o.category === 'vehicle');
    for (const v of sceneVehicles) {
      const sig = `${v.variant}|${v.primaryColor}|${v.damageCondition}`;
      const prevScene = seenVehicleCombo.get(sig);
      if (prevScene !== undefined && Math.abs(sc.sceneNumber - prevScene) <= 3) {
        issues.push({
          id: `audit-veh-near-${sc.id}-${v.id}`,
          severity: 'info',
          sceneId: sc.id,
          sceneNumber: sc.sceneNumber,
          category: 'repetition',
          message: `Scene ${sc.sceneNumber}: Similar ${v.variant} palette appeared recently in Scene ${prevScene}.`,
        });
      }
      seenVehicleCombo.set(sig, sc.sceneNumber);
    }
  }

  return issues;
}
