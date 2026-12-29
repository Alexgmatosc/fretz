import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../engine/types';
import {
  BASS_TUNING_PRESETS,
  GUITAR_TUNING_PRESETS,
  computeTuningPitchShift,
  findTuningPresetById,
  isValidFourFingerVoicing,
  remapNotesToTuning,
  suggestOptimalCapo,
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

  it('replaces impossible transposed open chords with natural barre/open shapes (Em -> Dm, G -> F)', () => {
    // Open G chord (3 2 0 0 0 3) shifted -2 semitones -> F major ({F=5, A=9, C=0}, root F)
    const gOpen = [
      makeNote({ id: 'g1', stringIndex: 5, fret: 3, midiPitch: 43, startMs: 0 }),
      makeNote({ id: 'g2', stringIndex: 4, fret: 2, midiPitch: 47, startMs: 0 }),
      makeNote({ id: 'g3', stringIndex: 3, fret: 0, midiPitch: 50, startMs: 0 }),
      makeNote({ id: 'g4', stringIndex: 2, fret: 0, midiPitch: 55, startMs: 0 }),
      makeNote({ id: 'g5', stringIndex: 1, fret: 0, midiPitch: 59, startMs: 0 }),
      makeNote({ id: 'g6', stringIndex: 0, fret: 3, midiPitch: 67, startMs: 0 }),
    ];

    const fRes = remapNotesToTuning(gOpen, eStd, -2);
    const fFretted = fRes.notes.map((n) => n.fret).filter((f) => f > 0);
    const fSpan = fFretted.length > 0 ? Math.max(...fFretted) - Math.min(...fFretted) : 0;
    expect(fSpan).toBeLessThanOrEqual(3); // Playable barre F chord (span 2), never an impossible stretch!
    expect(new Set(fRes.notes.map((n) => n.stringIndex)).size).toBe(fRes.notes.length);
    const fPcs = new Set(fRes.notes.map((n) => n.midiPitch % 12));
    expect(fPcs).toEqual(new Set([5, 9, 0])); // F, A, C
    for (const n of fRes.notes) {
      expect(eStd[n.stringIndex]! + n.fret).toBe(n.midiPitch);
    }

    // Open Em chord (0 2 2 0 0 0) shifted -2 semitones -> Dm ({D=2, F=5, A=9}, root D)
    const emOpen = [
      makeNote({ id: 'e1', stringIndex: 5, fret: 0, midiPitch: 40, startMs: 0 }),
      makeNote({ id: 'e2', stringIndex: 4, fret: 2, midiPitch: 47, startMs: 0 }),
      makeNote({ id: 'e3', stringIndex: 3, fret: 2, midiPitch: 52, startMs: 0 }),
      makeNote({ id: 'e4', stringIndex: 2, fret: 0, midiPitch: 55, startMs: 0 }),
      makeNote({ id: 'e5', stringIndex: 1, fret: 0, midiPitch: 59, startMs: 0 }),
      makeNote({ id: 'e6', stringIndex: 0, fret: 0, midiPitch: 64, startMs: 0 }),
    ];

    const dmRes = remapNotesToTuning(emOpen, eStd, -2);
    const dmFretted = dmRes.notes.map((n) => n.fret).filter((f) => f > 0);
    const dmSpan = dmFretted.length > 0 ? Math.max(...dmFretted) - Math.min(...dmFretted) : 0;
    expect(dmSpan).toBeLessThanOrEqual(3); // Playable Dm shape
    expect(new Set(dmRes.notes.map((n) => n.stringIndex)).size).toBe(dmRes.notes.length);
    const dmPcs = new Set(dmRes.notes.map((n) => n.midiPitch % 12));
    expect(dmPcs).toEqual(new Set([2, 5, 9])); // D, F, A
    for (const n of dmRes.notes) {
      expect(eStd[n.stringIndex]! + n.fret).toBe(n.midiPitch);
    }
  });

  it('validates 4-finger and physical barre rules via isValidFourFingerVoicing', () => {
    // Standard F major barre (1 3 3 2 1 1): 6 fretted notes, index barres fret 1, 3 remaining fingers
    expect(
      isValidFourFingerVoicing([
        { stringIndex: 5, fret: 1 },
        { stringIndex: 4, fret: 3 },
        { stringIndex: 3, fret: 3 },
        { stringIndex: 2, fret: 2 },
        { stringIndex: 1, fret: 1 },
        { stringIndex: 0, fret: 1 },
      ]),
    ).toEqual({ valid: true, isBarre: true });

    // Invalid barre: high e (stringIndex 0) is open while barre is on fret 2 from low E (stringIndex 5)
    expect(
      isValidFourFingerVoicing([
        { stringIndex: 5, fret: 2 },
        { stringIndex: 4, fret: 4 },
        { stringIndex: 3, fret: 4 },
        { stringIndex: 2, fret: 3 },
        { stringIndex: 1, fret: 2 },
        { stringIndex: 0, fret: 0 },
      ]),
    ).toEqual({ valid: false, isBarre: true });

    // Invalid 5-finger chord: 4 notes strictly above minFret + 1 barre = 5 fingers needed
    expect(
      isValidFourFingerVoicing([
        { stringIndex: 5, fret: 1 },
        { stringIndex: 4, fret: 2 },
        { stringIndex: 3, fret: 3 },
        { stringIndex: 2, fret: 4 },
        { stringIndex: 1, fret: 5 },
      ]),
    ).toEqual({ valid: false, isBarre: true });

    // 4 fretted notes (Cadd9 x 3 2 0 3 3) fits without barre
    expect(
      isValidFourFingerVoicing([
        { stringIndex: 4, fret: 3 },
        { stringIndex: 3, fret: 2 },
        { stringIndex: 2, fret: 0 },
        { stringIndex: 1, fret: 3 },
        { stringIndex: 0, fret: 3 },
      ]),
    ).toEqual({ valid: true, isBarre: false });
  });

  it('suggests optimal capo for barre-heavy transposed songs and 0 for open/bass songs', () => {
    const bass4 = BASS_TUNING_PRESETS.find((p) => p.id === 'bass-e-std-4')!.tuning;
    // Easy open E minor / G chord progression in E Standard
    const openSong = [
      makeNote({ id: 'o1', stringIndex: 5, fret: 0, midiPitch: 40, startMs: 0 }),
      makeNote({ id: 'o2', stringIndex: 4, fret: 2, midiPitch: 47, startMs: 0 }),
      makeNote({ id: 'o3', stringIndex: 3, fret: 2, midiPitch: 52, startMs: 0 }),
      makeNote({ id: 'o4', stringIndex: 2, fret: 0, midiPitch: 55, startMs: 0 }),
      makeNote({ id: 'o5', stringIndex: 1, fret: 0, midiPitch: 59, startMs: 0 }),
      makeNote({ id: 'o6', stringIndex: 0, fret: 0, midiPitch: 64, startMs: 0 }),
    ];

    // Already open in E Standard -> no capo needed
    expect(suggestOptimalCapo(openSong, eStd, 0)).toBe(0);
    // Bass never uses capo
    expect(suggestOptimalCapo(openSong, bass4, 2)).toBe(0);

    // Same open song shifted +2 semitones (now F#m barre chord 2 4 4 2 2 2) -> Capo 2 restores open Em!
    const suggested = suggestOptimalCapo(openSong, eStd, 2);
    expect(suggested).toBe(2);

    const withCapo = remapNotesToTuning(openSong, eStd, 2, { capoFret: suggested });
    expect(withCapo.capoFret).toBe(2);
    expect(withCapo.openVoicingRatio).toBeGreaterThan(0.5);
    expect(withCapo.barreChordCount).toBe(0);
    // Every note must sit at physical fret >= capoFret and preserve real sounding MIDI pitch
    for (const n of withCapo.notes) {
      expect(n.fret).toBeGreaterThanOrEqual(suggested);
      expect(eStd[n.stringIndex]! + n.fret).toBe(n.midiPitch);
    }
  });

  it('preserves full chord clusters when sampling >300 notes in suggestOptimalCapo', () => {
    // 64 full 6-string F#m / Bm / G#m barre chords (= 384 notes > 240)
    // With Capo 2 in E Standard, F#m (2 4 4 2 2 2) becomes open Em (0 2 2 0 0 0)
    const fSharpMinor = [
      { s: 5, f: 2, m: 42 },
      { s: 4, f: 4, m: 49 },
      { s: 3, f: 4, m: 54 },
      { s: 2, f: 2, m: 57 },
      { s: 1, f: 2, m: 61 },
      { s: 0, f: 2, m: 66 },
    ];
    const bMinorBarre = [
      { s: 4, f: 2, m: 47 },
      { s: 3, f: 4, m: 54 },
      { s: 2, f: 4, m: 59 },
      { s: 1, f: 3, m: 62 },
      { s: 0, f: 2, m: 66 },
    ];

    const longSong: NoteEvent[] = [];
    for (let bar = 0; bar < 64; bar++) {
      const shape = bar % 2 === 0 ? fSharpMinor : bMinorBarre;
      const startMs = bar * 500;
      for (let i = 0; i < shape.length; i++) {
        const pt = shape[i]!;
        longSong.push(
          makeNote({
            id: `b${bar}-n${i}`,
            measureIndex: bar,
            stringIndex: pt.s,
            fret: pt.f,
            midiPitch: pt.m,
            startMs,
          }),
        );
      }
    }

    expect(longSong.length).toBeGreaterThan(300);
    expect(suggestOptimalCapo(longSong, eStd, 0)).toBe(2);
  });
});
