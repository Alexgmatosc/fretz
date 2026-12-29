import type { StateCreator } from 'zustand';
import { DEFAULT_COLOR_THEME_ID, type ColorThemeId } from '../../core/visual/colorThemes';
import type { AppState } from '../useAppStore';

export type ActiveModuleId = 'player' | 'trainer' | 'studio';

export interface UiSlice {
  activeModule: ActiveModuleId;
  mixerOpen: boolean;
  tuningOpen: boolean;
  settingsOpen: boolean;
  colorThemeId: ColorThemeId;
  showDiagnostics: boolean;
  dynamicBackgroundEnabled: boolean;

  setActiveModule: (module: ActiveModuleId) => void;
  setMixerOpen: (open: boolean) => void;
  setTuningOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setColorThemeId: (themeId: ColorThemeId) => void;
  setShowDiagnostics: (show: boolean) => void;
  setDynamicBackgroundEnabled: (enabled: boolean) => void;
}

export const createUiSlice: StateCreator<AppState, [], [], UiSlice> = (set) => ({
  activeModule: 'trainer',
  mixerOpen: false,
  tuningOpen: false,
  settingsOpen: false,
  colorThemeId: DEFAULT_COLOR_THEME_ID,
  showDiagnostics: false,
  dynamicBackgroundEnabled: true,

  setActiveModule: (activeModule) => set({ activeModule }),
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
  setShowDiagnostics: (showDiagnostics) => set({ showDiagnostics }),
  setDynamicBackgroundEnabled: (dynamicBackgroundEnabled) => set({ dynamicBackgroundEnabled }),
});
