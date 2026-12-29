import type { ChordEvent, LoadedScoreData, NoteEvent } from './types';

/**
 * Platform-agnostic contracts for Fretz's core engine layers.
 *
 * Designed so the web implementation (`AlphaTabBridge`, `FallbackSynth`, `AudioSyncEngine`)
 * can be swapped with a native Rust/C++ (WASM) core or VST3/AU host wrapper without changing
 * the high-frequency renderer (`playbackRef` + Three.js / Canvas 2D) or UI shells.
 */

export interface PositionTickPayload {
  currentMs: number;
  currentTick: number;
  endMs: number;
  endTick: number;
  currentMeasure: number;
  currentBeatInMeasure: number;
  beatsPerMeasure: number;
  activeNotes: NoteEvent[];
  upcomingNotes: NoteEvent[];
}

export interface ScoreEngineCallbacks {
  onScoreLoaded?: (data: LoadedScoreData) => void;
  onSoundFontProgress?: (percent: number, loaded: boolean) => void;
  onPlayerReady?: () => void;
  onPlaybackStateChange?: (isPlaying: boolean) => void;
  onMeasureChange?: (measureIndex: number) => void;
  onChordChange?: (chord: ChordEvent | null) => void;
  onLoopCompleted?: () => void;
  onPositionTick?: (snapshot: PositionTickPayload) => void;
  onError?: (error: Error) => void;
}

export interface OfflineAudioMixTrack {
  index: number;
  volume: number;
  isMuted: boolean;
  isSolo: boolean;
}

export interface OfflineAudioPcmResult {
  /** Interleaved stereo Float32 PCM samples (`[L0, R0, L1, R1, ...]`). */
  samples: Float32Array;
  sampleRate: number;
  durationMs: number;
}

export interface CapturedAudioStream {
  stream: MediaStream;
  release: () => void;
}

/**
 * Core Guitar Pro / score playback engine contract.
 * Implemented on web by `AlphaTabBridge`; maps 1:1 to a future Rust/WASM or VST3/AU host bridge.
 */
export interface IScoreEngine {
  loadBuffer(buffer: ArrayBuffer): void;
  play(): void;
  pause(): void;
  playPause(): void;
  stop(): void;
  selectTrack(trackIndex: number): void;
  seekToMs(timeMs: number): void;
  seekToMeasure(measureIndex: number): void;
  setPlaybackSpeed(speed: number): void;
  setMasterVolume(volume: number): void;
  setMetronome(enabled: boolean): void;
  setCountIn(enabled: boolean): void;
  setTranspose(semitones: number): void;
  setTrackNotesOverride(
    trackIndex: number,
    notes: NoteEvent[] | null,
    baseTransposeSemitones?: number,
  ): void;
  setLoopMeasures(startMeasure: number | null, endMeasure: number | null): void;
  setTrackMute(trackIndex: number, isMuted: boolean): void;
  setTrackSolo(trackIndex: number, isSolo: boolean): void;
  setTrackVolume(trackIndex: number, volume: number): void;
  loadSoundFontUrl(url: string, append?: boolean): void;
  loadSoundFontFile(file: File, append?: boolean): Promise<void>;
  resetSoundFonts(): void;
  getLoadedScore(): LoadedScoreData | null;
  getOutputAudioContext(): AudioContext | null;
  attachOutputInsert(node: AudioNode): (() => void) | null;
  captureAudioStream(): CapturedAudioStream | null;
  exportAudioRangePcm(
    startMeasure: number,
    endMeasure: number,
    tracksMix: ReadonlyArray<OfflineAudioMixTrack>,
    options?: {
      sampleRate?: number;
      onProgress?: (fraction: number) => void;
      isCancelled?: () => boolean;
    },
  ): Promise<OfflineAudioPcmResult>;
  dispose(): void;
}

/**
 * Real-time plucked-string / instrument synthesizer contract.
 * Implemented by `FallbackSynth` today and target interface for the future
 * hybrid WebAudio/WASM + Impulse Response (IR) engine (#15) and native VST3/AU audio units.
 */
export interface IAudioSynthEngine {
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  setTranspose(semitones: number): void;
  unlock(): void;
  syncActiveNotes(activeNotes: NoteEvent[], isPlaying: boolean): void;
  dispose(): void;
}

export interface ExternalAudioSyncState {
  fileName: string | null;
  durationSec: number;
  enabled: boolean;
  offsetMs: number;
  volume: number;
}

/**
 * Contract for synchronizing an external backing audio track (.mp3/.wav) to the score clock.
 */
export interface IExternalAudioSync {
  loadFile(file: File): Promise<ExternalAudioSyncState>;
  unload(): void;
  setEnabled(enabled: boolean): void;
  setOffsetMs(offsetMs: number): void;
  setVolume(volume: number): void;
  setPlaybackRate(rate: number): void;
  syncToSongMs(songMs: number, isPlaying: boolean, forceSeek?: boolean): void;
  pause(): void;
  stop(): void;
  getState(): ExternalAudioSyncState;
  dispose(): void;
}
