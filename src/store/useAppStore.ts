import { create } from 'zustand';
import { createPlayerSlice, type PlayerSlice } from './slices/playerSlice';
import { createTrainerSlice, type TrainerSlice } from './slices/trainerSlice';
import { createUiSlice, type UiSlice } from './slices/uiSlice';

export type AppState = PlayerSlice & TrainerSlice & UiSlice;

export type { ActiveModuleId } from './slices/uiSlice';

/**
 * Unified discrete Zustand store composed from domain slices:
 * - `playerSlice`: score loading, playback status, tracks, measures, SoundFonts
 * - `trainerSlice`: speed, loops, Speed Trainer, metronome, chords, tuning/capo
 * - `uiSlice`: active module, drawers, color theme, dynamic backdrop, diagnostics
 */
export const useAppStore = create<AppState>()((...a) => ({
  ...createPlayerSlice(...a),
  ...createTrainerSlice(...a),
  ...createUiSlice(...a),
}));
