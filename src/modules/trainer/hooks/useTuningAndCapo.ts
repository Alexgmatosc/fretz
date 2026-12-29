import { useCallback } from 'react';
import {
  findTuningPresetById,
  remapNotesToTuning,
  suggestOptimalCapo,
} from '../../../core/music/TuningRemapper';
import { setPlaybackTrackData } from '../../../store/playbackRef';
import { useAppStore } from '../../../store/useAppStore';
import { usePlayerContext } from '../../player/playerContext';

/**
 * Trainer domain hook: target instrument tuning remapping, pitch transposition,
 * and Smart Capo (auto/manual) orchestration.
 */
export function useTuningAndCapo() {
  const { bridgeRef, fallbackSynthRef, setInstrumentModel } = usePlayerContext();

  const applyTuningAndPitch = useCallback(
    (
      presetId: string | null,
      pitchSemitones: number,
      capoOverrides?: { enabled?: boolean; auto?: boolean; fret?: number },
    ) => {
      const bridge = bridgeRef.current;
      const loaded = bridge?.getLoadedScore();
      const state = useAppStore.getState();
      const trackIdx = state.selectedTrackIndex;
      const activeTrack = loaded?.tracks.find((t) => t.index === trackIdx);
      if (!bridge || !loaded || !activeTrack) return;

      const isBass = activeTrack.instrument === 'Bass';
      const clampedPitch = Math.max(-12, Math.min(12, Math.round(pitchSemitones)));
      const originalNotes = loaded.notesByTrack[trackIdx] ?? [];
      const preset = presetId ? findTuningPresetById(presetId) : null;
      const targetTuning = preset ? preset.tuning : activeTrack.tuning;

      const nextCapoEnabled = isBass ? false : (capoOverrides?.enabled ?? state.capoEnabled);
      const nextCapoAuto = isBass ? true : (capoOverrides?.auto ?? state.capoAuto);
      const manualCapoFret = isBass
        ? 0
        : Math.max(0, Math.min(9, Math.round(capoOverrides?.fret ?? state.capoFret)));

      const suggestedCapoFret = isBass
        ? 0
        : suggestOptimalCapo(originalNotes, targetTuning, clampedPitch);
      const resolvedCapoFret = nextCapoEnabled
        ? nextCapoAuto
          ? suggestedCapoFret
          : manualCapoFret
        : 0;

      if (!presetId && clampedPitch === 0 && resolvedCapoFret === 0) {
        bridge.setTranspose(0);
        fallbackSynthRef.current?.setTranspose(0);
        bridge.setTrackNotesOverride(trackIdx, null, 0);
        setPlaybackTrackData(originalNotes, loaded.measures);
        state.setTransposeSemitones(0);
        state.setTuningAdaptation({
          tuningMode: 'original',
          targetTuningPresetId: null,
          effectiveTuning: null,
          effectiveStringCount: null,
          octaveShiftedCount: 0,
          revoicedChordCount: 0,
          barreChordCount: 0,
          openVoicingRatio: 0,
          capoEnabled: nextCapoEnabled,
          capoAuto: nextCapoAuto,
          capoFret: 0,
          suggestedCapoFret,
        });
        return;
      }

      const result = remapNotesToTuning(originalNotes, targetTuning, clampedPitch, {
        capoFret: resolvedCapoFret,
        skipCapoSuggestion: true,
      });
      bridge.setTranspose(clampedPitch);
      fallbackSynthRef.current?.setTranspose(clampedPitch);
      bridge.setTrackNotesOverride(trackIdx, result.notes, clampedPitch);
      setPlaybackTrackData(result.notes, loaded.measures);
      state.setTransposeSemitones(clampedPitch);
      state.setTuningAdaptation({
        tuningMode: 'remap-frets',
        targetTuningPresetId: presetId,
        effectiveTuning: preset ? result.targetTuning : null,
        effectiveStringCount: preset ? result.targetStringCount : null,
        octaveShiftedCount: result.octaveShiftedCount,
        revoicedChordCount: result.revoicedChordCount,
        barreChordCount: result.barreChordCount,
        openVoicingRatio: result.openVoicingRatio,
        capoEnabled: nextCapoEnabled,
        capoAuto: nextCapoAuto,
        capoFret: result.capoFret,
        suggestedCapoFret,
      });
      if (preset && result.targetStringCount !== 6 && !preset.isBass) {
        setInstrumentModel('ltd-te200');
      }
    },
    [bridgeRef, fallbackSynthRef, setInstrumentModel],
  );

  const handleTargetTuningChange = useCallback(
    (presetId: string | null) => {
      const currentPitch = useAppStore.getState().transposeSemitones;
      applyTuningAndPitch(presetId, currentPitch);
    },
    [applyTuningAndPitch],
  );

  const handleTransposeChange = useCallback(
    (semitones: number) => {
      const currentPresetId = useAppStore.getState().targetTuningPresetId;
      applyTuningAndPitch(currentPresetId, semitones);
    },
    [applyTuningAndPitch],
  );

  const handleCapoEnabledChange = useCallback(
    (enabled: boolean) => {
      const state = useAppStore.getState();
      applyTuningAndPitch(state.targetTuningPresetId, state.transposeSemitones, {
        enabled,
        auto: enabled ? state.capoAuto : true,
      });
    },
    [applyTuningAndPitch],
  );

  const handleCapoAutoChange = useCallback(
    (auto: boolean) => {
      const state = useAppStore.getState();
      applyTuningAndPitch(state.targetTuningPresetId, state.transposeSemitones, {
        enabled: true,
        auto,
      });
    },
    [applyTuningAndPitch],
  );

  const handleCapoFretChange = useCallback(
    (fret: number) => {
      const state = useAppStore.getState();
      const clamped = Math.max(0, Math.min(9, Math.round(fret)));
      applyTuningAndPitch(state.targetTuningPresetId, state.transposeSemitones, {
        enabled: true,
        auto: false,
        fret: clamped,
      });
    },
    [applyTuningAndPitch],
  );

  const handleResetTuning = useCallback(() => {
    applyTuningAndPitch(null, 0, { enabled: false, auto: true, fret: 0 });
  }, [applyTuningAndPitch]);

  return {
    applyTuningAndPitch,
    handleTargetTuningChange,
    handleTransposeChange,
    handleCapoEnabledChange,
    handleCapoAutoChange,
    handleCapoFretChange,
    handleResetTuning,
  };
}
