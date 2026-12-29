import type { FretZone, SampleInstrumentFamily, SamplePackManifest, VelocityLayer } from './types';

export const DEFAULT_SAMPLE_MANIFEST: SamplePackManifest = {
  version: 1,
  description:
    'Fretz multi-layer dry string sample pack manifest (lazy-loaded with deterministic physical synthesis fallback).',
  sampleRate: 48000,
  maxMemoryMbDesktop: 8,
  maxMemoryMbMobile: 4,
  fretZones: {
    'open-low': { minFret: 0, maxFret: 4, anchorFret: 2 },
    mid: { minFret: 5, maxFret: 9, anchorFret: 7 },
    high: { minFret: 10, maxFret: 14, anchorFret: 12 },
    upper: { minFret: 15, maxFret: 24, anchorFret: 17 },
  },
  velocityLayers: {
    soft: { minVelocity: 0.0, maxVelocity: 0.42, pickHardness: 0.35 },
    medium: { minVelocity: 0.42, maxVelocity: 0.78, pickHardness: 0.65 },
    hard: { minVelocity: 0.78, maxVelocity: 1.0, pickHardness: 0.95 },
  },
  families: {
    'electric-guitar': {
      baseMidiByZone: {
        'open-low': 45,
        mid: 52,
        high: 59,
        upper: 64,
      },
      durationSec: 0.38,
      brightness: 0.68,
      decay: 0.9965,
      externalLayers: {},
    },
    'acoustic-guitar': {
      baseMidiByZone: {
        'open-low': 45,
        mid: 52,
        high: 59,
        upper: 64,
      },
      durationSec: 0.39,
      brightness: 0.82,
      decay: 0.9972,
      externalLayers: {},
    },
    'electric-bass': {
      baseMidiByZone: {
        'open-low': 31,
        mid: 36,
        high: 43,
        upper: 48,
      },
      durationSec: 0.39,
      brightness: 0.46,
      decay: 0.9978,
      externalLayers: {},
    },
  },
};

export interface DrySampleEntry {
  key: string;
  family: SampleInstrumentFamily;
  fretZone: FretZone;
  velocityLayer: VelocityLayer;
  baseMidi: number;
  sampleRate: number;
  samples: Float32Array;
  byteLength: number;
  lastUsed: number;
  source: 'synthesized' | 'external';
}

export function classifyFretZone(fret: number): FretZone {
  const f = Math.max(0, Math.floor(fret));
  if (f <= 4) return 'open-low';
  if (f <= 9) return 'mid';
  if (f <= 14) return 'high';
  return 'upper';
}

export function classifyVelocityLayer(velocity = 0.75): VelocityLayer {
  const v = Math.max(0, Math.min(1, velocity));
  if (v < 0.42) return 'soft';
  if (v < 0.78) return 'medium';
  return 'hard';
}

export function buildSampleKey(
  family: SampleInstrumentFamily,
  fretZone: FretZone,
  velocityLayer: VelocityLayer,
): string {
  return `${family}:${fretZone}:${velocityLayer}`;
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function deterministicHash(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic Karplus-Strong physical plucked-string dry sample generator.
 * Includes pick-position comb filtering, velocity-dependent pick hardness,
 * string stiffness damping, and fret-zone harmonic warmth so it requires zero external files
 * while supporting lazy-loaded external WAV/OGG packs through the same cache interface.
 */
export function synthesizeDryPluckSample(
  family: SampleInstrumentFamily,
  fretZone: FretZone,
  velocityLayer: VelocityLayer,
  sampleRate: number,
  manifest: SamplePackManifest = DEFAULT_SAMPLE_MANIFEST,
): { samples: Float32Array; baseMidi: number } {
  const familySpec = manifest.families[family];
  const baseMidi = familySpec.baseMidiByZone[fretZone];
  const pickHardness = manifest.velocityLayers[velocityLayer].pickHardness;
  const freq = midiToFrequency(baseMidi);
  const length = Math.max(256, Math.min(19200, Math.floor(familySpec.durationSec * sampleRate)));
  const out = new Float32Array(length);

  const period = Math.max(4, Math.round(sampleRate / freq));
  const ring = new Float32Array(period);
  const rand = makeRng(deterministicHash(`${family}:${fretZone}:${velocityLayer}`));

  // Pick position: slightly closer to bridge on higher frets / harder picks
  const pickPos =
    family === 'electric-bass'
      ? 0.28
      : fretZone === 'upper'
        ? 0.14
        : fretZone === 'high'
          ? 0.18
          : 0.22;
  const pickOffset = Math.max(1, Math.min(period - 1, Math.round(period * pickPos)));

  // Fill excitation burst with velocity-shaped noise + subtle pick transient
  const excite = new Float32Array(period);
  let lp = 0;
  const exciteAlpha = 0.18 + familySpec.brightness * pickHardness * 0.72;
  for (let i = 0; i < period; i++) {
    const raw = rand() * 2 - 1;
    lp += exciteAlpha * (raw - lp);
    // Warm fundamental reinforcement for bass & low frets
    const fundamentalBoost = family === 'electric-bass' ? 0.55 : 0.28;
    const harmonic = Math.sin((2 * Math.PI * i) / period) * fundamentalBoost;
    excite[i] = lp * (0.75 + 0.35 * pickHardness) + harmonic;
  }

  // Comb filter simulating exact pick-position notch
  for (let i = 0; i < period; i++) {
    const delayed = excite[(i + pickOffset) % period]!;
    ring[i] = excite[i]! - delayed * (0.45 + 0.2 * pickHardness);
  }

  // Extended Karplus-Strong loop with damping & string brightness control
  const damping = 0.32 + (1 - familySpec.brightness) * 0.32 + (1 - pickHardness) * 0.16;
  const decay = familySpec.decay;
  let readIdx = 0;
  let prev = 0;

  for (let i = 0; i < length; i++) {
    const cur = ring[readIdx]!;
    const nextIdx = (readIdx + 1) % period;
    const next = ring[nextIdx]!;

    // Weighted averaging low-pass feedback filter
    const filtered = (cur * (1 - damping * 0.5) + next * (damping * 0.5) + prev * 0.06) / 1.06;
    ring[readIdx] = filtered * decay;
    prev = cur;

    // Subtle 2-sample fade-in + natural 12 ms tail fade-out so buffers never click
    const envIn = i < 4 ? i / 4 : 1;
    const tailLen = Math.min(512, Math.floor(length * 0.15));
    const envOut = i > length - tailLen ? (length - i) / tailLen : 1;
    out[i] = cur * envIn * envOut;

    readIdx = nextIdx;
  }

  // Peak normalize dry sample to 0.85 for consistent headroom entering WASM DSP chain
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const a = Math.abs(out[i]!);
    if (a > peak) peak = a;
  }
  const scale = peak > 1e-6 ? 0.85 / peak : 1;
  for (let i = 0; i < length; i++) {
    out[i] = out[i]! * scale;
  }

  return { samples: out, baseMidi };
}

export interface MultiLayerSampleBankOptions {
  sampleRate?: number;
  maxMemoryBytes?: number;
  manifest?: SamplePackManifest;
  /** Optional external sample decoder hook (injected by browser engine; absent in Node tests). */
  loadExternalSample?: (url: string) => Promise<Float32Array | null>;
}

/**
 * Bounded-memory LRU multi-layer dry string sample bank.
 * Maps `(instrumentFamily, fret, velocity)` -> `(fretZone, velocityLayer)` dry sample
 * with strict RAM cap and lazy-loading support for external sample packs.
 */
export class MultiLayerSampleBank {
  private readonly sampleRate: number;
  private readonly maxMemoryBytes: number;
  private readonly manifest: SamplePackManifest;
  private readonly loadExternalSample?: (url: string) => Promise<Float32Array | null>;

  private readonly cache = new Map<string, DrySampleEntry>();
  private readonly pendingExternal = new Set<string>();
  private memoryBytes = 0;
  private clock = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options: MultiLayerSampleBankOptions = {}) {
    this.sampleRate = options.sampleRate ?? 48000;
    this.maxMemoryBytes = options.maxMemoryBytes ?? 8 * 1024 * 1024;
    this.manifest = options.manifest ?? DEFAULT_SAMPLE_MANIFEST;
    this.loadExternalSample = options.loadExternalSample;
  }

  public getOrCreateSample(
    family: SampleInstrumentFamily,
    fret: number,
    velocity = 0.75,
  ): DrySampleEntry {
    const fretZone = classifyFretZone(fret);
    const velocityLayer = classifyVelocityLayer(velocity);
    const key = buildSampleKey(family, fretZone, velocityLayer);

    this.clock += 1;
    const cached = this.cache.get(key);
    if (cached) {
      cached.lastUsed = this.clock;
      this.hits += 1;
      return cached;
    }

    this.misses += 1;
    const { samples, baseMidi } = synthesizeDryPluckSample(
      family,
      fretZone,
      velocityLayer,
      this.sampleRate,
      this.manifest,
    );

    const entry: DrySampleEntry = {
      key,
      family,
      fretZone,
      velocityLayer,
      baseMidi,
      sampleRate: this.sampleRate,
      samples,
      byteLength: samples.byteLength,
      lastUsed: this.clock,
      source: 'synthesized',
    };

    this.insertEntry(entry);

    // Opportunistically lazy-load external recorded sample if manifest declares one
    const externalUrl = this.manifest.families[family].externalLayers?.[key];
    if (externalUrl && this.loadExternalSample && !this.pendingExternal.has(key)) {
      this.pendingExternal.add(key);
      void this.loadExternalSample(externalUrl)
        .then((decoded) => {
          if (decoded && decoded.length >= 2) {
            this.insertEntry({
              ...entry,
              samples: decoded,
              byteLength: decoded.byteLength,
              lastUsed: ++this.clock,
              source: 'external',
            });
          }
        })
        .catch(() => {
          // Keep synthesized fallback silently
        })
        .finally(() => {
          this.pendingExternal.delete(key);
        });
    }

    return entry;
  }

  private insertEntry(entry: DrySampleEntry): void {
    const existing = this.cache.get(entry.key);
    if (existing) {
      this.memoryBytes -= existing.byteLength;
      this.cache.delete(entry.key);
    }

    // Evict least-recently-used entries until new sample fits within RAM budget
    while (this.memoryBytes + entry.byteLength > this.maxMemoryBytes && this.cache.size > 0) {
      let oldestKey: string | null = null;
      let oldestTick = Infinity;
      for (const [k, v] of this.cache.entries()) {
        if (v.lastUsed < oldestTick) {
          oldestTick = v.lastUsed;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const victim = this.cache.get(oldestKey)!;
      this.cache.delete(oldestKey);
      this.memoryBytes -= victim.byteLength;
      this.evictions += 1;
    }

    this.cache.set(entry.key, entry);
    this.memoryBytes += entry.byteLength;
  }

  public getMemoryUsageBytes(): number {
    return this.memoryBytes;
  }

  public getStats(): {
    entries: number;
    memoryBytes: number;
    maxMemoryBytes: number;
    hits: number;
    misses: number;
    evictions: number;
  } {
    return {
      entries: this.cache.size,
      memoryBytes: this.memoryBytes,
      maxMemoryBytes: this.maxMemoryBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }

  public clear(): void {
    this.cache.clear();
    this.pendingExternal.clear();
    this.memoryBytes = 0;
  }
}
