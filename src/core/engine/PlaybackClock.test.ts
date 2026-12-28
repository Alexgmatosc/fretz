import { describe, expect, it } from 'vitest';
import { getInterpolatedCurrentMs, playbackRef, resetPlaybackRef } from '../../store/playbackRef';
import {
  TICKS_PER_QUARTER,
  buildTempoSegments,
  computeBeatInMeasure,
  findMeasureAtMs,
  queryNoteWindow,
  ticksToMs,
} from './PlaybackClock';
import type { MeasureInfo, NoteEvent } from './types';

function makeNote(id: string, startMs: number, durationMs: number): NoteEvent {
  return {
    id,
    trackIndex: 0,
    measureIndex: 0,
    stringIndex: 0,
    fret: 5,
    midiPitch: 69,
    noteName: 'A4',
    startMs,
    durationMs,
    finger: 1,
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
  };
}

describe('PlaybackClock & playbackRef interpolation', () => {
  it('converts ticks to ms accurately across tempo changes', () => {
    // 1 bar (4 quarters) at 120 BPM = 2000ms, then 4 quarters at 60 BPM = 4000ms
    const segments = buildTempoSegments(120, [{ tick: TICKS_PER_QUARTER * 4, bpm: 60 }]);
    expect(ticksToMs(0, segments)).toBeCloseTo(0, 3);
    expect(ticksToMs(TICKS_PER_QUARTER * 4, segments)).toBeCloseTo(2000, 3);
    expect(ticksToMs(TICKS_PER_QUARTER * 8, segments)).toBeCloseTo(6000, 3);
  });

  it('finds active measure index and beat index accurately', () => {
    const measures: MeasureInfo[] = [
      {
        index: 0,
        startTick: 0,
        endTick: 3840,
        startMs: 0,
        endMs: 2000,
        numerator: 4,
        denominator: 4,
      },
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
    const starts = measures.map((m) => m.startMs);

    expect(findMeasureAtMs(0, starts)).toBe(0);
    expect(findMeasureAtMs(1999, starts)).toBe(0);
    expect(findMeasureAtMs(2000, starts)).toBe(1);

    expect(computeBeatInMeasure(2550, measures[1])).toEqual({ beatIndex: 1, beatsPerMeasure: 4 });
    expect(computeBeatInMeasure(3999, measures[1])).toEqual({ beatIndex: 3, beatsPerMeasure: 4 });
  });

  it('queries active and upcoming note windows cleanly', () => {
    const notes = [makeNote('n1', 0, 400), makeNote('n2', 500, 300), makeNote('n3', 1200, 300)];

    const { activeNotes, upcomingNotes } = queryNoteWindow(notes, 200, 450);
    expect(activeNotes.map((n) => n.id)).toEqual(['n1']);
    expect(upcomingNotes.map((n) => n.id)).toEqual(['n2']);
  });

  it('interpolates song ms proportionally to playbackSpeed and clamps at endMs', () => {
    resetPlaybackRef();
    playbackRef.isPlaying = true;
    playbackRef.currentMs = 1000;
    playbackRef.endMs = 1100;
    playbackRef.lastSyncPerfMs = 5000;

    playbackRef.playbackSpeed = 0.5;
    expect(getInterpolatedCurrentMs(5100)).toBeCloseTo(1050, 3);

    playbackRef.playbackSpeed = 1.5;
    // 1000 + 100 * 1.5 = 1150, clamped to endMs = 1100
    expect(getInterpolatedCurrentMs(5100)).toBeCloseTo(1100, 3);

    playbackRef.isPlaying = false;
    expect(getInterpolatedCurrentMs(5100)).toBe(1000);
  });
});
