import { describe, expect, it, vi } from 'vitest';
import { AudioEngineManager } from './AudioEngineManager';
import type { AudioEngineSnapshot, AudioEngineTelemetry, IAudioEngine } from './types';

function makeMockHybrid(overrides: Partial<IAudioEngine> = {}): IAudioEngine {
  const telemetry: AudioEngineTelemetry = {
    activeVoices: 2,
    cachedSampleSlots: 3,
    sampleMemoryBytes: 220000,
    wasmHeapBytes: 1048576,
    estimatedLatencyMs: 6.4,
    sampleRate: 48000,
    irName: 'highgain-4x12',
  };
  return {
    init: vi.fn(async () => {}),
    setEnabled: vi.fn(),
    isEnabled: vi.fn(() => true),
    setTranspose: vi.fn(),
    setTrackContext: vi.fn(),
    setDspProfileOverride: vi.fn(),
    setMasterVolume: vi.fn(),
    unlock: vi.fn(),
    allNotesOff: vi.fn(),
    syncActiveNotes: vi.fn(),
    getTelemetry: vi.fn(() => telemetry),
    dispose: vi.fn(),
    ...overrides,
  };
}

describe('AudioEngineManager (transparent fallback)', () => {
  it('activates hybrid-wasm mode when capabilities and init succeed', async () => {
    const mockHybrid = makeMockHybrid();
    const mgr = new AudioEngineManager({
      detectCapabilities: () => ({
        hasAudioContext: true,
        hasAudioWorklet: true,
        hasWebAssembly: true,
        supported: true,
        reason: null,
      }),
      createHybridEngine: () => mockHybrid,
    });

    await mgr.init();
    const snap = mgr.getSnapshot();
    expect(snap.activeMode).toBe('hybrid-wasm');
    expect(snap.status).toBe('ready');
    expect(snap.fallbackReason).toBeNull();
    expect(snap.telemetry.estimatedLatencyMs).toBe(6.4);
    mgr.dispose();
    expect(mockHybrid.dispose).toHaveBeenCalledTimes(1);
  });

  it('transparently falls back when browser lacks WebAssembly/AudioWorklet', async () => {
    const createHybridEngine = vi.fn();
    const mgr = new AudioEngineManager({
      detectCapabilities: () => ({
        hasAudioContext: true,
        hasAudioWorklet: false,
        hasWebAssembly: true,
        supported: false,
        reason: 'AudioWorklet is not supported in this browser.',
      }),
      createHybridEngine,
    });

    await mgr.init();
    expect(createHybridEngine).not.toHaveBeenCalled();
    expect(mgr.getActiveMode()).toBe('native-fallback');
    expect(mgr.getSnapshot().status).toBe('fallback');
    expect(mgr.getSnapshot().fallbackReason).toContain('AudioWorklet');
    mgr.dispose();
  });

  it('transparently falls back if hybrid init rejects', async () => {
    const failingHybrid = makeMockHybrid({
      init: vi.fn(async () => {
        throw new Error('WASM load 404');
      }),
    });
    const mgr = new AudioEngineManager({
      detectCapabilities: () => ({
        hasAudioContext: true,
        hasAudioWorklet: true,
        hasWebAssembly: true,
        supported: true,
        reason: null,
      }),
      createHybridEngine: () => failingHybrid,
    });

    await mgr.init();
    expect(mgr.getActiveMode()).toBe('native-fallback');
    expect(mgr.getSnapshot().status).toBe('fallback');
    expect(mgr.getSnapshot().fallbackReason).toBe('WASM load 404');
    expect(failingHybrid.dispose).toHaveBeenCalledTimes(1);
    mgr.dispose();
  });

  it('transparently falls back on fatal runtime AudioWorklet error and notifies subscribers', async () => {
    const hook: { triggerFatal: ((reason: string) => void) | null } = { triggerFatal: null };
    const snapshots: AudioEngineSnapshot[] = [];

    const mgr = new AudioEngineManager({
      detectCapabilities: () => ({
        hasAudioContext: true,
        hasAudioWorklet: true,
        hasWebAssembly: true,
        supported: true,
        reason: null,
      }),
      createHybridEngine: ({ onFatalError }) => {
        hook.triggerFatal = onFatalError;
        return makeMockHybrid();
      },
    });

    mgr.subscribe((s) => snapshots.push(s));
    await mgr.init();
    expect(mgr.getActiveMode()).toBe('hybrid-wasm');

    hook.triggerFatal?.('Runtime WASM DSP error: trap');
    expect(mgr.getActiveMode()).toBe('native-fallback');
    expect(mgr.getSnapshot().status).toBe('fallback');
    expect(mgr.getSnapshot().fallbackReason).toContain('trap');
    expect(snapshots.some((s) => s.activeMode === 'hybrid-wasm')).toBe(true);
    expect(snapshots[snapshots.length - 1]?.activeMode).toBe('native-fallback');
    mgr.dispose();
  });

  it('switches cleanly between hybrid-wasm and native-fallback at runtime', async () => {
    const mgr = new AudioEngineManager({
      detectCapabilities: () => ({
        hasAudioContext: true,
        hasAudioWorklet: true,
        hasWebAssembly: true,
        supported: true,
        reason: null,
      }),
      createHybridEngine: () => makeMockHybrid(),
    });

    await mgr.init();
    expect(mgr.getActiveMode()).toBe('hybrid-wasm');

    await mgr.setPreferredMode('native-fallback');
    expect(mgr.getActiveMode()).toBe('native-fallback');
    expect(mgr.getSnapshot().status).toBe('ready');
    expect(mgr.getSnapshot().fallbackReason).toBeNull();

    await mgr.setPreferredMode('hybrid-wasm');
    expect(mgr.getActiveMode()).toBe('hybrid-wasm');
    mgr.dispose();
  });

  it('cascades transparently from nam-studio -> eco-ir -> native-fallback when NAM fails (#33)', async () => {
    const ecoMock = makeMockHybrid();
    const mgr = new AudioEngineManager({
      preferredMode: 'nam-studio',
      detectCapabilities: () => ({
        hasAudioContext: true,
        hasAudioWorklet: true,
        hasWebAssembly: true,
        supported: true,
        reason: null,
      }),
      createRealGuitarEngine: (backend) => {
        if (backend === 'nam-studio') {
          return makeMockHybrid({
            init: vi.fn(async () => {
              throw new Error('WASM SIMD128 unsupported');
            }),
          });
        }
        return ecoMock;
      },
    });

    await mgr.init();
    expect(mgr.getActiveMode()).toBe('eco-ir');
    expect(mgr.getSnapshot().status).toBe('ready');
    expect(mgr.getSnapshot().fallbackReason).toContain('Eco Real IR');
    mgr.dispose();
  });
});
