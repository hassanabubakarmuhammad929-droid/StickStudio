import { RefreshCw, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SCALE_REFERENCE, resolveScaleReference } from '../engine/scaleSystem';
import { ensureWorldStateForProject } from '../engine/worldStateEngine';
import type {
  CharacterAccessory,
  CharacterBible,
  CharacterCondition,
  ClothingStyle,
  DistrictNode,
  StoryProject,
  WorldScaleReference,
} from '../types/studio';

interface WorldEditorViewProps {
  project: StoryProject;
  onRegenerateWorld: () => void;
  onRegenerateDistrict: (districtId: string) => void;
  onUpdateCharacterBible: (bible: CharacterBible) => void;
  onUpdateScaleReference: (scaleReference: WorldScaleReference) => void;
}

const ACCESSORIES_LIST: Array<{ id: CharacterAccessory; label: string }> = [
  { id: 'backpack', label: 'Backpack' },
  { id: 'flashlight', label: 'Flashlight' },
  { id: 'scarf', label: 'Scarf' },
  { id: 'hood', label: 'Hood' },
  { id: 'gas-mask', label: 'Respirator' },
  { id: 'satchel', label: 'Satchel' },
];

export function WorldEditorView({
  project,
  onRegenerateWorld,
  onRegenerateDistrict,
  onUpdateCharacterBible,
  onUpdateScaleReference,
}: WorldEditorViewProps) {
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const { worldBlueprint, characterBible, scenes } = project;
  const [selectedDistrictId, setSelectedDistrictId] = useState<string>(
    worldBlueprint.districts[0]?.id || ''
  );

  const scaleRef = resolveScaleReference(worldBlueprint.scaleReference);
  const worldState = useMemo(() => ensureWorldStateForProject(project), [project]);

  const selectedDistrict: DistrictNode | null =
    worldBlueprint.districts.find((d) => d.id === selectedDistrictId) ||
    worldBlueprint.districts[0] ||
    null;

  // Draw Procedural City Blueprint Map
  useEffect(() => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const atm = worldBlueprint.atmosphere;

    ctx.clearRect(0, 0, w, h);

    // Blueprint base matching world geography
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, '#0D1016');
    bgGrad.addColorStop(1, atm.ambientColor);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Blueprint coordinate grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Geography Feature (Coastal Harbor water vs Blast Crater vs River Delta)
    if (worldBlueprint.geography === 'coastal-harbor') {
      ctx.fillStyle = 'rgba(27, 73, 84, 0.48)';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.65);
      ctx.bezierCurveTo(w * 0.3, h * 0.55, w * 0.65, h * 0.78, w, h * 0.52);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
    } else if (worldBlueprint.archetype === 'inland-nuclear-wasteland') {
      const cx = w * 0.28;
      const cy = h * 0.45;
      for (const r of [140, 95, 52]) {
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.25)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (worldBlueprint.geography === 'river-delta') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
      ctx.lineWidth = 24;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.72);
      ctx.bezierCurveTo(w * 0.35, h * 0.4, w * 0.65, h * 0.8, w, h * 0.35);
      ctx.stroke();
    }

    // District Road / Subway Connections
    for (const d of worldBlueprint.districts) {
      for (const targetId of d.connectedTo) {
        const t = worldBlueprint.districts.find((x) => x.id === targetId);
        if (!t) continue;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(d.mapX * w, d.mapY * h);
        ctx.lineTo(t.mapX * w, t.mapY * h);
        ctx.stroke();
      }
    }

    // Character Story Route (Amber Dashed Path)
    if (worldBlueprint.routeOrder.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      worldBlueprint.routeOrder.forEach((id, idx) => {
        const node = worldBlueprint.districts.find((d) => d.id === id);
        if (!node) return;
        if (idx === 0) ctx.moveTo(node.mapX * w, node.mapY * h);
        else ctx.lineTo(node.mapX * w, node.mapY * h);
      });
      ctx.stroke();
      ctx.restore();
    }

    // District Nodes & Labels
    worldBlueprint.districts.forEach((d, idx) => {
      const dx = d.mapX * w;
      const dy = d.mapY * h;
      const isSelected = selectedDistrict?.id === d.id;

      ctx.fillStyle = isSelected ? '#F59E0B' : d.isInterior ? '#38BDF8' : '#E2E8F0';
      ctx.beginPath();
      ctx.arc(dx, dy, isSelected ? 9 : 6.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#0D0F12';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = isSelected ? '#FDE68A' : '#CBD5E1';
      ctx.textAlign = 'center';
      ctx.fillText(`${idx + 1}. ${d.name}`, dx, dy - 14);
    });
  }, [worldBlueprint, selectedDistrict]);

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    let closest: DistrictNode | null = null;
    let bestDist = Infinity;
    for (const d of worldBlueprint.districts) {
      const dist = Math.hypot(d.mapX - nx, d.mapY - ny);
      if (dist < bestDist) {
        bestDist = dist;
        closest = d;
      }
    }
    if (closest && bestDist < 0.12) {
      setSelectedDistrictId(closest.id);
    }
  };

  const toggleAccessory = (acc: CharacterAccessory) => {
    const has = characterBible.accessories.includes(acc);
    const next = has
      ? characterBible.accessories.filter((a) => a !== acc)
      : [...characterBible.accessories, acc];
    onUpdateCharacterBible({ ...characterBible, accessories: next });
  };

  const updateScaleField = (key: keyof WorldScaleReference, raw: number) => {
    if (!Number.isFinite(raw)) return;
    onUpdateScaleReference(
      resolveScaleReference({
        ...scaleRef,
        [key]: raw,
      })
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0D0F12]">
      <div className="max-w-[1360px] mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 8 Cols: City Blueprint Map & Districts */}
        <div className="lg:col-span-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
            <div>
              <h2 className="font-display text-xl font-bold text-[#F1F3F5]">
                {worldBlueprint.worldName}
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {worldBlueprint.archetype.replace(/-/g, ' ')} ·{' '}
                {worldBlueprint.geography.replace(/-/g, ' ')} ·{' '}
                {worldBlueprint.architecturalMotif.replace(/-/g, ' ')} · Seed #{worldBlueprint.seed}
              </p>
            </div>

            <button
              type="button"
              onClick={onRegenerateWorld}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-[#1C212A] hover:bg-[#252B36] text-amber-400 border border-amber-500/30 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Generate Unique World Seed</span>
            </button>
          </div>

          <div className="rounded-lg bg-[#13161B] border border-white/[0.08] overflow-hidden">
            <canvas
              ref={mapCanvasRef}
              width={860}
              height={420}
              onClick={handleMapClick}
              className="w-full h-auto block cursor-pointer"
            />
            <div className="px-4 py-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
              <span>Click any district node on the map to inspect or regenerate that location.</span>
              <span className="font-mono">Amber dashed line = Protagonist route</span>
            </div>
          </div>

          {/* District List */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {worldBlueprint.districts.map((dist, idx) => {
              const active = selectedDistrict?.id === dist.id;
              const sceneCount = scenes.filter((s) => s.districtId === dist.id).length;
              return (
                <button
                  key={dist.id}
                  type="button"
                  onClick={() => setSelectedDistrictId(dist.id)}
                  className={`p-3.5 text-left rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1C212A] border-amber-500 text-[#F1F3F5]'
                      : 'bg-[#13161B] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">
                      {idx + 1}. {dist.name}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-[#94A3B8] shrink-0">
                      {sceneCount} scenes
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#94A3B8] truncate">
                    {dist.isInterior ? 'Interior' : 'Exterior'} · Landmark:{' '}
                    {dist.landmarks[0]?.name || 'None'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Persistent Object & Location Memory */}
          <div className="p-4 rounded-lg bg-[#13161B] border border-white/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F1F3F5]">
                  Persistent Object & Location Memory
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  Unique vehicle, signage, and structural instances tracked per district with zero cross-zone duplication.
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-amber-300">
                {worldState.objects.length} unique objects ·{' '}
                {worldState.usedDistinctObjectSignatures.length}/{scenes.length} distinct scenes
              </span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.06] border border-white/[0.06] rounded-md bg-[#0D0F12]">
              {worldState.objects.slice(0, 32).map((obj) => (
                <div
                  key={obj.id}
                  className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/20"
                        style={{ backgroundColor: obj.primaryColor }}
                      />
                      <span className="font-medium text-[#E2E8F0] truncate">
                        {obj.label}
                      </span>
                      <span className="text-[11px] text-[#94A3B8] shrink-0">
                        ({obj.damageCondition})
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                      Scene {obj.sceneNumber} · {obj.damageNotes}
                    </p>
                  </div>
                  <div className="text-[11px] font-mono shrink-0 text-right">
                    <span
                      className={
                        obj.interacted
                          ? 'text-emerald-400'
                          : obj.movedOrChanged
                          ? 'text-amber-300'
                          : 'text-[#94A3B8]'
                      }
                    >
                      {obj.interacted ? 'interacted' : obj.movedOrChanged ? 'moved' : 'placed'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right 4 Cols: Selected District Inspector, Character Bible & Real-World Scale */}
        <div className="lg:col-span-4 space-y-5">
          {selectedDistrict && (
            <div className="p-5 rounded-lg bg-[#13161B] border border-white/[0.08] space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#F1F3F5]">{selectedDistrict.name}</h3>
                  <p className="text-xs text-[#94A3B8]">
                    {selectedDistrict.isInterior ? 'Interior Location' : 'Exterior District'} ·{' '}
                    {selectedDistrict.zoneType.replace(/-/g, ' ')}
                  </p>
                </div>
              </div>

              <p className="text-xs text-[#CBD5E1] leading-relaxed">{selectedDistrict.description}</p>

              <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-white/[0.06]">
                <div>
                  <span className="block text-[11px] text-[#64748B]">Destruction</span>
                  <span className="font-mono tabular-nums text-[#F1F3F5]">
                    {Math.round(selectedDistrict.destructionLevel * 100)}%
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#64748B]">Flooding</span>
                  <span className="font-mono tabular-nums text-[#F1F3F5]">
                    {Math.round(selectedDistrict.waterLevel * 100)}%
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#64748B]">Overgrowth</span>
                  <span className="font-mono tabular-nums text-[#F1F3F5]">
                    {Math.round(selectedDistrict.overgrowth * 100)}%
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onRegenerateDistrict(selectedDistrict.id)}
                className="w-full py-2 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[#1C212A] hover:bg-[#252B36] text-[#F1F3F5] border border-white/[0.1] rounded-md transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Regenerate Location Architecture</span>
              </button>
            </div>
          )}

          {/* Real-World Metric Scale Reference */}
          <div className="p-5 rounded-lg bg-[#13161B] border border-white/[0.08] space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F1F3F5]">
                  Real-World Scale Reference
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  Metric ratios enforced mathematically across characters, vehicles, doors, and architecture.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onUpdateScaleReference({ ...DEFAULT_SCALE_REFERENCE })}
                title="Reset to standard metric proportions"
                className="p-1.5 rounded bg-[#1C212A] hover:bg-[#252B36] text-[#94A3B8] hover:text-[#F1F3F5] border border-white/[0.08] shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Human Height (m)</span>
                <input
                  type="number"
                  min={1.6}
                  max={1.9}
                  step={0.05}
                  value={scaleRef.humanHeightMeters}
                  onChange={(e) => updateScaleField('humanHeightMeters', Number(e.target.value))}
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Doorway Height (m)</span>
                <input
                  type="number"
                  min={2.0}
                  max={2.15}
                  step={0.02}
                  value={scaleRef.doorwayHeightMeters}
                  onChange={(e) => updateScaleField('doorwayHeightMeters', Number(e.target.value))}
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Sedan Length (m)</span>
                <input
                  type="number"
                  min={4.0}
                  max={5.0}
                  step={0.1}
                  value={scaleRef.passengerCarLengthMeters}
                  onChange={(e) =>
                    updateScaleField('passengerCarLengthMeters', Number(e.target.value))
                  }
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Sedan Height (m)</span>
                <input
                  type="number"
                  min={1.4}
                  max={1.6}
                  step={0.05}
                  value={scaleRef.passengerCarHeightMeters}
                  onChange={(e) =>
                    updateScaleField('passengerCarHeightMeters', Number(e.target.value))
                  }
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Bus Height (m)</span>
                <input
                  type="number"
                  min={3.0}
                  max={3.5}
                  step={0.05}
                  value={scaleRef.busHeightMeters}
                  onChange={(e) => updateScaleField('busHeightMeters', Number(e.target.value))}
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Building Floor (m)</span>
                <input
                  type="number"
                  min={2.7}
                  max={3.4}
                  step={0.1}
                  value={scaleRef.floorHeightMeters}
                  onChange={(e) => updateScaleField('floorHeightMeters', Number(e.target.value))}
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Streetlight (m)</span>
                <input
                  type="number"
                  min={6.0}
                  max={12.0}
                  step={0.2}
                  value={scaleRef.streetlightHeightMeters}
                  onChange={(e) =>
                    updateScaleField('streetlightHeightMeters', Number(e.target.value))
                  }
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-[#94A3B8]">Large Tree (m)</span>
                <input
                  type="number"
                  min={5.0}
                  max={20.0}
                  step={0.5}
                  value={scaleRef.largeTreeHeightMeters}
                  onChange={(e) =>
                    updateScaleField('largeTreeHeightMeters', Number(e.target.value))
                  }
                  className="w-full h-8 px-2.5 font-mono tabular-nums bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>
            </div>
          </div>

          {/* Character Bible */}
          <div className="p-5 rounded-lg bg-[#13161B] border border-white/[0.08] space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F3F5]">Character Bible</h3>
              <p className="text-xs text-[#94A3B8]">
                Persistent appearance, accessories, and physical condition across all scenes.
              </p>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="text-[#94A3B8]">Protagonist Name</span>
                <input
                  type="text"
                  value={characterBible.name}
                  onChange={(e) =>
                    onUpdateCharacterBible({ ...characterBible, name: e.target.value })
                  }
                  className="w-full h-9 px-3 bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[#94A3B8]">Clothing Silhouette</span>
                <select
                  value={characterBible.clothingStyle}
                  onChange={(e) =>
                    onUpdateCharacterBible({
                      ...characterBible,
                      clothingStyle: e.target.value as ClothingStyle,
                    })
                  }
                  className="w-full h-9 px-3 bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                >
                  <option value="minimalist">Classic Minimalist Stickman</option>
                  <option value="survivor-jacket">Survivor Jacket</option>
                  <option value="tattered-coat">Tattered Trench Coat</option>
                  <option value="hazmat-hood">Hazmat Hood</option>
                  <option value="arctic-parka">Arctic Parka</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-[#94A3B8]">Initial Physical Condition</span>
                <select
                  value={characterBible.condition}
                  onChange={(e) =>
                    onUpdateCharacterBible({
                      ...characterBible,
                      condition: e.target.value as CharacterCondition,
                    })
                  }
                  className="w-full h-9 px-3 bg-[#0D0F12] text-[#F1F3F5] border border-white/[0.1] rounded-md"
                >
                  <option value="healthy">Healthy</option>
                  <option value="fatigued">Fatigued</option>
                  <option value="injured">Injured</option>
                  <option value="limping">Limping</option>
                </select>
              </label>

              <div className="space-y-1.5">
                <span className="block text-xs text-[#94A3B8]">Starting Accessories</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {ACCESSORIES_LIST.map((acc) => {
                    const active = characterBible.accessories.includes(acc.id);
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => toggleAccessory(acc.id)}
                        className={`py-1.5 px-2.5 text-xs text-left rounded border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#232832] border-amber-500/60 text-[#F1F3F5]'
                            : 'bg-[#0D0F12] border-white/[0.08] text-[#94A3B8]'
                        }`}
                      >
                        {acc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

