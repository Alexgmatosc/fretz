import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { IAudioSynthEngine, IExternalAudioSync, IScoreEngine } from '../core/engine/contracts';
import { playbackRef } from '../store/playbackRef';
import { useAppStore } from '../store/useAppStore';

interface UseStudioKeyboardShortcutsOptions {
  bridgeRef: RefObject<IScoreEngine | null>;
  audioSyncRef: RefObject<IExternalAudioSync | null>;
  fallbackSynthRef: RefObject<IAudioSynthEngine | null>;
  setShortcutsOpen: Dispatch<SetStateAction<boolean>>;
  setPracticeMode: Dispatch<SetStateAction<boolean>>;
}

/**
 * Centralized desktop keyboard shortcut listener decoupled from `useFretzStudio`.
 * Ignores text inputs, buttons, and modifier chords so shortcuts never collide with forms.
 */
export function useStudioKeyboardShortcuts({
  bridgeRef,
  audioSyncRef,
  fallbackSynthRef,
  setShortcutsOpen,
  setPracticeMode,
}: UseStudioKeyboardShortcutsOptions): void {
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
        bridgeRef.current?.setLoopMeasures(state.currentMeasure, end);
        state.setLoopRange(state.currentMeasure, end);
      } else if (event.key === ']') {
        event.preventDefault();
        const start =
          state.loopStartMeasure !== null && state.loopStartMeasure <= state.currentMeasure
            ? state.loopStartMeasure
            : Math.max(0, state.currentMeasure - 3);
        bridgeRef.current?.setLoopMeasures(start, state.currentMeasure);
        state.setLoopRange(start, state.currentMeasure);
      } else if (keyLower === 'l') {
        event.preventDefault();
        const hasLoop = state.loopStartMeasure !== null && state.loopEndMeasure !== null;
        if (hasLoop) {
          bridgeRef.current?.setLoopMeasures(null, null);
          state.setLoopRange(null, null);
        } else {
          const maxMeasure = Math.max(0, state.measures.length - 1);
          const start = state.lastLoopRange
            ? Math.min(maxMeasure, state.lastLoopRange.start)
            : state.currentMeasure;
          const end = state.lastLoopRange
            ? Math.min(maxMeasure, Math.max(start, state.lastLoopRange.end))
            : Math.min(maxMeasure, state.currentMeasure + 3);
          bridgeRef.current?.setLoopMeasures(start, end);
          state.setLoopRange(start, end);
        }
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        const nextSpeed = Math.max(0.25, Math.round((state.playbackSpeed - 0.05) * 100) / 100);
        playbackRef.playbackSpeed = nextSpeed;
        playbackRef.lastSyncPerfMs = performance.now();
        bridgeRef.current?.setPlaybackSpeed(nextSpeed);
        audioSyncRef.current?.setPlaybackRate(nextSpeed);
        state.setPlaybackSpeed(nextSpeed);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        const nextSpeed = Math.min(1.5, Math.round((state.playbackSpeed + 0.05) * 100) / 100);
        playbackRef.playbackSpeed = nextSpeed;
        playbackRef.lastSyncPerfMs = performance.now();
        bridgeRef.current?.setPlaybackSpeed(nextSpeed);
        audioSyncRef.current?.setPlaybackRate(nextSpeed);
        state.setPlaybackSpeed(nextSpeed);
      } else if (keyLower === 'm') {
        event.preventDefault();
        const next = !state.metronomeEnabled;
        bridgeRef.current?.setMetronome(next);
        state.setMetronomeEnabled(next);
      } else if (keyLower === 'c') {
        event.preventDefault();
        state.setShowChords(!state.showChords);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioSyncRef, bridgeRef, fallbackSynthRef, setPracticeMode, setShortcutsOpen]);
}
