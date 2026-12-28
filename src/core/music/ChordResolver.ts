import type { ChordEvent, MeasureInfo, NoteEvent, TrackInfo } from '../engine/types';
import { getNormalizedTuning } from './TuningHelper';

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/**
 * Krumhansl-Schmuckler tonal hierarchy profiles in R^12 (indices 0..11 = semitones above tonic).
 */
const MAJOR_KEY_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_KEY_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const MAJOR_SCALE_INTERVALS = new Set([0, 2, 4, 5, 7, 9, 11]);
const MINOR_SCALE_INTERVALS = new Set([0, 2, 3, 5, 7, 8, 10]);

// Keys that conventionally use flats (F, Bb, Eb, Ab, Db, Gb major; Dm, Gm, Cm, Fm, Bbm, Ebm minor)
const FLAT_MAJOR_TONICS = new Set([5, 10, 3, 8, 1, 6]);
const FLAT_MINOR_TONICS = new Set([2, 7, 0, 5, 10, 3]);

interface ChordTemplate {
  suffix: string;
  intervals: number[];
  weights: number[];
  /** Small parsimony penalty so simpler triads win unless extensions have real energy. */
  complexityPenalty: number;
  /** Interval representing the characteristic third (or suspended tone) for voicing scoring. */
  colorInterval: number | null;
}

const CHORD_TEMPLATES: ChordTemplate[] = [
  {
    suffix: '',
    intervals: [0, 4, 7],
    weights: [1.35, 1.15, 1.0],
    complexityPenalty: 0.0,
    colorInterval: 4,
  },
  {
    suffix: 'm',
    intervals: [0, 3, 7],
    weights: [1.35, 1.15, 1.0],
    complexityPenalty: 0.0,
    colorInterval: 3,
  },
  {
    suffix: '5',
    intervals: [0, 7],
    weights: [1.35, 1.15],
    complexityPenalty: 0.09,
    colorInterval: null,
  },
  {
    suffix: '7',
    intervals: [0, 4, 7, 10],
    weights: [1.25, 1.05, 0.85, 1.05],
    complexityPenalty: 0.06,
    colorInterval: 4,
  },
  {
    suffix: 'm7',
    intervals: [0, 3, 7, 10],
    weights: [1.25, 1.05, 0.85, 1.05],
    complexityPenalty: 0.06,
    colorInterval: 3,
  },
  {
    suffix: 'maj7',
    intervals: [0, 4, 7, 11],
    weights: [1.25, 1.05, 0.85, 1.05],
    complexityPenalty: 0.07,
    colorInterval: 4,
  },
  {
    suffix: 'sus2',
    intervals: [0, 2, 7],
    weights: [1.3, 1.05, 1.0],
    complexityPenalty: 0.08,
    colorInterval: 2,
  },
  {
    suffix: 'sus4',
    intervals: [0, 5, 7],
    weights: [1.3, 1.05, 1.0],
    complexityPenalty: 0.08,
    colorInterval: 5,
  },
  {
    suffix: 'dim',
    intervals: [0, 3, 6],
    weights: [1.3, 1.1, 1.1],
    complexityPenalty: 0.08,
    colorInterval: 3,
  },
  {
    suffix: 'add9',
    intervals: [0, 2, 4, 7],
    weights: [1.25, 0.95, 1.1, 0.9],
    complexityPenalty: 0.09,
    colorInterval: 4,
  },
];

export interface KeyEstimate {
  tonic: number; // 0..11
  mode: 'major' | 'minor';
  useFlats: boolean;
  scalePcs: Set<number>;
}

export interface FullBandNote {
  note: NoteEvent;
  instrument: string;
}

function pitchClassName(pc: number, useFlats: boolean): string {
  const safe = ((pc % 12) + 12) % 12;
  return (useFlats ? FLAT_NAMES[safe] : SHARP_NAMES[safe]) ?? 'C';
}

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = a.length;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i]!;
    meanB += b[i]!;
  }
  meanA /= n;
  meanB /= n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i]! - meanA;
    const db = b[i]! - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  return denom > 1e-9 ? num / denom : 0;
}

/**
 * Estimates the global musical key `(tonic, major/minor)` across all pitched notes
 * using Krumhansl-Schmuckler tonal profiles in R^12.
 */
export function estimateGlobalKey(bandNotes: FullBandNote[]): KeyEstimate {
  const histogram = Array.from({ length: 12 }, () => 0);

  for (const { note, instrument } of bandNotes) {
    if (note.isMuted || instrument === 'Percussion') continue;
    const pc = ((note.midiPitch % 12) + 12) % 12;
    const weight = Math.max(40, note.durationMs) * (instrument === 'Bass' ? 1.4 : 1.0);
    histogram[pc] = (histogram[pc] ?? 0) + weight;
  }

  let bestScore = -Infinity;
  let bestTonic = 0;
  let bestMode: 'major' | 'minor' = 'major';

  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = Array.from({ length: 12 }, (_, i) => histogram[(tonic + i) % 12] ?? 0);

    const majScore = pearsonCorrelation(rotated, MAJOR_KEY_PROFILE);
    if (majScore > bestScore) {
      bestScore = majScore;
      bestTonic = tonic;
      bestMode = 'major';
    }

    const minScore = pearsonCorrelation(rotated, MINOR_KEY_PROFILE);
    if (minScore > bestScore) {
      bestScore = minScore;
      bestTonic = tonic;
      bestMode = 'minor';
    }
  }

  const baseIntervals = bestMode === 'major' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  const scalePcs = new Set<number>();
  for (const iv of baseIntervals) {
    scalePcs.add((bestTonic + iv) % 12);
  }

  const useFlats =
    bestMode === 'major' ? FLAT_MAJOR_TONICS.has(bestTonic) : FLAT_MINOR_TONICS.has(bestTonic);

  return {
    tonic: bestTonic,
    mode: bestMode,
    useFlats,
    scalePcs,
  };
}

/**
 * Computes a playable chord diagram `(number | 'x')[]` (ordered low string -> high string)
 * directly from chord pitch classes in Z_12 and the instrument's actual tuning.
 */
export function solvePlayableVoicing(
  rootPc: number,
  bassPc: number,
  template: ChordTemplate,
  tuningHighToLow: number[],
  stringCount: number,
): (number | 'x')[] {
  const normalizedHighToLow = getNormalizedTuning(tuningHighToLow, stringCount);
  // ChordCard draws strings from lowest (left) to highest (right)
  const tuningLowToHigh = [...normalizedHighToLow].reverse();
  const count = Math.max(4, Math.min(7, tuningLowToHigh.length));
  const strings = tuningLowToHigh.slice(0, count);

  const chordPcs = new Set(template.intervals.map((iv) => (rootPc + iv) % 12));
  const colorPc = template.colorInterval !== null ? (rootPc + template.colorInterval) % 12 : null;
  const fifthPc = (rootPc + 7) % 12;

  let bestScore = -Infinity;
  let bestFrets: (number | 'x')[] = Array.from({ length: count }, () => 'x');

  // Evaluate ergonomic 4-fret hand windows from open position up to fret 9
  const candidateWindows: Array<{ minFret: number; maxFret: number; allowOpen: boolean }> = [
    { minFret: 1, maxFret: 4, allowOpen: true },
    ...Array.from({ length: 9 }, (_, i) => ({
      minFret: i + 1,
      maxFret: i + 4,
      allowOpen: i === 0,
    })),
  ];

  for (const win of candidateWindows) {
    // Pick best chord-tone fret per string inside this window
    const candidate: (number | 'x')[] = Array.from({ length: count }, () => 'x');
    const chosenPcs: (number | null)[] = Array.from({ length: count }, () => null);

    // First find the lowest string that can play bassPc (or rootPc)
    let bassStringIdx = -1;
    for (let s = 0; s < Math.min(3, count); s++) {
      const openMidi = strings[s]!;
      let foundFret: number | null = null;
      if (win.allowOpen && openMidi % 12 === bassPc) {
        foundFret = 0;
      } else {
        for (let f = win.minFret; f <= win.maxFret; f++) {
          if ((openMidi + f) % 12 === bassPc) {
            foundFret = f;
            break;
          }
        }
      }
      if (foundFret !== null) {
        bassStringIdx = s;
        candidate[s] = foundFret;
        chosenPcs[s] = bassPc;
        break;
      }
    }

    // Fill remaining strings above bassStringIdx (or from string 0 if bass not found)
    const startIdx = bassStringIdx >= 0 ? bassStringIdx + 1 : 0;
    const usedPcs = new Set<number>(bassStringIdx >= 0 ? [bassPc] : []);

    for (let s = startIdx; s < count; s++) {
      const openMidi = strings[s]!;
      let bestStringFret: number | null = null;
      let bestStringFretScore = -Infinity;

      const fretsToTry: number[] = [];
      if (win.allowOpen) fretsToTry.push(0);
      for (let f = win.minFret; f <= win.maxFret; f++) fretsToTry.push(f);

      for (const f of fretsToTry) {
        const pc = (openMidi + f) % 12;
        if (!chordPcs.has(pc)) continue;

        let fScore = 10;
        if (!usedPcs.has(pc)) fScore += 18; // prioritize covering missing chord tones
        if (pc === colorPc && !usedPcs.has(pc)) fScore += 12;
        if (pc === rootPc) fScore += 6;
        if (f === 0) fScore += 10; // open strings are comfortable and resonant
        fScore -= (f - win.minFret) * 0.6;

        if (fScore > bestStringFretScore) {
          bestStringFretScore = fScore;
          bestStringFret = f;
        }
      }

      if (bestStringFret !== null) {
        candidate[s] = bestStringFret;
        const pc = (openMidi + bestStringFret) % 12;
        chosenPcs[s] = pc;
        usedPcs.add(pc);
      }
    }

    // Score the assembled voicing
    const soundedStrings = candidate.filter((f): f is number => typeof f === 'number');
    if (soundedStrings.length < Math.min(3, template.intervals.length)) continue;

    // Power chords ('5') sound cleanest on 2-3 bass strings
    if (template.suffix === '5' && count >= 5) {
      for (let s = Math.max(0, bassStringIdx) + 3; s < count; s++) {
        candidate[s] = 'x';
        chosenPcs[s] = null;
      }
    }

    const finalPcs = new Set<number>();
    let lowestPc: number | null = null;
    let firstSounded = -1;
    let lastSounded = -1;
    let mutedInsideCount = 0;
    const frettedPositions: number[] = [];

    for (let s = 0; s < count; s++) {
      const f = candidate[s]!;
      if (typeof f === 'number') {
        if (firstSounded === -1) {
          firstSounded = s;
          lowestPc = chosenPcs[s] ?? null;
        }
        lastSounded = s;
        if (chosenPcs[s] !== null) finalPcs.add(chosenPcs[s]!);
        if (f > 0) frettedPositions.push(f);
      }
    }
    for (let s = firstSounded + 1; s < lastSounded; s++) {
      if (candidate[s] === 'x') mutedInsideCount += 1;
    }

    let score = 0;
    if (lowestPc === bassPc) score += 42;
    else if (lowestPc === rootPc) score += 26;

    if (finalPcs.has(rootPc)) score += 24;
    if (colorPc !== null && finalPcs.has(colorPc)) score += 32;
    if (finalPcs.has(fifthPc)) score += 16;

    // Coverage of all required chord tones (crucial for 7th/maj7/add9)
    let covered = 0;
    for (const pc of chordPcs) {
      if (finalPcs.has(pc)) covered += 1;
    }
    score += (covered / chordPcs.size) * 28;

    // Ergonomics: prefer open/low neck positions, contiguous strings, compact finger stretch
    if (win.allowOpen) score += 14;
    score -= win.minFret * 2.4;
    score -= mutedInsideCount * 18;
    if (frettedPositions.length > 0) {
      const stretch = Math.max(...frettedPositions) - Math.min(...frettedPositions);
      if (stretch > 3) score -= (stretch - 3) * 25;
      score -= stretch * 2.0;
    }
    // Prefer fuller voicings on 6-string guitar (4-6 strings) except power chords
    const activeCount = candidate.filter((f) => typeof f === 'number').length;
    if (template.suffix !== '5') {
      score += activeCount * 2.5;
    }

    if (score > bestScore) {
      bestScore = score;
      bestFrets = candidate;
    }
  }

  return bestFrets;
}

/**
 * Extracts an actual played chord diagram from the selected track if it strums
 * at least 2 simultaneous strings inside the segment.
 */
function extractPlayedVoicing(
  trackSegmentNotes: NoteEvent[],
  stringCount: number,
): (number | 'x')[] | null {
  const valid = trackSegmentNotes.filter((n) => !n.isMuted);
  if (valid.length < 2) return null;

  // Look for the first simultaneous cluster (within 35 ms) with >= 2 distinct strings
  for (let i = 0; i < valid.length; i++) {
    const anchor = valid[i]!;
    const cluster = valid.filter((n) => Math.abs(n.startMs - anchor.startMs) <= 35);
    const distinctStrings = new Set(cluster.map((n) => n.stringIndex));
    if (distinctStrings.size >= 2) {
      const count = Math.max(4, Math.min(7, stringCount));
      const frets: (number | 'x')[] = Array.from({ length: count }, () => 'x');
      for (const n of cluster) {
        const diagIdx = count - 1 - n.stringIndex;
        if (diagIdx >= 0 && diagIdx < count) {
          frets[diagIdx] = n.fret;
        }
      }
      return frets;
    }
  }

  return null;
}

interface HarmonicMatch {
  rootPc: number;
  bassPc: number;
  template: ChordTemplate;
  name: string;
  score: number;
}

/**
 * Matches a weighted 12-dimensional pitch-class energy vector `energy[0..11]`
 * against all 12 × |CHORD_TEMPLATES| mathematical interval templates.
 */
export function matchChordFromVector(
  energy: number[],
  bassEnergy: number[],
  key: KeyEstimate,
  previousChordName: string | null,
): HarmonicMatch | null {
  let totalEnergy = 0;
  let activePitchClasses = 0;
  for (let pc = 0; pc < 12; pc++) {
    const val = energy[pc] ?? 0;
    totalEnergy += val;
    if (val > 0) activePitchClasses += 1;
  }

  if (totalEnergy <= 1e-6 || activePitchClasses < 2) {
    return null;
  }

  // Find strongest bass pitch class
  let totalBass = 0;
  let dominantBassPc = -1;
  let maxBassVal = 0;
  for (let pc = 0; pc < 12; pc++) {
    const bVal = bassEnergy[pc] ?? 0;
    totalBass += bVal;
    if (bVal > maxBassVal) {
      maxBassVal = bVal;
      dominantBassPc = pc;
    }
  }

  let best: HarmonicMatch | null = null;

  for (let root = 0; root < 12; root++) {
    const rootEnergy = (energy[root] ?? 0) / totalEnergy;
    if (rootEnergy < 0.06) continue; // root must actually sound in the harmony

    for (const template of CHORD_TEMPLATES) {
      let weightedMatch = 0;
      let templateNormSq = 0;
      let explainedEnergy = 0;
      let tonesPresent = 0;
      let allDiatonic = true;

      for (let i = 0; i < template.intervals.length; i++) {
        const pc = (root + template.intervals[i]!) % 12;
        const w = template.weights[i]!;
        const e = (energy[pc] ?? 0) / totalEnergy;
        weightedMatch += e * w;
        templateNormSq += w * w;
        explainedEnergy += e;
        if (e > 0.04) tonesPresent += 1;
        if (!key.scalePcs.has(pc)) allDiatonic = false;
      }

      // Require at least 2 distinct chord tones (and >= 3 for 4-note chords)
      const minRequired = template.intervals.length >= 4 ? 3 : 2;
      if (tonesPresent < minRequired) continue;

      const normalizedDot = weightedMatch / Math.sqrt(templateNormSq);
      const unexplainedEnergy = Math.max(0, 1 - explainedEnergy);

      let score =
        normalizedDot * 1.15 +
        explainedEnergy * 0.55 -
        unexplainedEnergy * 0.65 -
        template.complexityPenalty;

      // Strong bonus when bass note confirms the chord root
      const bassShare = totalBass > 0 ? (bassEnergy[root] ?? 0) / totalBass : 0;
      if (root === dominantBassPc && bassShare >= 0.35) {
        score += 0.28;
      } else if (bassShare > 0.15) {
        score += 0.12;
      }

      // Diatonic key consistency bonus
      if (allDiatonic) {
        score += 0.08;
      }

      // Build chord name (including slash bass when inversion is clearly played by bass)
      const rootName = pitchClassName(root, key.useFlats);
      let chordName = `${rootName}${template.suffix}`;
      let effectiveBassPc = root;

      if (
        template.suffix !== '5' &&
        dominantBassPc >= 0 &&
        dominantBassPc !== root &&
        totalBass > 0 &&
        maxBassVal / totalBass >= 0.48
      ) {
        const bassInterval = (dominantBassPc - root + 12) % 12;
        if (template.intervals.includes(bassInterval)) {
          chordName = `${chordName}/${pitchClassName(dominantBassPc, key.useFlats)}`;
          effectiveBassPc = dominantBassPc;
          score += 0.14;
        }
      }

      // Temporal continuity bonus to avoid jitter on brief passing tones
      if (previousChordName && chordName === previousChordName) {
        score += 0.06;
      }

      if (!best || score > best.score) {
        best = {
          rootPc: root,
          bassPc: effectiveBassPc,
          template,
          name: chordName,
          score,
        };
      }
    }
  }

  return best && best.score > 0.25 ? best : null;
}

/**
 * Resolves real accompaniment chords across the song:
 * 1. Prioritizes explicit chords annotated in the `.gp` file (`beat.chord`).
 * 2. Otherwise performs full-band mathematical harmonic analysis in Z_12 (combining
 *    bass, rhythm guitars, keyboards, and melodic tracks weighted by duration, metric
 *    beat strength, and bass register, guided by Krumhansl-Schmuckler key estimation).
 * 3. Generates exact played diagrams or mathematically solved playable voicings for
 *    the active track's real tuning.
 */
export function resolveTrackChords(
  annotatedChords: ChordEvent[],
  trackNotes: NoteEvent[],
  allTracks: TrackInfo[],
  allNotesByTrack: Record<number, NoteEvent[]>,
  measures: MeasureInfo[],
  activeTrack: TrackInfo,
): ChordEvent[] {
  // Collect all pitched notes across the entire band (ignoring drums/percussion)
  const bandNotes: FullBandNote[] = [];
  for (const track of allTracks) {
    if (track.instrument === 'Percussion') continue;
    const notes = allNotesByTrack[track.index] ?? [];
    for (const note of notes) {
      if (!note.isMuted) {
        bandNotes.push({ note, instrument: track.instrument });
      }
    }
  }

  const globalKey = estimateGlobalKey(bandNotes);

  // Index explicit GP chord annotations by measure
  const explicitByMeasure = new Map<number, ChordEvent[]>();
  for (const chord of annotatedChords) {
    const list = explicitByMeasure.get(chord.measureIndex) ?? [];
    list.push(chord);
    explicitByMeasure.set(chord.measureIndex, list);
  }

  // Group band notes and selected-track notes by measure for fast O(1) lookup
  const bandByMeasure = new Map<number, FullBandNote[]>();
  for (const item of bandNotes) {
    const list = bandByMeasure.get(item.note.measureIndex) ?? [];
    list.push(item);
    bandByMeasure.set(item.note.measureIndex, list);
  }

  const trackByMeasure = new Map<number, NoteEvent[]>();
  for (const note of trackNotes) {
    const list = trackByMeasure.get(note.measureIndex) ?? [];
    list.push(note);
    trackByMeasure.set(note.measureIndex, list);
  }

  const resolved: ChordEvent[] = [];
  let lastChordName: string | null = null;

  for (const measure of measures) {
    const explicit = explicitByMeasure.get(measure.index);
    if (explicit && explicit.length > 0) {
      for (const ch of explicit) {
        resolved.push(ch);
        lastChordName = ch.name;
      }
      continue;
    }

    const measureBandNotes = bandByMeasure.get(measure.index);
    if (!measureBandNotes || measureBandNotes.length === 0) {
      continue;
    }

    const measureTrackNotes = trackByMeasure.get(measure.index) ?? [];
    const measureDuration = Math.max(1, measure.endMs - measure.startMs);

    // Split 4/4+ measures into 2 harmonic halves (beat 1 & beat 3) to catch mid-bar chord changes
    const subCount = measure.numerator >= 4 ? 2 : 1;
    const subDuration = measureDuration / subCount;

    for (let sub = 0; sub < subCount; sub++) {
      const segStart = measure.startMs + sub * subDuration;
      const segEnd = segStart + subDuration;

      const energy = Array.from({ length: 12 }, () => 0);
      const bassEnergy = Array.from({ length: 12 }, () => 0);

      for (const { note, instrument } of measureBandNotes) {
        const noteEnd = note.startMs + note.durationMs;
        const overlap = Math.min(noteEnd, segEnd) - Math.max(note.startMs, segStart);
        if (overlap <= 0) continue;

        const durationWeight = Math.min(1.5, overlap / Math.max(1, subDuration));

        // Metric beat-strength bonus: strong beats carry harmonic identity
        const beatPos = ((note.startMs - measure.startMs) / measureDuration) * measure.numerator;
        const distFromBeat = Math.abs(beatPos - Math.round(beatPos));
        const isStrongBeat =
          distFromBeat < 0.12 && (Math.round(beatPos) === 0 || Math.round(beatPos) === 2);
        const metricWeight = isStrongBeat ? 1.35 : distFromBeat < 0.12 ? 1.12 : 0.82;

        // Instrument role weight
        const instWeight =
          instrument === 'Bass'
            ? 1.55
            : instrument === 'Piano' || instrument === 'Strings' || instrument === 'Synth'
              ? 1.35
              : 1.15;

        const totalWeight = durationWeight * metricWeight * instWeight;
        const pc = ((note.midiPitch % 12) + 12) % 12;
        energy[pc] = (energy[pc] ?? 0) + totalWeight;

        // Low register / bass track strongly anchors root & slash-chord bass,
        // weighted exponentially by lower MIDI pitch so the physically lowest note wins
        if (instrument === 'Bass' || note.midiPitch <= 55) {
          const pitchDepthWeight = Math.pow(0.88, Math.max(0, note.midiPitch - 28));
          bassEnergy[pc] =
            (bassEnergy[pc] ?? 0) +
            totalWeight * pitchDepthWeight * (instrument === 'Bass' ? 2.0 : 1.0);
        }
      }

      const match = matchChordFromVector(energy, bassEnergy, globalKey, lastChordName);
      if (!match) continue;

      // Avoid duplicate chord event on second half if harmony didn't change
      if (sub > 0 && match.name === lastChordName) {
        continue;
      }

      const segTrackNotes = measureTrackNotes.filter(
        (n) => n.startMs < segEnd && n.startMs + n.durationMs > segStart,
      );
      const playedFrets = extractPlayedVoicing(segTrackNotes, activeTrack.stringCount);
      const frets =
        playedFrets ??
        solvePlayableVoicing(
          match.rootPc,
          match.bassPc,
          match.template,
          activeTrack.tuning,
          activeTrack.stringCount,
        );

      resolved.push({
        name: match.name,
        measureIndex: measure.index,
        startMs: segStart,
        frets,
      });
      lastChordName = match.name;
    }
  }

  resolved.sort((a, b) => a.startMs - b.startMs);
  return resolved;
}

export function findChordAtMs(chords: ChordEvent[], currentMs: number): ChordEvent | null {
  if (chords.length === 0) return null;

  let low = 0;
  let high = chords.length - 1;
  let result = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if ((chords[mid]?.startMs ?? 0) <= currentMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result >= 0 ? (chords[result] ?? null) : (chords[0] ?? null);
}
