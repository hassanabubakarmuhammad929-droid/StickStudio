import type {
  StoryboardScene,
  TimeMarker,
  TimeMarkerPosition,
  TranscriptSegment,
} from '../types/studio';

const ONES: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const NON_NUMBER_QUANTIFIERS = new Set(['several', 'few', 'couple', 'many']);

function parseSpokenOrNumericValue(raw: string): { value: number | null; textLabel: string } {
  const cleaned = raw.trim().toLowerCase().replace(/[-,]/g, ' ');
  if (/^\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    if (n > 0 && n <= 10000) return { value: n, textLabel: String(n) };
    return { value: null, textLabel: '' };
  }

  if (NON_NUMBER_QUANTIFIERS.has(cleaned)) {
    return { value: null, textLabel: cleaned.toUpperCase() };
  }
  if (cleaned === 'a few') {
    return { value: null, textLabel: 'A FEW' };
  }
  if (cleaned === 'a couple' || cleaned === 'a couple of') {
    return { value: 2, textLabel: '2' };
  }

  const tokens = cleaned.split(/\s+/).filter((t) => t !== 'and');
  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const tok of tokens) {
    if (ONES[tok] !== undefined) {
      current += ONES[tok];
      matchedAny = true;
    } else if (TENS[tok] !== undefined) {
      current += TENS[tok];
      matchedAny = true;
    } else if (tok === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
      matchedAny = true;
    } else if (tok === 'thousand') {
      total += (current === 0 ? 1 : current) * 1000;
      current = 0;
      matchedAny = true;
    }
  }

  const finalVal = total + current;
  if (!matchedAny || finalVal <= 0 || finalVal > 10000) {
    return { value: null, textLabel: '' };
  }
  return { value: finalVal, textLabel: String(finalVal) };
}

const NUMBER_WORD_PATTERN =
  '(?:\\d+|a\\s+few|a\\s+couple(?:\\s+of)?|several|few|many|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|thirty(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|forty(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|fifty(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|sixty(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|seventy(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|eighty(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|ninety(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|(?:a|one|two|three|four|five|six|seven|eight|nine)\\s+hundred(?:\\s+(?:and\\s+)?(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety))?)';

// Match ONLY temporal day/week/month/year phrases; never match meters, kilograms, people, miles, liters, etc.
const DAY_NUMBER_RE = new RegExp(`\\bday\\s+(${NUMBER_WORD_PATTERN})\\b`, 'gi');
const RELATIVE_TIME_RE = new RegExp(
  `\\b(?:(after|by)\\s+)?(${NUMBER_WORD_PATTERN})\\s+(day|days|week|weeks|month|months|year|years)\\s*(later|after|on|into)?\\b`,
  'gi'
);

interface RawCandidate {
  label: string;
  matchedPhrase: string;
  charIndex: number;
}

export function extractTemporalPhrasesFromText(text: string): RawCandidate[] {
  if (!text) return [];
  const results: RawCandidate[] = [];
  const occupiedRanges: Array<[number, number]> = [];

  const overlaps = (start: number, end: number) =>
    occupiedRanges.some(([s, e]) => start < e && end > s);

  // 1. Explicit "Day N" / "Day thirty"
  DAY_NUMBER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DAY_NUMBER_RE.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const parsed = parseSpokenOrNumericValue(m[1]);
    if (parsed.value !== null) {
      occupiedRanges.push([start, end]);
      results.push({
        label: `DAY ${parsed.value}`,
        matchedPhrase: m[0].trim(),
        charIndex: start,
      });
    }
  }

  // 2. Relative "100 days later", "after three weeks", "one month later", "six months after...", "several years later"
  RELATIVE_TIME_RE.lastIndex = 0;
  while ((m = RELATIVE_TIME_RE.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlaps(start, end)) continue;

    const lead = (m[1] || '').toLowerCase();
    const qtyRaw = m[2];
    const unitRaw = m[3].toLowerCase();
    const trail = (m[4] || '').toLowerCase();

    // Require temporal framing (either "after/by <N> <unit>" or "<N> <unit> later/after/into" or weeks/months/years context)
    const hasTemporalCue = Boolean(lead || trail);
    if (!hasTemporalCue && (unitRaw === 'day' || unitRaw === 'days')) {
      // Avoid triggering on "walking for two days" unless framed as "two days later" / "after two days"
      continue;
    }

    // Verify next word isn't a non-temporal measurement word just in case
    const afterSlice = text.slice(end, end + 18).toLowerCase();
    if (/^\s*(?:meters|kilometers|km|miles|kg|kilograms|people|liters)\b/.test(afterSlice)) {
      continue;
    }

    const parsed = parseSpokenOrNumericValue(qtyRaw);
    if (!parsed.textLabel) continue;

    const unitSingular = unitRaw.replace(/s$/, '');
    const isPlural = parsed.value === null || parsed.value !== 1;
    const unitDisplay = (isPlural ? `${unitSingular}s` : unitSingular).toUpperCase();

    occupiedRanges.push([start, end]);
    results.push({
      label: `${parsed.textLabel} ${unitDisplay} LATER`,
      matchedPhrase: m[0].trim(),
      charIndex: start,
    });
  }

  return results.sort((a, b) => a.charIndex - b.charIndex);
}

/**
 * Queues detected temporal phrases in strict narration order so markers NEVER overlap
 * and each stays visible for exactly 4.0 seconds by default.
 */
export function scheduleSequentialTimeMarkers(
  candidates: Array<{
    label: string;
    matchedPhrase: string;
    triggerTime: number;
  }>,
  totalDuration: number,
  defaultPosition: TimeMarkerPosition = 'upper-center'
): TimeMarker[] {
  const sorted = [...candidates].sort((a, b) => a.triggerTime - b.triggerTime);
  const markers: TimeMarker[] = [];
  let minNextStart = 0;

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    // Avoid immediate duplicate identical marker within 3s (e.g. from overlapping transcript & scene summary)
    const prev = markers[markers.length - 1];
    if (prev && prev.label === item.label && Math.abs(item.triggerTime - prev.triggerTime) < 3.5) {
      continue;
    }

    const dur = 4.0;
    const maxStart = Math.max(0, totalDuration - 1.5);
    const queuedStart = Math.min(maxStart, Math.max(0, Math.max(item.triggerTime, minNextStart)));

    markers.push({
      id: `tm-${i + 1}-${Math.round(queuedStart * 100)}`,
      label: item.label,
      matchedPhrase: item.matchedPhrase,
      triggerTime: Number(item.triggerTime.toFixed(2)),
      startTime: Number(queuedStart.toFixed(2)),
      duration: dur,
      position: defaultPosition,
      enabled: true,
      source: 'auto',
    });

    minNextStart = queuedStart + dur + 0.25;
  }

  return markers;
}

export function detectTimeMarkersFromNarration(
  transcriptSegments: TranscriptSegment[],
  scenes: StoryboardScene[],
  totalDuration: number
): TimeMarker[] {
  const candidates: Array<{ label: string; matchedPhrase: string; triggerTime: number }> = [];

  if (transcriptSegments.length > 0) {
    for (const seg of transcriptSegments) {
      const text = seg.text || '';
      const found = extractTemporalPhrasesFromText(text);
      const segDur = Math.max(0.5, seg.endTime - seg.startTime);
      for (const f of found) {
        const ratio = text.length > 0 ? f.charIndex / text.length : 0;
        const triggerTime = seg.startTime + ratio * segDur * 0.85;
        candidates.push({
          label: f.label,
          matchedPhrase: f.matchedPhrase,
          triggerTime,
        });
      }
    }
  } else {
    for (const sc of scenes) {
      const text = sc.narrationExcerpt || '';
      const found = extractTemporalPhrasesFromText(text);
      const segDur = Math.max(0.5, sc.endTime - sc.startTime);
      for (const f of found) {
        const ratio = text.length > 0 ? f.charIndex / text.length : 0;
        candidates.push({
          label: f.label,
          matchedPhrase: f.matchedPhrase,
          triggerTime: sc.startTime + ratio * segDur * 0.85,
        });
      }
    }
  }

  return scheduleSequentialTimeMarkers(candidates, totalDuration);
}

export function normalizeManualAndAutoTimeMarkers(
  markers: TimeMarker[],
  totalDuration: number
): TimeMarker[] {
  const sorted = [...markers].sort((a, b) => a.startTime - b.startTime);
  let minNextStart = 0;
  return sorted.map((m) => {
    const dur = Math.max(1.5, Math.min(10, m.duration || 4.0));
    if (!m.enabled) return { ...m, duration: dur };
    const startTime = Math.min(Math.max(0, totalDuration - 1), Math.max(0, Math.max(m.startTime, minNextStart)));
    minNextStart = startTime + dur + 0.2;
    return {
      ...m,
      startTime: Number(startTime.toFixed(2)),
      duration: Number(dur.toFixed(2)),
    };
  });
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function easeInCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x;
}

/**
 * Renders the synchronized cinematic time-marker overlay as an independent layer.
 * Entrance: 0 -> 0.55s fade + subtle scale-up + gentle vertical settle.
 * Hold: steady, crisp minimalist typography.
 * Exit: last 0.65s smooth fade-out -> completely disappears after `duration` (default 4.0s).
 */
export function drawTimeMarkerOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
  markers: TimeMarker[] | undefined
): void {
  if (!markers || markers.length === 0) return;

  const active = markers.find(
    (m) => m.enabled && time >= m.startTime && time <= m.startTime + m.duration
  );
  if (!active) return;

  const elapsed = time - active.startTime;
  const remaining = active.startTime + active.duration - time;
  const enterDur = Math.min(0.55, active.duration * 0.25);
  const exitDur = Math.min(0.65, active.duration * 0.25);

  let alpha = 1;
  let scale = 1;
  let offsetY = 0;

  if (elapsed < enterDur) {
    const p = easeOutCubic(elapsed / enterDur);
    alpha = p;
    scale = 0.94 + p * 0.06;
    offsetY = (1 - p) * 10;
  } else if (remaining < exitDur) {
    const p = easeInCubic(1 - remaining / exitDur);
    alpha = 1 - p;
    scale = 1 + p * 0.025;
    offsetY = -p * 6;
  }

  if (alpha <= 0.01) return;

  const isVertical = height > width;
  const baseFontSize = Math.round(Math.min(width, height) * (isVertical ? 0.056 : 0.064));

  let anchorX = width * 0.5;
  let anchorY = height * 0.16;
  let align: CanvasTextAlign = 'center';

  if (active.position === 'center') {
    anchorX = width * 0.5;
    anchorY = height * 0.34;
    align = 'center';
  } else if (active.position === 'top-left') {
    anchorX = width * 0.06;
    anchorY = height * 0.14;
    align = 'left';
  } else if (active.position === 'bottom-left') {
    anchorX = width * 0.06;
    anchorY = height * 0.86;
    align = 'left';
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(anchorX, anchorY + offsetY);
  ctx.scale(scale, scale);

  // Subtle dark cinematic backdrop scrim behind text (never a cartoon pill or hard box)
  ctx.font = `700 ${baseFontSize}px "Bricolage Grotesque", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';

  const metrics = ctx.measureText(active.label);
  const scrimW = metrics.width + baseFontSize * 2.4;
  const scrimH = baseFontSize * 2.1;
  const scrimX = align === 'center' ? 0 : metrics.width * 0.5;

  const scrim = ctx.createRadialGradient(scrimX, 0, baseFontSize * 0.3, scrimX, 0, scrimW * 0.6);
  scrim.addColorStop(0, 'rgba(6, 8, 12, 0.52)');
  scrim.addColorStop(1, 'rgba(6, 8, 12, 0)');
  ctx.fillStyle = scrim;
  ctx.fillRect(scrimX - scrimW * 0.6, -scrimH * 0.6, scrimW * 1.2, scrimH * 1.2);

  // Minimalist accent rule above/below
  const ruleW = Math.min(metrics.width * 0.55, 72);
  const ruleX = align === 'center' ? -ruleW * 0.5 : 0;
  ctx.fillStyle = 'rgba(251, 191, 36, 0.72)';
  ctx.fillRect(ruleX, -baseFontSize * 0.78, ruleW, Math.max(1.5, baseFontSize * 0.045));

  // Crisp text shadow + warm off-white title
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(active.label, 0, 0);

  ctx.restore();
}
