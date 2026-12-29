import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../engine/types';
import { selectBestDiSample, type DiSampleManifest } from './RealGuitarDiSampler';

const SAMPLE_MANIFEST: DiSampleManifest = {
  version: 2,
  name: "Geoff's Guitar DI",
  license: 'CC BY 4.0',
  author: 'Geoffrey Waggott',
  sourceUrl: 'https://github.com/gwaggott/geoffs-guitar-di',
  sampleRate: 48000,
  totalSamples: 7,
  totalBytes: 100000,
  samples: [
    {
      id: 'LowE_f00_soft',
      url: '/audio/samples/geoffs-di/LowE_f00_soft.mp3',
      stringIndex: 5,
      fret: 0,
      articulation: 'sustain',
      velocityLayer: 'soft',
      midiPitch: 40,
      volumeDb: 17.17,
      tuneCents: 0.2,
      bytes: 18000,
    },
    {
      id: 'LowE_f00_med',
      url: '/audio/samples/geoffs-di/LowE_f00_med.mp3',
      stringIndex: 5,
      fret: 0,
      articulation: 'sustain',
      velocityLayer: 'medium',
      midiPitch: 40,
      volumeDb: 13.06,
      tuneCents: -3.0,
      bytes: 18000,
    },
    {
      id: 'LowE_f00_hard',
      url: '/audio/samples/geoffs-di/LowE_f00_hard.mp3',
      stringIndex: 5,
      fret: 0,
      articulation: 'sustain',
      velocityLayer: 'hard',
      midiPitch: 40,
      volumeDb: 9.42,
      tuneCents: -7.8,
      bytes: 18000,
    },
    {
      id: 'LowE_f00_mute_med',
      url: '/audio/samples/geoffs-di/LowE_f00_mute_med.mp3',
      stringIndex: 5,
      fret: 0,
      articulation: 'palm-mute',
      velocityLayer: 'soft',
      midiPitch: 40,
      volumeDb: 13.87,
      tuneCents: -0.2,
      bytes: 7000,
    },
    {
      id: 'LowE_f00_mute_hard',
      url: '/audio/samples/geoffs-di/LowE_f00_mute_hard.mp3',
      stringIndex: 5,
      fret: 0,
      articulation: 'palm-mute',
      velocityLayer: 'hard',
      midiPitch: 40,
      volumeDb: 8.9,
      tuneCents: -6.7,
      bytes: 7000,
    },
    {
      id: 'LowE_f04_ho',
      url: '/audio/samples/geoffs-di/LowE_f04_ho.mp3',
      stringIndex: 5,
      fret: 4,
      articulation: 'legato',
      velocityLayer: 'hard',
      midiPitch: 44,
      volumeDb: 16.0,
      tuneCents: 0,
      bytes: 14000,
    },
    {
      id: 'LowE_f00_po',
      url: '/audio/samples/geoffs-di/LowE_f00_po.mp3',
      stringIndex: 5,
      fret: 0,
      articulation: 'legato',
      velocityLayer: 'soft',
      midiPitch: 40,
      volumeDb: 18.57,
      tuneCents: -0.9,
      bytes: 14000,
    },
  ],
};

function makeNote(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    id: 'n1',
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
    velocity: 0.7,
    ...overrides,
  };
}

describe('RealGuitarDiSampler — selectBestDiSample (#33)', () => {
  it('selects soft, medium, and hard sustain velocity layers accurately', () => {
    expect(selectBestDiSample(SAMPLE_MANIFEST, makeNote({ velocity: 0.25 }))?.entry.id).toBe(
      'LowE_f00_soft',
    );
    expect(selectBestDiSample(SAMPLE_MANIFEST, makeNote({ velocity: 0.6 }))?.entry.id).toBe(
      'LowE_f00_med',
    );
    expect(selectBestDiSample(SAMPLE_MANIFEST, makeNote({ velocity: 0.92 }))?.entry.id).toBe(
      'LowE_f00_hard',
    );
  });

  it('maps palm mute notes to soft/hard palm-mute DI samples', () => {
    const softPm = selectBestDiSample(
      SAMPLE_MANIFEST,
      makeNote({ isPalmMute: true, velocity: 0.4 }),
    );
    const hardPm = selectBestDiSample(
      SAMPLE_MANIFEST,
      makeNote({ isPalmMute: true, velocity: 0.85 }),
    );
    expect(softPm?.entry.id).toBe('LowE_f00_mute_med');
    expect(hardPm?.entry.id).toBe('LowE_f00_mute_hard');
  });

  it('maps legato (hammer-on/pull-off) destinations to real legato DI samples', () => {
    const ho = selectBestDiSample(
      SAMPLE_MANIFEST,
      makeNote({ isHammerPullDest: true, fret: 4, midiPitch: 44 }),
    );
    const po = selectBestDiSample(
      SAMPLE_MANIFEST,
      makeNote({ isHammerPullDest: true, isPullOff: true, fret: 0, midiPitch: 40 }),
    );
    expect(ho?.entry.id).toBe('LowE_f04_ho');
    expect(po?.entry.id).toBe('LowE_f00_po');
  });

  it('maps dead notes to hard palm-mute DI with dead articulation tag', () => {
    const dead = selectBestDiSample(SAMPLE_MANIFEST, makeNote({ isMuted: true }));
    expect(dead?.articulation).toBe('dead');
    expect(dead?.entry.id).toBe('LowE_f00_mute_hard');
  });

  it('computes accurate playbackRate for transposition without double-shifting harmonics', () => {
    // alphaTab's note.realValue already carries the exact harmonic pitch (e.g. 52 for 12th fret E2 harmonic)
    const harmonic = selectBestDiSample(
      SAMPLE_MANIFEST,
      makeNote({ isHarmonic: true, midiPitch: 52, velocity: 0.6 }),
    );
    expect(harmonic?.playbackRate).toBeCloseTo(2.0, 1);

    const transposed = selectBestDiSample(SAMPLE_MANIFEST, makeNote({ velocity: 0.6 }), 2);
    expect(transposed?.playbackRate).toBeCloseTo(Math.pow(2, 2 / 12), 1);
  });
});
