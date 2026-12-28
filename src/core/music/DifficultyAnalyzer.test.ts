import { describe, expect, it } from 'vitest';
import type { MeasureInfo, NoteEvent } from '../engine/types';
import {
  analyzeTrackDifficulty,
  createGradientPaletteScratch,
  sampleDifficultyBgColor,
  sampleDifficultyGradient,
  scoreChordCluster,
} from './DifficultyAnalyzer';

function makeNote(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    id: `n-${Math.random().toString(36).slice(2, 8)}`,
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

function makeMeasure(index: number, startMs: number, endMs: number): MeasureInfo {
  return {
    index,
    startTick: index * 3840,
    endTick: (index + 1) * 3840,
    startMs,
    endMs,
    numerator: 4,
    denominator: 4,
  };
}

describe('DifficultyAnalyzer', () => {
  it('scores power chords and classic open chords much lower than wide closed chords', () => {
    const powerChord = scoreChordCluster({
      startMs: 0,
      notes: [
        makeNote({ stringIndex: 5, fret: 5 }),
        makeNote({ stringIndex: 4, fret: 7 }),
        makeNote({ stringIndex: 3, fret: 7 }),
      ],
    });

    const openEm = scoreChordCluster({
      startMs: 0,
      notes: [
        makeNote({ stringIndex: 5, fret: 0 }),
        makeNote({ stringIndex: 4, fret: 2 }),
        makeNote({ stringIndex: 3, fret: 2 }),
        makeNote({ stringIndex: 2, fret: 0 }),
        makeNote({ stringIndex: 1, fret: 0 }),
        makeNote({ stringIndex: 0, fret: 0 }),
      ],
    });

    const wideStretchChord = scoreChordCluster({
      startMs: 0,
      notes: [
        makeNote({ stringIndex: 5, fret: 5 }),
        makeNote({ stringIndex: 4, fret: 7 }),
        makeNote({ stringIndex: 3, fret: 9 }),
        makeNote({ stringIndex: 2, fret: 10 }),
      ],
    });

    expect(powerChord).toBeLessThan(0.25);
    expect(openEm).toBeLessThan(0.25);
    expect(wideStretchChord).toBeGreaterThan(0.8);
  });

  it('distinguishes a slow calm section from a fast shifting solo', () => {
    const measures = [
      makeMeasure(0, 0, 2000),
      makeMeasure(1, 2000, 4000),
      makeMeasure(2, 4000, 6000),
      makeMeasure(3, 6000, 8000),
    ];

    const notes: NoteEvent[] = [
      // Slow open/power chord intro (measures 0-1)
      makeNote({ measureIndex: 0, startMs: 0, stringIndex: 5, fret: 0 }),
      makeNote({ measureIndex: 0, startMs: 1000, stringIndex: 5, fret: 0 }),
      makeNote({ measureIndex: 1, startMs: 2000, stringIndex: 5, fret: 3 }),
      makeNote({ measureIndex: 1, startMs: 3000, stringIndex: 5, fret: 3 }),
      // Fast shifting solo with bends & hammer-ons (measures 2-3)
      ...Array.from({ length: 16 }, (_, i) =>
        makeNote({
          measureIndex: i < 8 ? 2 : 3,
          startMs: 4000 + i * 125,
          stringIndex: i % 3,
          fret: 3 + ((i * 5) % 14),
          isBend: i % 4 === 0,
          isHammerOn: i % 2 === 1,
        }),
      ),
    ];

    const scores = analyzeTrackDifficulty(notes, measures);
    expect(scores).toHaveLength(4);
    expect(scores[0]!).toBeLessThan(0.25);
    expect(scores[3]!).toBeGreaterThan(0.6);
    expect(scores[3]!).toBeGreaterThan(scores[0]! + 0.35);
  });

  it('handles empty tracks and samples calm-to-intense RGB palettes smoothly', () => {
    expect(analyzeTrackDifficulty([], [])).toEqual([]);
    expect(analyzeTrackDifficulty([], [makeMeasure(0, 0, 2000)])).toEqual([0]);

    const calm = sampleDifficultyBgColor(0, { r: 0, g: 0, b: 0 });
    const hot = sampleDifficultyBgColor(1, { r: 0, g: 0, b: 0 });
    expect(hot.r).toBeGreaterThan(calm.r);
    expect(calm.b).toBeGreaterThan(hot.b);

    const gradCalm = sampleDifficultyGradient(0, createGradientPaletteScratch());
    const gradMid = sampleDifficultyGradient(0.5, createGradientPaletteScratch());
    const gradHot = sampleDifficultyGradient(1, createGradientPaletteScratch());
    expect(gradCalm.orbA.b).toBeGreaterThan(gradHot.orbA.b);
    expect(gradHot.orbA.r).toBeGreaterThan(gradCalm.orbA.r);
    expect(gradMid.orbA.r).toBeGreaterThan(gradCalm.orbA.r);
  });
});
