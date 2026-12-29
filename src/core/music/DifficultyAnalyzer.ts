import type { MeasureInfo, NoteEvent } from '../engine/types';

export interface AttackCluster {
  startMs: number;
  notes: NoteEvent[];
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

const CHORD_WINDOW_MS = 28;

/**
 * Classifies the physical left-hand difficulty of a simultaneous attack cluster (0..1).
 * - Open chords (open string + frets 1..3, span <= 3) and power chords (span <= 2 on adjacent strings)
 *   are scored as easy.
 * - Wide fretted chords (span >= 4 or 4+ closed notes) are scored as hard.
 */
export function scoreChordCluster(cluster: AttackCluster): number {
  const playable = cluster.notes.filter((n) => !n.isMuted);
  if (playable.length === 0) return 0.05;
  if (playable.length === 1) return 0.12;

  const fretted = playable.filter((n) => n.fret > 0);
  if (fretted.length === 0) return 0.08;

  const hasOpenString = fretted.length < playable.length;
  const frets = fretted.map((n) => n.fret);
  const strings = fretted.map((n) => n.stringIndex);

  const minFret = Math.min(...frets);
  const maxFret = Math.max(...frets);
  const fretSpan = maxFret - minFret;

  const minString = Math.min(...strings);
  const maxString = Math.max(...strings);
  const stringSpan = maxString - minString;

  // Classic power chord (2-3 notes, adjacent strings, fret span <= 2)
  if (!hasOpenString && playable.length <= 3 && fretSpan <= 2 && stringSpan <= 2) {
    return 0.15;
  }

  // Classic open chord (uses open strings, anchored in first 3 frets)
  if (hasOpenString && maxFret <= 3 && fretSpan <= 3) {
    return 0.18;
  }

  // Closed wide-stretch chord or dense 4+ finger voicing
  if (!hasOpenString && fretSpan >= 4) {
    return Math.min(1, 0.8 + (fretSpan - 4) * 0.1 + (fretted.length >= 4 ? 0.1 : 0));
  }

  if (fretted.length >= 4) {
    return hasOpenString ? 0.5 : 0.78;
  }

  if (fretSpan >= 3) {
    return 0.55;
  }

  return 0.35;
}

function getClusterCenterFret(cluster: AttackCluster): number | null {
  const fretted = cluster.notes.filter((n) => !n.isMuted && n.fret > 0);
  if (fretted.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < fretted.length; i++) {
    sum += fretted[i]!.fret;
  }
  return sum / fretted.length;
}

function groupIntoAttackClusters(notes: NoteEvent[]): AttackCluster[] {
  const clusters: AttackCluster[] = [];
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    const last = clusters[clusters.length - 1];
    if (last && note.startMs - last.startMs <= CHORD_WINDOW_MS) {
      last.notes.push(note);
    } else {
      clusters.push({ startMs: note.startMs, notes: [note] });
    }
  }
  return clusters;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Computes a smoothed 0..1 musical difficulty score per measure for a single track.
 * Designed to run once on score load / track change in O(N) time (~1-3 ms).
 */
export function analyzeTrackDifficulty(notes: NoteEvent[], measures: MeasureInfo[]): number[] {
  const measureCount = measures.length;
  if (measureCount === 0) return [];
  if (notes.length === 0) return Array.from({ length: measureCount }, () => 0);

  // Bucket notes by measureIndex (assume caller may pass unsorted or sparse indices)
  const byMeasure: NoteEvent[][] = Array.from({ length: measureCount }, () => []);
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    const mIdx = Math.max(0, Math.min(measureCount - 1, note.measureIndex));
    byMeasure[mIdx]!.push(note);
  }

  const rawScores: number[] = Array.from({ length: measureCount }, () => 0);
  let prevCenterFret: number | null = null;

  for (let m = 0; m < measureCount; m++) {
    const measureNotes = byMeasure[m]!;
    if (measureNotes.length === 0) {
      rawScores[m] = 0;
      continue;
    }

    const measure = measures[m]!;
    const durationSec = Math.max(0.4, (measure.endMs - measure.startMs) / 1000);
    const clusters = groupIntoAttackClusters(measureNotes);

    // 1. Density (attacks & notes per second)
    const attackNps = clusters.length / durationSec;
    const densityScore = clamp01(attackNps / 7.5);

    // 2. Fretboard travel / hand shifts (ignoring open strings)
    let shiftSum = 0;
    let shiftCount = 0;
    let maxShift = 0;
    let chordSum = 0;
    let techHits = 0;

    for (let c = 0; c < clusters.length; c++) {
      const cluster = clusters[c]!;
      chordSum += scoreChordCluster(cluster);

      for (let k = 0; k < cluster.notes.length; k++) {
        const n = cluster.notes[k]!;
        if (n.isBend || n.isSlide || n.isHammerOn || n.isPullOff || n.isHarmonic) {
          techHits += 1;
        }
      }

      const center = getClusterCenterFret(cluster);
      if (center !== null) {
        if (prevCenterFret !== null) {
          const delta = Math.abs(center - prevCenterFret);
          shiftSum += delta;
          shiftCount += 1;
          if (delta > maxShift) maxShift = delta;
        }
        prevCenterFret = center;
      }
    }

    const avgShift = shiftCount > 0 ? shiftSum / shiftCount : 0;
    const shiftScore = clamp01((avgShift * 0.65 + maxShift * 0.14) / 5.2);
    const chordScore = chordSum / clusters.length;
    const techScore = clamp01(techHits / Math.max(2, clusters.length * 1.4));

    // Take the stronger driver so BOTH fast single-note solos AND hard wide-stretch chord
    // progressions register accurately without dragging each other down.
    const leadSoloDifficulty = densityScore * 0.56 + shiftScore * 0.3 + techScore * 0.14;
    const chordRhythmDifficulty = densityScore * 0.38 + chordScore * 0.44 + shiftScore * 0.18;

    rawScores[m] = clamp01(Math.max(leadSoloDifficulty, chordRhythmDifficulty));
  }

  // Smooth across neighboring measures [0.22, 0.56, 0.22] so backgrounds flow organically
  const smoothed: number[] = Array.from({ length: measureCount }, (_, m) => {
    const prev = rawScores[Math.max(0, m - 1)]!;
    const curr = rawScores[m]!;
    const next = rawScores[Math.min(measureCount - 1, m + 1)]!;
    return clamp01(prev * 0.22 + curr * 0.56 + next * 0.22);
  });

  return smoothed;
}

export interface DifficultyGradientPalette {
  baseStart: RGB;
  baseEnd: RGB;
  orbA: RGB;
  orbB: RGB;
  orbC: RGB;
}

interface PaletteStop {
  at: number;
  baseStart: RGB;
  baseEnd: RGB;
  orbA: RGB;
  orbB: RGB;
  orbC: RGB;
}

const GRADIENT_STOPS: readonly PaletteStop[] = [
  {
    // 0.00 — Calm: Midnight Ocean & Aurora Teal
    at: 0.0,
    baseStart: { r: 7, g: 17, b: 36 },
    baseEnd: { r: 12, g: 32, b: 54 },
    orbA: { r: 14, g: 165, b: 233 }, // Sky cyan
    orbB: { r: 20, g: 184, b: 166 }, // Aurora teal
    orbC: { r: 79, g: 70, b: 229 }, // Deep indigo
  },
  {
    // 0.35 — Groove: Royal Velvet Violet & Cobalt
    at: 0.35,
    baseStart: { r: 18, g: 11, b: 41 },
    baseEnd: { r: 36, g: 17, b: 69 },
    orbA: { r: 139, g: 92, b: 246 }, // Electric violet
    orbB: { r: 59, g: 130, b: 246 }, // Cobalt blue
    orbC: { r: 192, g: 38, b: 211 }, // Vivid orchid
  },
  {
    // 0.68 — Intense: Studio Burgundy, Magenta & Ember
    at: 0.68,
    baseStart: { r: 36, g: 9, b: 30 },
    baseEnd: { r: 74, g: 15, b: 50 },
    orbA: { r: 225, g: 29, b: 72 }, // Crimson rose
    orbB: { r: 217, g: 70, b: 239 }, // Neon fuchsia
    orbC: { r: 245, g: 158, b: 11 }, // Warm amber
  },
  {
    // 1.00 — Frenetic Solo: Molten Scarlet & Solar Orange
    at: 1.0,
    baseStart: { r: 42, g: 7, b: 16 },
    baseEnd: { r: 92, g: 17, b: 24 },
    orbA: { r: 239, g: 68, b: 68 }, // Vivid red
    orbB: { r: 249, g: 115, b: 22 }, // Solar orange
    orbC: { r: 251, g: 191, b: 36 }, // Molten gold
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgbInto(a: RGB, b: RGB, t: number, out: RGB): RGB {
  out.r = Math.round(lerp(a.r, b.r, t));
  out.g = Math.round(lerp(a.g, b.g, t));
  out.b = Math.round(lerp(a.b, b.b, t));
  return out;
}

export function createGradientPaletteScratch(): DifficultyGradientPalette {
  return {
    baseStart: { r: 0, g: 0, b: 0 },
    baseEnd: { r: 0, g: 0, b: 0 },
    orbA: { r: 0, g: 0, b: 0 },
    orbB: { r: 0, g: 0, b: 0 },
    orbC: { r: 0, g: 0, b: 0 },
  };
}

/**
 * Samples a 4-stop multi-layer studio gradient palette (base gradient + 3 drifting aurora orbs)
 * into a pre-allocated scratch object with zero per-frame allocations.
 */
export function sampleDifficultyGradient(
  intensity: number,
  out: DifficultyGradientPalette,
): DifficultyGradientPalette {
  const t = clamp01(intensity);
  let low = GRADIENT_STOPS[0]!;
  let high = GRADIENT_STOPS[GRADIENT_STOPS.length - 1]!;

  for (let i = 0; i < GRADIENT_STOPS.length - 1; i++) {
    const a = GRADIENT_STOPS[i]!;
    const b = GRADIENT_STOPS[i + 1]!;
    if (t >= a.at && t <= b.at) {
      low = a;
      high = b;
      break;
    }
  }

  const span = Math.max(0.0001, high.at - low.at);
  const k = clamp01((t - low.at) / span);

  lerpRgbInto(low.baseStart, high.baseStart, k, out.baseStart);
  lerpRgbInto(low.baseEnd, high.baseEnd, k, out.baseEnd);
  lerpRgbInto(low.orbA, high.orbA, k, out.orbA);
  lerpRgbInto(low.orbB, high.orbB, k, out.orbB);
  lerpRgbInto(low.orbC, high.orbC, k, out.orbC);
  return out;
}

const BG_COLOR_PALETTE_SCRATCH = createGradientPaletteScratch();

/**
 * Maps a normalized 0..1 difficulty intensity to a deep, high-contrast studio background RGB
 * so guitar strings, frets, and note markers stay crisp at every level.
 * Uses a static module-level scratch palette for zero per-frame allocations.
 */
export function sampleDifficultyBgColor(intensity: number, out: RGB): RGB {
  const palette = sampleDifficultyGradient(intensity, BG_COLOR_PALETTE_SCRATCH);
  out.r = palette.baseEnd.r;
  out.g = palette.baseEnd.g;
  out.b = palette.baseEnd.b;
  return out;
}
