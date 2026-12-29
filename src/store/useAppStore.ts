import { create } from 'zustand';
import type {
  AudioEngineMode,
  AudioEngineSnapshot,
  AudioEngineStatus,
  AudioEngineTelemetry,
  DspProfileId,
  DspProfileOverride,
} from '../core/audio/types';
import { DEFAULT_SOUNDFONT } from '../core/engine/soundFonts';
import type { TuningMode } from '../core/music/TuningRemapper';
import type {
  ChordEvent,
  MeasureInfo,
  PlayerStatus,
  ScoreMetadata,
  SpeedTrainerConfig,
  TrackInfo,
} from '../core/engine/types';

interface AppState {
  status: PlayerStatus;
  fileName: string | null;
  errorMessage: string | null;
  soundFontReady: boolean;
  soundFontProgress: number; // 0..100
  activeSoundFontId: string;
  activeSoundFontLabel: string;
  layeredSoundFonts: string[];
  audioEnginePreferred: AudioEngineMode;
  audioEngineActive: AudioEngineMode;
  audioEngineStatus: AudioEngineStatus;
  audioEngineFallbackReason: string | null;
  wasmInsertAttached: boolean;
  dspProfileOverride: DspProfileOverride;
  detectedDspProfile: DspProfileId;
  activeDspProfile: DspProfileId;
  audioTelemetry: AudioEngineTelemetry;
  metadata: ScoreMetadata | null;
  measures: MeasureInfo[];
  tracks: TrackInfo[];
  selectedTrackIndex: number;
  currentMeasure: number; // discrete updates only (on measure boundary)
  currentChord: ChordEvent | null; // discrete updates only (on chord change)
  noteCountByTrack: Record<number, number>;

  // Practice suite (v0.2.0) + Tuning Interpolation
  playbackSpeed: number; // 0.25 - 1.50
  metronomeEnabled: boolean;
  countInEnabled: boolean;
  transposeSemitones: number; // -12 to +12
  tuningMode: TuningMode;
  targetTuningPresetId: string | null;
  effectiveTuning: number[] | null;
  effectiveStringCount: number | null;
  octaveShiftedCount: number;
  loopStartMeasure: number | null;
  loopEndMeasure: number | null;
  lastLoopRange: { start: number; end: number } | null;
  speedTrainer: SpeedTrainerConfig;

  // UI toggles
  mixerOpen: boolean;
  tuningOpen: boolean;
  showChords: boolean;
  showDiagnostics: boolean;
  dynamicBackgroundEnabled: boolean;

  setStatus: (status: PlayerStatus) => void;
  setFileName: (fileName: string | null) => void;
  setError: (message: string | null) => void;
  setSoundFontProgress: (progress: number, ready?: boolean) => void;
  setActiveSoundFont: (id: string, label: string) => void;
  addLayeredSoundFont: (label: string) => void;
  clearLayeredSoundFonts: () => void;
  setAudioEngineSnapshot: (snapshot: AudioEngineSnapshot) => void;
  setWasmInsertAttached: (attached: boolean) => void;
  setDspProfileOverride: (override: DspProfileOverride) => void;
  setScoreLoaded: (
    metadata: ScoreMetadata,
    measures: MeasureInfo[],
    tracks: TrackInfo[],
    noteCountByTrack: Record<number, number>,
  ) => void;
  setSelectedTrackIndex: (index: number) => void;
  setCurrentMeasure: (measure: number) => void;
  setCurrentChord: (chord: ChordEvent | null) => void;
  updateTrackState: (
    index: number,
    patch: Partial<Pick<TrackInfo, 'volume' | 'isMuted' | 'isSolo'>>,
  ) => void;

  setPlaybackSpeed: (speed: number) => void;
  setMetronomeEnabled: (enabled: boolean) => void;
  setCountInEnabled: (enabled: boolean) => void;
  setTransposeSemitones: (semitones: number) => void;
  setTuningAdaptation: (patch: {
    tuningMode: TuningMode;
    targetTuningPresetId: string | null;
    effectiveTuning: number[] | null;
    effectiveStringCount: number | null;
    octaveShiftedCount: number;
  }) => void;
  setLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
  updateSpeedTrainer: (patch: Partial<SpeedTrainerConfig>) => void;
  setMixerOpen: (open: boolean) => void;
  setTuningOpen: (open: boolean) => void;
  setShowChords: (show: boolean) => void;
  setShowDiagnostics: (show: boolean) => void;
  setDynamicBackgroundEnabled: (enabled: boolean) => void;
  resetScore: () => void;
}

const DEFAULT_SPEED_TRAINER: SpeedTrainerConfig = {
  enabled: false,
  startSpeed: 0.6,
  targetSpeed: 1.0,
  step: 0.05,
  everyLoops: 2,
  completedLoops: 0,
};

export const useAppStore = create<AppState>((set) => ({
  status: 'idle',
  fileName: null,
  errorMessage: null,
  soundFontReady: false,
  soundFontProgress: 0,
  activeSoundFontId: DEFAULT_SOUNDFONT.id,
  activeSoundFontLabel: DEFAULT_SOUNDFONT.shortName,
  layeredSoundFonts: [],
  audioEnginePreferred: 'nam-studio',
  audioEngineActive: 'native-fallback',
  audioEngineStatus: 'initializing',
  audioEngineFallbackReason: null,
  wasmInsertAttached: false,
  dspProfileOverride: 'auto',
  detectedDspProfile: 'clean-guitar',
  activeDspProfile: 'clean-guitar',
  audioTelemetry: {
    activeVoices: 0,
    cachedSampleSlots: 0,
    sampleMemoryBytes: 0,
    wasmHeapBytes: 0,
    estimatedLatencyMs: 0,
    sampleRate: 48000,
    irName: 'Eminence Governor 1x12',
    ampModelName: 'Fender Deluxe Reverb (NAM)',
  },
  metadata: null,
  measures: [],
  tracks: [],
  selectedTrackIndex: 0,
  currentMeasure: 0,
  currentChord: null,
  noteCountByTrack: {},

  playbackSpeed: 1.0,
  metronomeEnabled: false,
  countInEnabled: false,
  transposeSemitones: 0,
  tuningMode: 'original',
  targetTuningPresetId: null,
  effectiveTuning: null,
  effectiveStringCount: null,
  octaveShiftedCount: 0,
  loopStartMeasure: null,
  loopEndMeasure: null,
  lastLoopRange: null,
  speedTrainer: { ...DEFAULT_SPEED_TRAINER },

  mixerOpen: false,
  tuningOpen: false,
  showChords: false,
  showDiagnostics: false,
  dynamicBackgroundEnabled: true,

  setStatus: (status) => set({ status }),
  setFileName: (fileName) => set({ fileName }),
  setError: (errorMessage) => set({ errorMessage, status: errorMessage ? 'error' : 'idle' }),
  setSoundFontProgress: (soundFontProgress, ready = false) =>
    set((state) => ({
      soundFontProgress,
      soundFontReady: ready ? true : soundFontProgress === 0 ? false : state.soundFontReady,
    })),
  setActiveSoundFont: (activeSoundFontId, activeSoundFontLabel) =>
    set({
      activeSoundFontId,
      activeSoundFontLabel,
      layeredSoundFonts: [],
      soundFontReady: false,
      soundFontProgress: 0,
    }),
  addLayeredSoundFont: (label) =>
    set((state) => ({
      layeredSoundFonts: [...state.layeredSoundFonts, label],
    })),
  clearLayeredSoundFonts: () => set({ layeredSoundFonts: [] }),
  setAudioEngineSnapshot: (snapshot) =>
    set({
      audioEnginePreferred: snapshot.preferredMode,
      audioEngineActive: snapshot.activeMode,
      audioEngineStatus: snapshot.status,
      audioEngineFallbackReason: snapshot.fallbackReason,
      dspProfileOverride: snapshot.dspProfileOverride,
      detectedDspProfile: snapshot.detectedProfile,
      activeDspProfile: snapshot.activeProfile,
      audioTelemetry: snapshot.telemetry,
    }),
  setWasmInsertAttached: (wasmInsertAttached) => set({ wasmInsertAttached }),
  setDspProfileOverride: (dspProfileOverride) => set({ dspProfileOverride }),
  setScoreLoaded: (metadata, measures, tracks, noteCountByTrack) =>
    set({
      metadata,
      measures,
      tracks,
      noteCountByTrack,
      selectedTrackIndex: tracks[0]?.index ?? 0,
      currentMeasure: 0,
      currentChord: null,
      loopStartMeasure: null,
      loopEndMeasure: null,
      lastLoopRange: null,
      playbackSpeed: 1.0,
      transposeSemitones: 0,
      tuningMode: 'original',
      targetTuningPresetId: null,
      effectiveTuning: null,
      effectiveStringCount: null,
      octaveShiftedCount: 0,
      speedTrainer: { ...DEFAULT_SPEED_TRAINER },
      errorMessage: null,
      status: 'ready',
    }),
  setSelectedTrackIndex: (selectedTrackIndex) => set({ selectedTrackIndex }),
  setCurrentMeasure: (currentMeasure) => set({ currentMeasure }),
  setCurrentChord: (currentChord) => set({ currentChord }),
  updateTrackState: (index, patch) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.index === index ? { ...track, ...patch } : track)),
    })),

  setPlaybackSpeed: (playbackSpeed) =>
    set({ playbackSpeed: Math.max(0.25, Math.min(1.5, Math.round(playbackSpeed * 100) / 100)) }),
  setMetronomeEnabled: (metronomeEnabled) => set({ metronomeEnabled }),
  setCountInEnabled: (countInEnabled) => set({ countInEnabled }),
  setTransposeSemitones: (transposeSemitones) =>
    set({ transposeSemitones: Math.max(-12, Math.min(12, Math.round(transposeSemitones))) }),
  setTuningAdaptation: (patch) => set(patch),
  setLoopRange: (loopStartMeasure, loopEndMeasure) =>
    set((state) => ({
      loopStartMeasure,
      loopEndMeasure,
      lastLoopRange:
        loopStartMeasure !== null && loopEndMeasure !== null
          ? { start: loopStartMeasure, end: loopEndMeasure }
          : state.lastLoopRange,
      speedTrainer: { ...state.speedTrainer, completedLoops: 0 },
    })),
  updateSpeedTrainer: (patch) =>
    set((state) => ({
      speedTrainer: { ...state.speedTrainer, ...patch },
    })),
  setMixerOpen: (mixerOpen) =>
    set((state) => ({ mixerOpen, tuningOpen: mixerOpen ? false : state.tuningOpen })),
  setTuningOpen: (tuningOpen) =>
    set((state) => ({ tuningOpen, mixerOpen: tuningOpen ? false : state.mixerOpen })),
  setShowChords: (showChords) => set({ showChords }),
  setShowDiagnostics: (showDiagnostics) => set({ showDiagnostics }),
  setDynamicBackgroundEnabled: (dynamicBackgroundEnabled) => set({ dynamicBackgroundEnabled }),
  resetScore: () =>
    set({
      status: 'idle',
      fileName: null,
      errorMessage: null,
      metadata: null,
      measures: [],
      tracks: [],
      selectedTrackIndex: 0,
      currentMeasure: 0,
      currentChord: null,
      noteCountByTrack: {},
      loopStartMeasure: null,
      loopEndMeasure: null,
      lastLoopRange: null,
      speedTrainer: { ...DEFAULT_SPEED_TRAINER },
    }),
}));
