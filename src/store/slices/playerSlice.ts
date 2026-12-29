import type { StateCreator } from 'zustand';
import { DEFAULT_SOUNDFONT } from '../../core/engine/soundFonts';
import type {
  ChordEvent,
  MeasureInfo,
  PlayerStatus,
  ScoreMetadata,
  TrackInfo,
} from '../../core/engine/types';
import type { AppState } from '../useAppStore';

export interface PlayerSlice {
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
  resetScore: () => void;
}

export const createPlayerSlice: StateCreator<AppState, [], [], PlayerSlice> = (set) => ({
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
    set((state) => ({
      metadata,
      measures,
      tracks,
      noteCountByTrack,
      selectedTrackIndex: tracks[0]?.index ?? 0,
      currentMeasure: 0,
      currentChord: null,
      errorMessage: null,
      status: 'ready',
      ...state.getTrainerResetPatch(),
    })),
  setSelectedTrackIndex: (selectedTrackIndex) => set({ selectedTrackIndex }),
  setCurrentMeasure: (currentMeasure) => set({ currentMeasure }),
  setCurrentChord: (currentChord) => set({ currentChord }),
  updateTrackState: (index, patch) =>
    set((state) => ({
      tracks: state.tracks.map((track) => (track.index === index ? { ...track, ...patch } : track)),
    })),
  resetScore: () =>
    set((state) => ({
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
      ...state.getTrainerResetPatch(),
    })),
});
