import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { usePlayerContext } from '../modules/player/playerContext';
import { playbackRef } from '../store/playbackRef';
import { useAppStore } from '../store/useAppStore';

interface UseStudioKeyboardShortcutsOptions {
  setShortcutsOpen: Dispatch<SetStateAction<boolean>>;
  setPracticeMode: Dispatch<SetStateAction<boolean>>;
  onToggleUiHidden: () => void;
  onToggleLoop: () => void;
  onSetLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
  onSpeedChange: (speed: number) => void;
  onMetronomeToggle: (enabled: boolean) => void;
}

/**
 * Centralized desktop keyboard shortcut listener consuming PlayerContext directly
 * and delegating Trainer actions through explicit callbacks.
 * Ignores text inputs, buttons, and modifier chords so shortcuts never collide with forms.
 */
export function useStudioKeyboardShortcuts({
  setShortcutsOpen,
  setPracticeMode,
  onToggleUiHidden,
  onToggleLoop,
  onSetLoopRange,
  onSpeedChange,
  onMetronomeToggle,
}: UseStudioKeyboardShortcutsOptions): void {
  const { bridgeRef, audioSyncRef, fallbackSynthRef } = usePlayerContext();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (event.key === 'Escape') {
        setShortcutsOpen(false);
        setPracticeMode(false);
        return;
      }

      const keyLower = event.key.toLowerCase();
      if (keyLower === 'h') {
        event.preventDefault();
        onToggleUiHidden();
        return;
      }

      if (keyLower === 'f') {
        event.preventDefault();
        setPracticeMode((prev) => !prev);
        return;
      }

      const state = useAppStore.getState();
      if (!state.metadata) return;

      if (event.code === 'Space') {
        event.preventDefault();
        fallbackSynthRef.current?.unlock();
        bridgeRef.current?.playPause();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        const prevMeasure = Math.max(0, state.currentMeasure - 1);
        bridgeRef.current?.seekToMeasure(prevMeasure);
        const m = state.measures[prevMeasure];
        if (m) audioSyncRef.current?.syncToSongMs(m.startMs, playbackRef.isPlaying, true);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        const nextMeasure = Math.min(state.measures.length - 1, state.currentMeasure + 1);
        bridgeRef.current?.seekToMeasure(nextMeasure);
        const m = state.measures[nextMeasure];
        if (m) audioSyncRef.current?.syncToSongMs(m.startMs, playbackRef.isPlaying, true);
      } else if (event.key === '[') {
        event.preventDefault();
        const end =
          state.loopEndMeasure !== null && state.loopEndMeasure >= state.currentMeasure
            ? state.loopEndMeasure
            : Math.min(state.measures.length - 1, state.currentMeasure + 3);
        onSetLoopRange(state.currentMeasure, end);
      } else if (event.key === ']') {
        event.preventDefault();
        const start =
          state.loopStartMeasure !== null && state.loopStartMeasure <= state.currentMeasure
            ? state.loopStartMeasure
            : Math.max(0, state.currentMeasure - 3);
        onSetLoopRange(start, state.currentMeasure);
      } else if (keyLower === 'l') {
        event.preventDefault();
        onToggleLoop();
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        const nextSpeed = Math.max(0.25, Math.round((state.playbackSpeed - 0.05) * 100) / 100);
        onSpeedChange(nextSpeed);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        const nextSpeed = Math.min(1.5, Math.round((state.playbackSpeed + 0.05) * 100) / 100);
        onSpeedChange(nextSpeed);
      } else if (keyLower === 'm') {
        event.preventDefault();
        onMetronomeToggle(!state.metronomeEnabled);
      } else if (keyLower === 'c') {
        event.preventDefault();
        state.setShowChords(!state.showChords);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    audioSyncRef,
    bridgeRef,
    fallbackSynthRef,
    onMetronomeToggle,
    onSetLoopRange,
    onSpeedChange,
    onToggleLoop,
    onToggleUiHidden,
    setPracticeMode,
    setShortcutsOpen,
  ]);
}
