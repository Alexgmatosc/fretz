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

const CALM_BG: RGB = { r: 16, g: 24, b: 36 }; // Deep slate-blue (calm)
const MID_BG: RGB = { r: 30, g: 22, b: 44 }; // Warm indigo-violet (moderate)
const HOT_BG: RGB = { r: 58, g: 16, b: 28 }; // Deep crimson-magenta (intense/solo)

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Maps a normalized 0..1 difficulty intensity to a deep, high-contrast studio background RGB
 * so guitar strings, frets, and note markers stay crisp at every level.
 */
export function sampleDifficultyBgColor(intensity: number, out: RGB): RGB {
  const t = clamp01(intensity);
  if (t <= 0.5) {
    const k = t * 2;
    out.r = lerp(CALM_BG.r, MID_BG.r, k);
    out.g = lerp(CALM_BG.g, MID_BG.g, k);
    out.b = lerp(CALM_BG.b, MID_BG.b, k);
  } else {
    const k = (t - 0.5) * 2;
    out.r = lerp(MID_BG.r, HOT_BG.r, k);
    out.g = lerp(MID_BG.g, HOT_BG.g, k);
    out.b = lerp(MID_BG.b, HOT_BG.b, k);
  }
  return out;
}
