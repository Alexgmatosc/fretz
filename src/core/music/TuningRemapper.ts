import type { NoteEvent } from '../engine/types';
import { getNormalizedTuning, midiToNoteName } from './TuningHelper';

export type TuningMode = 'original' | 'shift-pitch' | 'remap-frets';

export interface TuningPreset {
  id: string;
  name: string;
  shortLabel: string;
  stringCount: number;
  isBass: boolean;
  /** High-to-low MIDI pitches (stringIndex 0 = highest string). */
  tuning: number[];
}

export const GUITAR_TUNING_PRESETS: readonly TuningPreset[] = [
  {
    id: 'e-std-6',
    name: 'E Standard (E A D G B e)',
    shortLabel: 'E Standard',
    stringCount: 6,
    isBass: false,
    tuning: [64, 59, 55, 50, 45, 40],
  },
  {
    id: 'eb-std-6',
    name: 'Eb Standard (Eb Ab Db Gb Bb eb)',
    shortLabel: 'Eb Standard',
    stringCount: 6,
    isBass: false,
    tuning: [63, 58, 54, 49, 44, 39],
  },
  {
    id: 'd-std-6',
    name: 'D Standard (D G C F A d)',
    shortLabel: 'D Standard',
    stringCount: 6,
    isBass: false,
    tuning: [62, 57, 53, 48, 43, 38],
  },
  {
    id: 'cs-std-6',
    name: 'C# Standard (C# F# B E G# c#)',
    shortLabel: 'C# Standard',
    stringCount: 6,
    isBass: false,
    tuning: [61, 56, 52, 47, 42, 37],
  },
  {
    id: 'c-std-6',
    name: 'C Standard (C F Bb Eb G c)',
    shortLabel: 'C Standard',
    stringCount: 6,
    isBass: false,
    tuning: [60, 55, 51, 46, 41, 36],
  },
  {
    id: 'drop-d-6',
    name: 'Drop D (D A D G B e)',
    shortLabel: 'Drop D',
    stringCount: 6,
    isBass: false,
    tuning: [64, 59, 55, 50, 45, 38],
  },
  {
    id: 'drop-cs-6',
    name: 'Drop C# (C# G# C# F# A# d#)',
    shortLabel: 'Drop C#',
    stringCount: 6,
    isBass: false,
    tuning: [63, 58, 54, 49, 44, 37],
  },
  {
    id: 'drop-c-6',
    name: 'Drop C (C G C F A d)',
    shortLabel: 'Drop C',
    stringCount: 6,
    isBass: false,
    tuning: [62, 57, 53, 48, 43, 36],
  },
  {
    id: 'dadgad-6',
    name: 'DADGAD (D A D G A d)',
    shortLabel: 'DADGAD',
    stringCount: 6,
    isBass: false,
    tuning: [62, 57, 55, 50, 45, 38],
  },
  {
    id: 'open-g-6',
    name: 'Open G (D G D G B d)',
    shortLabel: 'Open G',
    stringCount: 6,
    isBass: false,
    tuning: [62, 59, 55, 50, 43, 38],
  },
  {
    id: 'b-std-7',
    name: '7-String Standard (B E A D G B e)',
    shortLabel: '7-Str B Std',
    stringCount: 7,
    isBass: false,
    tuning: [64, 59, 55, 50, 45, 40, 35],
  },
  {
    id: 'drop-a-7',
    name: '7-String Drop A (A E A D G B e)',
    shortLabel: '7-Str Drop A',
    stringCount: 7,
    isBass: false,
    tuning: [64, 59, 55, 50, 45, 40, 33],
  },
] as const;

export const BASS_TUNING_PRESETS: readonly TuningPreset[] = [
  {
    id: 'bass-e-std-4',
    name: 'Bass E Standard (E A D G)',
    shortLabel: 'E Standard',
    stringCount: 4,
    isBass: true,
    tuning: [43, 38, 33, 28],
  },
  {
    id: 'bass-eb-std-4',
    name: 'Bass Eb Standard (Eb Ab Db Gb)',
    shortLabel: 'Eb Standard',
    stringCount: 4,
    isBass: true,
    tuning: [42, 37, 32, 27],
  },
  {
    id: 'bass-d-std-4',
    name: 'Bass D Standard (D G C F)',
    shortLabel: 'D Standard',
    stringCount: 4,
    isBass: true,
    tuning: [41, 36, 31, 26],
  },
  {
    id: 'bass-drop-d-4',
    name: 'Bass Drop D (D A D G)',
    shortLabel: 'Drop D',
    stringCount: 4,
    isBass: true,
    tuning: [43, 38, 33, 26],
  },
  {
    id: 'bass-drop-c-4',
    name: 'Bass Drop C (C G C F)',
    shortLabel: 'Drop C',
    stringCount: 4,
    isBass: true,
    tuning: [41, 36, 31, 24],
  },
  {
    id: 'bass-b-std-5',
    name: '5-String Bass (B E A D G)',
    shortLabel: '5-Str B Std',
    stringCount: 5,
    isBass: true,
    tuning: [43, 38, 33, 28, 23],
  },
] as const;

export function getTuningPresetsForTrack(isBass: boolean): readonly TuningPreset[] {
  return isBass ? BASS_TUNING_PRESETS : GUITAR_TUNING_PRESETS;
}

export function findTuningPresetById(id: string): TuningPreset | undefined {
  return (
    GUITAR_TUNING_PRESETS.find((p) => p.id === id) ?? BASS_TUNING_PRESETS.find((p) => p.id === id)
  );
}

/**
 * Computes the semitone pitch shift needed to play the original fret positions
 * on `targetTuning` instead of `originalTuning`.
 * Example: Song in D Standard (38) -> Guitar in E Standard (40) => +2 semitones.
 */
export function computeTuningPitchShift(
  originalTuning: number[],
  targetTuning: number[],
  stringCount: number,
): number {
  const orig = getNormalizedTuning(originalTuning, stringCount);
  const target = getNormalizedTuning(targetTuning, targetTuning.length || stringCount);
  const pairs = Math.min(orig.length, target.length);
  if (pairs === 0) return 0;

  // Use the median per-string delta so drop tunings don't skew standard strings,
  // falling back to lowest string if all differ uniformly.
  const diffs: number[] = [];
  for (let i = 0; i < pairs; i++) {
    diffs.push(target[i]! - orig[i]!);
  }
  diffs.sort((a, b) => a - b);
  const median = diffs[Math.floor(diffs.length / 2)] ?? 0;
  return Math.max(-12, Math.min(12, Math.round(median)));
}

export interface RemapResult {
  notes: NoteEvent[];
  octaveShiftedCount: number;
  targetTuning: number[];
  targetStringCount: number;
}

const MAX_PLAYABLE_FRET = 22;
const CHORD_CLUSTER_MS = 28;

/**
 * Shifts `midiPitch` up by octaves (+12) until it fits inside the target tuning's
 * playable range [minMidi, maxMidi] (or down by -12 if above maxMidi).
 */
function fitPitchToRange(
  midiPitch: number,
  minMidi: number,
  maxMidi: number,
): { pitch: number; shifted: boolean } {
  let pitch = midiPitch;
  let shifted = false;

  while (pitch < minMidi) {
    pitch += 12;
    shifted = true;
  }
  while (pitch > maxMidi && pitch - 12 >= minMidi) {
    pitch -= 12;
    shifted = true;
  }

  return { pitch, shifted };
}

/**
 * Mathematically remaps a track's `NoteEvent[]` onto `targetTuningInput` with an optional
 * `pitchShiftSemitones` offset (-12..+12):
 * - Target pitch for each note is `note.midiPitch + pitchShiftSemitones`.
 * - If that pitch does not exist on `targetTuningInput` (e.g. low D2 on an E-Standard guitar),
 *   it automatically moves up/down by octaves (±12 semitones) to the nearest playable octave.
 * - Resolves string/fret positions ergonomically to minimize hand jumps and prevent
 *   string collisions within simultaneous chords.
 * - Also updates `slideTargetFret` and `hammerPullTargetFret` consistently.
 */
export function remapNotesToTuning(
  notes: NoteEvent[],
  targetTuningInput: number[],
  pitchShiftSemitones = 0,
): RemapResult {
  const targetTuning = getNormalizedTuning(targetTuningInput, targetTuningInput.length || 6);
  const targetStringCount = targetTuning.length;
  const minMidi = Math.min(...targetTuning);
  const maxMidi = Math.max(...targetTuning) + MAX_PLAYABLE_FRET;

  if (notes.length === 0) {
    return { notes: [], octaveShiftedCount: 0, targetTuning, targetStringCount };
  }

  const remapped: NoteEvent[] = [];
  let octaveShiftedCount = 0;
  let anchorFret = 3;
  // Track remapped target string for active slide/H/P chains so destinations stay on the same string
  const legatoTargetStringByOrigString = new Map<number, number>();

  // Process in simultaneous rhythmic clusters so chords never collide on the same string
  let idx = 0;
  while (idx < notes.length) {
    const clusterStart = notes[idx]!.startMs;
    const cluster: NoteEvent[] = [];
    while (idx < notes.length && notes[idx]!.startMs - clusterStart <= CHORD_CLUSTER_MS) {
      cluster.push(notes[idx]!);
      idx += 1;
    }

    const usedStrings = new Set<number>();
    const clusterFrets: number[] = [];

    // Sort cluster from lowest pitch to highest so bass notes claim lower strings first
    const ordered = [...cluster].sort((a, b) => a.midiPitch - b.midiPitch);
    const resultById = new Map<string, NoteEvent>();

    for (const note of ordered) {
      if (note.isMuted) {
        const clampedString = Math.max(0, Math.min(targetStringCount - 1, note.stringIndex));
        usedStrings.add(clampedString);
        resultById.set(note.id, { ...note, stringIndex: clampedString });
        continue;
      }

      const desiredPitch = note.midiPitch + pitchShiftSemitones;
      const { pitch, shifted } = fitPitchToRange(desiredPitch, minMidi, maxMidi);
      if (shifted) octaveShiftedCount += 1;

      // Enumerate all playable (stringIndex, fret) candidates on targetTuning
      let bestString = Math.max(0, Math.min(targetStringCount - 1, note.stringIndex));
      let bestFret = note.fret;
      let bestCost = Infinity;

      const requiredLegatoString = legatoTargetStringByOrigString.get(note.stringIndex);

      for (let s = 0; s < targetStringCount; s++) {
        const fret = pitch - targetTuning[s]!;
        if (fret < 0 || fret > MAX_PLAYABLE_FRET) continue;

        let cost = 0;
        // Strongly avoid placing two simultaneous chord notes on the same string
        if (usedStrings.has(s)) cost += 100;
        // Keep slide / hammer-on / pull-off destination on the exact same string as its origin
        if (requiredLegatoString !== undefined && s === requiredLegatoString) cost -= 12;
        // Prefer staying near the current hand position
        cost += Math.abs(fret - anchorFret) * 1.45;
        // Slight preference for keeping similar string register
        cost += Math.abs(s - note.stringIndex) * 0.85;
        // Slight preference for open strings when near open position
        if (fret === 0 && anchorFret <= 4) cost -= 0.8;
        // Gentle penalty for very high frets when lower alternatives exist
        if (fret > 15) cost += (fret - 15) * 0.45;

        if (cost < bestCost) {
          bestCost = cost;
          bestString = s;
          bestFret = fret;
        }
      }

      usedStrings.add(bestString);
      if (bestFret > 0) clusterFrets.push(bestFret);

      if (note.isSlide || note.isHammerOn || note.isPullOff) {
        legatoTargetStringByOrigString.set(note.stringIndex, bestString);
      } else {
        legatoTargetStringByOrigString.delete(note.stringIndex);
      }

      resultById.set(note.id, {
        ...note,
        stringIndex: bestString,
        fret: bestFret,
        midiPitch: pitch,
        noteName: midiToNoteName(pitch),
        // Clear old raw-tuning target frets; we'll recompute them below from the remapped sequence
        slideTargetFret: null,
        hammerPullTargetFret: null,
      });
    }

    if (clusterFrets.length > 0) {
      const avg = clusterFrets.reduce((a, b) => a + b, 0) / clusterFrets.length;
      anchorFret = anchorFret * 0.35 + avg * 0.65;
    }

    // Preserve original ordering inside the cluster
    for (const orig of cluster) {
      const mapped = resultById.get(orig.id);
      if (mapped) remapped.push(mapped);
    }
  }

  // Re-link slideTargetFret and hammerPullTargetFret on the same string after remapping
  const lastIndexByString = new Map<number, number>();
  for (let i = 0; i < remapped.length; i++) {
    const curr = remapped[i]!;
    const prevIdx = lastIndexByString.get(curr.stringIndex);
    if (prevIdx !== undefined) {
      const prev = remapped[prevIdx]!;
      if (prev.isSlide) {
        prev.slideTargetFret = curr.fret;
      }
      if (prev.isHammerOn || prev.isPullOff) {
        prev.hammerPullTargetFret = curr.fret;
        prev.isHammerOn = curr.fret > prev.fret;
        prev.isPullOff = curr.fret < prev.fret;
      }
    }
    lastIndexByString.set(curr.stringIndex, i);
  }

  return {
    notes: remapped,
    octaveShiftedCount,
    targetTuning,
    targetStringCount,
  };
}
