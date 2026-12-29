import {
  createContext,
  useContext,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import type {
  CameraPresetId,
  InstrumentModelId,
} from '../../components/fretboard3d/instrumentPresets';
import type { AudioSyncState } from '../../core/engine/AudioSyncEngine';
import type {
  IAudioSynthEngine,
  IExternalAudioSync,
  IScoreEngine,
} from '../../core/engine/contracts';
import type { ColorThemeId } from '../../core/visual/colorThemes';
import type { SavedLoopPreset, SavedSongSummary } from '../../store/persistence';

export interface PendingFileBuffer {
  fileName: string;
  buffer: ArrayBuffer;
}

export interface PlayerContextValue {
  alphaTabHostRef: RefObject<HTMLDivElement | null>;
  bridgeRef: MutableRefObject<IScoreEngine | null>;
  audioSyncRef: MutableRefObject<IExternalAudioSync | null>;
  fallbackSynthRef: MutableRefObject<IAudioSynthEngine | null>;
  pendingFileBufferRef: MutableRefObject<PendingFileBuffer | null>;

  // Persistent visual & rig preferences
  instrumentModel: InstrumentModelId;
  setInstrumentModel: Dispatch<SetStateAction<InstrumentModelId>>;
  handleInstrumentModelChange: (model: InstrumentModelId) => void;
  cameraPreset: CameraPresetId;
  handleCameraPresetChange: (preset: CameraPresetId) => void;
  targetFps: 30 | 60;
  handleTargetFpsChange: (fps: 30 | 60) => void;
  handleColorThemeChange: (themeId: ColorThemeId) => void;
  handleToggleDynamicBackground: (enabled: boolean) => void;

  // Library & persistence state
  libraryOpen: boolean;
  setLibraryOpen: Dispatch<SetStateAction<boolean>>;
  openLibraryDrawer: () => void;
  songHistory: SavedSongSummary[];
  setSongHistory: Dispatch<SetStateAction<SavedSongSummary[]>>;
  activeSongId: string | null;
  setActiveSongId: Dispatch<SetStateAction<string | null>>;
  savedLoops: SavedLoopPreset[];
  setSavedLoops: Dispatch<SetStateAction<SavedLoopPreset[]>>;

  // Audio state owned across module transitions
  audioSyncState: AudioSyncState;
  setAudioSyncState: Dispatch<SetStateAction<AudioSyncState>>;
  fallbackSynthEnabled: boolean;
  setFallbackSynthEnabled: Dispatch<SetStateAction<boolean>>;
  fallbackAutoEnabled: boolean;
  setFallbackAutoEnabled: Dispatch<SetStateAction<boolean>>;
}

export const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayerContext(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayerContext must be used inside <PlayerProvider>.');
  }
  return ctx;
}
