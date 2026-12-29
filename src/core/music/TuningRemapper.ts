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

export interface RemapOptions {
  capoFret?: number;
  /** Internal flag used by suggestOptimalCapo to avoid recursive capo evaluation. */
  skipCapoSuggestion?: boolean;
}

export interface RemapResult {
  notes: NoteEvent[];
  octaveShiftedCount: number;
  revoicedChordCount: number;
  barreChordCount: number;
  openVoicingRatio: number;
  capoFret: number;
  suggestedCapoFret: number;
  targetTuning: number[];
  targetStringCount: number;
}

const MAX_PLAYABLE_FRET = 22;
const MAX_CAPO_FRET = 9;
const CHORD_CLUSTER_MS = 28;
const IMPOSSIBLE_SPAN_PENALTY = 35;
const INVALID_BARRE_PENALTY = 55;

/**
 * Validates that a chord voicing can physically be played with 4 fingers + optional barre.
 * - Up to 4 fretted notes (fret > 0) always fit within 4 fingers.
 * - 5+ fretted notes require a real barre at `minFret`:
 *   1. No string higher-pitched (`stringIndex < lowestBarreStringIndex`) may be open (`fret === 0`).
 *   2. `(notes with fret > minFret) + 1 <= 4` (index barres `minFret`, at most 3 remaining fingers).
 */
export function isValidFourFingerVoicing(
  assignments: ReadonlyArray<{ stringIndex: number; fret: number }>,
): { valid: boolean; isBarre: boolean } {
  let frettedCount = 0;
  let minFret = Infinity;
  let lowestBarreStringIndex = -1;

  for (const a of assignments) {
    if (a.fret > 0) {
      frettedCount += 1;
      if (a.fret < minFret) {
        minFret = a.fret;
        lowestBarreStringIndex = a.stringIndex;
      } else if (a.fret === minFret && a.stringIndex > lowestBarreStringIndex) {
        lowestBarreStringIndex = a.stringIndex;
      }
    }
  }

  if (frettedCount <= 4) {
    return { valid: true, isBarre: false };
  }

  // Barre finger lies across strings 0..lowestBarreStringIndex at minFret
  for (const a of assignments) {
    if (a.fret === 0 && a.stringIndex < lowestBarreStringIndex) {
      return { valid: false, isBarre: true };
    }
  }

  let higherFretCount = 0;
  for (const a of assignments) {
    if (a.fret > minFret) {
      higherFretCount += 1;
    }
  }

  return { valid: higherFretCount + 1 <= 4, isBarre: true };
}

/**
 * Biomechanical comfortable fretted span (ignoring open strings, fret === 0).
 * Guitar frets narrow up the neck; bass frets are physically wider.
 */
function getMaxComfortableSpan(minFrettedFret: number, isBass: boolean): number {
  if (isBass) {
    return minFrettedFret >= 5 ? 4 : 3;
  }
  return minFrettedFret >= 7 ? 5 : 4;
}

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

interface PlacementCandidate {
  stringIndex: number;
  fret: number;
  pitch: number;
  shifted: boolean;
  baseCost: number;
}

interface ClusterSolution {
  assignments: PlacementCandidate[];
  frettedSpan: number;
  maxAllowedSpan: number;
  totalCost: number;
}

function enumeratePlacementsForNote(
  note: NoteEvent,
  targetTuning: number[],
  pitchShiftSemitones: number,
  minMidi: number,
  maxMidi: number,
  maxRelativeFret: number,
  anchorFret: number,
  requiredLegatoString: number | undefined,
  extraOctaveShifts: readonly number[],
): PlacementCandidate[] {
  const targetStringCount = targetTuning.length;
  const desiredPitch = note.midiPitch + pitchShiftSemitones;
  const fitted = fitPitchToRange(desiredPitch, minMidi, maxMidi);

  const pitches = new Map<number, boolean>();
  pitches.set(fitted.pitch, fitted.shifted);

  for (const offset of extraOctaveShifts) {
    const candidatePitch = desiredPitch + offset;
    if (candidatePitch >= minMidi && candidatePitch <= maxMidi) {
      if (!pitches.has(candidatePitch)) {
        pitches.set(candidatePitch, candidatePitch !== desiredPitch);
      }
    }
  }

  const candidates: PlacementCandidate[] = [];
  for (const [pitch, shifted] of pitches.entries()) {
    const octaveDelta = Math.abs(Math.round((pitch - desiredPitch) / 12));
    for (let s = 0; s < targetStringCount; s++) {
      const fret = pitch - targetTuning[s]!;
      if (fret < 0 || fret > maxRelativeFret) continue;

      let baseCost = 0;
      // Keep original octave whenever biomechanically feasible
      baseCost += octaveDelta * 4.5;
      // Keep slide / hammer-on / pull-off destination on the exact same string as origin
      if (requiredLegatoString !== undefined && s === requiredLegatoString) baseCost -= 12;
      // Prefer staying near the current hand position
      baseCost += Math.abs(fret - anchorFret) * 1.45;
      // Slight preference for keeping similar string register
      baseCost += Math.abs(s - note.stringIndex) * 0.85;
      // Prefer open strings when playing in open position
      if (fret === 0 && anchorFret <= 4) baseCost -= 0.9;
      // Gentle penalty for very high frets when lower alternatives exist
      if (fret > 15) baseCost += (fret - 15) * 0.45;

      candidates.push({ stringIndex: s, fret, pitch, shifted, baseCost });
    }
  }

  // Sort cheapest candidates first so bounded backtracking converges quickly
  candidates.sort((a, b) => a.baseCost - b.baseCost);
  return candidates;
}

function evaluateChordSpan(
  assignments: PlacementCandidate[],
  isBass: boolean,
): {
  frettedSpan: number;
  maxAllowedSpan: number;
  spanPenalty: number;
  isBarre: boolean;
  fourFingerValid: boolean;
} {
  let minFret = Infinity;
  let maxFret = -Infinity;
  for (const a of assignments) {
    if (a.fret > 0) {
      if (a.fret < minFret) minFret = a.fret;
      if (a.fret > maxFret) maxFret = a.fret;
    }
  }
  const { valid: fourFingerValid, isBarre } = isValidFourFingerVoicing(assignments);
  const fingerPenalty = fourFingerValid ? 0 : INVALID_BARRE_PENALTY;

  if (minFret === Infinity) {
    return {
      frettedSpan: 0,
      maxAllowedSpan: isBass ? 3 : 4,
      spanPenalty: fingerPenalty,
      isBarre,
      fourFingerValid,
    };
  }
  const frettedSpan = maxFret - minFret;
  const maxAllowedSpan = getMaxComfortableSpan(minFret, isBass);
  if (frettedSpan <= maxAllowedSpan) {
    // Mild ergonomic preference for tighter shapes
    return {
      frettedSpan,
      maxAllowedSpan,
      spanPenalty: frettedSpan * 0.7 + fingerPenalty,
      isBarre,
      fourFingerValid,
    };
  }
  // Steep penalty for physically impossible stretches
  return {
    frettedSpan,
    maxAllowedSpan,
    spanPenalty: IMPOSSIBLE_SPAN_PENALTY + (frettedSpan - maxAllowedSpan) * 12 + fingerPenalty,
    isBarre,
    fourFingerValid,
  };
}

/**
 * Jointly solves string/fret placement for a simultaneous chord cluster using bounded
 * branch-and-bound backtracking so no note is left in an impossible stretch (> 4–5 frets).
 */
function solveChordCluster(
  notes: NoteEvent[],
  targetTuning: number[],
  pitchShiftSemitones: number,
  minMidi: number,
  maxMidi: number,
  maxRelativeFret: number,
  anchorFret: number,
  legatoTargetStringByOrigString: Map<number, number>,
  extraOctaveShifts: readonly number[],
  isBass: boolean,
): ClusterSolution | null {
  const perNoteCandidates = notes.map((note) => {
    const req = legatoTargetStringByOrigString.get(note.stringIndex);
    const list = enumeratePlacementsForNote(
      note,
      targetTuning,
      pitchShiftSemitones,
      minMidi,
      maxMidi,
      maxRelativeFret,
      anchorFret,
      req,
      extraOctaveShifts,
    );
    // Bound branching factor per note for guaranteed sub-millisecond performance
    return list.slice(0, notes.length <= 2 ? 12 : 6);
  });

  if (perNoteCandidates.some((list) => list.length === 0)) {
    return null;
  }

  let bestSolution: ClusterSolution | null = null;
  const usedStrings = new Set<number>();
  const current: PlacementCandidate[] = new Array(notes.length);

  const search = (depth: number, runningCost: number, curMinFret: number, curMaxFret: number) => {
    // Fast branch-and-bound pruning
    if (bestSolution && runningCost >= bestSolution.totalCost) {
      return;
    }

    if (depth === notes.length) {
      const { frettedSpan, maxAllowedSpan, spanPenalty } = evaluateChordSpan(current, isBass);
      const totalCost = runningCost + spanPenalty;
      if (!bestSolution || totalCost < bestSolution.totalCost) {
        bestSolution = {
          assignments: [...current],
          frettedSpan,
          maxAllowedSpan,
          totalCost,
        };
      }
      return;
    }

    const options = perNoteCandidates[depth]!;
    for (let i = 0; i < options.length; i++) {
      const cand = options[i]!;
      // Strictly prohibit assigning two simultaneous notes to the same string
      if (usedStrings.has(cand.stringIndex)) continue;

      const nextMin = cand.fret > 0 ? Math.min(curMinFret, cand.fret) : curMinFret;
      const nextMax = cand.fret > 0 ? Math.max(curMaxFret, cand.fret) : curMaxFret;

      // Early partial-span pruning when an existing feasible solution already beats this branch
      if (bestSolution && nextMin !== Infinity && nextMax - nextMin > 6) {
        continue;
      }

      usedStrings.add(cand.stringIndex);
      current[depth] = cand;
      search(depth + 1, runningCost + cand.baseCost, nextMin, nextMax);
      usedStrings.delete(cand.stringIndex);
    }
  };

  search(0, 0, Infinity, -Infinity);
  return bestSolution;
}

/**
 * Natural chord voicing generator (open chords & movable barre/CAGED shapes):
 * When a transposed chord has NO comfortable exact-octave fingering on `targetTuning`,
 * finds the closest natural guitar/bass shape that contains the SAME root & harmonic pitch
 * classes within a comfortable hand span (<= 3–4 frets), dropping only redundant octave
 * duplicates when necessary (e.g. `Em -> -2 st` becomes `Dm: x x 0 2 3 1`, `G -> -2 st`
 * becomes `F barre: 1 3 3 2 1 1`).
 */
function findNaturalChordVoicing(
  pitchedNotes: NoteEvent[],
  targetTuning: number[],
  pitchShiftSemitones: number,
  maxRelativeFret: number,
  anchorFret: number,
  isBass: boolean,
): PlacementCandidate[] | null {
  if (pitchedNotes.length < 2) return null;

  const targetStringCount = targetTuning.length;
  const maxSpan = 3;
  const desiredPitches = pitchedNotes.map((n) => n.midiPitch + pitchShiftSemitones);
  const rootPc = ((desiredPitches[0]! % 12) + 12) % 12;
  const targetPcs = new Set(desiredPitches.map((p) => ((p % 12) + 12) % 12));
  const maxTargetNotes = Math.min(pitchedNotes.length, targetStringCount);
  const maxWindowStart = Math.min(isBass ? 9 : 12, Math.max(0, maxRelativeFret - maxSpan));

  let bestVoicing: PlacementCandidate[] | null = null;
  let bestScore = Infinity;

  // Scan fret windows across the neck (windowStart = 0 represents open position 0..4)
  for (let windowStart = 0; windowStart <= maxWindowStart; windowStart++) {
    const windowMax = windowStart === 0 ? Math.min(4, maxSpan + 1) : windowStart + maxSpan;
    const allowOpen = windowStart === 0 || windowStart <= 2;

    // For each string from lowest pitch (targetStringCount - 1) to highest (0),
    // pick the best chord-tone fret inside this comfortable hand window.
    const perStringChoices: Array<
      Array<{ stringIndex: number; fret: number; pitch: number; pc: number }>
    > = [];
    for (let s = targetStringCount - 1; s >= 0; s--) {
      const openMidi = targetTuning[s]!;
      const choices: Array<{ stringIndex: number; fret: number; pitch: number; pc: number }> = [];

      if (allowOpen) {
        const pc = ((openMidi % 12) + 12) % 12;
        if (targetPcs.has(pc)) {
          choices.push({ stringIndex: s, fret: 0, pitch: openMidi, pc });
        }
      }

      const startF = Math.max(1, windowStart);
      for (let f = startF; f <= windowMax && f <= maxRelativeFret; f++) {
        const pitch = openMidi + f;
        const pc = ((pitch % 12) + 12) % 12;
        if (targetPcs.has(pc)) {
          choices.push({ stringIndex: s, fret: f, pitch, pc });
        }
      }

      perStringChoices.push(choices);
    }

    // Try every possible lowest (bass/root) string that holds `rootPc`
    for (let bassIdx = 0; bassIdx < perStringChoices.length; bassIdx++) {
      const bassChoice = perStringChoices[bassIdx]!.find((c) => c.pc === rootPc);
      if (!bassChoice) continue;

      const picked: PlacementCandidate[] = [
        {
          stringIndex: bassChoice.stringIndex,
          fret: bassChoice.fret,
          pitch: bassChoice.pitch,
          shifted: !desiredPitches.includes(bassChoice.pitch),
          baseCost: 0,
        },
      ];
      const coveredPcs = new Set<number>([bassChoice.pc]);

      // Greedily fill adjacent higher strings, prioritizing uncovered chord tones
      for (
        let j = bassIdx + 1;
        j < perStringChoices.length && picked.length < maxTargetNotes;
        j++
      ) {
        const opts = perStringChoices[j]!;
        if (opts.length === 0) continue;

        let chosen = opts[0]!;
        let chosenScore = Infinity;
        for (const opt of opts) {
          let sc = 0;
          if (!coveredPcs.has(opt.pc)) sc -= 10; // strongly cover every chord tone
          if (opt.fret === 0) sc -= 1.5;
          sc += Math.abs(opt.fret - Math.max(1, windowStart)) * 0.5;
          if (sc < chosenScore) {
            chosenScore = sc;
            chosen = opt;
          }
        }

        picked.push({
          stringIndex: chosen.stringIndex,
          fret: chosen.fret,
          pitch: chosen.pitch,
          shifted: !desiredPitches.includes(chosen.pitch),
          baseCost: 0,
        });
        coveredPcs.add(chosen.pc);
      }

      // Require every unique harmonic pitch class to be represented (up to string limit)
      const requiredPcs = Math.min(targetPcs.size, targetStringCount);
      if (coveredPcs.size < requiredPcs) continue;

      const fretted = picked.map((p) => p.fret).filter((f) => f > 0);
      const minFret = fretted.length > 0 ? Math.min(...fretted) : 0;
      const maxFret = fretted.length > 0 ? Math.max(...fretted) : 0;
      const span = maxFret - minFret;
      if (span > (minFret >= 7 ? 4 : 3)) continue;
      // Enforce physically valid 4-finger / real barre geometry
      if (!isValidFourFingerVoicing(picked).valid) continue;

      // Reject chords with huge internal string-skipping gaps
      const strIndices = picked.map((p) => p.stringIndex).sort((a, b) => a - b);
      let gapCount = 0;
      for (let k = 1; k < strIndices.length; k++) {
        gapCount += Math.max(0, strIndices[k]! - strIndices[k - 1]! - 1);
      }

      const center = fretted.length > 0 ? (minFret + maxFret) / 2 : 0;
      let score = 0;
      score += span * 2.2; // strongly prefer compact barre/open shapes
      score += gapCount * 6.0; // contiguous adjacent strings only
      score += Math.abs(center - anchorFret) * 0.9; // stay near previous hand position
      score += Math.max(0, picked.length < 3 ? 4 : 0);
      score += (maxTargetNotes - picked.length) * 1.4; // prefer full chord fullness when playable
      if (windowStart === 0) score -= 1.8; // slight bonus for natural open chords
      if (minFret > 7) score += (minFret - 7) * 0.5;

      if (score < bestScore) {
        bestScore = score;
        bestVoicing = picked;
      }
    }
  }

  return bestVoicing;
}

interface InternalRemapStats {
  result: RemapResult;
  openStringCount: number;
  openPosClusterCount: number;
  totalSpanCost: number;
  highFretCount: number;
}

function runRemapInternal(
  notes: NoteEvent[],
  targetTuningInput: number[],
  pitchShiftSemitones: number,
  capoFretInput: number,
): InternalRemapStats {
  const targetTuning = getNormalizedTuning(targetTuningInput, targetTuningInput.length || 6);
  const targetStringCount = targetTuning.length;
  const isBass = targetStringCount <= 5 && Math.max(...targetTuning) <= 48;
  const capoFret = isBass ? 0 : Math.max(0, Math.min(MAX_CAPO_FRET, Math.round(capoFretInput)));
  const capoTuning = capoFret > 0 ? targetTuning.map((m) => m + capoFret) : targetTuning;
  const maxRelativeFret = MAX_PLAYABLE_FRET - capoFret;
  const minMidi = Math.min(...capoTuning);
  const maxMidi = Math.max(...capoTuning) + maxRelativeFret;

  if (notes.length === 0) {
    return {
      result: {
        notes: [],
        octaveShiftedCount: 0,
        revoicedChordCount: 0,
        barreChordCount: 0,
        openVoicingRatio: 0,
        capoFret,
        suggestedCapoFret: 0,
        targetTuning,
        targetStringCount,
      },
      openStringCount: 0,
      openPosClusterCount: 0,
      totalSpanCost: 0,
      highFretCount: 0,
    };
  }

  const remapped: NoteEvent[] = [];
  let octaveShiftedCount = 0;
  let revoicedChordCount = 0;
  let barreChordCount = 0;
  let openStringCount = 0;
  let pitchedNoteTotal = 0;
  let openPosClusterCount = 0;
  let totalSpanCost = 0;
  let highFretCount = 0;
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

    const resultById = new Map<string, NoteEvent>();
    const mutedNotes = cluster.filter((n) => n.isMuted);
    const pitchedNotes = cluster
      .filter((n) => !n.isMuted)
      .sort((a, b) => a.midiPitch - b.midiPitch);

    for (const note of mutedNotes) {
      const clampedString = Math.max(0, Math.min(targetStringCount - 1, note.stringIndex));
      resultById.set(note.id, { ...note, stringIndex: clampedString });
    }

    if (pitchedNotes.length > 0) {
      // Pass 1: Solve keeping original octave (only range-clamping notes below minMidi / above maxMidi)
      let best = solveChordCluster(
        pitchedNotes,
        capoTuning,
        pitchShiftSemitones,
        minMidi,
        maxMidi,
        maxRelativeFret,
        anchorFret,
        legatoTargetStringByOrigString,
        [],
        isBass,
      );

      // Pass 2: If no solution exists or the chord is biomechanically impossible (span > maxAllowedSpan)
      // OR any note had to be range-shifted (risking awkward partial inversions like Drop D -> E Std),
      // evaluate uniform chord octave shifts (+12 / -12) and per-note viable octave searches.
      const hasRangeShift = best?.assignments.some((a) => a.shifted) ?? false;
      const isTooWide =
        !best ||
        best.frettedSpan > best.maxAllowedSpan ||
        !isValidFourFingerVoicing(best.assignments).valid;

      if (isTooWide || (pitchedNotes.length >= 2 && hasRangeShift)) {
        const alternativePasses: readonly (readonly number[])[] = [[12], [-12], [-12, 12]];
        for (const shifts of alternativePasses) {
          const uniformOrFlex = solveChordCluster(
            pitchedNotes,
            capoTuning,
            pitchShiftSemitones,
            minMidi,
            maxMidi,
            maxRelativeFret,
            anchorFret,
            legatoTargetStringByOrigString,
            shifts,
            isBass,
          );
          if (uniformOrFlex && (!best || uniformOrFlex.totalCost < best.totalCost)) {
            best = uniformOrFlex;
          }
        }
      }

      // Also test pure uniform +12 / -12 chord transposition (preserving exact voicing geometry!)
      if (pitchedNotes.length >= 2 && (isTooWide || hasRangeShift)) {
        for (const shift of [12, -12]) {
          const uniform = solveChordCluster(
            pitchedNotes,
            capoTuning,
            pitchShiftSemitones + shift,
            minMidi,
            maxMidi,
            maxRelativeFret,
            anchorFret,
            legatoTargetStringByOrigString,
            [],
            isBass,
          );
          if (uniform) {
            // Re-mark every note as shifted so telemetry reflects the real octave change
            const uniformCost = uniform.totalCost + pitchedNotes.length * 1.8;
            if (!best || uniformCost < best.totalCost) {
              best = {
                ...uniform,
                totalCost: uniformCost,
                assignments: uniform.assignments.map((a) => ({ ...a, shifted: true })),
              };
            }
          }
        }
      }

      // Pass 3: Natural chord voicing fallback!
      // If the exact-octave voicing is STILL too wide (impossible hand stretch) or invalid barre,
      // OR if a 3+ note chord stretches >= 4 frets when a compact natural open/barre shape exists
      // with the exact same root & pitch classes, snap to the natural playable shape.
      const bestInvalidFinger = best ? !isValidFourFingerVoicing(best.assignments).valid : true;
      const shouldTryNaturalVoicing =
        pitchedNotes.length >= 2 &&
        (!best ||
          best.frettedSpan > best.maxAllowedSpan ||
          bestInvalidFinger ||
          (pitchedNotes.length >= 3 && best.frettedSpan >= 4));

      let naturalVoicing: PlacementCandidate[] | null = null;
      if (shouldTryNaturalVoicing) {
        const candidateVoicing = findNaturalChordVoicing(
          pitchedNotes,
          capoTuning,
          pitchShiftSemitones,
          maxRelativeFret,
          anchorFret,
          isBass,
        );
        if (candidateVoicing) {
          const { frettedSpan: natSpan } = evaluateChordSpan(candidateVoicing, isBass);
          if (
            !best ||
            best.frettedSpan > best.maxAllowedSpan ||
            bestInvalidFinger ||
            natSpan < best.frettedSpan - 1
          ) {
            naturalVoicing = candidateVoicing;
          }
        }
      }

      const clusterFrets: number[] = [];
      const chosenAssignments: Array<{ stringIndex: number; fret: number }> = [];

      if (naturalVoicing) {
        revoicedChordCount += 1;
        // Clear stale legato chains when a chord is re-voiced to a new natural shape
        legatoTargetStringByOrigString.clear();
        for (let i = 0; i < naturalVoicing.length; i++) {
          const placed = naturalVoicing[i]!;
          const template = pitchedNotes[Math.min(i, pitchedNotes.length - 1)]!;
          const origId = i < pitchedNotes.length ? pitchedNotes[i]!.id : `${template.id}-nat-${i}`;
          if (placed.shifted) octaveShiftedCount += 1;
          if (placed.fret === 0) openStringCount += 1;
          else clusterFrets.push(placed.fret);
          if (placed.fret > 12) highFretCount += 1;
          pitchedNoteTotal += 1;
          chosenAssignments.push({ stringIndex: placed.stringIndex, fret: placed.fret });

          resultById.set(origId, {
            ...template,
            id: origId,
            stringIndex: placed.stringIndex,
            // Store physical real fret so 3D fretboard & MIDI audio stay 1:1 with zero duplication
            fret: placed.fret + capoFret,
            midiPitch: placed.pitch,
            noteName: midiToNoteName(placed.pitch),
            slideTargetFret: null,
            hammerPullTargetFret: null,
          });
        }
      } else if (best) {
        for (let i = 0; i < pitchedNotes.length; i++) {
          const note = pitchedNotes[i]!;
          const placed = best.assignments[i]!;
          if (placed.shifted) octaveShiftedCount += 1;
          if (placed.fret === 0) openStringCount += 1;
          else clusterFrets.push(placed.fret);
          if (placed.fret > 12) highFretCount += 1;
          pitchedNoteTotal += 1;
          chosenAssignments.push({ stringIndex: placed.stringIndex, fret: placed.fret });

          if (note.isSlide || note.isHammerOn || note.isPullOff) {
            legatoTargetStringByOrigString.set(note.stringIndex, placed.stringIndex);
          } else {
            legatoTargetStringByOrigString.delete(note.stringIndex);
          }

          resultById.set(note.id, {
            ...note,
            stringIndex: placed.stringIndex,
            fret: placed.fret + capoFret,
            midiPitch: placed.pitch,
            noteName: midiToNoteName(placed.pitch),
            // Clear old raw-tuning target frets; we'll recompute them below from the remapped sequence
            slideTargetFret: null,
            hammerPullTargetFret: null,
          });
        }
      } else {
        // Fallback safety (should not happen for <= targetStringCount chord notes)
        for (const note of pitchedNotes) {
          const desiredPitch = note.midiPitch + pitchShiftSemitones;
          const { pitch, shifted } = fitPitchToRange(desiredPitch, minMidi, maxMidi);
          if (shifted) octaveShiftedCount += 1;
          const clampedString = Math.max(0, Math.min(targetStringCount - 1, note.stringIndex));
          const relFret = Math.max(
            0,
            Math.min(maxRelativeFret, pitch - capoTuning[clampedString]!),
          );
          if (relFret === 0) openStringCount += 1;
          else clusterFrets.push(relFret);
          if (relFret > 12) highFretCount += 1;
          pitchedNoteTotal += 1;
          chosenAssignments.push({ stringIndex: clampedString, fret: relFret });

          resultById.set(note.id, {
            ...note,
            stringIndex: clampedString,
            fret: relFret + capoFret,
            midiPitch: pitch,
            noteName: midiToNoteName(pitch),
            slideTargetFret: null,
            hammerPullTargetFret: null,
          });
        }
      }

      if (pitchedNotes.length >= 2) {
        const fingerInfo = isValidFourFingerVoicing(chosenAssignments);
        if (fingerInfo.isBarre) barreChordCount += 1;
        if (clusterFrets.length > 0) {
          const minF = Math.min(...clusterFrets);
          const maxF = Math.max(...clusterFrets);
          totalSpanCost += maxF - minF;
          if (maxF <= 4) openPosClusterCount += 1;
        } else {
          openPosClusterCount += 1;
        }
      }

      if (clusterFrets.length > 0) {
        const avg = clusterFrets.reduce((a, b) => a + b, 0) / clusterFrets.length;
        anchorFret = anchorFret * 0.35 + avg * 0.65;
      }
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

  const openVoicingRatio = pitchedNoteTotal > 0 ? openStringCount / pitchedNoteTotal : 0;

  return {
    result: {
      notes: remapped,
      octaveShiftedCount,
      revoicedChordCount,
      barreChordCount,
      openVoicingRatio,
      capoFret,
      suggestedCapoFret: 0,
      targetTuning,
      targetStringCount,
    },
    openStringCount,
    openPosClusterCount,
    totalSpanCost,
    highFretCount,
  };
}

/**
 * Evaluates capo frets C in {0..9} on `targetTuning` with `pitchShiftSemitones`.
 * Rewards open strings relative to the capo, open-position chord clusters (0..4),
 * and fewer barres/re-voicings; penalizes range-forced octave shifts.
 * Recommends C > 0 only when ergonomic cost improves by at least 22% vs C = 0.
 */
export function suggestOptimalCapo(
  notes: NoteEvent[],
  targetTuningInput: number[],
  pitchShiftSemitones = 0,
): number {
  const targetTuning = getNormalizedTuning(targetTuningInput, targetTuningInput.length || 6);
  const isBass = targetTuning.length <= 5 && Math.max(...targetTuning) <= 48;
  if (isBass || notes.length === 0) return 0;

  // Group into simultaneous chord clusters first so sampling never splits a chord across strings
  const clusters: NoteEvent[][] = [];
  let idx = 0;
  while (idx < notes.length) {
    const startMs = notes[idx]!.startMs;
    const cluster: NoteEvent[] = [];
    while (idx < notes.length && notes[idx]!.startMs - startMs <= CHORD_CLUSTER_MS) {
      cluster.push(notes[idx]!);
      idx += 1;
    }
    clusters.push(cluster);
  }

  const MAX_SAMPLE_CLUSTERS = 72;
  const MAX_SAMPLE_NOTES = 300;
  const sampleNotes: NoteEvent[] = [];
  if (notes.length <= MAX_SAMPLE_NOTES && clusters.length <= MAX_SAMPLE_CLUSTERS) {
    sampleNotes.push(...notes);
  } else {
    // Size target cluster count from average cluster density so sampling spans 0%..100% evenly
    const avgClusterSize = Math.max(1, notes.length / Math.max(1, clusters.length));
    const maxByNotes = Math.max(1, Math.floor(MAX_SAMPLE_NOTES / avgClusterSize));
    const targetClusters = Math.min(clusters.length, MAX_SAMPLE_CLUSTERS, maxByNotes);
    for (let k = 0; k < targetClusters; k++) {
      const clusterIndex = Math.floor((k * clusters.length) / targetClusters);
      const cluster = clusters[clusterIndex]!;
      sampleNotes.push(...cluster);
    }
  }

  const scoreCapo = (capo: number): number => {
    const stats = runRemapInternal(sampleNotes, targetTuning, pitchShiftSemitones, capo);
    const { result } = stats;
    return (
      result.octaveShiftedCount * 14 +
      result.revoicedChordCount * 6 +
      result.barreChordCount * 10 +
      stats.totalSpanCost * 1.2 +
      stats.highFretCount * 0.8 -
      stats.openStringCount * 2.2 -
      stats.openPosClusterCount * 2.8 +
      capo * 0.4
    );
  };

  const baselineCost = scoreCapo(0);
  let bestCapo = 0;
  let bestCost = baselineCost;

  for (let capo = 1; capo <= MAX_CAPO_FRET; capo++) {
    const cost = scoreCapo(capo);
    if (cost < bestCost) {
      bestCost = cost;
      bestCapo = capo;
    }
  }

  if (bestCapo === 0) return 0;

  // Only recommend a capo when it yields a meaningful ergonomic improvement (>= 22%)
  const improvement = baselineCost - bestCost;
  const threshold =
    baselineCost > 0 ? baselineCost * 0.22 : Math.max(8, Math.abs(baselineCost) * 0.22);
  return improvement >= threshold ? bestCapo : 0;
}

/**
 * Mathematically remaps a track's `NoteEvent[]` onto `targetTuningInput` with an optional
 * `pitchShiftSemitones` offset (-12..+12) and optional `capoFret` (0..9, guitar only):
 * - Target pitch for each note is `note.midiPitch + pitchShiftSemitones`.
 * - Returned `note.fret` is the **physical real fret** on the neck (`relativeFret + capoFret`)
 *   so 3D rendering and real MIDI pitch stay 1:1 with zero duplication.
 * - 2D tab subtracts `capoFret` to display relative fret numbers.
 */
export function remapNotesToTuning(
  notes: NoteEvent[],
  targetTuningInput: number[],
  pitchShiftSemitones = 0,
  options?: RemapOptions,
): RemapResult {
  const capoFret = options?.capoFret ?? 0;
  const stats = runRemapInternal(notes, targetTuningInput, pitchShiftSemitones, capoFret);
  const suggestedCapoFret = options?.skipCapoSuggestion
    ? 0
    : suggestOptimalCapo(notes, targetTuningInput, pitchShiftSemitones);

  return {
    ...stats.result,
    suggestedCapoFret,
  };
}
