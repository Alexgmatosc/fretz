import { describe, expect, it } from 'vitest';
import type { TrackInfo } from '../engine/types';
import { DSP_PROFILES, detectDspProfile, getDspProfileConfig } from './DspProfileSelector';

function makeTrack(overrides: Partial<TrackInfo>): TrackInfo {
  return {
    index: 0,
    name: 'Track',
    instrument: 'Guitar',
    stringCount: 6,
    tuning: [64, 59, 55, 50, 45, 40],
    volume: 0.9,
    isMuted: false,
    isSolo: false,
    midiProgram: 27,
    ...overrides,
  };
}

describe('DspProfileSelector', () => {
  it('detects acoustic guitar by GM program and track name', () => {
    expect(detectDspProfile(makeTrack({ name: 'Rhythm', midiProgram: 25 }))).toBe(
      'acoustic-guitar',
    );
    expect(detectDspProfile(makeTrack({ name: 'Acoustic Strumming', midiProgram: 27 }))).toBe(
      'acoustic-guitar',
    );
  });

  it('detects clean guitar by GM program and track name', () => {
    expect(detectDspProfile(makeTrack({ name: 'Clean Intro', midiProgram: 27 }))).toBe(
      'clean-guitar',
    );
    expect(detectDspProfile(makeTrack({ name: 'Guitar', midiProgram: 26 }))).toBe('clean-guitar');
  });

  it('detects clean vs distorted guitar respecting GM program over generic Lead role', () => {
    expect(detectDspProfile(makeTrack({ name: 'Guitar', midiProgram: 30 }))).toBe(
      'distorted-guitar',
    );
    expect(detectDspProfile(makeTrack({ name: 'Lead Guitar', midiProgram: 30 }))).toBe(
      'distorted-guitar',
    );
    // Generic "Lead Guitar" with GM #27 (Clean Electric Guitar, e.g. Querer Querernos) stays clean!
    expect(detectDspProfile(makeTrack({ name: 'Lead Guitar', midiProgram: 27 }))).toBe(
      'clean-guitar',
    );
    expect(detectDspProfile(makeTrack({ name: 'Heavy Riff', midiProgram: 28 }))).toBe(
      'distorted-guitar',
    );
  });

  it('detects clean bass and distorted bass separately', () => {
    expect(
      detectDspProfile(makeTrack({ name: 'Finger Bass', instrument: 'Bass', midiProgram: 33 })),
    ).toBe('bass');
    expect(
      detectDspProfile(makeTrack({ name: 'Distorted Bass', instrument: 'Bass', midiProgram: 34 })),
    ).toBe('distorted-bass');
  });

  it('produces valid DSP configurations with appropriate active processors per profile', () => {
    for (const meta of DSP_PROFILES) {
      const cfg = getDspProfileConfig(meta.id, 48000);
      expect(cfg.id).toBe(meta.id);
      expect(Number.isFinite(cfg.preEq.b0)).toBe(true);
      expect(Number.isFinite(cfg.postEq.b0)).toBe(true);
      expect(cfg.irWetMix).toBeGreaterThan(0);
      expect(cfg.irWetMix).toBeLessThanOrEqual(1);
    }

    expect(getDspProfileConfig('bass', 48000).multiband.enabled).toBe(true);
    expect(getDspProfileConfig('distorted-guitar', 48000).waveshaper.enabled).toBe(true);
    expect(getDspProfileConfig('distorted-guitar', 48000).waveshaper.drive).toBeGreaterThan(1.5);
    expect(getDspProfileConfig('acoustic-guitar', 48000).irId).toBe('acoustic-dreadnought');
    expect(getDspProfileConfig('distorted-bass', 48000).multiband.enabled).toBe(true);
    expect(getDspProfileConfig('distorted-bass', 48000).waveshaper.enabled).toBe(true);
  });
});
