import type { ImpulseResponseId } from './types';

export const UPOLS_BLOCK_LEN = 128;
export const UPOLS_FFT_SIZE = 256;
export const UPOLS_NUM_PARTITIONS = 8;
export const UPOLS_IR_LENGTH = UPOLS_BLOCK_LEN * UPOLS_NUM_PARTITIONS; // 1024 samples (~21.3 ms @ 48 kHz)

export interface TwiddleTables {
  cos: Float32Array;
  sin: Float32Array;
}

export interface IrPartitions {
  irId: ImpulseResponseId;
  numPartitions: number;
  fftSize: number;
  real: Float32Array;
  imag: Float32Array;
}

/** Deterministic PRNG (Mulberry32) so IR cabinets sound identical across runs & tests. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates realistic, low-memory synthetic Impulse Responses for amp cabinets,
 * acoustic dreadnought body resonance, and subtle room reflections.
 * Normalized to unit energy (`sum(|h|) <= ~1.6` or RMS normalized) to preserve consistent loudness.
 */
export function generateImpulseResponse(
  irId: ImpulseResponseId,
  sampleRate: number,
  length = UPOLS_IR_LENGTH,
): Float32Array {
  const ir = new Float32Array(length);
  const sr = Math.max(8000, sampleRate);

  const seedMap: Record<ImpulseResponseId, number> = {
    'clean-1x12': 0x112a01,
    'acoustic-dreadnought': 0xac0571,
    'bass-4x10': 0xb45510,
    'highgain-4x12': 0x412999,
    'bass-8x10-drive': 0xb810d5,
  };
  const rand = mulberry32(seedMap[irId]);

  interface Mode {
    freq: number;
    decaySec: number;
    amp: number;
    phase: number;
  }

  let modes: Mode[];
  let earlyReflections: Array<{ delayMs: number; gain: number }>;
  let noiseAmount: number;
  let noiseDecayMs: number;
  let directGain: number;

  switch (irId) {
    case 'acoustic-dreadnought':
      directGain = 0.42;
      noiseAmount = 0.05;
      noiseDecayMs = 6.5;
      modes = [
        { freq: 98, decaySec: 0.018, amp: 0.42, phase: 0.1 }, // Helmholtz air cavity
        { freq: 204, decaySec: 0.016, amp: 0.36, phase: 0.6 }, // Spruce top main dipole
        { freq: 410, decaySec: 0.012, amp: 0.24, phase: 1.2 }, // Cross-bracing mode
        { freq: 680, decaySec: 0.01, amp: 0.18, phase: 0.4 }, // Warm midrange wood body
        { freq: 1180, decaySec: 0.008, amp: 0.13, phase: 2.1 }, // Upper body ring
        { freq: 2450, decaySec: 0.005, amp: 0.08, phase: 0.9 }, // Pick air sparkle
      ];
      earlyReflections = [
        { delayMs: 2.1, gain: 0.18 },
        { delayMs: 4.3, gain: -0.14 },
        { delayMs: 7.4, gain: 0.11 },
        { delayMs: 11.2, gain: -0.07 },
      ];
      break;

    case 'bass-4x10':
      directGain = 0.72;
      noiseAmount = 0.025;
      noiseDecayMs = 2.8;
      modes = [
        { freq: 72, decaySec: 0.016, amp: 0.46, phase: 0.0 },
        { freq: 155, decaySec: 0.011, amp: 0.28, phase: 0.7 },
        { freq: 340, decaySec: 0.007, amp: 0.16, phase: 1.5 },
        { freq: 920, decaySec: 0.004, amp: 0.1, phase: 2.2 },
      ];
      earlyReflections = [
        { delayMs: 1.4, gain: 0.16 },
        { delayMs: 3.1, gain: -0.09 },
        { delayMs: 6.2, gain: 0.06 },
      ];
      break;

    case 'highgain-4x12':
      directGain = 0.52;
      noiseAmount = 0.055;
      noiseDecayMs = 3.2;
      modes = [
        { freq: 118, decaySec: 0.01, amp: 0.34, phase: 0.0 }, // Sealed cab thump
        { freq: 420, decaySec: 0.006, amp: 0.24, phase: 0.9 }, // Low-mid scoop edge
        { freq: 1250, decaySec: 0.004, amp: 0.31, phase: 1.7 }, // V30 speaker bark
        { freq: 2150, decaySec: 0.0032, amp: 0.28, phase: 0.5 }, // Upper presence bite
        { freq: 3100, decaySec: 0.0022, amp: 0.15, phase: 2.3 }, // Smooth fizzy roll-off
      ];
      earlyReflections = [
        { delayMs: 0.85, gain: -0.22 },
        { delayMs: 1.9, gain: 0.16 },
        { delayMs: 3.6, gain: -0.09 },
        { delayMs: 6.0, gain: 0.05 },
      ];
      break;

    case 'bass-8x10-drive':
      directGain = 0.58;
      noiseAmount = 0.04;
      noiseDecayMs = 3.0;
      modes = [
        { freq: 88, decaySec: 0.014, amp: 0.42, phase: 0.0 },
        { freq: 260, decaySec: 0.008, amp: 0.26, phase: 1.1 },
        { freq: 780, decaySec: 0.005, amp: 0.24, phase: 0.4 },
        { freq: 1650, decaySec: 0.0035, amp: 0.16, phase: 2.0 },
      ];
      earlyReflections = [
        { delayMs: 1.1, gain: -0.18 },
        { delayMs: 2.7, gain: 0.13 },
        { delayMs: 5.5, gain: -0.07 },
      ];
      break;

    case 'clean-1x12':
    default:
      directGain = 0.6;
      noiseAmount = 0.035;
      noiseDecayMs = 4.2;
      modes = [
        { freq: 130, decaySec: 0.012, amp: 0.3, phase: 0.2 },
        { freq: 390, decaySec: 0.008, amp: 0.2, phase: 1.0 },
        { freq: 1480, decaySec: 0.005, amp: 0.22, phase: 0.6 },
        { freq: 2700, decaySec: 0.0035, amp: 0.12, phase: 1.8 },
      ];
      earlyReflections = [
        { delayMs: 1.6, gain: 0.15 },
        { delayMs: 3.9, gain: -0.11 },
        { delayMs: 7.8, gain: 0.08 },
        { delayMs: 12.6, gain: -0.05 },
      ];
      break;
  }

  ir[0] = directGain;

  for (let i = 0; i < length; i++) {
    const t = i / sr;
    let sum = 0;
    for (let m = 0; m < modes.length; m++) {
      const mode = modes[m]!;
      sum +=
        mode.amp *
        Math.exp(-t / mode.decaySec) *
        Math.sin(2 * Math.PI * mode.freq * t + mode.phase);
    }
    const noiseEnv = Math.exp(-(t * 1000) / noiseDecayMs);
    sum += (rand() * 2 - 1) * noiseAmount * noiseEnv;
    ir[i] = (ir[i] ?? 0) + sum;
  }

  for (const ref of earlyReflections) {
    const idx = Math.round((ref.delayMs / 1000) * sr);
    if (idx > 0 && idx < length) {
      ir[idx] = (ir[idx] ?? 0) + ref.gain;
    }
  }

  // Smooth fade-out on final 32 samples to prevent truncation clicks
  const fadeSamples = Math.min(32, length);
  for (let i = 0; i < fadeSamples; i++) {
    const idx = length - fadeSamples + i;
    ir[idx] = (ir[idx] ?? 0) * (1 - i / fadeSamples);
  }

  // Normalize energy (L2 norm) so switching IR cabinets keeps output volume balanced
  let energy = 0;
  for (let i = 0; i < length; i++) {
    const v = ir[i] ?? 0;
    energy += v * v;
  }
  const norm = energy > 1e-8 ? 1 / Math.sqrt(energy) : 1;
  for (let i = 0; i < length; i++) {
    ir[i] = (ir[i] ?? 0) * norm;
  }

  return ir;
}

/** Forward DFT twiddle table matching `public/audio/fretz-dsp.wasm` (`e^(-j * 2pi * k / N)`). */
export function buildTwiddleTables(fftSize = UPOLS_FFT_SIZE): TwiddleTables {
  const half = fftSize >> 1;
  const cos = new Float32Array(half);
  const sin = new Float32Array(half);
  for (let k = 0; k < half; k++) {
    const angle = (2 * Math.PI * k) / fftSize;
    cos[k] = Math.cos(angle);
    sin[k] = -Math.sin(angle);
  }
  return { cos, sin };
}

/** Pure TypeScript radix-2 FFT matching the WASM kernel convention (for precomputing IR spectra). */
export function radix2Fft(
  real: Float32Array,
  imag: Float32Array,
  twiddles: TwiddleTables,
  inverse = false,
): void {
  const n = real.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (bit > 0 && j >= bit) {
      j -= bit;
      bit >>= 1;
    }
    j += bit;
    if (i < j) {
      const tr = real[i]!;
      real[i] = real[j]!;
      real[j] = tr;
      const ti = imag[i]!;
      imag[i] = imag[j]!;
      imag[j] = ti;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const twIdx = k * step;
        const c = twiddles.cos[twIdx]!;
        const s = inverse ? -twiddles.sin[twIdx]! : twiddles.sin[twIdx]!;
        const a = i + k;
        const b = a + half;
        const ur = real[a]!;
        const ui = imag[a]!;
        const vr = real[b]!;
        const vi = imag[b]!;
        const tr = vr * c - vi * s;
        const ti = vr * s + vi * c;
        real[a] = ur + tr;
        imag[a] = ui + ti;
        real[b] = ur - tr;
        imag[b] = ui - ti;
      }
    }
  }

  if (inverse) {
    const scale = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] = real[i]! * scale;
      imag[i] = imag[i]! * scale;
    }
  }
}

const partitionCache = new Map<string, IrPartitions>();

/**
 * Generates and caches UPOLS frequency-domain IR partitions for the given cabinet/body ID.
 */
export function getCachedIrPartitions(
  irId: ImpulseResponseId,
  sampleRate: number,
  blockLen = UPOLS_BLOCK_LEN,
  fftSize = UPOLS_FFT_SIZE,
  numPartitions = UPOLS_NUM_PARTITIONS,
): IrPartitions {
  const key = `${irId}:${Math.round(sampleRate)}:${blockLen}:${fftSize}:${numPartitions}`;
  const existing = partitionCache.get(key);
  if (existing) return existing;

  const ir = generateImpulseResponse(irId, sampleRate, blockLen * numPartitions);
  const twiddles = buildTwiddleTables(fftSize);
  const real = new Float32Array(numPartitions * fftSize);
  const imag = new Float32Array(numPartitions * fftSize);
  const workR = new Float32Array(fftSize);
  const workI = new Float32Array(fftSize);

  for (let p = 0; p < numPartitions; p++) {
    workR.fill(0);
    workI.fill(0);
    const start = p * blockLen;
    const end = Math.min(ir.length, start + blockLen);
    for (let i = start; i < end; i++) {
      workR[i - start] = ir[i]!;
    }
    radix2Fft(workR, workI, twiddles, false);
    real.set(workR, p * fftSize);
    imag.set(workI, p * fftSize);
  }

  const partitions: IrPartitions = { irId, numPartitions, fftSize, real, imag };
  partitionCache.set(key, partitions);
  return partitions;
}
