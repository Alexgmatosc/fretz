import { describe, expect, it } from 'vitest';
import type { NoteEvent, TrackInfo } from '../engine/types';
import { evaluatePercussionFlash, extractPercussionHits } from './PercussionAnalyzer';

function makeTrack(index: number, instrument: string): TrackInfo {
  return {
    index,
    name: instrument,
    instrument,
    stringCount: 6,
    tuning: [],
    volume: 1,
    isMuted: false,
    isSolo: false,
  };
}

function makeNote(trackIndex: number, startMs: number, midiPitch: number): NoteEvent {
  return {
    id: `${trackIndex}-${startMs}-${midiPitch}`,
    trackIndex,
    measureIndex: 0,
    stringIndex: 0,
    fret: 0,
    midiPitch,
    noteName: 'C2',
    startMs,
    durationMs: 120,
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
  };
}

describe('PercussionAnalyzer', () => {
  it('extracts and merges simultaneous drum hits while skipping closed hi-hats', () => {
    const tracks = [makeTrack(0, 'Guitar'), makeTrack(1, 'Percussion')];
    const notesByTrack: Record<number, NoteEvent[]> = {
      0: [makeNote(0, 500, 36)], // Guitar note must be ignored
      1: [
        makeNote(1, 0, 42), // Closed hi-hat -> ignored
        makeNote(1, 500, 49), // Crash (0.78)
        makeNote(1, 505, 36), // Kick (1.0) -> merges with crash
        makeNote(1, 1000, 38), // Snare (0.85)
      ],
    };

    const hits = extractPercussionHits(tracks, notesByTrack);
    expect(hits).toEqual([
      { startMs: 500, strength: 1.0 },
      { startMs: 1000, strength: 0.85 },
    ]);
  });

  it('decays smoothly after each hit and returns 0 before the first hit', () => {
    const hits = [{ startMs: 500, strength: 1.0 }];
    expect(evaluatePercussionFlash(hits, 400)).toBe(0);
    expect(evaluatePercussionFlash(hits, 500)).toBeCloseTo(1.0, 4);
    const after135 = evaluatePercussionFlash(hits, 635);
    expect(after135).toBeCloseTo(Math.exp(-1), 2);
    expect(evaluatePercussionFlash(hits, 1500)).toBe(0);
  });
});
