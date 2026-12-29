import { useCallback } from 'react';
import {
  ACCEPTED_SOUNDFONT_EXTENSIONS,
  BUILT_IN_SOUNDFONTS,
  DEFAULT_SOUNDFONT,
  isSupportedSoundFontFile,
} from '../../../core/engine/soundFonts';
import { playbackRef } from '../../../store/playbackRef';
import { useAppStore } from '../../../store/useAppStore';
import { usePlayerContext } from '../playerContext';

/**
 * Player domain hook: per-track mixer (mute/solo/volume), SoundFont management
 * (built-in and custom .sf2/.sf3), FallbackSynth toggle, and external audio sync.
 */
export function useMixerAndAudio() {
  const {
    bridgeRef,
    audioSyncRef,
    fallbackSynthRef,
    audioSyncState,
    setAudioSyncState,
    fallbackSynthEnabled,
    setFallbackSynthEnabled,
    fallbackAutoEnabled,
    setFallbackAutoEnabled,
  } = usePlayerContext();

  const handleToggleMute = useCallback(
    (trackIndex: number, nextMuted: boolean) => {
      bridgeRef.current?.setTrackMute(trackIndex, nextMuted);
      useAppStore.getState().updateTrackState(trackIndex, { isMuted: nextMuted });
    },
    [bridgeRef],
  );

  const handleToggleSolo = useCallback(
    (trackIndex: number, nextSolo: boolean) => {
      bridgeRef.current?.setTrackSolo(trackIndex, nextSolo);
      useAppStore.getState().updateTrackState(trackIndex, { isSolo: nextSolo });
    },
    [bridgeRef],
  );

  const handleVolumeChange = useCallback(
    (trackIndex: number, volume: number) => {
      bridgeRef.current?.setTrackVolume(trackIndex, volume);
      useAppStore.getState().updateTrackState(trackIndex, { volume });
    },
    [bridgeRef],
  );

  const handleSelectBuiltInSoundFont = useCallback(
    (soundFontId: string) => {
      const preset = BUILT_IN_SOUNDFONTS.find((sf) => sf.id === soundFontId);
      if (!preset) return;

      useAppStore.getState().setError(null);
      useAppStore.getState().setActiveSoundFont(preset.id, preset.shortName);
      bridgeRef.current?.loadSoundFontUrl(preset.url, false);
    },
    [bridgeRef],
  );

  const handleLoadCustomSoundFont = useCallback(
    async (file: File, append: boolean) => {
      if (!isSupportedSoundFontFile(file.name)) {
        useAppStore
          .getState()
          .setError(
            `Unsupported SoundFont format. Accepted: ${ACCEPTED_SOUNDFONT_EXTENSIONS.join(', ')}`,
          );
        return;
      }

      const bridge = bridgeRef.current;
      if (!bridge) return;

      useAppStore.getState().setError(null);
      const cleanName = file.name.replace(/\.(sf2|sf3)$/i, '');
      if (append) {
        useAppStore.getState().addLayeredSoundFont(cleanName);
      } else {
        useAppStore.getState().setActiveSoundFont('custom', cleanName);
      }

      try {
        await bridge.loadSoundFontFile(file, append);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to load SoundFont file.';
        useAppStore.getState().setError(message);
      }
    },
    [bridgeRef],
  );

  const handleResetSoundFontLayers = useCallback(() => {
    const state = useAppStore.getState();
    const base =
      BUILT_IN_SOUNDFONTS.find((sf) => sf.id === state.activeSoundFontId) ?? DEFAULT_SOUNDFONT;
    state.clearLayeredSoundFonts();
    state.setActiveSoundFont(base.id, base.shortName);
    bridgeRef.current?.resetSoundFonts();
    bridgeRef.current?.loadSoundFontUrl(base.url, false);
  }, [bridgeRef]);

  const handleToggleFallbackSynth = useCallback(
    (enabled: boolean) => {
      fallbackSynthRef.current?.setEnabled(enabled);
      setFallbackSynthEnabled(enabled);
      setFallbackAutoEnabled(false);
      if (enabled) {
        bridgeRef.current?.setMasterVolume(0);
      } else if (!audioSyncState.enabled) {
        bridgeRef.current?.setMasterVolume(1);
      }
    },
    [
      audioSyncState.enabled,
      bridgeRef,
      fallbackSynthRef,
      setFallbackAutoEnabled,
      setFallbackSynthEnabled,
    ],
  );

  const handleLoadExternalAudio = useCallback(
    async (file: File) => {
      const engine = audioSyncRef.current;
      if (!engine) return;
      try {
        const nextState = await engine.loadFile(file);
        engine.setPlaybackRate(useAppStore.getState().playbackSpeed);
        setAudioSyncState(nextState);
        bridgeRef.current?.setMasterVolume(nextState.enabled ? 0 : 1);
        engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to load external audio.';
        useAppStore.getState().setError(msg);
      }
    },
    [audioSyncRef, bridgeRef, setAudioSyncState],
  );

  const handleUnloadExternalAudio = useCallback(() => {
    audioSyncRef.current?.unload();
    setAudioSyncState({
      fileName: null,
      durationSec: 0,
      enabled: false,
      offsetMs: 0,
      volume: 1.0,
    });
    bridgeRef.current?.setMasterVolume(1);
  }, [audioSyncRef, bridgeRef, setAudioSyncState]);

  const handleToggleExternalAudio = useCallback(
    (enabled: boolean) => {
      const engine = audioSyncRef.current;
      if (!engine) return;
      engine.setEnabled(enabled);
      setAudioSyncState(engine.getState());
      bridgeRef.current?.setMasterVolume(enabled ? 0 : 1);
      if (enabled) {
        engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
      }
    },
    [audioSyncRef, bridgeRef, setAudioSyncState],
  );

  const handleAudioOffsetChange = useCallback(
    (offsetMs: number) => {
      const engine = audioSyncRef.current;
      if (!engine) return;
      engine.setOffsetMs(offsetMs);
      setAudioSyncState(engine.getState());
      engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
    },
    [audioSyncRef, setAudioSyncState],
  );

  const handleAudioVolumeChange = useCallback(
    (volume: number) => {
      const engine = audioSyncRef.current;
      if (!engine) return;
      engine.setVolume(volume);
      setAudioSyncState(engine.getState());
    },
    [audioSyncRef, setAudioSyncState],
  );

  return {
    audioSyncState,
    fallbackSynthEnabled,
    fallbackAutoEnabled,
    handleToggleMute,
    handleToggleSolo,
    handleVolumeChange,
    handleSelectBuiltInSoundFont,
    handleLoadCustomSoundFont,
    handleResetSoundFontLayers,
    handleToggleFallbackSynth,
    handleLoadExternalAudio,
    handleUnloadExternalAudio,
    handleToggleExternalAudio,
    handleAudioOffsetChange,
    handleAudioVolumeChange,
  };
}
