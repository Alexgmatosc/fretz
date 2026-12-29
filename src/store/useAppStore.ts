import { create } from 'zustand';
import { DEFAULT_SOUNDFONT } from '../core/engine/soundFonts';
import type { TuningMode } from '../core/music/TuningRemapper';
import { DEFAULT_COLOR_THEME_ID, type ColorThemeId } from '../core/visual/colorThemes';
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
  revoicedChordCount: number;
  barreChordCount: number;
  openVoicingRatio: number;
  capoEnabled: boolean;
  capoAuto: boolean;
  capoFret: number;
  suggestedCapoFret: number;
  loopStartMeasure: number | null;
  loopEndMeasure: number | null;
  lastLoopRange: { start: number; end: number } | null;
  speedTrainer: SpeedTrainerConfig;

  // UI toggles
  mixerOpen: boolean;
  tuningOpen: boolean;
  settingsOpen: boolean;
  colorThemeId: ColorThemeId;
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
    revoicedChordCount?: number;
    barreChordCount?: number;
    openVoicingRatio?: number;
    capoEnabled?: boolean;
    capoAuto?: boolean;
    capoFret?: number;
    suggestedCapoFret?: number;
  }) => void;
  setLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
  updateSpeedTrainer: (patch: Partial<SpeedTrainerConfig>) => void;
  setMixerOpen: (open: boolean) => void;
  setTuningOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setColorThemeId: (themeId: ColorThemeId) => void;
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
  revoicedChordCount: 0,
  barreChordCount: 0,
  openVoicingRatio: 0,
  capoEnabled: false,
  capoAuto: true,
  capoFret: 0,
  suggestedCapoFret: 0,
  loopStartMeasure: null,
  loopEndMeasure: null,
  lastLoopRange: null,
  speedTrainer: { ...DEFAULT_SPEED_TRAINER },

  mixerOpen: false,
  tuningOpen: false,
  settingsOpen: false,
  colorThemeId: DEFAULT_COLOR_THEME_ID,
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
      revoicedChordCount: 0,
      barreChordCount: 0,
      openVoicingRatio: 0,
      capoEnabled: false,
      capoAuto: true,
      capoFret: 0,
      suggestedCapoFret: 0,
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
    set((state) => ({
      mixerOpen,
      tuningOpen: mixerOpen ? false : state.tuningOpen,
      settingsOpen: mixerOpen ? false : state.settingsOpen,
    })),
  setTuningOpen: (tuningOpen) =>
    set((state) => ({
      tuningOpen,
      mixerOpen: tuningOpen ? false : state.mixerOpen,
      settingsOpen: tuningOpen ? false : state.settingsOpen,
    })),
  setSettingsOpen: (settingsOpen) =>
    set((state) => ({
      settingsOpen,
      mixerOpen: settingsOpen ? false : state.mixerOpen,
      tuningOpen: settingsOpen ? false : state.tuningOpen,
    })),
  setColorThemeId: (colorThemeId) => set({ colorThemeId }),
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
