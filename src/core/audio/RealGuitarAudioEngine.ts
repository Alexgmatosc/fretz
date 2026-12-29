import type { NoteEvent, TrackInfo } from '../engine/types';
import { detectDspProfile } from './DspProfileSelector';
import { detectAudioCapabilities } from './HybridWasmAudioEngine';
import {
  EcoIrAmpChain,
  NamStudioAmpChain,
  PROFILE_AMP_RIGS,
  type IRealAmpChain,
} from './RealAmpChain';
import { RealGuitarDiSampler } from './RealGuitarDiSampler';
import type { AudioEngineTelemetry, DspProfileId, DspProfileOverride, IAudioEngine } from './types';

export type RealAmpBackend = 'nam-studio' | 'eco-ir';

export interface RealGuitarAudioEngineOptions {
  backend: RealAmpBackend;
  isMobile?: boolean;
  onFatalError?: (reason: string) => void;
  onTelemetry?: (telemetry: AudioEngineTelemetry) => void;
}

/**
 * High-realism guitar audio engine combining:
 * - Real recorded 48 kHz guitar DI samples (`geoffs-guitar-di`, CC BY 4.0) via `RealGuitarDiSampler`
 *   (full sustain, palm mutes, legato, dead notes, bends, vibrato, slides, 6-string mono-choke bus,
 *    45 ms AudioContext look-ahead scheduling)
 * - Real Neural Amp Modeler WASM (`neural-amp-modeler-wasm` `.nam` + `.wav` cab IR) in Studio Mode,
 *   or lightweight WebAudio preamp + real `.wav` cab IR (`ConvolverNode`) in Eco / Mobile Mode.
 */
export class RealGuitarAudioEngine implements IAudioEngine {
  private readonly backend: RealAmpBackend;
  private readonly isMobile: boolean;
  private readonly onTelemetry?: (telemetry: AudioEngineTelemetry) => void;

  private ctx: AudioContext | null = null;
  private sampler: RealGuitarDiSampler | null = null;
  private ampChain: IRealAmpChain | null = null;
  private telemetryTimer: number | null = null;

  private initialized = false;
  private disposed = false;
  private enabled = true;
  private masterVolume = 0.9;
  private transposeSemitones = 0;

  private detectedProfile: DspProfileId = 'clean-guitar';
  private profileOverride: DspProfileOverride = 'auto';
  private activeProfile: DspProfileId = 'clean-guitar';

  constructor(options: RealGuitarAudioEngineOptions) {
    this.backend = options.backend;
    this.isMobile =
      options.isMobile ??
      (typeof window !== 'undefined' && typeof window.innerWidth === 'number'
        ? window.innerWidth < 768
        : false);
    this.onTelemetry = options.onTelemetry;
  }

  public getBackend(): RealAmpBackend {
    return this.backend;
  }

  public async init(): Promise<void> {
    if (this.initialized || this.disposed) return;

    const caps = detectAudioCapabilities();
    if (!caps.hasAudioContext) {
      throw new Error('Web Audio API is not supported in this browser.');
    }
    if (this.backend === 'nam-studio' && (!caps.hasAudioWorklet || !caps.hasWebAssembly)) {
      throw new Error(caps.reason ?? 'Browser lacks AudioWorklet/WebAssembly for NAM Studio.');
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });
    this.ctx = ctx;

    const sampler = new RealGuitarDiSampler(ctx, {
      maxMemoryBytes: (this.isMobile ? 8 : 20) * 1024 * 1024,
      lookAheadSec: 0.045,
    });

    const manifest = await sampler.loadManifest();
    if (!manifest) {
      sampler.dispose();
      void ctx.close().catch(() => {});
      this.ctx = null;
      throw new Error('Failed to load Geoff Guitar DI sample manifest.');
    }

    const ampChain: IRealAmpChain =
      this.backend === 'nam-studio' ? new NamStudioAmpChain(ctx) : new EcoIrAmpChain(ctx);

    try {
      await ampChain.init();
      await ampChain.setProfile(this.activeProfile);
    } catch (err) {
      sampler.dispose();
      await ampChain.dispose().catch(() => {});
      void ctx.close().catch(() => {});
      this.ctx = null;
      throw err;
    }

    if (this.disposed) {
      sampler.dispose();
      await ampChain.dispose().catch(() => {});
      void ctx.close().catch(() => {});
      return;
    }

    // Sum all 6 guitar strings BEFORE entering the amp for realistic chord intermodulation!
    sampler.output.connect(ampChain.input);
    ampChain.output.connect(ctx.destination);
    ampChain.setOutputGain(this.enabled ? this.masterVolume : 0);

    this.sampler = sampler;
    this.ampChain = ampChain;
    this.sampler.setTranspose(this.transposeSemitones);
    this.initialized = true;

    // Periodic lightweight telemetry (~600 ms, never per-frame)
    this.telemetryTimer = Number(
      globalThis.setInterval(() => {
        if (!this.disposed && this.initialized) {
          this.onTelemetry?.(this.getTelemetry());
        }
      }, 600),
    );
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.ampChain) {
      this.ampChain.setOutputGain(enabled ? this.masterVolume : 0);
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
    this.sampler?.setTranspose(this.transposeSemitones);
  }

  public setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1.5, volume));
    if (this.ampChain && this.enabled) {
      this.ampChain.setOutputGain(this.masterVolume);
    }
  }

  public setTrackContext(track: TrackInfo | null): void {
    this.detectedProfile = detectDspProfile(track);
    if (this.profileOverride === 'auto') {
      this.activeProfile = this.detectedProfile;
      if (this.ampChain && this.initialized) {
        void this.ampChain.setProfile(this.activeProfile).catch(() => {});
      }
    }
  }

  public setDspProfileOverride(override: DspProfileOverride): void {
    this.profileOverride = override;
    this.activeProfile = override === 'auto' ? this.detectedProfile : override;
    if (this.ampChain && this.initialized) {
      void this.ampChain.setProfile(this.activeProfile).catch(() => {});
    }
  }

  public async prefetchTrackNotes(trackNotes: ReadonlyArray<NoteEvent>): Promise<void> {
    if (!this.sampler || this.disposed) return;
    await this.sampler.prefetchForTrack(trackNotes);
    this.onTelemetry?.(this.getTelemetry());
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
    this.sampler?.allNotesOff();
  }

  public scheduleTrackNotes(
    trackNotes: ReadonlyArray<NoteEvent>,
    currentMs: number,
    playbackSpeed: number,
    isPlaying: boolean,
  ): void {
    if (!this.enabled || !this.initialized || !this.ctx || !this.sampler) {
      if (!isPlaying) this.allNotesOff();
      return;
    }
    if (isPlaying && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    this.sampler.scheduleWindow(trackNotes, currentMs, playbackSpeed, isPlaying);
  }

  public syncActiveNotes(activeNotes: NoteEvent[], isPlaying: boolean): void {
    // Fallback compatibility when caller only passes activeNotes instead of full trackNotes
    if (!this.enabled || !this.initialized || !this.ctx || !this.sampler) {
      if (!isPlaying) this.allNotesOff();
      return;
    }
    if (!isPlaying) {
      this.allNotesOff();
      return;
    }
    const now = this.ctx.currentTime;
    for (let i = 0; i < activeNotes.length; i++) {
      const note = activeNotes[i]!;
      this.sampler.triggerNoteAt(note, now, Math.max(0.06, note.durationMs / 1000));
    }
  }

  public getTelemetry(): AudioEngineTelemetry {
    const stats = this.sampler?.getStats() ?? {
      cachedSamples: 0,
      memoryBytes: 0,
      activeVoices: 0,
    };
    const rig = PROFILE_AMP_RIGS[this.activeProfile];
    const base = typeof this.ctx?.baseLatency === 'number' ? this.ctx.baseLatency : 0;
    const out = typeof this.ctx?.outputLatency === 'number' ? this.ctx.outputLatency : 0;
    const latencyMs =
      Math.round((base + out + 128 / (this.ctx?.sampleRate || 48000)) * 1000 * 10) / 10;

    return {
      activeVoices: stats.activeVoices,
      cachedSampleSlots: stats.cachedSamples,
      sampleMemoryBytes: stats.memoryBytes,
      wasmHeapBytes: this.backend === 'nam-studio' ? 455144 : 0,
      estimatedLatencyMs: latencyMs,
      sampleRate: this.ctx?.sampleRate ?? 48000,
      irName: rig.irName,
      ampModelName: this.backend === 'nam-studio' ? rig.namModelName : 'Eco Preamp + Real IR',
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;
    if (this.telemetryTimer !== null) {
      globalThis.clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
    this.sampler?.dispose();
    this.sampler = null;
    if (this.ampChain) {
      void this.ampChain.dispose();
      this.ampChain = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

/**
 * Renders a guitar track offline using `OfflineAudioContext` + `RealGuitarDiSampler` + `EcoIrAmpChain`
 * (real DI samples + real recorded `.wav` cabinet IR) for future Video Export Studio integration.
 */
export async function renderGuitarTrackOfflinePcm(
  notes: ReadonlyArray<NoteEvent>,
  startMs: number,
  endMs: number,
  profileId: DspProfileId,
  sampleRate = 48000,
): Promise<{ samples: Float32Array; sampleRate: number; durationMs: number }> {
  const durationMs = Math.max(200, endMs - startMs);
  const length = Math.ceil(((durationMs + 500) / 1000) * sampleRate);
  const offlineCtx = new OfflineAudioContext(2, length, sampleRate);

  const sampler = new RealGuitarDiSampler(offlineCtx);
  const amp = new EcoIrAmpChain(offlineCtx);
  await Promise.all([sampler.loadManifest(), amp.init()]);
  await amp.setProfile(profileId);

  const sliceNotes = notes.filter((n) => n.startMs >= startMs && n.startMs <= endMs);
  await sampler.prefetchForTrack(sliceNotes, 96);

  sampler.output.connect(amp.input);
  amp.output.connect(offlineCtx.destination);

  for (const note of sliceNotes) {
    const startSec = Math.max(0, (note.startMs - startMs) / 1000);
    const durSec = Math.max(0.05, Math.min(3.1, note.durationMs / 1000));
    sampler.triggerNoteAt(note, startSec, durSec);
  }

  const rendered = await offlineCtx.startRendering();
  const chL = rendered.getChannelData(0);
  const chR = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : chL;
  const interleaved = new Float32Array(rendered.length * 2);
  for (let i = 0; i < rendered.length; i++) {
    interleaved[i * 2] = chL[i]!;
    interleaved[i * 2 + 1] = chR[i]!;
  }

  sampler.dispose();
  await amp.dispose();

  return {
    samples: interleaved,
    sampleRate,
    durationMs: (rendered.length / sampleRate) * 1000,
  };
}
