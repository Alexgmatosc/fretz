import type { NoteEvent, TrackInfo } from '../engine/types';
import { detectDspProfile, getDspProfileConfig } from './DspProfileSelector';
import { getCachedIrPartitions } from './ImpulseResponseBank';
import {
  DEFAULT_SAMPLE_MANIFEST,
  MultiLayerSampleBank,
  type DrySampleEntry,
} from './MultiLayerSampleBank';
import type {
  AudioCapabilities,
  AudioEngineTelemetry,
  DspProfileConfig,
  DspProfileId,
  DspProfileOverride,
  IAudioEngine,
  SamplePackManifest,
} from './types';

export const WASM_KERNEL_URL = '/audio/fretz-dsp.wasm';
export const DSP_WORKLET_URL = '/audio/fretz-dsp.worklet.js';
export const SAMPLE_MANIFEST_URL = '/audio/samples/manifest.json';

export function detectAudioCapabilities(): AudioCapabilities {
  if (typeof window === 'undefined') {
    return {
      hasAudioContext: false,
      hasAudioWorklet: false,
      hasWebAssembly: typeof WebAssembly !== 'undefined',
      supported: false,
      reason: 'Browser window is unavailable.',
    };
  }

  const hasAudioContext =
    typeof window.AudioContext === 'function' ||
    typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext ===
      'function';
  const hasAudioWorklet = typeof AudioWorkletNode === 'function';
  const hasWebAssembly =
    typeof WebAssembly === 'object' && typeof WebAssembly.Module === 'function';

  const supported = hasAudioContext && hasAudioWorklet && hasWebAssembly;
  let reason: string | null = null;
  if (!hasWebAssembly) reason = 'WebAssembly is not supported in this browser.';
  else if (!hasAudioContext) reason = 'Web Audio API is not supported in this browser.';
  else if (!hasAudioWorklet) reason = 'AudioWorklet is not supported in this browser.';

  return { hasAudioContext, hasAudioWorklet, hasWebAssembly, supported, reason };
}

export interface HybridWasmAudioEngineOptions {
  wasmUrl?: string;
  workletUrl?: string;
  manifestUrl?: string;
  isMobile?: boolean;
  onFatalError?: (reason: string) => void;
  onTelemetry?: (telemetry: AudioEngineTelemetry) => void;
  /** Injectable factories for unit tests */
  fetchFn?: typeof fetch;
  audioContextFactory?: () => AudioContext;
  workletNodeFactory?: (
    ctx: AudioContext,
    name: string,
    options: AudioWorkletNodeOptions,
  ) => AudioWorkletNode;
}

/**
 * Hybrid WebAudio + WebAssembly (`AudioWorklet`) audio engine.
 * Combines bounded-memory multi-layer dry samples (fret zone x velocity),
 * per-track dynamic DSP profiles (EQ, asymmetric wave-shaping, multiband bass comp),
 * and zero-latency Uniform Partitioned FFT IR convolution (UPOLS) inside WASM linear memory.
 */
export class HybridWasmAudioEngine implements IAudioEngine {
  private readonly wasmUrl: string;
  private readonly workletUrl: string;
  private readonly manifestUrl: string;
  private readonly isMobile: boolean;
  private readonly onFatalError?: (reason: string) => void;
  private readonly onTelemetry?: (telemetry: AudioEngineTelemetry) => void;
  private readonly fetchFn: typeof fetch;
  private readonly audioContextFactory?: () => AudioContext;
  private readonly workletNodeFactory?: (
    ctx: AudioContext,
    name: string,
    options: AudioWorkletNodeOptions,
  ) => AudioWorkletNode;

  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private insertMode = false;
  private workletNode: AudioWorkletNode | null = null;
  private masterGainNode: GainNode | null = null;
  private sampleBank: MultiLayerSampleBank | null = null;

  private initialized = false;
  private disposed = false;
  private enabled = true;
  private masterVolume = 0.85;
  private transposeSemitones = 0;

  private detectedProfile: DspProfileId = 'clean-guitar';
  private profileOverride: DspProfileOverride = 'auto';
  private activeProfile: DspProfileId = 'clean-guitar';
  private activeConfig: DspProfileConfig | null = null;

  private lastPlayedIds = new Set<string>();
  private uploadedSampleVersions = new Map<string, DrySampleEntry['source']>();
  private mutedSampleBuffer: Float32Array | null = null;
  private telemetry: AudioEngineTelemetry = {
    activeVoices: 0,
    cachedSampleSlots: 0,
    sampleMemoryBytes: 0,
    wasmHeapBytes: 0,
    estimatedLatencyMs: 0,
    sampleRate: 48000,
    irName: 'clean-1x12',
  };

  constructor(options: HybridWasmAudioEngineOptions = {}) {
    this.wasmUrl = options.wasmUrl ?? WASM_KERNEL_URL;
    this.workletUrl = options.workletUrl ?? DSP_WORKLET_URL;
    this.manifestUrl = options.manifestUrl ?? SAMPLE_MANIFEST_URL;
    this.isMobile =
      options.isMobile ??
      (typeof window !== 'undefined' && typeof window.innerWidth === 'number'
        ? window.innerWidth < 768
        : false);
    this.onFatalError = options.onFatalError;
    this.onTelemetry = options.onTelemetry;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.audioContextFactory = options.audioContextFactory;
    this.workletNodeFactory = options.workletNodeFactory;
  }

  public async init(externalContext?: AudioContext): Promise<void> {
    if (this.initialized || this.disposed) return;

    const caps = detectAudioCapabilities();
    if (!caps.supported && !this.audioContextFactory && !externalContext) {
      throw new Error(caps.reason ?? 'Hybrid WASM audio is not supported.');
    }

    // 1. Load WASM binary & optional sample manifest in parallel
    const wasmPromise = this.fetchFn(this.wasmUrl).then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch WASM DSP kernel (${res.status}).`);
      }
      return res.arrayBuffer();
    });

    const manifestPromise = this.fetchFn(this.manifestUrl)
      .then(async (res) => {
        if (!res.ok) return DEFAULT_SAMPLE_MANIFEST;
        return (await res.json()) as SamplePackManifest;
      })
      .catch(() => DEFAULT_SAMPLE_MANIFEST);

    const [wasmBytes, manifest] = await Promise.all([wasmPromise, manifestPromise]);
    if (this.disposed) return;

    // 2. Attach to alphaTab's AudioContext (insert FX mode) or create a dedicated AudioContext
    let ctx: AudioContext;
    if (externalContext) {
      ctx = externalContext;
      this.ownsContext = false;
      this.insertMode = true;
    } else if (this.audioContextFactory) {
      ctx = this.audioContextFactory();
      this.ownsContext = true;
      this.insertMode = false;
    } else {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ownsContext = true;
      this.insertMode = false;
    }
    this.ctx = ctx;

    if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
      throw new Error('AudioContext.audioWorklet is unavailable.');
    }

    // 3. Register AudioWorklet processor
    await ctx.audioWorklet.addModule(this.workletUrl);
    if (this.disposed) {
      if (this.ownsContext) void ctx.close().catch(() => {});
      return;
    }

    // 4. Create bounded-memory multi-layer dry sample bank
    const maxMb = this.isMobile ? manifest.maxMemoryMbMobile : manifest.maxMemoryMbDesktop;
    this.sampleBank = new MultiLayerSampleBank({
      sampleRate: ctx.sampleRate,
      maxMemoryBytes: Math.max(2, maxMb) * 1024 * 1024,
      manifest,
      loadExternalSample: async (url) => {
        const res = await this.fetchFn(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        return decoded.getChannelData(0).slice();
      },
    });

    // 5. Instantiate AudioWorkletNode with WASM bytes cloned cleanly
    const nodeOptions: AudioWorkletNodeOptions = {
      numberOfInputs: this.insertMode ? 1 : 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: {
        wasmBytes: wasmBytes.slice(0),
      },
    };

    const node = this.workletNodeFactory
      ? this.workletNodeFactory(ctx, 'fretz-dsp-processor', nodeOptions)
      : new AudioWorkletNode(ctx, 'fretz-dsp-processor', nodeOptions);

    this.workletNode = node;

    if (!this.insertMode) {
      const gainNode = ctx.createGain();
      gainNode.gain.value = this.enabled ? this.masterVolume : 0;
      this.masterGainNode = gainNode;
      node.connect(gainNode);
      gainNode.connect(ctx.destination);
    }

    // 6. Listen for readiness, telemetry, and runtime errors (for transparent fallback)
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timeout = globalThis.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('AudioWorklet WASM initialization timed out.'));
        }
      }, 3000);

      node.port.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'ready') {
          this.telemetry.wasmHeapBytes =
            typeof msg.wasmHeapBytes === 'number' ? msg.wasmHeapBytes : 1048576;
          if (!settled) {
            settled = true;
            globalThis.clearTimeout(timeout);
            resolve();
          }
        } else if (msg.type === 'telemetry') {
          this.telemetry = {
            ...this.telemetry,
            activeVoices: typeof msg.activeVoices === 'number' ? msg.activeVoices : 0,
            cachedSampleSlots: typeof msg.cachedSlots === 'number' ? msg.cachedSlots : 0,
            wasmHeapBytes:
              typeof msg.wasmHeapBytes === 'number'
                ? msg.wasmHeapBytes
                : this.telemetry.wasmHeapBytes,
            sampleMemoryBytes: this.sampleBank?.getMemoryUsageBytes() ?? 0,
            estimatedLatencyMs: this.computeLatencyMs(),
          };
          this.onTelemetry?.(this.telemetry);
        } else if (msg.type === 'error') {
          const reason = typeof msg.message === 'string' ? msg.message : 'WASM DSP runtime error.';
          if (!settled) {
            settled = true;
            globalThis.clearTimeout(timeout);
            reject(new Error(reason));
          } else {
            this.onFatalError?.(reason);
          }
        }
      };
    });

    this.initialized = true;
    this.telemetry.sampleRate = ctx.sampleRate;
    this.telemetry.estimatedLatencyMs = this.computeLatencyMs();
    this.applyActiveProfile();
  }

  private computeLatencyMs(): number {
    if (!this.ctx) return 0;
    const base = typeof this.ctx.baseLatency === 'number' ? this.ctx.baseLatency : 0;
    const out = typeof this.ctx.outputLatency === 'number' ? this.ctx.outputLatency : 0;
    const quantumSec = 128 / Math.max(8000, this.ctx.sampleRate);
    return Math.round((base + out + quantumSec) * 1000 * 10) / 10;
  }

  public isInitialized(): boolean {
    return this.initialized && !this.disposed;
  }

  public isInsertMode(): boolean {
    return this.insertMode;
  }

  public getInsertNode(): AudioNode | null {
    return this.workletNode;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGainNode && this.ctx) {
      this.masterGainNode.gain.setTargetAtTime(
        enabled ? this.masterVolume : 0,
        this.ctx.currentTime,
        0.015,
      );
    }
    if (!enabled) {
      this.allNotesOff();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setTranspose(semitones: number): void {
    this.transposeSemitones = Math.max(-12, Math.min(12, Math.round(semitones)));
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1.5, volume));
    if (this.masterGainNode && this.ctx && this.enabled) {
      this.masterGainNode.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  public setTrackContext(track: TrackInfo | null): void {
    this.detectedProfile = detectDspProfile(track);
    if (this.profileOverride === 'auto') {
      this.activeProfile = this.detectedProfile;
      this.applyActiveProfile();
    }
  }

  public setDspProfileOverride(override: DspProfileOverride): void {
    this.profileOverride = override;
    this.activeProfile = override === 'auto' ? this.detectedProfile : override;
    this.applyActiveProfile();
  }

  public getDetectedProfile(): DspProfileId {
    return this.detectedProfile;
  }

  public getActiveProfile(): DspProfileId {
    return this.activeProfile;
  }

  private applyActiveProfile(): void {
    if (!this.ctx || !this.workletNode || !this.initialized) return;

    const config = getDspProfileConfig(this.activeProfile, this.ctx.sampleRate);
    this.activeConfig = config;
    this.telemetry = { ...this.telemetry, irName: config.irId };

    this.workletNode.port.postMessage({
      type: 'setProfile',
      profile: {
        id: config.id,
        preEq: config.preEq,
        postEq: config.postEq,
        waveshaper: config.waveshaper,
        multiband: config.multiband,
        irWetMix: config.irWetMix,
        outputTrim: config.outputTrim,
      },
    });

    const partitions = getCachedIrPartitions(config.irId, this.ctx.sampleRate);
    this.workletNode.port.postMessage({
      type: 'setIrPartitions',
      real: partitions.real,
      imag: partitions.imag,
      numPartitions: partitions.numPartitions,
    });
  }

  public unlock(): void {
    if (!this.ctx) return;
    if (typeof navigator !== 'undefined') {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) {
        try {
          nav.audioSession.type = 'playback';
        } catch {
          // Ignore unsupported audioSession overrides
        }
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public allNotesOff(): void {
    this.lastPlayedIds.clear();
    if (this.workletNode && this.initialized) {
      this.workletNode.port.postMessage({ type: 'allNotesOff' });
    }
  }

  private getMutedNoiseSample(sampleRate: number): Float32Array {
    if (!this.mutedSampleBuffer) {
      const len = Math.max(512, Math.floor(sampleRate * 0.045));
      const buf = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        buf[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22)) * 0.7;
      }
      this.mutedSampleBuffer = buf;
    }
    return this.mutedSampleBuffer;
  }

  private ensureSampleUploaded(entry: DrySampleEntry): void {
    if (!this.workletNode) return;
    const uploadedSource = this.uploadedSampleVersions.get(entry.key);
    if (uploadedSource === entry.source) return;

    this.uploadedSampleVersions.set(entry.key, entry.source);
    this.workletNode.port.postMessage({
      type: 'loadSample',
      key: entry.key,
      samples: entry.samples,
    });
  }

  public syncActiveNotes(activeNotes: NoteEvent[], isPlaying: boolean): void {
    // In insert FX mode, alphaTab's SoundFont renders all notes, bends, slides,
    // vibrato, harmonics, and sustain cleanly through this worklet's input bus.
    if (this.insertMode) {
      return;
    }
    if (!this.enabled || !this.initialized || !this.ctx || !this.workletNode || !this.sampleBank) {
      if (!isPlaying) {
        this.lastPlayedIds.clear();
      }
      return;
    }

    if (!isPlaying) {
      if (this.lastPlayedIds.size > 0) {
        this.allNotesOff();
      }
      return;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const config =
      this.activeConfig ?? getDspProfileConfig(this.activeProfile, this.ctx.sampleRate);
    const currentIds = new Set<string>();
    const sr = this.ctx.sampleRate;

    for (let i = 0; i < activeNotes.length; i++) {
      const note = activeNotes[i]!;
      currentIds.add(note.id);
      if (this.lastPlayedIds.has(note.id)) continue;

      const velocity = typeof note.velocity === 'number' ? note.velocity : 0.75;

      if (note.isMuted) {
        const muteKey = '__dead_mute__';
        if (!this.uploadedSampleVersions.has(muteKey)) {
          this.uploadedSampleVersions.set(muteKey, 'synthesized');
          this.workletNode.port.postMessage({
            type: 'loadSample',
            key: muteKey,
            samples: this.getMutedNoiseSample(sr),
          });
        }
        this.workletNode.port.postMessage({
          type: 'noteOn',
          noteId: note.id,
          sampleKey: muteKey,
          pitchRatio: 1.0,
          gain: 0.42 * (0.5 + 0.5 * velocity),
          stringIndex: note.stringIndex,
          durationSamples: Math.floor(sr * 0.05),
          isPalmMute: true,
        });
        continue;
      }

      const entry = this.sampleBank.getOrCreateSample(config.sampleFamily, note.fret, velocity);
      this.ensureSampleUploaded(entry);

      let targetMidi = note.midiPitch + this.transposeSemitones;
      if (note.isHarmonic) {
        targetMidi += 12;
      }
      const pitchRatio = Math.pow(2, (targetMidi - entry.baseMidi) / 12);
      const durationSec = note.isPalmMute
        ? Math.min(0.16, Math.max(0.06, note.durationMs / 1000))
        : note.isLetRing
          ? Math.max(0.45, Math.min(2.4, (note.durationMs / 1000) * 1.35))
          : Math.max(0.08, Math.min(2.2, note.durationMs / 1000));

      const gain = (note.isGhost ? 0.35 : note.isHarmonic ? 0.68 : 0.85) * (0.42 + 0.68 * velocity);

      this.workletNode.port.postMessage({
        type: 'noteOn',
        noteId: note.id,
        sampleKey: entry.key,
        pitchRatio,
        gain,
        stringIndex: note.stringIndex,
        durationSamples: Math.floor(durationSec * sr),
        isPalmMute: note.isPalmMute,
      });
    }

    this.lastPlayedIds = currentIds;
  }

  public getTelemetry(): AudioEngineTelemetry {
    return {
      ...this.telemetry,
      sampleMemoryBytes: this.sampleBank?.getMemoryUsageBytes() ?? 0,
      estimatedLatencyMs: this.computeLatencyMs(),
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;
    this.lastPlayedIds.clear();
    this.uploadedSampleVersions.clear();
    this.mutedSampleBuffer = null;

    if (this.workletNode) {
      try {
        this.workletNode.port.postMessage({ type: 'allNotesOff' });
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // Ignore disconnect errors on shutdown
      }
      this.workletNode = null;
    }

    if (this.masterGainNode) {
      try {
        this.masterGainNode.disconnect();
      } catch {
        // Ignore
      }
      this.masterGainNode = null;
    }

    if (this.sampleBank) {
      this.sampleBank.clear();
      this.sampleBank = null;
    }

    if (this.ctx) {
      if (this.ownsContext) {
        void this.ctx.close().catch(() => {});
      }
      this.ctx = null;
    }
  }
}
