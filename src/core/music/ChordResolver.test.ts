import { describe, expect, it } from 'vitest';
import type { ChordEvent, MeasureInfo, NoteEvent, TrackInfo } from '../engine/types';
import { findChordAtMs, resolveTrackChords } from './ChordResolver';

function makeNote(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    id: 'n',
    trackIndex: 0,
    measureIndex: 0,
    stringIndex: 5,
    fret: 0,
    midiPitch: 40,
    noteName: 'E2',
    startMs: 0,
    durationMs: 1000,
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

const GUITAR_TRACK: TrackInfo = {
  index: 0,
  name: 'Guitar',
  instrument: 'Guitar',
  stringCount: 6,
  tuning: [64, 59, 55, 50, 45, 40],
  volume: 1,
  isMuted: false,
  isSolo: false,
};

const MEASURES: MeasureInfo[] = [
  { index: 0, startTick: 0, endTick: 3840, startMs: 0, endMs: 2000, numerator: 4, denominator: 4 },
  {
    index: 1,
    startTick: 3840,
    endTick: 7680,
    startMs: 2000,
    endMs: 4000,
    numerator: 4,
    denominator: 4,
  },
];

describe('ChordResolver', () => {
  it('prioritizes explicit .gp annotated chords over harmonic inference', () => {
    const annotated: ChordEvent[] = [
      { name: 'Em9', measureIndex: 0, startMs: 0, frets: [0, 2, 4, 0, 0, 0] },
    ];
    const trackNotes = [
      makeNote({ id: '1', measureIndex: 0, stringIndex: 5, fret: 0, midiPitch: 40, startMs: 0 }),
      makeNote({ id: '2', measureIndex: 0, stringIndex: 2, fret: 0, midiPitch: 55, startMs: 0 }),
    ];

    const resolved = resolveTrackChords(
      annotated,
      trackNotes,
      [GUITAR_TRACK],
      { 0: trackNotes },
      [MEASURES[0]!],
      GUITAR_TRACK,
    );

    expect(resolved).toHaveLength(1);
    expect(resolved[0]!.name).toBe('Em9');
    expect(resolved[0]!.frets).toEqual([0, 2, 4, 0, 0, 0]);
  });

  it('infers Em and C major chords accurately from full-band MIDI pitches', () => {
    const emNotes = [
      makeNote({
        id: 'e1',
        measureIndex: 0,
        stringIndex: 5,
        fret: 0,
        midiPitch: 40,
        startMs: 0,
        durationMs: 1900,
      }),
      makeNote({
        id: 'e2',
        measureIndex: 0,
        stringIndex: 4,
        fret: 2,
        midiPitch: 47,
        startMs: 0,
        durationMs: 1900,
      }),
      makeNote({
        id: 'e3',
        measureIndex: 0,
        stringIndex: 3,
        fret: 2,
        midiPitch: 52,
        startMs: 0,
        durationMs: 1900,
      }),
      makeNote({
        id: 'e4',
        measureIndex: 0,
        stringIndex: 2,
        fret: 0,
        midiPitch: 55,
        startMs: 0,
        durationMs: 1900,
      }),
      makeNote({
        id: 'e5',
        measureIndex: 0,
        stringIndex: 1,
        fret: 0,
        midiPitch: 59,
        startMs: 0,
        durationMs: 1900,
      }),
    ];
    const cNotes = [
      makeNote({
        id: 'c1',
        measureIndex: 1,
        stringIndex: 4,
        fret: 3,
        midiPitch: 48,
        startMs: 2000,
        durationMs: 1900,
      }),
      makeNote({
        id: 'c2',
        measureIndex: 1,
        stringIndex: 3,
        fret: 2,
        midiPitch: 52,
        startMs: 2000,
        durationMs: 1900,
      }),
      makeNote({
        id: 'c3',
        measureIndex: 1,
        stringIndex: 2,
        fret: 0,
        midiPitch: 55,
        startMs: 2000,
        durationMs: 1900,
      }),
      makeNote({
        id: 'c4',
        measureIndex: 1,
        stringIndex: 1,
        fret: 1,
        midiPitch: 60,
        startMs: 2000,
        durationMs: 1900,
      }),
    ];

    const allNotes = [...emNotes, ...cNotes];
    const resolved = resolveTrackChords(
      [],
      allNotes,
      [GUITAR_TRACK],
      { 0: allNotes },
      MEASURES,
      GUITAR_TRACK,
    );

    const bar0Chord = findChordAtMs(resolved, 200);
    const bar1Chord = findChordAtMs(resolved, 2200);
    expect(bar0Chord?.name).toBe('Em');
    expect(bar1Chord?.name).toBe('C');
  });

  it('resolves power chords cleanly without bogus slash inversions', () => {
    const a5Notes = [
      makeNote({
        id: 'a1',
        measureIndex: 0,
        stringIndex: 4,
        fret: 0,
        midiPitch: 45,
        startMs: 0,
        durationMs: 1800,
      }),
      makeNote({
        id: 'a2',
        measureIndex: 0,
        stringIndex: 3,
        fret: 2,
        midiPitch: 52,
        startMs: 0,
        durationMs: 1800,
      }),
      makeNote({
        id: 'a3',
        measureIndex: 0,
        stringIndex: 2,
        fret: 2,
        midiPitch: 57,
        startMs: 0,
        durationMs: 1800,
      }),
    ];

    const resolved = resolveTrackChords(
      [],
      a5Notes,
      [GUITAR_TRACK],
      { 0: a5Notes },
      [MEASURES[0]!],
      GUITAR_TRACK,
    );

    expect(resolved[0]?.name).toBe('A5');
  });
});
