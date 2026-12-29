import type { IAudioSynthEngine } from '../engine/contracts';
import type { NoteEvent, TrackInfo } from '../engine/types';

export type AudioEngineMode = 'nam-studio' | 'eco-ir' | 'hybrid-wasm' | 'native-fallback';

export type AudioEngineStatus = 'initializing' | 'ready' | 'fallback' | 'disabled';

export type DspProfileId =
  'clean-guitar' | 'acoustic-guitar' | 'bass' | 'distorted-guitar' | 'distorted-bass';

export type DspProfileOverride = 'auto' | DspProfileId;

export type ImpulseResponseId =
  'clean-1x12' | 'acoustic-dreadnought' | 'bass-4x10' | 'highgain-4x12' | 'bass-8x10-drive';

export type FretZone = 'open-low' | 'mid' | 'high' | 'upper';

export type VelocityLayer = 'soft' | 'medium' | 'hard';

export type SampleInstrumentFamily = 'electric-guitar' | 'acoustic-guitar' | 'electric-bass';

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export interface WaveshaperParams {
  enabled: boolean;
  drive: number;
  asymmetry: number;
  mix: number;
  outputGain: number;
}

export interface MultibandBassParams {
  enabled: boolean;
  xoverCoeff: number;
  lowThresh: number;
  lowRatio: number;
  highThresh: number;
  highRatio: number;
  lowMakeup: number;
  highMakeup: number;
}

export interface DspProfileConfig {
  id: DspProfileId;
  label: string;
  shortLabel: string;
  description: string;
  sampleFamily: SampleInstrumentFamily;
  irId: ImpulseResponseId;
  irWetMix: number;
  outputTrim: number;
  preEq: BiquadCoeffs;
  postEq: BiquadCoeffs;
  waveshaper: WaveshaperParams;
  multiband: MultibandBassParams;
}

export interface SampleFamilySpec {
  baseMidiByZone: Record<FretZone, number>;
  durationSec: number;
  brightness: number;
  decay: number;
  /** Optional external lazy-loaded dry sample URLs keyed by `${fretZone}:${velocityLayer}` */
  externalLayers?: Record<string, string>;
}

export interface SamplePackManifest {
  version: number;
  description: string;
  sampleRate: number;
  maxMemoryMbDesktop: number;
  maxMemoryMbMobile: number;
  fretZones: Record<FretZone, { minFret: number; maxFret: number; anchorFret: number }>;
  velocityLayers: Record<
    VelocityLayer,
    { minVelocity: number; maxVelocity: number; pickHardness: number }
  >;
  families: Record<SampleInstrumentFamily, SampleFamilySpec>;
}

export interface AudioCapabilities {
  hasAudioContext: boolean;
  hasAudioWorklet: boolean;
  hasWebAssembly: boolean;
  supported: boolean;
  reason: string | null;
}

export interface AudioEngineTelemetry {
  activeVoices: number;
  cachedSampleSlots: number;
  sampleMemoryBytes: number;
  wasmHeapBytes: number;
  estimatedLatencyMs: number;
  sampleRate: number;
  irName: ImpulseResponseId | string;
  ampModelName?: string;
}

export interface AudioEngineSnapshot {
  preferredMode: AudioEngineMode;
  activeMode: AudioEngineMode;
  status: AudioEngineStatus;
  fallbackReason: string | null;
  dspProfileOverride: DspProfileOverride;
  detectedProfile: DspProfileId;
  activeProfile: DspProfileId;
  fallbackSynthEnabled: boolean;
  capabilities: AudioCapabilities;
  telemetry: AudioEngineTelemetry;
}

/**
 * Platform-agnostic hybrid audio engine contract designed for 1:1 reuse
 * in future native Rust/C++ desktop or VST3/AU plugin targets.
 */
export interface IAudioEngine extends IAudioSynthEngine {
  init(): Promise<void>;
  setTrackContext(track: TrackInfo | null): void;
  setDspProfileOverride(override: DspProfileOverride): void;
  setMasterVolume(volume: number): void;
  allNotesOff(): void;
  syncActiveNotes(activeNotes: NoteEvent[], isPlaying: boolean): void;
  scheduleTrackNotes?(
    trackNotes: ReadonlyArray<NoteEvent>,
    currentMs: number,
    playbackSpeed: number,
    isPlaying: boolean,
  ): void;
  prefetchTrackNotes?(trackNotes: ReadonlyArray<NoteEvent>): Promise<void>;
  getTelemetry(): AudioEngineTelemetry;
}
