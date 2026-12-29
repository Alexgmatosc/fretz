import type { TrackInfo } from '../engine/types';
import type { BiquadCoeffs, DspProfileConfig, DspProfileId } from './types';

export interface DspProfileMeta {
  id: DspProfileId;
  label: string;
  shortLabel: string;
  description: string;
}

export const DSP_PROFILES: ReadonlyArray<DspProfileMeta> = [
  {
    id: 'clean-guitar',
    label: 'Clean Guitar (1x12)',
    shortLabel: 'Clean',
    description: 'Smooth EQ + clean 1x12 amp/cab IR & subtle room air',
  },
  {
    id: 'acoustic-guitar',
    label: 'Acoustic Guitar (Body IR)',
    shortLabel: 'Acoustic',
    description: 'Dreadnought body resonance IR with balanced sparkle',
  },
  {
    id: 'bass',
    label: 'Bass (Multiband 4x10)',
    shortLabel: 'Bass',
    description: '2-band low/high crossover compressor + 4x10 bass cab IR',
  },
  {
    id: 'distorted-guitar',
    label: 'Distorted Guitar (4x12)',
    shortLabel: 'Distorted',
    description: 'Asymmetric tube wave-shaping + tight 4x12 rock/metal cab IR',
  },
  {
    id: 'distorted-bass',
    label: 'Distorted Bass (8x10 Drive)',
    shortLabel: 'Drive Bass',
    description: 'Grit saturation + multiband low-end control + 8x10 cab IR',
  },
];

const EXPLICIT_DISTORTION_RE =
  /\b(dist|distortion|distorted|overdrive|overdriven|od|metal|heavy|fuzz|crunch|gain|high[- ]?gain)\b/i;
const ROLE_LEAD_RE = /\b(lead|solo)\b/i;
const ACOUSTIC_RE = /\b(acoustic|nylon|steel|classical|folk|dreadnought|unplugged|spanish)\b/i;
const CLEAN_RE = /\b(clean|jazz|chorus|funk|twang|muted\s+guitar)\b/i;
const BASS_RE = /\b(bass|slap|pick\s+bass|fretless|sub)\b/i;

/**
 * Classifies a Guitar Pro track into a dynamic DSP profile using track name hints,
 * General MIDI program numbers (0-127), and coarse instrument category.
 */
export function detectDspProfile(track: TrackInfo | null | undefined): DspProfileId {
  if (!track) return 'clean-guitar';

  const name = track.name || '';
  const program = typeof track.midiProgram === 'number' ? track.midiProgram : -1;
  const isBass =
    track.instrument === 'Bass' || (program >= 32 && program <= 39) || BASS_RE.test(name);

  if (isBass) {
    if (EXPLICIT_DISTORTION_RE.test(name)) {
      return 'distorted-bass';
    }
    return 'bass';
  }

  // Explicit tone keywords override GM program (e.g. "Heavy Riff" or "Acoustic Strumming")
  if (ACOUSTIC_RE.test(name)) {
    return 'acoustic-guitar';
  }
  if (EXPLICIT_DISTORTION_RE.test(name)) {
    return 'distorted-guitar';
  }
  if (CLEAN_RE.test(name)) {
    return 'clean-guitar';
  }

  // General MIDI Guitar family (24..31) — authoritative over generic role words like "Lead"
  if (program === 24 || program === 25) return 'acoustic-guitar';
  if (program >= 26 && program <= 28) return 'clean-guitar';
  if (program >= 29 && program <= 31) return 'distorted-guitar';

  // Fallback when GM program is absent/generic
  if (ROLE_LEAD_RE.test(name)) return 'distorted-guitar';
  if (track.instrument === 'Guitar') return 'clean-guitar';
  return 'clean-guitar';
}

export function getDspProfileMeta(profileId: DspProfileId): DspProfileMeta {
  return DSP_PROFILES.find((p) => p.id === profileId) ?? DSP_PROFILES[0]!;
}

/** RBJ Audio EQ Cookbook: peaking EQ biquad coefficients normalized to a0 = 1. */
export function computePeakingEq(
  sampleRate: number,
  freqHz: number,
  gainDb: number,
  q: number,
): BiquadCoeffs {
  const safeSr = Math.max(8000, sampleRate);
  const clampedFreq = Math.max(20, Math.min(safeSr * 0.45, freqHz));
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * clampedFreq) / safeSr;
  const alpha = Math.sin(w0) / (2 * Math.max(0.1, q));
  const cosW0 = Math.cos(w0);

  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosW0) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

/** RBJ Audio EQ Cookbook: 2nd-order low-pass biquad coefficients normalized to a0 = 1. */
export function computeLowPass(sampleRate: number, freqHz: number, q = 0.707): BiquadCoeffs {
  const safeSr = Math.max(8000, sampleRate);
  const clampedFreq = Math.max(40, Math.min(safeSr * 0.45, freqHz));
  const w0 = (2 * Math.PI * clampedFreq) / safeSr;
  const alpha = Math.sin(w0) / (2 * Math.max(0.1, q));
  const cosW0 = Math.cos(w0);

  const a0 = 1 + alpha;
  return {
    b0: (1 - cosW0) / (2 * a0),
    b1: (1 - cosW0) / a0,
    b2: (1 - cosW0) / (2 * a0),
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function crossoverCoeff(sampleRate: number, freqHz: number): number {
  const clamped = Math.max(40, Math.min(sampleRate * 0.3, freqHz));
  return 1 - Math.exp((-2 * Math.PI * clamped) / Math.max(8000, sampleRate));
}

/**
 * Generates sample-rate-accurate DSP parameters for each dynamic instrument profile.
 */
export function getDspProfileConfig(profileId: DspProfileId, sampleRate: number): DspProfileConfig {
  const sr = Math.max(8000, sampleRate);

  switch (profileId) {
    case 'acoustic-guitar':
      return {
        id: 'acoustic-guitar',
        label: 'Acoustic Guitar (Body IR)',
        shortLabel: 'Acoustic',
        description: 'Dreadnought body resonance IR with balanced sparkle',
        sampleFamily: 'acoustic-guitar',
        irId: 'acoustic-dreadnought',
        irWetMix: 0.36,
        outputTrim: 1.0,
        preEq: computePeakingEq(sr, 280, -1.5, 1.0),
        postEq: computePeakingEq(sr, 3800, 1.8, 0.8),
        waveshaper: { enabled: false, drive: 1, asymmetry: 0, mix: 0, outputGain: 1 },
        multiband: {
          enabled: false,
          xoverCoeff: crossoverCoeff(sr, 220),
          lowThresh: 0.35,
          lowRatio: 2.0,
          highThresh: 0.3,
          highRatio: 2.0,
          lowMakeup: 1.0,
          highMakeup: 1.0,
        },
      };

    case 'bass':
      return {
        id: 'bass',
        label: 'Bass (Multiband 4x10)',
        shortLabel: 'Bass',
        description: '2-band low/high crossover compressor + 4x10 bass cab IR',
        sampleFamily: 'electric-bass',
        irId: 'bass-4x10',
        irWetMix: 0.25,
        outputTrim: 1.02,
        preEq: computePeakingEq(sr, 95, 2.4, 0.9),
        postEq: computeLowPass(sr, 3200, 0.72),
        waveshaper: { enabled: false, drive: 1, asymmetry: 0, mix: 0, outputGain: 1 },
        multiband: {
          enabled: true,
          xoverCoeff: crossoverCoeff(sr, 210),
          lowThresh: 0.26,
          lowRatio: 3.2,
          highThresh: 0.24,
          highRatio: 2.2,
          lowMakeup: 1.18,
          highMakeup: 1.04,
        },
      };

    case 'distorted-guitar':
      return {
        id: 'distorted-guitar',
        label: 'Distorted Guitar (4x12)',
        shortLabel: 'Distorted',
        description: 'Warm tube harmonic push + tight 4x12 rock/metal cab IR',
        sampleFamily: 'electric-guitar',
        irId: 'highgain-4x12',
        irWetMix: 0.32,
        outputTrim: 0.96,
        preEq: computePeakingEq(sr, 1100, 2.2, 0.85),
        postEq: computeLowPass(sr, 5200, 0.78),
        waveshaper: {
          enabled: true,
          drive: 2.4,
          asymmetry: 0.08,
          mix: 0.35,
          outputGain: 0.96,
        },
        multiband: {
          enabled: false,
          xoverCoeff: crossoverCoeff(sr, 260),
          lowThresh: 0.3,
          lowRatio: 3.0,
          highThresh: 0.28,
          highRatio: 2.5,
          lowMakeup: 1.0,
          highMakeup: 1.0,
        },
      };

    case 'distorted-bass':
      return {
        id: 'distorted-bass',
        label: 'Distorted Bass (8x10 Drive)',
        shortLabel: 'Drive Bass',
        description: 'Mild grit saturation + multiband low-end control + 8x10 cab IR',
        sampleFamily: 'electric-bass',
        irId: 'bass-8x10-drive',
        irWetMix: 0.28,
        outputTrim: 0.98,
        preEq: computePeakingEq(sr, 750, 2.0, 0.9),
        postEq: computeLowPass(sr, 3600, 0.76),
        waveshaper: {
          enabled: true,
          drive: 1.9,
          asymmetry: 0.06,
          mix: 0.25,
          outputGain: 1.0,
        },
        multiband: {
          enabled: true,
          xoverCoeff: crossoverCoeff(sr, 190),
          lowThresh: 0.24,
          lowRatio: 3.5,
          highThresh: 0.22,
          highRatio: 2.5,
          lowMakeup: 1.2,
          highMakeup: 1.04,
        },
      };

    case 'clean-guitar':
    default:
      return {
        id: 'clean-guitar',
        label: 'Clean Guitar (1x12)',
        shortLabel: 'Clean',
        description: 'Smooth EQ + clean 1x12 amp/cab IR & subtle room air',
        sampleFamily: 'electric-guitar',
        irId: 'clean-1x12',
        irWetMix: 0.28,
        outputTrim: 1.0,
        preEq: computePeakingEq(sr, 420, -1.2, 1.0),
        postEq: computeLowPass(sr, 6400, 0.707),
        waveshaper: {
          enabled: true,
          drive: 1.25,
          asymmetry: 0.03,
          mix: 0.14,
          outputGain: 1.0,
        },
        multiband: {
          enabled: false,
          xoverCoeff: crossoverCoeff(sr, 220),
          lowThresh: 0.35,
          lowRatio: 2.0,
          highThresh: 0.3,
          highRatio: 2.0,
          lowMakeup: 1.0,
          highMakeup: 1.0,
        },
      };
  }
}
