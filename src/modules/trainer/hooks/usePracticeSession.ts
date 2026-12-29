import { useCallback, useEffect, useState } from 'react';
import { deleteSavedLoop, saveLoopPreset, type SavedLoopPreset } from '../../../store/persistence';
import { playbackRef } from '../../../store/playbackRef';
import { useAppStore } from '../../../store/useAppStore';
import { usePlayerContext } from '../../player/playerContext';

/**
 * Trainer domain hook: Loop A-B, saved loops, Speed Trainer, metronome, count-in,
 * chord display, fullscreen practice mode, and Zen (hide UI) mode.
 */
export function usePracticeSession() {
  const { bridgeRef, audioSyncRef, activeSongId, setSavedLoops, setLibraryOpen } =
    usePlayerContext();

  const [practiceMode, setPracticeMode] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);

  const currentChord = useAppStore((s) => s.currentChord);
  const showChords = useAppStore((s) => s.showChords);
  const showDiagnostics = useAppStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useAppStore((s) => s.setShowDiagnostics);

  // Keep fullscreen state strictly in sync when user exits via Esc or OS controls
  useEffect(() => {
    const syncFullscreen = () => {
      setPracticeMode(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
    };
  }, []);

  const handleTogglePracticeMode = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {
        setPracticeMode(false);
      });
    } else if (document.documentElement.requestFullscreen) {
      void document.documentElement
        .requestFullscreen()
        .then(() => setPracticeMode(true))
        .catch(() => {
          setPracticeMode((prev) => !prev);
        });
    } else {
      setPracticeMode((prev) => !prev);
    }
  }, []);

  const handleToggleUiHidden = useCallback(() => {
    setUiHidden((prev) => !prev);
  }, []);

  const handleSpeedChange = useCallback(
    (speed: number) => {
      playbackRef.playbackSpeed = speed;
      playbackRef.lastSyncPerfMs = performance.now();
      bridgeRef.current?.setPlaybackSpeed(speed);
      audioSyncRef.current?.setPlaybackRate(speed);
      useAppStore.getState().setPlaybackSpeed(speed);
    },
    [audioSyncRef, bridgeRef],
  );

  const handleSpeedTrainerToggle = useCallback(
    (enabled: boolean) => {
      const state = useAppStore.getState();
      state.updateSpeedTrainer({ enabled, completedLoops: 0 });
      if (enabled) {
        const start = state.speedTrainer.startSpeed;
        playbackRef.playbackSpeed = start;
        bridgeRef.current?.setPlaybackSpeed(start);
        audioSyncRef.current?.setPlaybackRate(start);
        state.setPlaybackSpeed(start);
      }
    },
    [audioSyncRef, bridgeRef],
  );

  const handleMetronomeToggle = useCallback(
    (enabled: boolean) => {
      bridgeRef.current?.setMetronome(enabled);
      useAppStore.getState().setMetronomeEnabled(enabled);
    },
    [bridgeRef],
  );

  const handleCountInToggle = useCallback(
    (enabled: boolean) => {
      bridgeRef.current?.setCountIn(enabled);
      useAppStore.getState().setCountInEnabled(enabled);
    },
    [bridgeRef],
  );

  const handleSetLoopRange = useCallback(
    (startMeasure: number | null, endMeasure: number | null) => {
      bridgeRef.current?.setLoopMeasures(startMeasure, endMeasure);
      useAppStore.getState().setLoopRange(startMeasure, endMeasure);
    },
    [bridgeRef],
  );

  const handleToggleLoop = useCallback(() => {
    const state = useAppStore.getState();
    const hasLoop = state.loopStartMeasure !== null && state.loopEndMeasure !== null;
    if (hasLoop) {
      bridgeRef.current?.setLoopMeasures(null, null);
      state.setLoopRange(null, null);
      return;
    }
    const maxMeasure = Math.max(0, state.measures.length - 1);
    const start = state.lastLoopRange
      ? Math.min(maxMeasure, state.lastLoopRange.start)
      : state.currentMeasure;
    const end = state.lastLoopRange
      ? Math.min(maxMeasure, Math.max(start, state.lastLoopRange.end))
      : Math.min(maxMeasure, state.currentMeasure + 3);
    bridgeRef.current?.setLoopMeasures(start, end);
    state.setLoopRange(start, end);
  }, [bridgeRef]);

  const handleSaveCurrentLoop = useCallback(
    async (label: string) => {
      const state = useAppStore.getState();
      if (!activeSongId || state.loopStartMeasure === null || state.loopEndMeasure === null) {
        return;
      }
      const next = await saveLoopPreset(
        activeSongId,
        label,
        state.loopStartMeasure,
        state.loopEndMeasure,
      );
      setSavedLoops(next);
    },
    [activeSongId, setSavedLoops],
  );

  const handleApplySavedLoop = useCallback(
    (loop: SavedLoopPreset) => {
      bridgeRef.current?.setLoopMeasures(loop.startMeasure, loop.endMeasure);
      bridgeRef.current?.seekToMeasure(loop.startMeasure);
      useAppStore.getState().setLoopRange(loop.startMeasure, loop.endMeasure);
      setLibraryOpen(false);
    },
    [bridgeRef, setLibraryOpen],
  );

  const handleDeleteSavedLoop = useCallback(
    async (loopId: string) => {
      if (!activeSongId) return;
      const next = await deleteSavedLoop(activeSongId, loopId);
      setSavedLoops(next);
    },
    [activeSongId, setSavedLoops],
  );

  return {
    practiceMode,
    setPracticeMode,
    uiHidden,
    setUiHidden,
    currentChord,
    showChords,
    showDiagnostics,
    setShowDiagnostics,
    handleTogglePracticeMode,
    handleToggleUiHidden,
    handleSpeedChange,
    handleSpeedTrainerToggle,
    handleMetronomeToggle,
    handleCountInToggle,
    handleSetLoopRange,
    handleToggleLoop,
    handleSaveCurrentLoop,
    handleApplySavedLoop,
    handleDeleteSavedLoop,
  };
}
