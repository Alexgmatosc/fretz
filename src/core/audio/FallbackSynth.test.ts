import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoteEvent } from '../engine/types';
import { FallbackSynth } from './FallbackSynth';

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
    durationMs: 300,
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

class MockAudioNode {
  public connections: unknown[] = [];
  public disconnected = false;
  public onended: (() => void) | null = null;
  public connect(target: unknown): void {
    this.connections.push(target);
  }
  public disconnect(): void {
    this.disconnected = true;
    this.connections = [];
  }
}

describe('FallbackSynth', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it('routes plucked and muted voices through compressor -> masterGain -> destination', () => {
    const destination = { kind: 'destination' };
    const compressors: MockAudioNode[] = [];
    const gains: MockAudioNode[] = [];
    const oscillators: MockAudioNode[] = [];
    const bufferSources: MockAudioNode[] = [];
    let createdBuffers = 0;

    class MockAudioContext {
      public state = 'running';
      public currentTime = 0;
      public sampleRate = 44100;
      public destination = destination;
      public resume = vi.fn().mockResolvedValue(undefined);
      public suspend = vi.fn().mockResolvedValue(undefined);
      public close = vi.fn().mockResolvedValue(undefined);

      public createDynamicsCompressor() {
        const node = Object.assign(new MockAudioNode(), {
          threshold: { value: 0 },
          knee: { value: 0 },
          ratio: { value: 1 },
        });
        compressors.push(node);
        return node;
      }

      public createGain() {
        const node = Object.assign(new MockAudioNode(), {
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
        });
        gains.push(node);
        return node;
      }

      public createOscillator() {
        const node = Object.assign(new MockAudioNode(), {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          detune: { value: 0 },
          start: vi.fn(),
          stop: vi.fn(),
        });
        oscillators.push(node);
        return node;
      }

      public createBiquadFilter() {
        return Object.assign(new MockAudioNode(), {
          type: 'lowpass',
          frequency: {
            value: 1000,
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          Q: { value: 1 },
        });
      }

      public createBuffer(_ch: number, len: number) {
        createdBuffers += 1;
        const data = new Float32Array(len);
        return { sampleRate: this.sampleRate, getChannelData: () => data };
      }

      public createBufferSource() {
        const node = Object.assign(new MockAudioNode(), {
          buffer: null,
          start: vi.fn(),
        });
        bufferSources.push(node);
        return node;
      }
    }

    Object.defineProperty(globalThis, 'window', {
      value: { AudioContext: MockAudioContext },
      configurable: true,
      writable: true,
    });

    const synth = new FallbackSynth();
    synth.setEnabled(true);

    // Master chain: compressor -> masterGain -> destination
    expect(compressors).toHaveLength(1);
    const compressor = compressors[0]!;
    const masterGain = gains[0]!;
    expect(compressor.connections).toContain(masterGain);
    expect(masterGain.connections).toContain(destination);

    // Trigger both a pitched plucked note and a muted dead note
    synth.syncActiveNotes(
      [
        makeNote({ id: 'pitched-1', midiPitch: 52, isMuted: false }),
        makeNote({ id: 'dead-1', isMuted: true }),
      ],
      true,
    );

    // Gains created after masterGain:
    // gains[1] = osc2Mix, gains[2] = amp (plucked note), gains[3] = gain (muted pluck)
    const pluckedAmp = gains[2]!;
    const mutedGain = gains[3]!;
    expect(pluckedAmp.connections).toEqual([compressor]);
    expect(mutedGain.connections).toEqual([compressor]);
    expect(pluckedAmp.connections).not.toContain(masterGain);
    expect(mutedGain.connections).not.toContain(masterGain);

    // Trigger a second muted note: should reuse cached noise buffer (1 silent + 1 noise = 2 total)
    synth.syncActiveNotes([makeNote({ id: 'dead-2', isMuted: true })], true);
    expect(createdBuffers).toBe(2);

    // Ending voice nodes disconnects them cleanly to prevent leaks
    oscillators[0]?.onended?.();
    expect(oscillators[0]?.disconnected).toBe(true);
    expect(pluckedAmp.disconnected).toBe(true);

    bufferSources[1]?.onended?.();
    expect(bufferSources[1]?.disconnected).toBe(true);
    expect(mutedGain.disconnected).toBe(true);

    synth.dispose();
    expect(compressor.disconnected).toBe(true);
    expect(masterGain.disconnected).toBe(true);
  });
});
