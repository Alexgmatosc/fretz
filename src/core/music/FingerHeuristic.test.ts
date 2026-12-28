import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../engine/types';
import { applyFingerHeuristic } from './FingerHeuristic';

function makeNote(id: string, fret: number, finger: 0 | 1 | 2 | 3 | 4 = 0): NoteEvent {
  return {
    id,
    trackIndex: 0,
    measureIndex: 0,
    stringIndex: 2,
    fret,
    midiPitch: 55 + fret,
    noteName: 'G3',
    startMs: 0,
    durationMs: 250,
    finger,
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

describe('FingerHeuristic', () => {
  it('assigns finger 0 to open strings and 1..4 inside a 4-fret open-position window', () => {
    const notes = [
      makeNote('n0', 0),
      makeNote('n1', 1),
      makeNote('n2', 2),
      makeNote('n3', 3),
      makeNote('n4', 4),
    ];

    const result = applyFingerHeuristic(notes);
    expect(result.map((n) => n.finger)).toEqual([0, 1, 2, 3, 4]);
  });

  it('slides the 4-fret hand window cleanly into high fretboard positions', () => {
    const notes = [
      makeNote('h1', 12),
      makeNote('h2', 14),
      makeNote('h3', 15),
      makeNote('h4', 17),
      makeNote('h5', 14),
    ];

    const result = applyFingerHeuristic(notes);
    // Anchor starts at 12: 12->1, 14->3, 15->4; 17 shifts anchor to 14 -> 17->4, 14->1
    expect(result.map((n) => n.finger)).toEqual([1, 3, 4, 4, 1]);
  });

  it('preserves explicit Guitar Pro left-hand fingering when already provided', () => {
    const notes = [makeNote('e1', 5, 2), makeNote('e2', 7, 0)];
    const result = applyFingerHeuristic(notes);
    expect(result[0]!.finger).toBe(2);
    // Anchor derived from (fret 5, finger 2) = 4, so fret 7 -> finger 4
    expect(result[1]!.finger).toBe(4);
  });
});
