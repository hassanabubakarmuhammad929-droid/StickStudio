import 'dotenv/config';
import { GoogleGenAI, Type } from '@google/genai';
import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 400, message: raw };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API authentication failed. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota exceeded. Please wait a moment and try again.',
    };
  }
  return { status: 500, message: raw || 'Upstream AI service error.' };
}

interface ExportJob {
  id: string;
  dir: string;
  videoPath: string;
  audioPath: string;
  ambiencePath: string;
  sfxPath: string;
  hasAudio: boolean;
  hasAmbience: boolean;
  hasSfx: boolean;
  createdAt: number;
}

const exportJobs = new Map<string, ExportJob>();

setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, job] of exportJobs.entries()) {
    if (job.createdAt < cutoff) {
      exportJobs.delete(id);
      fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}, 10 * 60 * 1000).unref();

function parseTimestampToSeconds(ts: string): number {
  const parts = ts.trim().split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function parseTranscriptTextToSegments(
  rawText: string,
  offsetSec: number,
  chunkDurSec: number
): Array<{ startTime: number; endTime: number; text: string }> {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const segments: Array<{ startTime: number; endTime: number; text: string }> = [];
  const lineRegex = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–:]?\s*(.+)$/;

  for (const line of lines) {
    const m = line.match(lineRegex);
    if (m) {
      const localStart = parseTimestampToSeconds(m[1]);
      segments.push({
        startTime: Number((offsetSec + Math.min(chunkDurSec - 1, localStart)).toFixed(2)),
        endTime: 0,
        text: m[2].trim(),
      });
    } else if (segments.length > 0) {
      segments[segments.length - 1].text += ` ${line}`;
    } else {
      segments.push({
        startTime: Number(offsetSec.toFixed(2)),
        endTime: 0,
        text: line,
      });
    }
  }

  if (segments.length === 0 && rawText.trim()) {
    segments.push({
      startTime: Number(offsetSec.toFixed(2)),
      endTime: Number((offsetSec + chunkDurSec).toFixed(2)),
      text: rawText.trim(),
    });
  }

  for (let i = 0; i < segments.length; i++) {
    segments[i].endTime =
      i < segments.length - 1
        ? Math.max(segments[i].startTime + 1, segments[i + 1].startTime)
        : Number((offsetSec + chunkDurSec).toFixed(2));
  }

  return segments;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  // 1. Audio Transcription Endpoint (handles up to 25+ min audio via ffmpeg segmentation + gemini-3.5-transcribe)
  app.post(
    '/api/transcribe',
    express.raw({ type: '*/*', limit: '160mb' }),
    async (req: Request, res: Response) => {
      const durationSeconds = Math.max(2, Math.min(3600, Number(req.query.duration) || 60));
      const rawBuf = req.body as Buffer;
      if (!Buffer.isBuffer(rawBuf) || rawBuf.length === 0) {
        res.status(400).json({ error: 'No audio payload received.' });
        return;
      }

      const workDir = path.join(os.tmpdir(), `storymotion-transcribe-${randomUUID()}`);
      await fs.promises.mkdir(workDir, { recursive: true });

      try {
        const ai = getGeminiClient();
        const inputPath = path.join(workDir, 'input-audio.bin');
        await fs.promises.writeFile(inputPath, rawBuf);

        // Downsample and split into <= 420s (7-minute) mono 32kbps MP3 chunks for reliable long-form transcription
        const chunkPattern = path.join(workDir, 'chunk-%03d.mp3');
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-i',
            inputPath,
            '-vn',
            '-ac',
            '1',
            '-ar',
            '16000',
            '-b:a',
            '32k',
            '-f',
            'segment',
            '-segment_time',
            '420',
            chunkPattern,
          ],
          { timeout: 180_000 }
        );

        const files = (await fs.promises.readdir(workDir))
          .filter((f) => f.startsWith('chunk-') && f.endsWith('.mp3'))
          .sort();

        if (files.length === 0) {
          throw new Error('Audio conversion produced no readable audio segments.');
        }

        const allSegments: Array<{ startTime: number; endTime: number; text: string }> = [];
        const fullParts: string[] = [];

        for (let idx = 0; idx < files.length; idx++) {
          const chunkPath = path.join(workDir, files[idx]);
          const chunkBytes = await fs.promises.readFile(chunkPath);
          const base64Audio = chunkBytes.toString('base64');
          const offsetSec = idx * 420;
          const remaining = Math.max(1, durationSeconds - offsetSec);
          const thisChunkDur = Math.min(420, remaining);

          const response = await ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/mp3',
                    data: base64Audio,
                  },
                },
                {
                  text: 'Transcribe this audio narration accurately at sentence/phrase granularity. Start EVERY sentence or phrase on its own line prefixed with exact [MM:SS] timestamps relative to the start of this clip, especially preserving exact timestamps whenever a day, week, month, or year is spoken.',
                },
              ],
            },
          });

          const text = (response.text || '').trim();
          if (text) {
            fullParts.push(text);
            const parsed = parseTranscriptTextToSegments(text, offsetSec, thisChunkDur);
            allSegments.push(...parsed);
          }
        }

        res.json({
          segments: allSegments,
          fullTranscript: fullParts.join('\n'),
        });
      } catch (err) {
        console.error('Transcription error:', err);
        const { status, message } = formatGeminiError(err);
        res.status(status).json({ error: message });
      } finally {
        await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  );

  // 2. Story & Unique Procedural World Generation via gemini-4-hydrogen
  app.post('/api/generate-story-world', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient();
      const title = String(req.body?.title || 'Untitled Survival Story').slice(0, 140);
      const durationSeconds = Math.max(5, Math.min(3600, Number(req.body?.durationSeconds) || 600));
      const fullTranscript = String(req.body?.fullTranscript || '').slice(0, 60000);
      const transcriptSegments = Array.isArray(req.body?.transcriptSegments)
        ? req.body.transcriptSegments.slice(0, 180)
        : [];
      const seed = Math.max(1, Number(req.body?.seed) || Math.floor(Math.random() * 90000) + 1000);

      const targetSceneCount =
        durationSeconds >= 900
          ? Math.min(34, Math.max(15, Math.round(durationSeconds / 50)))
          : durationSeconds >= 300
          ? Math.min(20, Math.max(10, Math.round(durationSeconds / 52)))
          : Math.max(5, Math.min(12, Math.round(durationSeconds / 8)));

      const transcriptSummary =
        transcriptSegments.length > 0
          ? transcriptSegments
              .map(
                (s: { startTime?: number; endTime?: number; text?: string }) =>
                  `[${Math.round(Number(s.startTime || 0))}s-${Math.round(Number(s.endTime || 0))}s] ${String(s.text || '')}`
              )
              .join('\n')
              .slice(0, 42000)
          : fullTranscript;

      const prompt = `You are the StoryMotion AI world designer, storyboard artist, and 2D animation director.
Project Title: "${title}"
Total Narration Duration: ${durationSeconds.toFixed(1)} seconds
Unique World Seed: ${seed}

Narration Transcript:
"""
${transcriptSummary || `A survival story titled "${title}".`}
"""

Create a COMPLETELY UNIQUE procedural world blueprint, a persistent Character Bible, and a chronologically accurate storyboard of ${targetSceneCount} distinct visual chapters covering 0 to ${durationSeconds.toFixed(1)} seconds.

CRITICAL PRODUCTION RULES:
1. NON-REPETITIVE WORLD & ZERO DUPLICATE PROPS: Tailor the world archetype, geography, architecture, landmarks, and 7 to 10 distinct connected districts SPECIFICALLY to "${title}" and the narration. Never reuse the same damaged bus, abandoned car, road sign, rubble pile, or building silhouette across unrelated locations. Maintain coherent geographical order (districtIndex 0..N-1) without teleporting. NEVER place generic survival graffiti like "STAY ALIVE", "RUN", "HELP", "SURVIVORS", or "SAFE ZONE" on walls or signs.
2. ENVIRONMENTAL STORYTELLING PER DISTRICT: Give each zone authentic details—commercial districts with overturned taxis, crashed shopfront cars, and delivery vans; residential streets with missing-door family cars and broken fences; hospitals with damaged ambulances; industrial zones with excavators and blocking trucks; flooded streets with submerged cars.
3. REAL-WORLD SCALE & PROPORTIONS: Every scene obeys real metric proportions (Adult human 1.75m, passenger car 4.5m long x 1.5m tall, bus 3.25m tall, doorway 2.1m tall, building floor 3.0m, streetlight 8m, trees 5-20m). Document active physical scale anchors in "scaleNotes".
4. CHARACTER-FIRST CAMERA FRAMING: Keep the character LARGE, clear, and expressive—the character and story are the primary focus! Default ordinary walking/travel shots to "side-tracking" or "rear-view" (25-35% character frame height), action/running to "side-tracking" (25-40%), interactions/conversations to "medium" (35-50%), and emotional/object inspections to "close-up" (50-70%). Use "wide-establishing" or "high-angle" (10-18%) ONLY occasionally to reveal massive environments, NEVER back-to-back and NEVER during close interactions/conversations, always returning immediately to closer tracking or medium shots afterward. Use zoom/reveal cameras ("zoom-in", "zoom-out", "slow-reveal", "tilt-up-reveal") only occasionally and never in consecutive scenes.
5. NATURAL HUMAN MOVEMENT & EMOTION: Alternate travel ("walking", "running") with grounded stillness and interaction ("looking-around", "collecting-supplies", "opening-doors", "hiding", "sitting") matching the narration. Specify "emotionalState" and "newVisualDevelopment" for every scene.
6. MEANINGFUL SURVIVOR ENCOUNTERS & INTERACTIONS: Include "supportingCharacters" and scene "otherCharacters" ONLY when the narration describes or implies other survivors, people needing help, scouts, strangers, or groups (do NOT invent random people when the narration establishes the protagonist is alone). Give each recurring supporting character a persistent "id", subtle muted "jacketColor" hex, "headwear", "heightScale" (0.93-1.07), "relationship", and "accessories". Specify each survivor's "behavior" ("injured-by-vehicle", "trapped-in-car", "exhausted-wall-sit", "rooftop-waver", "carrying-injured", "child-hiding", "arguing-pair", "limping-road", "fleeing-swarm", "calling-for-help", "shelter-group") and the protagonist's nuanced response in "protagonistInteraction" ("stop-and-look", "approach-cautious", "kneel-examine", "offer-supplies", "help-stand", "support-walking", "free-trapped", "hesitate-zombies", "reluctant-leave", "failed-rescue") plus "interactionOutcome" and "inventoryDelta" (e.g. ["-Spare Bandages"] or ["+Salvaged Water"]) faithful to the narration's emotional direction (do not automatically rescue everyone if danger forces retreat).
7. REALISTIC MASS ZOMBIE PURSUIT (WHEN CHASED): Whenever narration describes zombies chasing or closing in on the protagonist, populate "zombies" with a dense swarm of 8-15 staggered units across "near", "mid", and "far" depthLayers strictly BEHIND him ("distanceMeters" negative from -2.0 to -16.0), mixing "running", "swarming", "reaching", "stumbling", and "limping" with varied clothing tints. Place zombies ahead ("distanceMeters" > 0) ONLY when the narration explicitly calls for a side-street/car ambush, boxed-in alley, interior staircase, or stealth scene. Never spawn random zombies ahead during open pursuit.
8. LIVING ENVIRONMENT & SUBTLE SOUNDSCAPE: Select 1-3 fitting "environmentalActivity" events per scene and use "sfxCue" purposefully ("distant-siren", "warning-alarm", "car-alarm", "distant-thunder", "metal-creak", "birds", "zombie-growl", "footsteps", "door-creak", "wind-gust", "none"). Keep the protagonist a pure minimalist black stick figure ("minimalist") starting with a backpack, tracking acquired gear/injuries in acquiredAccessories / conditionAfter.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          seed,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              worldBlueprint: {
                type: Type.OBJECT,
                properties: {
                  worldName: { type: Type.STRING },
                  archetype: {
                    type: Type.STRING,
                    enum: [
                      'inland-nuclear-wasteland',
                      'coastal-flooded-metropolis',
                      'frozen-arctic-city',
                      'underground-subterranean-city',
                      'prehistoric-jungle-basin',
                      'blackout-megacity',
                      'arid-canyon-ruins',
                      'volcanic-ash-frontier',
                    ],
                  },
                  geography: {
                    type: Type.STRING,
                    enum: [
                      'inland-basin',
                      'coastal-harbor',
                      'mountain-valley',
                      'subterranean-cavern',
                      'river-delta',
                      'desert-canyon',
                    ],
                  },
                  architecturalMotif: {
                    type: Type.STRING,
                    enum: [
                      'brutalist-skyscrapers',
                      'coastal-glass-towers',
                      'industrial-refineries',
                      'subterranean-concrete-vaults',
                      'prehistoric-canopy-cliffs',
                      'suburban-neighborhoods',
                      'transit-megastructures',
                    ],
                  },
                  destructionPattern: {
                    type: Type.STRING,
                    enum: [
                      'blast-cratered',
                      'flooded-submerged',
                      'overgrown-vine',
                      'frozen-encrusted',
                      'collapsed-seismic',
                      'blackout-abandoned',
                    ],
                  },
                  summary: { type: Type.STRING },
                  atmosphere: {
                    type: Type.OBJECT,
                    properties: {
                      skyTop: { type: Type.STRING },
                      skyMid: { type: Type.STRING },
                      skyHorizon: { type: Type.STRING },
                      fogColor: { type: Type.STRING },
                      fogDensity: { type: Type.NUMBER },
                      sunOrMoonColor: { type: Type.STRING },
                      sunElevation: { type: Type.NUMBER },
                      keyLightColor: { type: Type.STRING },
                      rimLightColor: { type: Type.STRING },
                      ambientColor: { type: Type.STRING },
                      groundBaseColor: { type: Type.STRING },
                      buildingSilhouetteNear: { type: Type.STRING },
                      buildingSilhouetteFar: { type: Type.STRING },
                      weather: {
                        type: Type.STRING,
                        enum: ['none', 'ash', 'rain', 'snow', 'dust', 'embers', 'fog', 'spores'],
                      },
                      weatherIntensity: { type: Type.NUMBER },
                    },
                    required: [
                      'skyTop',
                      'skyMid',
                      'skyHorizon',
                      'fogColor',
                      'fogDensity',
                      'sunOrMoonColor',
                      'sunElevation',
                      'keyLightColor',
                      'rimLightColor',
                      'ambientColor',
                      'groundBaseColor',
                      'buildingSilhouetteNear',
                      'buildingSilhouetteFar',
                      'weather',
                      'weatherIntensity',
                    ],
                  },
                  districts: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        zoneType: {
                          type: Type.STRING,
                          enum: [
                            'financial-core',
                            'collapsed-highway',
                            'subway-network',
                            'shopping-mall',
                            'residential-district',
                            'industrial-facility',
                            'abandoned-hospital',
                            'massive-bridge',
                            'underground-shelter',
                            'flooded-port',
                            'international-airport',
                            'coastal-hotel',
                            'dense-forest',
                            'canyon-pass',
                            'frozen-plaza',
                            'petrol-station',
                            'abandoned-school',
                            'railway-station',
                            'military-checkpoint',
                            'remote-settlement',
                            'overgrown-park',
                          ],
                        },
                        isInterior: { type: Type.BOOLEAN },
                        waterLevel: { type: Type.NUMBER },
                        overgrowth: { type: Type.NUMBER },
                        destructionLevel: { type: Type.NUMBER },
                        buildingDensity: { type: Type.NUMBER },
                        roadStyle: {
                          type: Type.STRING,
                          enum: [
                            'asphalt-cracked',
                            'flooded-street',
                            'subway-tracks',
                            'snow-road',
                            'dirt-trail',
                            'concrete-corridor',
                          ],
                        },
                        landmarkName: { type: Type.STRING },
                        landmarkSilhouette: {
                          type: Type.STRING,
                          enum: [
                            'tilted-skyscraper',
                            'broken-bridge',
                            'cooling-towers',
                            'control-tower',
                            'dome-mall',
                            'water-tower',
                            'monument-arch',
                            'crane-harbor',
                            'bunker-blast-door',
                            'ancient-megalith',
                            'ferris-wheel',
                          ],
                        },
                        description: { type: Type.STRING },
                      },
                      required: [
                        'name',
                        'zoneType',
                        'isInterior',
                        'waterLevel',
                        'overgrowth',
                        'destructionLevel',
                        'buildingDensity',
                        'roadStyle',
                        'landmarkName',
                        'landmarkSilhouette',
                        'description',
                      ],
                    },
                  },
                },
                required: [
                  'worldName',
                  'archetype',
                  'geography',
                  'architecturalMotif',
                  'destructionPattern',
                  'summary',
                  'atmosphere',
                  'districts',
                ],
              },
              characterBible: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  role: { type: Type.STRING },
                  clothingStyle: {
                    type: Type.STRING,
                    enum: ['minimalist', 'survivor-jacket', 'tattered-coat', 'hazmat-hood', 'arctic-parka'],
                  },
                  accessories: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.STRING,
                      enum: ['backpack', 'flashlight', 'scarf', 'hood', 'gas-mask', 'satchel'],
                    },
                  },
                  inventory: { type: Type.ARRAY, items: { type: Type.STRING } },
                  condition: {
                    type: Type.STRING,
                    enum: ['healthy', 'fatigued', 'injured', 'limping'],
                  },
                  notes: { type: Type.STRING },
                },
                required: ['name', 'role', 'clothingStyle', 'accessories', 'inventory', 'condition', 'notes'],
              },
              supportingCharacters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    role: { type: Type.STRING },
                    relationship: {
                      type: Type.STRING,
                      enum: [
                        'stranger',
                        'ally',
                        'family',
                        'rescuer',
                        'hostile',
                        'settlement-resident',
                        'injured-survivor',
                      ],
                    },
                    heightScale: { type: Type.NUMBER },
                    strokeWidthScale: { type: Type.NUMBER },
                    jacketColor: { type: Type.STRING },
                    headwear: {
                      type: Type.STRING,
                      enum: ['none', 'hood', 'cap', 'beanie', 'helmet', 'ponytail'],
                    },
                    accessories: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.STRING,
                        enum: ['backpack', 'flashlight', 'scarf', 'hood', 'gas-mask', 'satchel'],
                      },
                    },
                    condition: {
                      type: Type.STRING,
                      enum: ['healthy', 'fatigued', 'injured', 'limping'],
                    },
                    notes: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'name',
                    'role',
                    'relationship',
                    'heightScale',
                    'jacketColor',
                    'headwear',
                    'accessories',
                    'condition',
                  ],
                },
              },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    startTime: { type: Type.NUMBER },
                    endTime: { type: Type.NUMBER },
                    narrationExcerpt: { type: Type.STRING },
                    districtIndex: { type: Type.INTEGER },
                    locationName: { type: Type.STRING },
                    isInterior: { type: Type.BOOLEAN },
                    environmentDescription: { type: Type.STRING },
                    action: {
                      type: Type.STRING,
                      enum: [
                        'walking',
                        'running',
                        'sprinting',
                        'jumping',
                        'climbing',
                        'crawling',
                        'crouching',
                        'falling',
                        'sliding',
                        'swimming',
                        'hiding',
                        'looking-around',
                        'turning',
                        'sitting',
                        'sleeping',
                        'carrying',
                        'opening-doors',
                        'climbing-ladders',
                        'pushing',
                        'pulling',
                        'collecting-supplies',
                        'fighting',
                        'escaping-danger',
                        'injured-walking',
                        'exhausted-walking',
                      ],
                    },
                    camera: {
                      type: Type.STRING,
                      enum: [
                        'wide-establishing',
                        'side-tracking',
                        'rear-view',
                        'medium',
                        'close-up',
                        'high-angle',
                        'low-angle',
                        'slow-reveal',
                        'static-observation',
                        'zoom-in',
                        'zoom-out',
                        'pan-left',
                        'pan-right',
                        'tilt-up-reveal',
                        'tilt-down',
                        'dramatic-shake',
                        'static-tension',
                      ],
                    },
                    emotionalState: {
                      type: Type.STRING,
                      enum: [
                        'shock',
                        'fear',
                        'confusion',
                        'loneliness',
                        'curiosity',
                        'desperation',
                        'exhaustion',
                        'discovery',
                        'hope',
                        'relief',
                        'grief',
                        'determination',
                        'acceptance',
                      ],
                    },
                    environmentalActivity: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.STRING,
                        enum: [
                          'drifting-clouds',
                          'distant-smoke',
                          'flickering-fire',
                          'floating-embers',
                          'dust-gusts',
                          'birds-skyline',
                          'crows-taking-flight',
                          'wildlife-deer',
                          'scurrying-rats',
                          'wind-grass',
                          'swaying-cables',
                          'swaying-signs',
                          'rain-puddles',
                          'storm-lightning',
                          'flowing-water',
                          'falling-debris',
                          'distant-settlement-lights',
                        ],
                      },
                    },
                    newVisualDevelopment: { type: Type.STRING },
                    scaleNotes: { type: Type.STRING },
                    obstacles: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.STRING,
                        enum: [
                          'none',
                          'collapsed-building',
                          'blocked-road',
                          'broken-bridge',
                          'abandoned-vehicle',
                          'fallen-pole',
                          'flooded-tunnel',
                          'fire',
                          'broken-staircase',
                          'rubble',
                          'damaged-elevator',
                          'locked-door',
                          'underground-passage',
                          'river',
                          'cliff',
                          'forest-trees',
                          'snowdrift',
                          'falling-rocks',
                          'supply-crate',
                          'campfire',
                          'sinkhole',
                          'broken-pipeline',
                          'collapsed-railway',
                          'traffic-light-barricade',
                        ],
                      },
                    },
                    props: { type: Type.ARRAY, items: { type: Type.STRING } },
                    carriedProp: {
                      type: Type.STRING,
                      enum: ['none', 'flashlight', 'supply-crate', 'crowbar', 'torch', 'spear', 'medkit', 'radio'],
                    },
                    acquiredAccessories: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.STRING,
                        enum: ['backpack', 'flashlight', 'scarf', 'hood', 'gas-mask', 'satchel'],
                      },
                    },
                    conditionAfter: {
                      type: Type.STRING,
                      enum: ['healthy', 'fatigued', 'injured', 'limping'],
                    },
                    animationInstructions: { type: Type.STRING },
                    sfxCue: {
                      type: Type.STRING,
                      enum: [
                        'none',
                        'footsteps',
                        'roar',
                        'splash',
                        'fire',
                        'whoosh',
                        'rumble',
                        'door-creak',
                        'wind-gust',
                        'distant-siren',
                        'warning-alarm',
                        'car-alarm',
                        'metal-creak',
                        'distant-thunder',
                        'birds',
                      ],
                    },
                    transition: {
                      type: Type.STRING,
                      enum: ['cut', 'crossfade', 'pan-wipe', 'fade-black', 'tunnel-enter'],
                    },
                    lightingMood: {
                      type: Type.STRING,
                      enum: [
                        'ambient-day',
                        'overcast-haze',
                        'golden-ash',
                        'deep-shadow',
                        'emergency-red',
                        'flashlight-dark',
                        'cold-moonlight',
                        'fire-glow',
                      ],
                    },
                    emotionalIntensity: { type: Type.NUMBER },
                    encounterType: {
                      type: Type.STRING,
                      enum: [
                        'none',
                        'distant-watcher',
                        'first-encounter',
                        'conversation',
                        'helping',
                        'dangerous',
                        'group-encounter',
                        'separation',
                      ],
                    },
                    protagonistInteraction: {
                      type: Type.STRING,
                      enum: [
                        'none',
                        'stop-and-look',
                        'approach-cautious',
                        'kneel-examine',
                        'offer-supplies',
                        'help-stand',
                        'support-walking',
                        'free-trapped',
                        'hesitate-zombies',
                        'reluctant-leave',
                        'failed-rescue',
                      ],
                    },
                    interactionOutcome: { type: Type.STRING },
                    inventoryDelta: { type: Type.ARRAY, items: { type: Type.STRING } },
                    otherCharacters: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          characterId: { type: Type.STRING },
                          action: {
                            type: Type.STRING,
                            enum: [
                              'walking',
                              'running',
                              'sprinting',
                              'crouching',
                              'hiding',
                              'looking-around',
                              'turning',
                              'sitting',
                              'carrying',
                              'collecting-supplies',
                              'fighting',
                              'escaping-danger',
                              'injured-walking',
                              'exhausted-walking',
                            ],
                          },
                          emotionalState: {
                            type: Type.STRING,
                            enum: [
                              'shock',
                              'fear',
                              'confusion',
                              'loneliness',
                              'curiosity',
                              'desperation',
                              'exhaustion',
                              'discovery',
                              'hope',
                              'relief',
                              'grief',
                              'determination',
                              'acceptance',
                            ],
                          },
                          positionRole: {
                            type: Type.STRING,
                            enum: [
                              'facing-protagonist',
                              'walking-beside',
                              'approaching',
                              'kneeling-injured',
                              'departing',
                              'around-fire',
                              'distant-rooftop',
                              'confronting',
                            ],
                          },
                          behavior: {
                            type: Type.STRING,
                            enum: [
                              'injured-by-vehicle',
                              'trapped-in-car',
                              'exhausted-wall-sit',
                              'rooftop-waver',
                              'carrying-injured',
                              'child-hiding',
                              'arguing-pair',
                              'limping-road',
                              'fleeing-swarm',
                              'calling-for-help',
                              'shelter-group',
                            ],
                          },
                          carriedProp: {
                            type: Type.STRING,
                            enum: ['none', 'flashlight', 'supply-crate', 'crowbar', 'torch', 'spear', 'medkit', 'radio'],
                          },
                          distanceMeters: { type: Type.NUMBER },
                        },
                        required: ['characterId', 'action', 'positionRole'],
                      },
                    },
                    zombies: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          behavior: {
                            type: Type.STRING,
                            enum: [
                              'motionless',
                              'emerging',
                              'walking',
                              'running',
                              'stumbling',
                              'limping',
                              'reaching',
                              'swarming',
                              'searching',
                            ],
                          },
                          distanceMeters: { type: Type.NUMBER },
                          depthLayer: { type: Type.STRING, enum: ['near', 'mid', 'far'] },
                          jawOpen: { type: Type.BOOLEAN },
                          clothingTint: { type: Type.STRING },
                        },
                        required: ['behavior', 'distanceMeters', 'depthLayer'],
                      },
                    },
                  },
                  required: [
                    'startTime',
                    'endTime',
                    'narrationExcerpt',
                    'districtIndex',
                    'locationName',
                    'isInterior',
                    'environmentDescription',
                    'action',
                    'camera',
                    'obstacles',
                    'props',
                    'carriedProp',
                    'animationInstructions',
                    'sfxCue',
                    'transition',
                    'lightingMood',
                    'emotionalIntensity',
                  ],
                },
              },
            },
            required: ['worldBlueprint', 'characterBible', 'supportingCharacters', 'scenes'],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      const rawWorld = parsed.worldBlueprint;
      const rawDistricts = Array.isArray(rawWorld?.districts) ? rawWorld.districts : [];

      const districts = rawDistricts.map((d: Record<string, unknown>, i: number) => {
        const count = rawDistricts.length;
        const prog = count > 1 ? i / (count - 1) : 0.5;
        const id = `dist-${seed}-${i + 1}`;
        return {
          id,
          name: String(d.name || `District ${i + 1}`),
          zoneType: d.zoneType || 'financial-core',
          mapX: Number((0.1 + prog * 0.8).toFixed(3)),
          mapY: Number((0.28 + Math.sin(prog * Math.PI * 2 + (seed % 7)) * 0.26 + 0.2).toFixed(3)),
          elevation: d.isInterior ? -1 : Number(((i % 3) * 0.5).toFixed(2)),
          isInterior: Boolean(d.isInterior),
          waterLevel: Math.max(0, Math.min(0.65, Number(d.waterLevel) || 0)),
          overgrowth: Math.max(0, Math.min(1, Number(d.overgrowth) || 0)),
          destructionLevel: Math.max(0, Math.min(1, Number(d.destructionLevel) || 0.5)),
          buildingDensity: Math.max(0.2, Math.min(1, Number(d.buildingDensity) || 0.65)),
          roadStyle: d.roadStyle || 'asphalt-cracked',
          connectedTo: [] as string[],
          landmarks: [
            {
              id: `lm-${seed}-${i + 1}`,
              name: String(d.landmarkName || 'Monument Ruin'),
              silhouetteType: d.landmarkSilhouette || 'tilted-skyscraper',
              scale: 1.15,
              damage: Math.max(0.2, Math.min(0.95, Number(d.destructionLevel) || 0.5)),
            },
          ],
          accentTint: String(rawWorld?.atmosphere?.rimLightColor || '#F59E0B'),
          description: String(d.description || ''),
        };
      });

      for (let i = 0; i < districts.length; i++) {
        if (i > 0) districts[i].connectedTo.push(districts[i - 1].id);
        if (i < districts.length - 1) districts[i].connectedTo.push(districts[i + 1].id);
      }

      const worldBlueprint = {
        id: `world-${seed}`,
        seed,
        worldName: String(rawWorld?.worldName || `${title} Sector`),
        archetype: rawWorld?.archetype || 'inland-nuclear-wasteland',
        geography: rawWorld?.geography || 'inland-basin',
        architecturalMotif: rawWorld?.architecturalMotif || 'brutalist-skyscrapers',
        destructionPattern: rawWorld?.destructionPattern || 'blast-cratered',
        summary: String(rawWorld?.summary || ''),
        scaleReference: {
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
          largeTreeHeightMeters: rawWorld?.archetype === 'prehistoric-jungle-basin' ? 16.5 : 12.0,
          roadLaneWidthMeters: 3.4,
        },
        atmosphere: rawWorld?.atmosphere,
        districts,
        routeOrder: districts.map((d: { id: string }) => d.id),
      };

      const rawSupporting = Array.isArray(parsed.supportingCharacters)
        ? parsed.supportingCharacters
        : [];
      const supportingIdMap = new Map<string, string>();
      const supportingCharacters = rawSupporting.map(
        (c: Record<string, unknown>, idx: number) => {
          const rawId = String(c.id || `char-${seed}-${idx + 1}`).trim();
          const normalizedId = rawId.startsWith('char-') ? rawId : `char-${seed}-${rawId}`;
          supportingIdMap.set(rawId, normalizedId);
          supportingIdMap.set(normalizedId, normalizedId);
          return {
            id: normalizedId,
            name: String(c.name || `Survivor ${idx + 1}`),
            role: String(c.role || 'Survivor'),
            relationship: c.relationship || 'stranger',
            heightScale: Math.max(0.9, Math.min(1.1, Number(c.heightScale) || 0.98)),
            strokeWidthScale: Math.max(0.88, Math.min(1.12, Number(c.strokeWidthScale) || 0.98)),
            bodyColor: '#050608',
            jacketColor: typeof c.jacketColor === 'string' && c.jacketColor.startsWith('#') ? c.jacketColor : undefined,
            clothingStyle: 'minimalist',
            headwear: c.headwear || 'none',
            accessories: Array.isArray(c.accessories) ? c.accessories : ['satchel'],
            condition: c.condition || 'healthy',
            notes: String(c.notes || ''),
          };
        }
      );

      const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
      // Normalize timestamps strictly from 0 to durationSeconds without gaps
      const count = Math.max(1, rawScenes.length);
      const normalizedScenes = rawScenes.map((s: Record<string, unknown>, i: number) => {
        const rawStart = Number(s.startTime);
        const rawEnd = Number(s.endTime);
        const fallbackStart = (i / count) * durationSeconds;
        const fallbackEnd = ((i + 1) / count) * durationSeconds;
        const dIdx = Math.max(
          0,
          Math.min(districts.length - 1, Number(s.districtIndex) || Math.floor((i / count) * districts.length))
        );
        const dist = districts[dIdx];

        const rawOthers = Array.isArray(s.otherCharacters) ? s.otherCharacters : [];
        const otherCharacters = rawOthers
          .map((o: Record<string, unknown>) => {
            const rawCid = String(o.characterId || '').trim();
            const mappedId = supportingIdMap.get(rawCid);
            if (!mappedId) return null;
            return {
              characterId: mappedId,
              action: o.action || 'looking-around',
              emotionalState: o.emotionalState || 'curiosity',
              positionRole: o.positionRole || 'facing-protagonist',
              behavior: typeof o.behavior === 'string' ? o.behavior : undefined,
              carriedProp: o.carriedProp || 'none',
              distanceMeters: Math.max(0.9, Math.min(14, Number(o.distanceMeters) || 2.1)),
            };
          })
          .filter(Boolean);

        const rawZombies = Array.isArray(s.zombies) ? s.zombies : [];
        const zombies = rawZombies.map((zItem: Record<string, unknown>, zIdx: number) => ({
          id: String(zItem.id || `z-${seed}-${i + 1}-${zIdx + 1}`),
          behavior: zItem.behavior || 'running',
          distanceMeters: Math.max(-14, Math.min(10, Number(zItem.distanceMeters) || -(2.4 + zIdx * 1.4))),
          depthLayer: zItem.depthLayer || (zIdx === 0 ? 'near' : zIdx === 1 ? 'mid' : 'far'),
          jawOpen: zItem.jawOpen !== undefined ? Boolean(zItem.jawOpen) : zItem.behavior !== 'motionless',
          clothingTint:
            typeof zItem.clothingTint === 'string' && zItem.clothingTint.startsWith('#')
              ? zItem.clothingTint
              : ['#7F1D1D', '#334155', '#3F6212', '#991B1B'][zIdx % 4],
          speedScale: Number((0.92 + (((i + zIdx * 7) % 21) / 100)).toFixed(2)),
          heightScale: Number((0.94 + (((i + zIdx * 3) % 13) / 100)).toFixed(2)),
        }));

        const scrubGraffiti = (txt: unknown): string =>
          String(txt || '')
            .replace(/\b(?:STAY ALIVE|SAFE ZONE)\b/gi, 'district barrier')
            .replace(/\b(?:RUN|HELP|SURVIVORS)\b/g, 'marker');

        return {
          id: `scene-${seed}-${i + 1}`,
          sceneNumber: i + 1,
          startTime: i === 0 ? 0 : Number.isFinite(rawStart) ? Math.max(0, rawStart) : fallbackStart,
          endTime:
            i === count - 1
              ? durationSeconds
              : Number.isFinite(rawEnd) && rawEnd > 0
              ? Math.min(durationSeconds, rawEnd)
              : fallbackEnd,
          narrationExcerpt: String(s.narrationExcerpt || ''),
          districtId: dist?.id || '',
          locationName: String(s.locationName || dist?.name || 'Sector'),
          isInterior: Boolean(s.isInterior),
          environmentDescription: scrubGraffiti(s.environmentDescription),
          action: s.action || 'walking',
          emotionalState: s.emotionalState || 'curiosity',
          environmentalActivity: Array.isArray(s.environmentalActivity) ? s.environmentalActivity : ['drifting-clouds', 'wind-grass'],
          newVisualDevelopment: scrubGraffiti(s.newVisualDevelopment),
          scaleNotes: String(s.scaleNotes || 'Human 1.75m vs Car 1.5m & Floor 3.0m'),
          camera: s.camera || 'side-tracking',
          obstacles: Array.isArray(s.obstacles) && s.obstacles.length > 0 ? s.obstacles : ['none'],
          props: Array.isArray(s.props) ? s.props : [],
          carriedProp: s.carriedProp || 'none',
          acquiredAccessories: Array.isArray(s.acquiredAccessories) ? s.acquiredAccessories : undefined,
          conditionAfter: s.conditionAfter || undefined,
          encounterType: otherCharacters.length > 0 ? s.encounterType || 'first-encounter' : 'none',
          protagonistInteraction: typeof s.protagonistInteraction === 'string' ? s.protagonistInteraction : undefined,
          interactionOutcome: typeof s.interactionOutcome === 'string' ? s.interactionOutcome : undefined,
          inventoryDelta: Array.isArray(s.inventoryDelta) ? s.inventoryDelta.map(String) : undefined,
          otherCharacters: otherCharacters.length > 0 ? otherCharacters : undefined,
          zombies: zombies.length > 0 ? zombies : undefined,
          animationInstructions: String(s.animationInstructions || ''),
          sfxCue: s.sfxCue || 'footsteps',
          transition: s.transition || 'crossfade',
          lightingMood: s.lightingMood || 'overcast-haze',
          emotionalIntensity: Math.max(0.1, Math.min(1, Number(s.emotionalIntensity) || 0.55)),
          approved: true,
        };
      });

      // Enforce strictly monotonic contiguous timestamps
      for (let i = 0; i < normalizedScenes.length; i++) {
        if (i === 0) normalizedScenes[i].startTime = 0;
        else normalizedScenes[i].startTime = normalizedScenes[i - 1].endTime;

        const minDur = Math.max(2, durationSeconds / (normalizedScenes.length * 3));
        if (i === normalizedScenes.length - 1) {
          normalizedScenes[i].endTime = Number(durationSeconds.toFixed(2));
        } else {
          const maxAllowedEnd = durationSeconds - (normalizedScenes.length - 1 - i) * 2;
          normalizedScenes[i].endTime = Number(
            Math.max(
              normalizedScenes[i].startTime + minDur,
              Math.min(maxAllowedEnd, normalizedScenes[i].endTime)
            ).toFixed(2)
          );
        }
      }

      if (normalizedScenes.length > 0 && normalizedScenes[0].transition === 'fade-black') {
        normalizedScenes[0].transition = 'cut';
      }

      const rawBible = parsed.characterBible || {};
      const rawAccessories = Array.isArray(rawBible.accessories) ? rawBible.accessories : [];
      const accessories = rawAccessories.includes('backpack') ? rawAccessories : ['backpack', ...rawAccessories];
      const characterBible = {
        name: String(rawBible.name || 'The Survivor'),
        role: String(rawBible.role || 'Lone Protagonist'),
        strokeWidth: 5.2,
        heightScale: 1.0,
        bodyColor: '#050608',
        outlineRimColor: worldBlueprint.atmosphere?.rimLightColor || '#FBBF24',
        clothingStyle: 'minimalist',
        accessories,
        inventory: Array.isArray(rawBible.inventory) && rawBible.inventory.length > 0 ? rawBible.inventory : ['Backpack'],
        condition: rawBible.condition || 'healthy',
        notes: String(rawBible.notes || ''),
      };

      res.json({ worldBlueprint, characterBible, supportingCharacters, scenes: normalizedScenes });
    } catch (err) {
      console.error('Story & world generation error:', err);
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Individual Scene Regeneration via gemini-4-hydrogen
  app.post('/api/regenerate-scene', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient();
      const title = String(req.body?.title || 'Story');
      const worldName = String(req.body?.worldName || 'World');
      const scene = req.body?.scene;
      if (!scene) {
        res.status(400).json({ error: 'Missing scene data.' });
        return;
      }

      const supportingCharacters = Array.isArray(req.body?.supportingCharacters)
        ? req.body.supportingCharacters
        : [];
      const supportingSummary =
        supportingCharacters.length > 0
          ? `Known supporting characters: ${supportingCharacters.map((c: { id?: string; name?: string; role?: string }) => `${c.id} (${c.name}, ${c.role})`).join(', ')}.`
          : 'No supporting characters unless explicitly in the narration.';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Regenerate fresh visual direction for Scene #${scene.sceneNumber} of "${title}" in "${worldName}".
Location: ${scene.locationName} (${scene.isInterior ? 'Interior' : 'Exterior'})
Narration: "${scene.narrationExcerpt}"
Current action: ${scene.action}, camera: ${scene.camera}, encounterType: ${scene.encounterType || 'none'}.
${supportingSummary}
Provide a new, non-repetitive combination of action, camera composition (prioritize closer character-first shots: side-tracking, medium, close-up, rear-view, low-angle, static-observation; use wide-establishing or high-angle only occasionally), emotionalState, encounterType (none, distant-watcher, first-encounter, conversation, helping, dangerous, group-encounter, separation), environmentalActivity, newVisualDevelopment, scaleNotes, obstacles (including broken-bridge, sinkhole, broken-pipeline, collapsed-railway, traffic-light-barricade, fallen-pole, rubble), sfxCue (including distant-siren, warning-alarm, car-alarm, metal-creak, distant-thunder, birds, footsteps, door-creak, wind-gust, none), lightingMood, and animationInstructions while staying faithful to the narration and real-world proportions (1.75m human, 1.5m car, 3m building floor). Do NOT reuse previous vehicles, signs, or generic graffiti phrases like "STAY ALIVE", "RUN", "HELP", "SURVIVORS", or "SAFE ZONE".`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING },
              camera: { type: Type.STRING },
              emotionalState: { type: Type.STRING },
              encounterType: { type: Type.STRING },
              environmentalActivity: { type: Type.ARRAY, items: { type: Type.STRING } },
              newVisualDevelopment: { type: Type.STRING },
              scaleNotes: { type: Type.STRING },
              obstacles: { type: Type.ARRAY, items: { type: Type.STRING } },
              sfxCue: { type: Type.STRING },
              lightingMood: { type: Type.STRING },
              animationInstructions: { type: Type.STRING },
              environmentDescription: { type: Type.STRING },
            },
            required: [
              'action',
              'camera',
              'emotionalState',
              'encounterType',
              'environmentalActivity',
              'newVisualDevelopment',
              'obstacles',
              'lightingMood',
              'animationInstructions',
              'environmentDescription',
            ],
          },
        },
      });

      const updated = JSON.parse((response.text || '{}').trim());
      res.json(updated);
    } catch (err) {
      console.error('Regenerate scene error:', err);
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Long-Form Segment-Based FFmpeg Export Pipeline
  app.post('/api/export/start', async (_req: Request, res: Response) => {
    try {
      const id = randomUUID();
      const dir = path.join(os.tmpdir(), `storymotion-job-${id}`);
      await fs.promises.mkdir(dir, { recursive: true });
      const job: ExportJob = {
        id,
        dir,
        videoPath: path.join(dir, 'video.bin'),
        audioPath: path.join(dir, 'audio.bin'),
        ambiencePath: path.join(dir, 'ambience.wav'),
        sfxPath: path.join(dir, 'sfx.wav'),
        hasAudio: false,
        hasAmbience: false,
        hasSfx: false,
        createdAt: Date.now(),
      };
      exportJobs.set(id, job);
      res.json({ jobId: id });
    } catch (err) {
      console.error('Export start error:', err);
      res.status(500).json({ error: 'Could not initialize export job.' });
    }
  });

  app.post(
    '/api/export/chunk',
    express.raw({ type: 'application/octet-stream', limit: '40mb' }),
    async (req: Request, res: Response) => {
      const jobId = String(req.query.jobId || '');
      if (!UUID_REGEX.test(jobId)) {
        res.status(400).json({ error: 'Invalid job ID.' });
        return;
      }
      const job = exportJobs.get(jobId);
      if (!job) {
        res.status(404).json({ error: 'Export job not found.' });
        return;
      }
      const chunk = req.body as Buffer;
      if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
        res.status(400).json({ error: 'Empty video chunk.' });
        return;
      }
      try {
        await fs.promises.appendFile(job.videoPath, chunk);
        res.json({ ok: true, bytes: chunk.length });
      } catch (err) {
        console.error('Export chunk error:', err);
        res.status(500).json({ error: 'Failed writing video chunk.' });
      }
    }
  );

  app.post(
    '/api/export/audio',
    express.raw({ type: 'application/octet-stream', limit: '60mb' }),
    async (req: Request, res: Response) => {
      const jobId = String(req.query.jobId || '');
      const kind = String(req.query.kind || 'voice');
      if (!UUID_REGEX.test(jobId)) {
        res.status(400).json({ error: 'Invalid job ID.' });
        return;
      }
      const job = exportJobs.get(jobId);
      if (!job) {
        res.status(404).json({ error: 'Export job not found.' });
        return;
      }
      const buf = req.body as Buffer;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        res.status(400).json({ error: 'Empty audio payload.' });
        return;
      }
      try {
        if (kind === 'ambience') {
          await fs.promises.appendFile(job.ambiencePath, buf);
          job.hasAmbience = true;
        } else if (kind === 'sfx') {
          await fs.promises.appendFile(job.sfxPath, buf);
          job.hasSfx = true;
        } else {
          await fs.promises.appendFile(job.audioPath, buf);
          job.hasAudio = true;
        }
        res.json({ ok: true });
      } catch (err) {
        console.error('Export audio error:', err);
        res.status(500).json({ error: 'Failed writing audio data.' });
      }
    }
  );

  app.post('/api/export/finish', async (req: Request, res: Response) => {
    const jobId = String(req.body?.jobId || '');
    const mode = req.body?.mode === 'mjpeg' ? 'mjpeg' : 'h264';
    const fps = Math.max(5, Math.min(30, Number(req.body?.fps) || 15));
    const duration = Math.max(1, Math.min(3600, Number(req.body?.duration) || 60));
    const voiceVol = Math.max(0, Math.min(2, Number(req.body?.voiceVolume ?? 1)));
    const bgmVol = Math.max(0, Math.min(1.5, Number(req.body?.bgmVolume ?? 0.22)));
    const sfxVol = Math.max(0, Math.min(1.5, Number(req.body?.sfxVolume ?? 0.35)));
    const rawFilename = String(req.body?.filename || 'storymotion-video.mp4').replace(/[^a-zA-Z0-9._-]/g, '');
    const filename = rawFilename.endsWith('.mp4') ? rawFilename : `${rawFilename}.mp4`;

    if (!UUID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = exportJobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Export job not found.' });
      return;
    }

    const outputPath = path.join(job.dir, 'output.mp4');

    const runFfmpegMux = async (copyVideo: boolean) => {
      const args: string[] = ['-y'];

      if (mode === 'h264') {
        args.push('-fflags', '+genpts', '-r', String(fps), '-f', 'h264', '-i', job.videoPath);
      } else {
        args.push('-framerate', String(fps), '-f', 'image2pipe', '-vcodec', 'mjpeg', '-i', job.videoPath);
      }

      const audioTracks: Array<{ inputIndex: number; label: string; vol: number }> = [];
      let nextIdx = 1;

      if (job.hasAudio) {
        args.push('-i', job.audioPath);
        audioTracks.push({ inputIndex: nextIdx++, label: 'va', vol: voiceVol });
      }
      if (job.hasAmbience && bgmVol > 0.01) {
        args.push('-stream_loop', '-1', '-i', job.ambiencePath);
        audioTracks.push({ inputIndex: nextIdx++, label: 'ba', vol: bgmVol });
      }
      if (job.hasSfx && sfxVol > 0.01) {
        args.push('-stream_loop', '-1', '-i', job.sfxPath);
        audioTracks.push({ inputIndex: nextIdx++, label: 'sa', vol: sfxVol });
      }

      if (audioTracks.length === 1) {
        const tr = audioTracks[0];
        args.push('-filter:a', `volume=${tr.vol.toFixed(2)}`);
        args.push('-map', '0:v:0', '-map', `${tr.inputIndex}:a:0`);
      } else if (audioTracks.length > 1) {
        const filters = audioTracks.map(
          (tr) => `[${tr.inputIndex}:a]volume=${tr.vol.toFixed(2)}[${tr.label}]`
        );
        const mixInputs = audioTracks.map((tr) => `[${tr.label}]`).join('');
        filters.push(
          `${mixInputs}amix=inputs=${audioTracks.length}:duration=first:dropout_transition=2:normalize=0[aout]`
        );
        args.push('-filter_complex', filters.join(';'));
        args.push('-map', '0:v:0', '-map', '[aout]');
      } else {
        args.push('-map', '0:v:0');
      }

      if (mode === 'h264' && copyVideo) {
        args.push('-c:v', 'copy');
      } else {
        args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p');
      }

      if (audioTracks.length > 0) {
        args.push('-c:a', 'aac', '-b:a', '160k', '-ac', '2');
      }

      args.push('-t', String(duration), '-movflags', '+faststart', outputPath);

      await execFileAsync('ffmpeg', args, { timeout: 900_000 });
    };

    try {
      try {
        await runFfmpegMux(true);
      } catch (copyErr) {
        if (mode === 'h264') {
          console.warn('Direct H264 copy failed, retrying with libx264 re-encode:', copyErr);
          await runFfmpegMux(false);
        } else {
          throw copyErr;
        }
      }

      const stat = await fs.promises.stat(outputPath);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(stat.size));

      await new Promise<void>((resolve, reject) => {
        const stream = fs.createReadStream(outputPath);
        stream.on('error', reject);
        res.on('finish', resolve);
        res.on('close', resolve);
        stream.pipe(res);
      });
    } catch (err) {
      console.error('Export finish error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to encode long-form MP4 video.' });
      }
    } finally {
      exportJobs.delete(jobId);
      await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StoryMotion AI Studio listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
