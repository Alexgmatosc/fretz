import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  CameraPresetId,
  InstrumentModelId,
} from '../../components/fretboard3d/instrumentPresets';
import { FallbackSynth } from '../../core/audio/FallbackSynth';
import { AlphaTabBridge } from '../../core/engine/AlphaTabBridge';
import { AudioSyncEngine, type AudioSyncState } from '../../core/engine/AudioSyncEngine';
import type {
  IAudioSynthEngine,
  IExternalAudioSync,
  IScoreEngine,
} from '../../core/engine/contracts';
import { DEFAULT_SOUNDFONT } from '../../core/engine/soundFonts';
import { extractPercussionHits } from '../../core/music/PercussionAnalyzer';
import { suggestOptimalCapo } from '../../core/music/TuningRemapper';
import { getColorThemeById, type ColorThemeId } from '../../core/visual/colorThemes';
import { wakeFrameScheduler } from '../../store/frameScheduler';
import {
  buildSongId,
  listSavedLoops,
  listSongHistory,
  loadUserPreferences,
  saveSongToHistory,
  saveUserPreferences,
  type SavedLoopPreset,
  type SavedSongSummary,
} from '../../store/persistence';
import {
  playbackRef,
  resetPlaybackRef,
  setPlaybackNotesSnapshot,
  setPlaybackTrackData,
} from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';
import { PlayerContext, type PendingFileBuffer, type PlayerContextValue } from './playerContext';

interface PlayerProviderProps {
  children: ReactNode;
}

/**
 * Persistent root provider for the Player module.
 * Owns the alphaTab offscreen host, AlphaTabBridge, AudioSyncEngine, FallbackSynth,
 * and IndexedDB preference/history hydration so Trainer and Studio workspaces can
 * mount and unmount freely without reloading scores or resetting audio.
 */
export function PlayerProvider({ children }: PlayerProviderProps) {
  const alphaTabHostRef = useRef<HTMLDivElement | null>(null);
  const bridgeRef = useRef<IScoreEngine | null>(null);
  const audioSyncRef = useRef<IExternalAudioSync | null>(null);
  const fallbackSynthRef = useRef<IAudioSynthEngine | null>(null);
  const pendingFileBufferRef = useRef<PendingFileBuffer | null>(null);

  const [instrumentModel, setInstrumentModel] = useState<InstrumentModelId>('strat-red-glb');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('focus');
  const [targetFps, setTargetFps] = useState<30 | 60>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 30 : 60,
  );

  const [libraryOpen, setLibraryOpen] = useState(false);
  const [songHistory, setSongHistory] = useState<SavedSongSummary[]>([]);
  const [activeSongId, setActiveSongId] = useState<string | null>(null);
  const [savedLoops, setSavedLoops] = useState<SavedLoopPreset[]>([]);

  const [fallbackSynthEnabled, setFallbackSynthEnabled] = useState(false);
  const [fallbackAutoEnabled, setFallbackAutoEnabled] = useState(false);
  const [audioSyncState, setAudioSyncState] = useState<AudioSyncState>({
    fileName: null,
    durationSec: 0,
    enabled: false,
    offsetMs: 0,
    volume: 1.0,
  });

  // Hydrate user preferences & recent song history from IndexedDB on startup
  useEffect(() => {
    void (async () => {
      const [prefs, history] = await Promise.all([loadUserPreferences(), listSongHistory()]);
      if (prefs.instrumentModel) setInstrumentModel(prefs.instrumentModel);
      if (prefs.cameraPreset) setCameraPreset(prefs.cameraPreset);
      if (prefs.targetFps) setTargetFps(prefs.targetFps);
      if (typeof prefs.dynamicBackgroundEnabled === 'boolean') {
        playbackRef.dynamicBackgroundEnabled = prefs.dynamicBackgroundEnabled;
        useAppStore.getState().setDynamicBackgroundEnabled(prefs.dynamicBackgroundEnabled);
      }
      if (prefs.colorThemeId) {
        const theme = getColorThemeById(prefs.colorThemeId);
        playbackRef.colorTheme = theme;
        useAppStore.getState().setColorThemeId(theme.id);
      }
      setSongHistory(history);
    })();
  }, []);

  // Initialize alphaTab bridge, external AudioSyncEngine, and FallbackSynth once at root
  useEffect(() => {
    const host = alphaTabHostRef.current;
    if (!host) return;

    const audioEngine = new AudioSyncEngine();
    audioSyncRef.current = audioEngine;
    const fallbackSynth = new FallbackSynth();
    fallbackSynthRef.current = fallbackSynth;

    const bridge = new AlphaTabBridge({
      container: host,
      soundFontUrl: DEFAULT_SOUNDFONT.url,
      lookAheadMs: 450,
      callbacks: {
        onScoreLoaded: (data) => {
          const noteCounts: Record<number, number> = {};
          for (const track of data.tracks) {
            noteCounts[track.index] = data.notesByTrack[track.index]?.length ?? 0;
          }

          const initialTrackIndex = data.tracks[0]?.index ?? 0;
          const initialTrack = data.tracks[0];
          if (initialTrack?.instrument === 'Bass') {
            setInstrumentModel(
              (initialTrack.stringCount ?? 4) === 4 ? 'jazz-bass-glb' : 'fender-pbass',
            );
          } else if ((initialTrack?.stringCount ?? 6) !== 6) {
            // Fixed 6-string GLB Strat only aligns with 6-string tracks
            setInstrumentModel('ltd-te200');
          } else {
            setInstrumentModel('strat-red-glb');
          }

          resetPlaybackRef();
          playbackRef.endMs = data.metadata.durationMs;
          playbackRef.selectedTrackIndex = initialTrackIndex;
          playbackRef.percussionHits = extractPercussionHits(data.tracks, data.notesByTrack);
          setPlaybackTrackData(data.notesByTrack[initialTrackIndex] ?? [], data.measures);
          wakeFrameScheduler(900);

          useAppStore
            .getState()
            .setScoreLoaded(data.metadata, data.measures, data.tracks, noteCounts);

          // Precompute smart capo suggestion for the initial guitar track
          if (initialTrack && initialTrack.instrument !== 'Bass') {
            const initialNotes = data.notesByTrack[initialTrackIndex] ?? [];
            const suggested = suggestOptimalCapo(initialNotes, initialTrack.tuning, 0);
            useAppStore.getState().setTuningAdaptation({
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
              suggestedCapoFret: suggested,
            });
          }

          const pending = pendingFileBufferRef.current;
          const resolvedFileName =
            pending?.fileName ?? useAppStore.getState().fileName ?? 'song.gp';
          const songId = buildSongId(resolvedFileName, data.metadata);
          setActiveSongId(songId);

          void (async () => {
            if (pending) {
              await saveSongToHistory(pending.fileName, data.metadata, pending.buffer);
              pendingFileBufferRef.current = null;
            }
            const [updatedHistory, loops] = await Promise.all([
              listSongHistory(),
              listSavedLoops(songId),
            ]);
            setSongHistory(updatedHistory);
            setSavedLoops(loops);
          })();
        },
        onSoundFontProgress: (percent, loaded) => {
          useAppStore.getState().setSoundFontProgress(percent, loaded);
        },
        onPlaybackStateChange: (isPlaying) => {
          playbackRef.isPlaying = isPlaying;
          playbackRef.lastSyncPerfMs = performance.now();
          playbackRef.lastUpdatedAt = playbackRef.lastSyncPerfMs;
          wakeFrameScheduler(750);
          useAppStore.getState().setStatus(isPlaying ? 'playing' : 'paused');
          audioSyncRef.current?.syncToSongMs(playbackRef.currentMs, isPlaying, true);
          if (!isPlaying) {
            fallbackSynthRef.current?.syncActiveNotes([], false);
          }
        },
        onMeasureChange: (measureIndex) => {
          useAppStore.getState().setCurrentMeasure(measureIndex);
        },
        onChordChange: (chord) => {
          useAppStore.getState().setCurrentChord(chord);
        },
        onLoopCompleted: () => {
          const state = useAppStore.getState();
          const trainer = state.speedTrainer;
          if (!trainer.enabled) return;

          const nextCompleted = trainer.completedLoops + 1;
          state.updateSpeedTrainer({ completedLoops: nextCompleted });

          if (
            nextCompleted % trainer.everyLoops === 0 &&
            state.playbackSpeed < trainer.targetSpeed
          ) {
            const nextSpeed = Math.min(
              trainer.targetSpeed,
              Math.round((state.playbackSpeed + trainer.step) * 100) / 100,
            );
            playbackRef.playbackSpeed = nextSpeed;
            state.setPlaybackSpeed(nextSpeed);
            bridgeRef.current?.setPlaybackSpeed(nextSpeed);
            audioSyncRef.current?.setPlaybackRate(nextSpeed);
          }
        },
        onPositionTick: (snapshot) => {
          playbackRef.currentMs = snapshot.currentMs;
          playbackRef.currentTick = snapshot.currentTick;
          playbackRef.endMs = snapshot.endMs;
          playbackRef.endTick = snapshot.endTick;
          playbackRef.currentMeasure = snapshot.currentMeasure;
          playbackRef.currentBeatInMeasure = snapshot.currentBeatInMeasure;
          playbackRef.beatsPerMeasure = snapshot.beatsPerMeasure;
          playbackRef.lastSyncPerfMs = performance.now();
          setPlaybackNotesSnapshot(snapshot.activeNotes, snapshot.upcomingNotes);
          wakeFrameScheduler(450);
          audioSyncRef.current?.syncToSongMs(snapshot.currentMs, playbackRef.isPlaying, false);
          fallbackSynthRef.current?.syncActiveNotes(snapshot.activeNotes, playbackRef.isPlaying);
        },
        onError: (error) => {
          useAppStore.getState().setError(error.message || 'Failed to load Guitar Pro file.');
        },
      },
    });

    bridgeRef.current = bridge;

    return () => {
      fallbackSynth.dispose();
      fallbackSynthRef.current = null;
      audioEngine.dispose();
      audioSyncRef.current = null;
      bridge.dispose();
      bridgeRef.current = null;
    };
  }, []);

  const handleInstrumentModelChange = useCallback((model: InstrumentModelId) => {
    setInstrumentModel(model);
    void saveUserPreferences({ instrumentModel: model });
  }, []);

  const handleCameraPresetChange = useCallback((preset: CameraPresetId) => {
    setCameraPreset(preset);
    void saveUserPreferences({ cameraPreset: preset });
  }, []);

  const handleTargetFpsChange = useCallback((fps: 30 | 60) => {
    setTargetFps(fps);
    void saveUserPreferences({ targetFps: fps });
  }, []);

  const handleColorThemeChange = useCallback((themeId: ColorThemeId) => {
    const theme = getColorThemeById(themeId);
    playbackRef.colorTheme = theme;
    playbackRef.lastUpdatedAt = performance.now();
    useAppStore.getState().setColorThemeId(theme.id);
    wakeFrameScheduler(450);
    void saveUserPreferences({ colorThemeId: theme.id });
  }, []);

  const handleToggleDynamicBackground = useCallback((enabled: boolean) => {
    playbackRef.dynamicBackgroundEnabled = enabled;
    playbackRef.lastUpdatedAt = performance.now();
    useAppStore.getState().setDynamicBackgroundEnabled(enabled);
    wakeFrameScheduler(450);
    void saveUserPreferences({ dynamicBackgroundEnabled: enabled });
  }, []);

  const openLibraryDrawer = useCallback(() => {
    useAppStore.getState().setMixerOpen(false);
    useAppStore.getState().setTuningOpen(false);
    setLibraryOpen(true);
  }, []);

  const value = useMemo<PlayerContextValue>(
    () => ({
      alphaTabHostRef,
      bridgeRef,
      audioSyncRef,
      fallbackSynthRef,
      pendingFileBufferRef,
      instrumentModel,
      setInstrumentModel,
      handleInstrumentModelChange,
      cameraPreset,
      handleCameraPresetChange,
      targetFps,
      handleTargetFpsChange,
      handleColorThemeChange,
      handleToggleDynamicBackground,
      libraryOpen,
      setLibraryOpen,
      openLibraryDrawer,
      songHistory,
      setSongHistory,
      activeSongId,
      setActiveSongId,
      savedLoops,
      setSavedLoops,
      audioSyncState,
      setAudioSyncState,
      fallbackSynthEnabled,
      setFallbackSynthEnabled,
      fallbackAutoEnabled,
      setFallbackAutoEnabled,
    }),
    [
      activeSongId,
      audioSyncState,
      cameraPreset,
      fallbackAutoEnabled,
      fallbackSynthEnabled,
      handleCameraPresetChange,
      handleColorThemeChange,
      handleInstrumentModelChange,
      handleTargetFpsChange,
      handleToggleDynamicBackground,
      instrumentModel,
      libraryOpen,
      openLibraryDrawer,
      savedLoops,
      songHistory,
      targetFps,
    ],
  );

  return (
    <PlayerContext.Provider value={value}>
      {/* Persistent offscreen host container required by alphaTab Web API */}
      <div
        ref={alphaTabHostRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 -left-[9999px] h-px w-px overflow-hidden opacity-0"
      />
      {children}
    </PlayerContext.Provider>
  );
}
