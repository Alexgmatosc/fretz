import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../engine/types';
import {
  BASS_TUNING_PRESETS,
  GUITAR_TUNING_PRESETS,
  computeTuningPitchShift,
  findTuningPresetById,
  remapNotesToTuning,
} from './TuningRemapper';

function makeNote(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    id: 'n1',
    trackIndex: 0,
    measureIndex: 0,
    stringIndex: 5,
    fret: 0,
    midiPitch: 40,
    noteName: 'E2',
    startMs: 0,
    durationMs: 250,
    finger: 0,
    isMuted: false,
    isSlide: false,
    slideTargetFret: null,
    isBend: false,
    bendQuarterTones: 0,
    bendCurve: [],
    isHammerOn: false,
    isPullOff: false,
    hammerPullTargetFret: null,
    isHammerPullDest: false,
    isVibrato: false,
    isPalmMute: false,
    isHarmonic: false,
    isLetRing: false,
    isGhost: false,
    ...overrides,
  };
}

describe('TuningRemapper', () => {
  const eStd = findTuningPresetById('e-std-6')!.tuning;
  const dropD = findTuningPresetById('drop-d-6')!.tuning;
  const dStd = findTuningPresetById('d-std-6')!.tuning;

  it('computes pitch shift delta between standard tunings', () => {
    expect(computeTuningPitchShift(dStd, eStd, 6)).toBe(2);
    expect(computeTuningPitchShift(eStd, dStd, 6)).toBe(-2);
    expect(computeTuningPitchShift(dropD, eStd, 6)).toBe(0); // median of 5 unchanged strings is 0
  });

  it('remaps Drop D -> E Standard and shifts out-of-range low D2 (+12 st) to D3', () => {
    const notes = [
      makeNote({ id: 'd2', stringIndex: 5, fret: 0, midiPitch: 38, startMs: 0 }), // low D2 (< E2=40)
      makeNote({ id: 'a2', stringIndex: 4, fret: 0, midiPitch: 45, startMs: 300 }), // A2 fits natively
      makeNote({ id: 'd3', stringIndex: 3, fret: 0, midiPitch: 50, startMs: 600 }), // D3 fits natively
    ];

    const res = remapNotesToTuning(notes, eStd, 0);
    expect(res.octaveShiftedCount).toBe(1);
    expect(res.notes[0]!.midiPitch).toBe(50); // D2 -> D3 (+12)
    expect(res.notes[0]!.fret).toBeGreaterThanOrEqual(0);
    expect(eStd[res.notes[0]!.stringIndex]! + res.notes[0]!.fret).toBe(50);

    expect(res.notes[1]!.midiPitch).toBe(45);
    expect(eStd[res.notes[1]!.stringIndex]! + res.notes[1]!.fret).toBe(45);

    expect(res.notes[2]!.midiPitch).toBe(50);
    expect(eStd[res.notes[2]!.stringIndex]! + res.notes[2]!.fret).toBe(50);
  });

  it('translates song pitch shift (-12..+12 st) onto frets with automatic octave fallback', () => {
    const notes = [
      makeNote({ id: 'e2', stringIndex: 5, fret: 0, midiPitch: 40, startMs: 0 }),
      makeNote({ id: 'g3', stringIndex: 2, fret: 0, midiPitch: 55, startMs: 400 }),
    ];

    const up2 = remapNotesToTuning(notes, eStd, 2);
    expect(up2.octaveShiftedCount).toBe(0);
    expect(up2.notes[0]!.midiPitch).toBe(42); // F#2
    expect(eStd[up2.notes[0]!.stringIndex]! + up2.notes[0]!.fret).toBe(42);
    expect(up2.notes[1]!.midiPitch).toBe(57); // A3

    const down3 = remapNotesToTuning(notes, eStd, -3);
    expect(down3.octaveShiftedCount).toBe(1); // E2 - 3 = C#2 (37) < 40 -> +12 = C#3 (49)
    expect(down3.notes[0]!.midiPitch).toBe(49);
    expect(eStd[down3.notes[0]!.stringIndex]! + down3.notes[0]!.fret).toBe(49);
    expect(down3.notes[1]!.midiPitch).toBe(52); // E3

    const up12 = remapNotesToTuning(notes, eStd, 12);
    expect(up12.notes[0]!.midiPitch).toBe(52);
    expect(up12.notes[1]!.midiPitch).toBe(67);
  });

  it('prevents string collisions on simultaneous chord notes', () => {
    // Full E minor open chord at startMs = 0
    const chord = [
      makeNote({ id: 'c1', stringIndex: 5, fret: 0, midiPitch: 40, startMs: 0 }),
      makeNote({ id: 'c2', stringIndex: 4, fret: 2, midiPitch: 47, startMs: 0 }),
      makeNote({ id: 'c3', stringIndex: 3, fret: 2, midiPitch: 52, startMs: 0 }),
      makeNote({ id: 'c4', stringIndex: 2, fret: 0, midiPitch: 55, startMs: 0 }),
      makeNote({ id: 'c5', stringIndex: 1, fret: 0, midiPitch: 59, startMs: 0 }),
      makeNote({ id: 'c6', stringIndex: 0, fret: 0, midiPitch: 64, startMs: 0 }),
    ];

    const res = remapNotesToTuning(chord, dStd, 0);
    const assignedStrings = new Set(res.notes.map((n) => n.stringIndex));
    expect(assignedStrings.size).toBe(6);
    for (const n of res.notes) {
      expect(n.fret).toBeGreaterThanOrEqual(0);
      expect(n.fret).toBeLessThanOrEqual(22);
      expect(dStd[n.stringIndex]! + n.fret).toBe(n.midiPitch);
    }
  });

  it('keeps slideTargetFret and hammerPullTargetFret coherent after remapping', () => {
    const notes = [
      makeNote({
        id: 's1',
        stringIndex: 3,
        fret: 5,
        midiPitch: 55,
        startMs: 0,
        isSlide: true,
        slideTargetFret: 7,
      }),
      makeNote({
        id: 's2',
        stringIndex: 3,
        fret: 7,
        midiPitch: 57,
        startMs: 300,
        isHammerOn: true,
        hammerPullTargetFret: 9,
      }),
      makeNote({
        id: 's3',
        stringIndex: 3,
        fret: 9,
        midiPitch: 59,
        startMs: 600,
      }),
    ];

    const res = remapNotesToTuning(notes, dStd, 0);
    const [n1, n2, n3] = res.notes;
    expect(n1!.stringIndex).toBe(n2!.stringIndex);
    expect(n2!.stringIndex).toBe(n3!.stringIndex);
    expect(n1!.slideTargetFret).toBe(n2!.fret);
    expect(n2!.hammerPullTargetFret).toBe(n3!.fret);
    expect(n2!.isHammerOn).toBe(true);
    expect(n2!.isPullOff).toBe(false);
  });

  it('supports 4-string and 5-string bass remapping cleanly', () => {
    const bass4 = BASS_TUNING_PRESETS.find((p) => p.id === 'bass-e-std-4')!.tuning; // [43, 38, 33, 28]
    const bass5 = BASS_TUNING_PRESETS.find((p) => p.id === 'bass-b-std-5')!.tuning; // [43, 38, 33, 28, 23]
    expect(GUITAR_TUNING_PRESETS.length).toBeGreaterThan(0);

    // 5-string low B0 (23) remapped onto 4-string E standard (min 28) -> shifts +12 to B1 (35)
    const bassNotes = [
      makeNote({ id: 'b0', stringIndex: 4, fret: 0, midiPitch: 23, startMs: 0 }),
      makeNote({ id: 'e1', stringIndex: 3, fret: 0, midiPitch: 28, startMs: 400 }),
    ];

    const on4 = remapNotesToTuning(bassNotes, bass4, 0);
    expect(on4.targetStringCount).toBe(4);
    expect(on4.octaveShiftedCount).toBe(1);
    expect(on4.notes[0]!.midiPitch).toBe(35);
    expect(bass4[on4.notes[0]!.stringIndex]! + on4.notes[0]!.fret).toBe(35);

    const on5 = remapNotesToTuning(bassNotes, bass5, 0);
    expect(on5.targetStringCount).toBe(5);
    expect(on5.octaveShiftedCount).toBe(0);
    expect(on5.notes[0]!.midiPitch).toBe(23);
    expect(on5.notes[0]!.stringIndex).toBe(4);
    expect(on5.notes[0]!.fret).toBe(0);
  });

  it('keeps Drop D power chord (D2-A2-D3) ergonomically playable when remapped to E Standard', () => {
    const powerChord = [
      makeNote({ id: 'pc1', stringIndex: 5, fret: 0, midiPitch: 38, startMs: 0 }), // D2 (below E2)
      makeNote({ id: 'pc2', stringIndex: 4, fret: 0, midiPitch: 45, startMs: 0 }), // A2
      makeNote({ id: 'pc3', stringIndex: 3, fret: 0, midiPitch: 50, startMs: 0 }), // D3
    ];

    const res = remapNotesToTuning(powerChord, eStd, 0);
    const uniqueStrings = new Set(res.notes.map((n) => n.stringIndex));
    expect(uniqueStrings.size).toBe(3);

    const fretted = res.notes.map((n) => n.fret).filter((f) => f > 0);
    const span = fretted.length > 0 ? Math.max(...fretted) - Math.min(...fretted) : 0;
    expect(span).toBeLessThanOrEqual(4);
    // Every note must match its pitch class (D=2, A=9) on E Standard
    for (const n of res.notes) {
      expect(eStd[n.stringIndex]! + n.fret).toBe(n.midiPitch);
    }
    expect(res.notes.map((n) => n.midiPitch % 12).sort((a, b) => a - b)).toEqual([2, 2, 9]);
  });

  it('shifts chord octaves to avoid physically impossible hand stretches (> 4 frets)', () => {
    // Artificial wide-interval cluster in E Standard: E2 (40) + B4 (71) -> impossible on lower frets
    const wideChord = [
      makeNote({ id: 'w1', stringIndex: 5, fret: 0, midiPitch: 40, startMs: 0 }),
      makeNote({ id: 'w2', stringIndex: 0, fret: 7, midiPitch: 71, startMs: 0 }),
    ];

    // Transposed down 1 semitone (Eb2=39, Bb4=70) so open strings are gone and naive placement stretches 6+ frets
    const res = remapNotesToTuning(wideChord, eStd, -1);
    const uniqueStrings = new Set(res.notes.map((n) => n.stringIndex));
    expect(uniqueStrings.size).toBe(2);

    const fretted = res.notes.map((n) => n.fret).filter((f) => f > 0);
    const span = fretted.length > 0 ? Math.max(...fretted) - Math.min(...fretted) : 0;
    expect(span).toBeLessThanOrEqual(4);
    for (const n of res.notes) {
      expect(eStd[n.stringIndex]! + n.fret).toBe(n.midiPitch);
    }
  });
});
