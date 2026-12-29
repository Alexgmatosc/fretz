import type { StateCreator } from 'zustand';
import type { SpeedTrainerConfig } from '../../core/engine/types';
import type { TuningMode } from '../../core/music/TuningRemapper';
import type { AppState } from '../useAppStore';

export const DEFAULT_SPEED_TRAINER: SpeedTrainerConfig = {
  enabled: false,
  startSpeed: 0.6,
  targetSpeed: 1.0,
  step: 0.05,
  everyLoops: 2,
  completedLoops: 0,
};

export interface TuningAdaptationPatch {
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
}

export interface TrainerSlice {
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
  showChords: boolean;

  setPlaybackSpeed: (speed: number) => void;
  setMetronomeEnabled: (enabled: boolean) => void;
  setCountInEnabled: (enabled: boolean) => void;
  setTransposeSemitones: (semitones: number) => void;
  setTuningAdaptation: (patch: TuningAdaptationPatch) => void;
  setLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
  updateSpeedTrainer: (patch: Partial<SpeedTrainerConfig>) => void;
  setShowChords: (show: boolean) => void;
  getTrainerResetPatch: () => Partial<TrainerSlice>;
}

const INITIAL_TRAINER_STATE = {
  playbackSpeed: 1.0,
  metronomeEnabled: false,
  countInEnabled: false,
  transposeSemitones: 0,
  tuningMode: 'original' as TuningMode,
  targetTuningPresetId: null as string | null,
  effectiveTuning: null as number[] | null,
  effectiveStringCount: null as number | null,
  octaveShiftedCount: 0,
  revoicedChordCount: 0,
  barreChordCount: 0,
  openVoicingRatio: 0,
  capoEnabled: false,
  capoAuto: true,
  capoFret: 0,
  suggestedCapoFret: 0,
  loopStartMeasure: null as number | null,
  loopEndMeasure: null as number | null,
  lastLoopRange: null as { start: number; end: number } | null,
  speedTrainer: { ...DEFAULT_SPEED_TRAINER },
  showChords: false,
};

export const createTrainerSlice: StateCreator<AppState, [], [], TrainerSlice> = (set) => ({
  ...INITIAL_TRAINER_STATE,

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
  setShowChords: (showChords) => set({ showChords }),
  getTrainerResetPatch: () => ({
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
  }),
});
