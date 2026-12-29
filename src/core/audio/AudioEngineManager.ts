import type { NoteEvent, TrackInfo } from '../engine/types';
import { detectDspProfile } from './DspProfileSelector';
import { FallbackSynth } from './FallbackSynth';
import {
  HybridWasmAudioEngine,
  detectAudioCapabilities,
  type HybridWasmAudioEngineOptions,
} from './HybridWasmAudioEngine';
import { RealGuitarAudioEngine } from './RealGuitarAudioEngine';
import type {
  AudioCapabilities,
  AudioEngineMode,
  AudioEngineSnapshot,
  AudioEngineStatus,
  AudioEngineTelemetry,
  DspProfileId,
  DspProfileOverride,
  IAudioEngine,
} from './types';

export interface AudioEngineManagerOptions {
  preferredMode?: AudioEngineMode;
  isMobile?: boolean;
  hybridOptions?: Omit<HybridWasmAudioEngineOptions, 'onFatalError' | 'onTelemetry'>;
  /** Optional custom factory for injecting mock hybrid engines in unit tests */
  createHybridEngine?: (callbacks: {
    onFatalError: (reason: string) => void;
    onTelemetry: (telemetry: AudioEngineTelemetry) => void;
  }) => IAudioEngine;
  /** Optional custom factory for injecting mock NAM/Eco engines in unit tests */
  createRealGuitarEngine?: (
    backend: 'nam-studio' | 'eco-ir',
    callbacks: {
      onFatalError: (reason: string) => void;
      onTelemetry: (telemetry: AudioEngineTelemetry) => void;
    },
  ) => IAudioEngine;
  /** Optional custom factory for injecting mock fallback synths in unit tests */
  createFallbackSynth?: () => FallbackSynth;
  /** Optional capability probe override for unit tests */
  detectCapabilities?: () => AudioCapabilities;
}

const EMPTY_TELEMETRY: AudioEngineTelemetry = {
  activeVoices: 0,
  cachedSampleSlots: 0,
  sampleMemoryBytes: 0,
  wasmHeapBytes: 0,
  estimatedLatencyMs: 0,
  sampleRate: 48000,
  irName: 'clean-1x12',
};

/**
 * Single platform-agnostic façade coordinating the Hybrid WebAudio/WASM DSP engine
 * and transparent fallback to native `@coderline/alphatab` + `FallbackSynth`.
 *
 * Guarantees zero blocking errors: any missing browser capability, WASM load error,
 * or runtime worklet crash automatically switches to `'native-fallback'`.
 */
export class AudioEngineManager implements IAudioEngine {
  private readonly options: AudioEngineManagerOptions;
  private readonly fallbackSynth: FallbackSynth;
  private readonly detectCaps: () => AudioCapabilities;
  private readonly listeners = new Set<(snapshot: AudioEngineSnapshot) => void>();

  private hybridEngine: IAudioEngine | null = null;
  private insertContext: AudioContext | null = null;
  private preferredMode: AudioEngineMode;
  private activeMode: AudioEngineMode = 'native-fallback';
  private status: AudioEngineStatus = 'initializing';
  private fallbackReason: string | null = null;
  private fallbackSynthEnabled = false;

  private currentTrack: TrackInfo | null = null;
  private detectedProfile: DspProfileId = 'clean-guitar';
  private profileOverride: DspProfileOverride = 'auto';
  private masterVolume = 0.85;
  private transposeSemitones = 0;
  private telemetry: AudioEngineTelemetry = { ...EMPTY_TELEMETRY };
  private capabilities: AudioCapabilities;
  private disposed = false;

  constructor(options: AudioEngineManagerOptions = {}) {
    this.options = options;
    this.preferredMode = options.preferredMode ?? 'hybrid-wasm';
    this.detectCaps = options.detectCapabilities ?? detectAudioCapabilities;
    this.capabilities = this.detectCaps();
    this.fallbackSynth = options.createFallbackSynth
      ? options.createFallbackSynth()
      : new FallbackSynth();
  }

  public async init(): Promise<void> {
    if (this.disposed) return;

    if (this.preferredMode === 'native-fallback') {
      this.activeMode = 'native-fallback';
      this.status = 'ready';
      this.fallbackReason = null;
      this.emit();
      return;
    }

    if (this.preferredMode === 'nam-studio' || this.preferredMode === 'eco-ir') {
      await this.startRealGuitarEngine(this.preferredMode);
      return;
    }

    await this.startHybridEngine();
  }

  private async startRealGuitarEngine(requestedBackend: 'nam-studio' | 'eco-ir'): Promise<void> {
    this.capabilities = this.detectCaps();
    if (!this.capabilities.hasAudioContext) {
      this.triggerFallback(this.capabilities.reason ?? 'Web Audio API is unavailable.');
      return;
    }

    this.status = 'initializing';
    this.fallbackReason = null;
    this.emit();

    const backendsToTry: Array<'nam-studio' | 'eco-ir'> =
      requestedBackend === 'nam-studio'
        ? this.capabilities.supported
          ? ['nam-studio', 'eco-ir']
          : ['eco-ir']
        : ['eco-ir'];

    let lastError = 'Unable to initialize Real Guitar DI engine.';

    for (const backend of backendsToTry) {
      const callbacks = {
        onFatalError: (reason: string) => {
          if (this.disposed) return;
          this.triggerFallback(reason);
        },
        onTelemetry: (telemetry: AudioEngineTelemetry) => {
          if (this.disposed || this.activeMode !== backend) return;
          this.telemetry = telemetry;
          this.emit();
        },
      };

      const engine = this.options.createRealGuitarEngine
        ? this.options.createRealGuitarEngine(backend, callbacks)
        : new RealGuitarAudioEngine({
            backend,
            isMobile: this.options.isMobile ?? this.options.hybridOptions?.isMobile,
            ...callbacks,
          });

      try {
        await engine.init();
        if (this.disposed) {
          engine.dispose();
          return;
        }

        if (this.hybridEngine) {
          this.hybridEngine.dispose();
        }
        this.hybridEngine = engine;
        this.hybridEngine.setTranspose(this.transposeSemitones);
        this.hybridEngine.setMasterVolume(this.masterVolume);
        this.hybridEngine.setTrackContext(this.currentTrack);
        this.hybridEngine.setDspProfileOverride(this.profileOverride);
        this.hybridEngine.setEnabled(!this.fallbackSynthEnabled);

        this.activeMode = backend;
        this.status = 'ready';
        this.fallbackReason =
          backend !== requestedBackend
            ? `NAM WASM unavailable (${lastError}); switched to Eco Real IR mode.`
            : null;
        this.telemetry = this.hybridEngine.getTelemetry();
        this.emit();
        return;
      } catch (error) {
        try {
          engine.dispose();
        } catch {
          // Ignore cleanup errors
        }
        lastError =
          error instanceof Error ? error.message : `Failed to initialize ${backend} engine.`;
      }
    }

    this.triggerFallback(lastError);
  }

  public async setInsertContext(ctx: AudioContext | null): Promise<void> {
    if (this.disposed || this.insertContext === ctx) return;
    this.insertContext = ctx;
    if (this.preferredMode === 'hybrid-wasm' && ctx) {
      await this.startHybridEngine();
    }
  }

  public getInsertNode(): AudioNode | null {
    if (this.activeMode !== 'hybrid-wasm' || !this.hybridEngine) return null;
    if (this.hybridEngine instanceof HybridWasmAudioEngine) {
      return this.hybridEngine.getInsertNode();
    }
    return null;
  }

  public isInsertMode(): boolean {
    if (this.hybridEngine instanceof HybridWasmAudioEngine) {
      return this.hybridEngine.isInsertMode();
    }
    return false;
  }

  private async startHybridEngine(): Promise<void> {
    this.capabilities = this.detectCaps();
    if (!this.capabilities.supported) {
      this.triggerFallback(
        this.capabilities.reason ?? 'Browser lacks WebAssembly/AudioWorklet support.',
      );
      return;
    }

    this.status = 'initializing';
    this.fallbackReason = null;
    this.emit();

    const callbacks = {
      onFatalError: (reason: string) => {
        if (this.disposed) return;
        this.triggerFallback(reason);
      },
      onTelemetry: (telemetry: AudioEngineTelemetry) => {
        if (this.disposed || this.activeMode !== 'hybrid-wasm') return;
        this.telemetry = telemetry;
        this.emit();
      },
    };

    const engine = this.options.createHybridEngine
      ? this.options.createHybridEngine(callbacks)
      : new HybridWasmAudioEngine({
          ...this.options.hybridOptions,
          ...callbacks,
        });

    try {
      if (engine instanceof HybridWasmAudioEngine && this.insertContext) {
        await engine.init(this.insertContext);
      } else {
        await engine.init();
      }
      if (this.disposed) {
        engine.dispose();
        return;
      }

      if (this.hybridEngine) {
        this.hybridEngine.dispose();
      }
      this.hybridEngine = engine;
      this.hybridEngine.setTranspose(this.transposeSemitones);
      this.hybridEngine.setMasterVolume(this.masterVolume);
      this.hybridEngine.setTrackContext(this.currentTrack);
      this.hybridEngine.setDspProfileOverride(this.profileOverride);
      this.hybridEngine.setEnabled(!this.fallbackSynthEnabled);

      this.activeMode = 'hybrid-wasm';
      this.status = 'ready';
      this.fallbackReason = null;
      this.telemetry = this.hybridEngine.getTelemetry();
      this.emit();
    } catch (error) {
      try {
        engine.dispose();
      } catch {
        // Ignore cleanup errors on failed init
      }
      const message =
        error instanceof Error ? error.message : 'Unable to initialize Hybrid WASM audio engine.';
      this.triggerFallback(message);
    }
  }

  private triggerFallback(reason: string): void {
    if (this.hybridEngine) {
      try {
        this.hybridEngine.dispose();
      } catch {
        // Ignore cleanup error
      }
      this.hybridEngine = null;
    }
    this.activeMode = 'native-fallback';
    this.status = 'fallback';
    this.fallbackReason = reason;
    this.telemetry = { ...EMPTY_TELEMETRY };
    this.emit();
  }

  public async setPreferredMode(mode: AudioEngineMode): Promise<void> {
    if (this.disposed) return;
    this.preferredMode = mode;

    if (mode === 'native-fallback') {
      if (this.hybridEngine) {
        this.hybridEngine.dispose();
        this.hybridEngine = null;
      }
      this.activeMode = 'native-fallback';
      this.status = 'ready';
      this.fallbackReason = null;
      this.telemetry = { ...EMPTY_TELEMETRY };
      this.emit();
      return;
    }

    if (mode === 'nam-studio' || mode === 'eco-ir') {
      await this.startRealGuitarEngine(mode);
      return;
    }

    await this.startHybridEngine();
  }

  public setFallbackSynthEnabled(enabled: boolean): void {
    this.fallbackSynthEnabled = enabled;
    this.fallbackSynth.setEnabled(enabled);
    if (this.hybridEngine) {
      this.hybridEngine.setEnabled(!enabled && this.activeMode !== 'native-fallback');
    }
    this.emit();
  }

  public setEnabled(enabled: boolean): void {
    if (this.activeMode !== 'native-fallback' && this.hybridEngine) {
      this.hybridEngine.setEnabled(enabled);
    } else {
      this.fallbackSynth.setEnabled(enabled);
    }
  }

  public isEnabled(): boolean {
    return this.activeMode !== 'native-fallback'
      ? Boolean(this.hybridEngine?.isEnabled())
      : this.fallbackSynthEnabled;
  }

  public setTranspose(semitones: number): void {
    this.transposeSemitones = Math.max(-12, Math.min(12, Math.round(semitones)));
    this.fallbackSynth.setTranspose(this.transposeSemitones);
    this.hybridEngine?.setTranspose(this.transposeSemitones);
  }

  public setTrackContext(track: TrackInfo | null): void {
    this.currentTrack = track;
    this.detectedProfile = detectDspProfile(track);
    this.hybridEngine?.setTrackContext(track);
    this.emit();
  }

  public setDspProfileOverride(override: DspProfileOverride): void {
    this.profileOverride = override;
    this.hybridEngine?.setDspProfileOverride(override);
    this.emit();
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1.5, volume));
    this.hybridEngine?.setMasterVolume(this.masterVolume);
  }

  public unlock(): void {
    this.fallbackSynth.unlock();
    this.hybridEngine?.unlock();
  }

  public allNotesOff(): void {
    this.hybridEngine?.allNotesOff();
    this.fallbackSynth.syncActiveNotes([], false);
  }

  public syncActiveNotes(activeNotes: NoteEvent[], isPlaying: boolean): void {
    if (this.fallbackSynthEnabled) {
      this.fallbackSynth.syncActiveNotes(activeNotes, isPlaying);
      return;
    }

    if (this.activeMode !== 'native-fallback' && this.hybridEngine) {
      this.hybridEngine.syncActiveNotes(activeNotes, isPlaying);
    }
  }

  public scheduleTrackNotes(
    trackNotes: ReadonlyArray<NoteEvent>,
    currentMs: number,
    playbackSpeed: number,
    isPlaying: boolean,
  ): void {
    if (this.fallbackSynthEnabled) return;
    if (this.activeMode !== 'native-fallback' && this.hybridEngine?.scheduleTrackNotes) {
      this.hybridEngine.scheduleTrackNotes(trackNotes, currentMs, playbackSpeed, isPlaying);
    }
  }

  public async prefetchTrackNotes(trackNotes: ReadonlyArray<NoteEvent>): Promise<void> {
    if (this.activeMode !== 'native-fallback' && this.hybridEngine?.prefetchTrackNotes) {
      await this.hybridEngine.prefetchTrackNotes(trackNotes);
    }
  }

  public getTelemetry(): AudioEngineTelemetry {
    if (this.activeMode !== 'native-fallback' && this.hybridEngine) {
      return this.hybridEngine.getTelemetry();
    }
    return { ...this.telemetry };
  }

  public getActiveMode(): AudioEngineMode {
    return this.activeMode;
  }

  public getSnapshot(): AudioEngineSnapshot {
    const activeProfile: DspProfileId =
      this.profileOverride === 'auto' ? this.detectedProfile : this.profileOverride;

    return {
      preferredMode: this.preferredMode,
      activeMode: this.activeMode,
      status: this.status,
      fallbackReason: this.fallbackReason,
      dspProfileOverride: this.profileOverride,
      detectedProfile: this.detectedProfile,
      activeProfile,
      fallbackSynthEnabled: this.fallbackSynthEnabled,
      capabilities: this.capabilities,
      telemetry: this.getTelemetry(),
    };
  }

  public subscribe(listener: (snapshot: AudioEngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();
    if (this.hybridEngine) {
      this.hybridEngine.dispose();
      this.hybridEngine = null;
    }
    this.fallbackSynth.dispose();
    this.status = 'disabled';
  }
}
