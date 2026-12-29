import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type {
  CameraPresetId,
  InstrumentModelId,
} from '../components/fretboard3d/instrumentPresets';
import { AudioEngineManager } from '../core/audio/AudioEngineManager';
import type { AudioEngineMode, DspProfileOverride } from '../core/audio/types';
import { AlphaTabBridge } from '../core/engine/AlphaTabBridge';
import type { IAudioSynthEngine, IExternalAudioSync, IScoreEngine } from '../core/engine/contracts';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  AudioSyncEngine,
  isSupportedAudioFile,
  type AudioSyncState,
} from '../core/engine/AudioSyncEngine';
import {
  ACCEPTED_SOUNDFONT_EXTENSIONS,
  BUILT_IN_SOUNDFONTS,
  DEFAULT_SOUNDFONT,
  isSupportedSoundFontFile,
} from '../core/engine/soundFonts';
import { findTuningPresetById, remapNotesToTuning } from '../core/music/TuningRemapper';
import { extractPercussionHits } from '../core/music/PercussionAnalyzer';
import {
  buildSongId,
  deleteSavedLoop,
  deleteSongFromHistory,
  listSavedLoops,
  listSongHistory,
  loadSongBuffer,
  loadUserPreferences,
  saveLoopPreset,
  saveSongToHistory,
  saveUserPreferences,
  type SavedLoopPreset,
  type SavedSongSummary,
} from '../store/persistence';
import { wakeFrameScheduler } from '../store/frameScheduler';
import {
  playbackRef,
  resetPlaybackRef,
  setPlaybackNotesSnapshot,
  setPlaybackTrackData,
} from '../store/playbackRef';
import { useAppStore } from '../store/useAppStore';
import { useIsMobile } from './useIsMobile';
import { useStudioKeyboardShortcuts } from './useStudioKeyboardShortcuts';

export const ACCEPTED_GP_EXTENSIONS = ['.gp', '.gp3', '.gp4', '.gp5', '.gpx'] as const;

function hasSupportedExtension(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ACCEPTED_GP_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function useFretzStudio(alphaTabHostRef: RefObject<HTMLDivElement | null>) {
  const bridgeRef = useRef<IScoreEngine | null>(null);
  const audioSyncRef = useRef<IExternalAudioSync | null>(null);
  const fallbackSynthRef = useRef<IAudioSynthEngine | null>(null);
  const audioEngineRef = useRef<AudioEngineManager | null>(null);
  const heroMutedTrackRef = useRef<number | null>(null);
  const audioSyncEnabledRef = useRef(false);
  const fallbackSynthEnabledRef = useRef(false);
  const pendingFileBufferRef = useRef<{ fileName: string; buffer: ArrayBuffer } | null>(null);

  const isMobile = useIsMobile();
  const [fallbackSynthEnabled, setFallbackSynthEnabled] = useState(false);
  const [fallbackAutoEnabled, setFallbackAutoEnabled] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [instrumentModel, setInstrumentModel] = useState<InstrumentModelId>('strat-red-glb');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('focus');
  const [targetFps, setTargetFps] = useState<30 | 60>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 30 : 60,
  );
  const [practiceMode, setPracticeMode] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [exportStudioOpen, setExportStudioOpen] = useState(false);

  const [libraryOpen, setLibraryOpen] = useState(false);
  const [songHistory, setSongHistory] = useState<SavedSongSummary[]>([]);
  const [activeSongId, setActiveSongId] = useState<string | null>(null);
  const [savedLoops, setSavedLoops] = useState<SavedLoopPreset[]>([]);

  const [audioSyncState, setAudioSyncState] = useState<AudioSyncState>({
    fileName: null,
    durationSec: 0,
    enabled: false,
    offsetMs: 0,
    volume: 1.0,
  });

  const status = useAppStore((s) => s.status);
  const fileName = useAppStore((s) => s.fileName);
  const errorMessage = useAppStore((s) => s.errorMessage);
  const soundFontReady = useAppStore((s) => s.soundFontReady);
  const soundFontProgress = useAppStore((s) => s.soundFontProgress);
  const metadata = useAppStore((s) => s.metadata);
  const tracks = useAppStore((s) => s.tracks);
  const selectedTrackIndex = useAppStore((s) => s.selectedTrackIndex);
  const effectiveTuning = useAppStore((s) => s.effectiveTuning);
  const effectiveStringCount = useAppStore((s) => s.effectiveStringCount);
  const currentChord = useAppStore((s) => s.currentChord);
  const showChords = useAppStore((s) => s.showChords);
  const showDiagnostics = useAppStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useAppStore((s) => s.setShowDiagnostics);

  const syncAudioRouting = useCallback(() => {
    const bridge = bridgeRef.current;
    const mgr = audioEngineRef.current;
    if (!bridge || !mgr) return;

    const state = useAppStore.getState();
    const activeTrack = state.tracks.find((t) => t.index === state.selectedTrackIndex) ?? null;
    const activeMode = mgr.getActiveMode();
    const isRealGuitarEngine = activeMode === 'nam-studio' || activeMode === 'eco-ir';
    const shouldDriveHeroGuitar =
      isRealGuitarEngine &&
      !audioSyncEnabledRef.current &&
      !fallbackSynthEnabledRef.current &&
      activeTrack?.instrument === 'Guitar';

    if (shouldDriveHeroGuitar && activeTrack) {
      if (heroMutedTrackRef.current !== null && heroMutedTrackRef.current !== activeTrack.index) {
        const prevTrack = state.tracks.find((t) => t.index === heroMutedTrackRef.current);
        bridge.setTrackMute(heroMutedTrackRef.current, prevTrack?.isMuted ?? false);
      }

      const anySolo = state.tracks.some((t) => t.isSolo);
      const isAudible = anySolo ? activeTrack.isSolo : !activeTrack.isMuted;

      bridge.setTrackMute(activeTrack.index, true);
      heroMutedTrackRef.current = activeTrack.index;
      mgr.setEnabled(isAudible);
      mgr.setMasterVolume(Math.max(0.15, activeTrack.volume));
      useAppStore.getState().setWasmInsertAttached(true);
    } else {
      if (heroMutedTrackRef.current !== null) {
        const prevTrack = state.tracks.find((t) => t.index === heroMutedTrackRef.current);
        bridge.setTrackMute(heroMutedTrackRef.current, prevTrack?.isMuted ?? false);
        heroMutedTrackRef.current = null;
      }
      useAppStore.getState().setWasmInsertAttached(false);
      if (!fallbackSynthEnabledRef.current) {
        mgr.setEnabled(false);
      }
    }
  }, []);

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
      if (prefs.audioEnginePreferred && audioEngineRef.current) {
        const normalizedPref: AudioEngineMode =
          prefs.audioEnginePreferred === 'hybrid-wasm'
            ? isMobile
              ? 'eco-ir'
              : 'nam-studio'
            : prefs.audioEnginePreferred;
        if (normalizedPref !== audioEngineRef.current.getSnapshot().preferredMode) {
          void audioEngineRef.current.setPreferredMode(normalizedPref);
        }
      }
      setSongHistory(history);
    })();
  }, [isMobile]);

  // Initialize alphaTab bridge, external AudioSyncEngine, and Real Guitar DI + NAM/Eco AudioEngineManager
  useEffect(() => {
    const host = alphaTabHostRef.current;
    if (!host) return;

    const audioEngine = new AudioSyncEngine();
    audioSyncRef.current = audioEngine;
    const engineManager = new AudioEngineManager({
      preferredMode: isMobile ? 'eco-ir' : 'nam-studio',
      isMobile,
      hybridOptions: { isMobile },
    });
    audioEngineRef.current = engineManager;
    fallbackSynthRef.current = engineManager;

    const unsubscribeEngine = engineManager.subscribe((snapshot) => {
      useAppStore.getState().setAudioEngineSnapshot(snapshot);
      syncAudioRouting();
      if (
        (snapshot.activeMode === 'nam-studio' || snapshot.activeMode === 'eco-ir') &&
        playbackRef.trackNotes.length > 0
      ) {
        void engineManager.prefetchTrackNotes(playbackRef.trackNotes);
      }
    });
    void engineManager.init();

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

          heroMutedTrackRef.current = null;
          useAppStore
            .getState()
            .setScoreLoaded(data.metadata, data.measures, data.tracks, noteCounts);
          engineManager.setTrackContext(initialTrack ?? null);
          engineManager.setTranspose(0);
          syncAudioRouting();
          if (initialTrack?.instrument === 'Guitar') {
            void engineManager.prefetchTrackNotes(data.notesByTrack[initialTrackIndex] ?? []);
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
          if (isPlaying) {
            syncAudioRouting();
          } else {
            engineManager.allNotesOff();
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
          if (heroMutedTrackRef.current !== null) {
            engineManager.scheduleTrackNotes(
              playbackRef.trackNotes,
              snapshot.currentMs,
              playbackRef.playbackSpeed,
              playbackRef.isPlaying,
            );
          } else if (fallbackSynthEnabledRef.current) {
            engineManager.syncActiveNotes(snapshot.activeNotes, playbackRef.isPlaying);
          }
        },
        onError: (error) => {
          useAppStore.getState().setError(error.message || 'Failed to load Guitar Pro file.');
        },
      },
    });

    bridgeRef.current = bridge;

    return () => {
      unsubscribeEngine();
      engineManager.dispose();
      audioEngineRef.current = null;
      fallbackSynthRef.current = null;
      heroMutedTrackRef.current = null;
      audioEngine.dispose();
      audioSyncRef.current = null;
      bridge.dispose();
      bridgeRef.current = null;
    };
  }, [alphaTabHostRef, isMobile, syncAudioRouting]);

  // Centralized studio keyboard shortcuts (extracted into dedicated hook)
  useStudioKeyboardShortcuts({
    bridgeRef,
    audioSyncRef,
    fallbackSynthRef,
    setShortcutsOpen,
    setPracticeMode,
  });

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

  // Keyboard shortcut `H` toggles Hide UI (Zen) mode without interfering with text inputs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setUiHidden((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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

  const handleSelectBuiltInSoundFont = useCallback((soundFontId: string) => {
    const preset = BUILT_IN_SOUNDFONTS.find((sf) => sf.id === soundFontId);
    if (!preset) return;

    useAppStore.getState().setError(null);
    useAppStore.getState().setActiveSoundFont(preset.id, preset.shortName);
    bridgeRef.current?.loadSoundFontUrl(preset.url, false);
  }, []);

  const handleLoadCustomSoundFont = useCallback(async (file: File, append: boolean) => {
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
  }, []);

  const handleResetSoundFontLayers = useCallback(() => {
    const state = useAppStore.getState();
    const base =
      BUILT_IN_SOUNDFONTS.find((sf) => sf.id === state.activeSoundFontId) ?? DEFAULT_SOUNDFONT;
    state.clearLayeredSoundFonts();
    state.setActiveSoundFont(base.id, base.shortName);
    bridgeRef.current?.resetSoundFonts();
    bridgeRef.current?.loadSoundFontUrl(base.url, false);
  }, []);

  const handleLoadExternalAudio = useCallback(
    async (file: File) => {
      const engine = audioSyncRef.current;
      if (!engine) return;
      try {
        const nextState = await engine.loadFile(file);
        engine.setPlaybackRate(useAppStore.getState().playbackSpeed);
        audioSyncEnabledRef.current = nextState.enabled;
        setAudioSyncState(nextState);
        syncAudioRouting();
        bridgeRef.current?.setMasterVolume(nextState.enabled ? 0 : 1);
        engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to load external audio.';
        useAppStore.getState().setError(msg);
      }
    },
    [syncAudioRouting],
  );

  const handleUnloadExternalAudio = useCallback(() => {
    audioSyncRef.current?.unload();
    audioSyncEnabledRef.current = false;
    setAudioSyncState({
      fileName: null,
      durationSec: 0,
      enabled: false,
      offsetMs: 0,
      volume: 1.0,
    });
    syncAudioRouting();
    bridgeRef.current?.setMasterVolume(1);
  }, [syncAudioRouting]);

  const handleToggleExternalAudio = useCallback(
    (enabled: boolean) => {
      const engine = audioSyncRef.current;
      if (!engine) return;
      engine.setEnabled(enabled);
      audioSyncEnabledRef.current = enabled;
      setAudioSyncState(engine.getState());
      syncAudioRouting();
      bridgeRef.current?.setMasterVolume(enabled ? 0 : 1);
      if (enabled) {
        engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
      }
    },
    [syncAudioRouting],
  );

  const handleAudioOffsetChange = useCallback((offsetMs: number) => {
    const engine = audioSyncRef.current;
    if (!engine) return;
    engine.setOffsetMs(offsetMs);
    setAudioSyncState(engine.getState());
    engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
  }, []);

  const handleAudioVolumeChange = useCallback((volume: number) => {
    const engine = audioSyncRef.current;
    if (!engine) return;
    engine.setVolume(volume);
    setAudioSyncState(engine.getState());
  }, []);

  const handleLoadFile = useCallback(
    async (file: File) => {
      if (isSupportedSoundFontFile(file.name)) {
        await handleLoadCustomSoundFont(file, false);
        return;
      }

      if (isSupportedAudioFile(file.name)) {
        await handleLoadExternalAudio(file);
        return;
      }

      if (!hasSupportedExtension(file.name)) {
        useAppStore
          .getState()
          .setError(
            `Unsupported file format. Accepted: ${ACCEPTED_GP_EXTENSIONS.join(', ')}, ${ACCEPTED_SOUNDFONT_EXTENSIONS.join(', ')}, or ${ACCEPTED_AUDIO_EXTENSIONS.join(', ')}`,
          );
        return;
      }

      const bridge = bridgeRef.current;
      if (!bridge) return;

      useAppStore.getState().setError(null);
      useAppStore.getState().setFileName(file.name);
      useAppStore.getState().setStatus('loading');

      try {
        const buffer = await file.arrayBuffer();
        if (buffer.byteLength < 16) {
          throw new Error('The selected Guitar Pro file appears to be empty or corrupted.');
        }
        pendingFileBufferRef.current = { fileName: file.name, buffer };
        bridge.loadBuffer(buffer);
      } catch (error) {
        pendingFileBufferRef.current = null;
        const message =
          error instanceof Error ? error.message : 'Unable to read or parse this Guitar Pro file.';
        useAppStore.getState().setError(message);
      }
    },
    [handleLoadCustomSoundFont, handleLoadExternalAudio],
  );

  const handleLoadBuffer = useCallback((nextFileName: string, buffer: ArrayBuffer) => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    if (buffer.byteLength < 16) {
      useAppStore
        .getState()
        .setError('The selected Guitar Pro file appears to be empty or corrupted.');
      return;
    }
    useAppStore.getState().setError(null);
    useAppStore.getState().setFileName(nextFileName);
    useAppStore.getState().setStatus('loading');
    pendingFileBufferRef.current = { fileName: nextFileName, buffer };
    bridge.loadBuffer(buffer);
    setLibraryOpen(false);
  }, []);

  const handleLoadSavedSong = useCallback(async (song: SavedSongSummary) => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    const buffer = await loadSongBuffer(song.id);
    if (!buffer) {
      useAppStore.getState().setError('Cached song data was not found in IndexedDB.');
      return;
    }
    useAppStore.getState().setError(null);
    useAppStore.getState().setFileName(song.fileName);
    useAppStore.getState().setStatus('loading');
    pendingFileBufferRef.current = { fileName: song.fileName, buffer };
    bridge.loadBuffer(buffer);
    setLibraryOpen(false);
  }, []);

  const handleDeleteSavedSong = useCallback(
    async (songId: string) => {
      const next = await deleteSongFromHistory(songId);
      setSongHistory(next);
      if (songId === activeSongId) {
        setSavedLoops([]);
      }
    },
    [activeSongId],
  );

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
    [activeSongId],
  );

  const handleApplySavedLoop = useCallback((loop: SavedLoopPreset) => {
    bridgeRef.current?.setLoopMeasures(loop.startMeasure, loop.endMeasure);
    bridgeRef.current?.seekToMeasure(loop.startMeasure);
    useAppStore.getState().setLoopRange(loop.startMeasure, loop.endMeasure);
    setLibraryOpen(false);
  }, []);

  const handleDeleteSavedLoop = useCallback(
    async (loopId: string) => {
      if (!activeSongId) return;
      const next = await deleteSavedLoop(activeSongId, loopId);
      setSavedLoops(next);
    },
    [activeSongId],
  );

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragging(false);

      const file = event.dataTransfer.files[0];
      if (file) {
        void handleLoadFile(file);
      }
    },
    [handleLoadFile],
  );

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleSelectTrack = useCallback(
    (trackIndex: number) => {
      playbackRef.selectedTrackIndex = trackIndex;
      const loaded = bridgeRef.current?.getLoadedScore();
      if (loaded) {
        bridgeRef.current?.setTrackNotesOverride(trackIndex, null);
        bridgeRef.current?.setTranspose(0);
        useAppStore.getState().setTransposeSemitones(0);
        useAppStore.getState().setTuningAdaptation({
          tuningMode: 'original',
          targetTuningPresetId: null,
          effectiveTuning: null,
          effectiveStringCount: null,
          octaveShiftedCount: 0,
        });
        setPlaybackTrackData(loaded.notesByTrack[trackIndex] ?? [], loaded.measures);
        const nextTrack = loaded.tracks.find((t) => t.index === trackIndex);
        if (nextTrack?.instrument === 'Bass') {
          setInstrumentModel((nextTrack.stringCount ?? 4) === 4 ? 'jazz-bass-glb' : 'fender-pbass');
        } else if ((nextTrack?.stringCount ?? 6) !== 6) {
          setInstrumentModel('ltd-te200');
        } else {
          setInstrumentModel((prev) =>
            prev === 'fender-pbass' || prev === 'jazz-bass-glb' ? 'strat-red-glb' : prev,
          );
        }
        audioEngineRef.current?.setTrackContext(nextTrack ?? null);
        audioEngineRef.current?.setTranspose(0);
        if (nextTrack?.instrument === 'Guitar') {
          void audioEngineRef.current?.prefetchTrackNotes(loaded.notesByTrack[trackIndex] ?? []);
        }
      }
      useAppStore.getState().setSelectedTrackIndex(trackIndex);
      bridgeRef.current?.selectTrack(trackIndex);
      syncAudioRouting();
    },
    [syncAudioRouting],
  );

  const applyTuningAndPitch = useCallback((presetId: string | null, pitchSemitones: number) => {
    const bridge = bridgeRef.current;
    const loaded = bridge?.getLoadedScore();
    const state = useAppStore.getState();
    const trackIdx = state.selectedTrackIndex;
    const activeTrack = loaded?.tracks.find((t) => t.index === trackIdx);
    if (!bridge || !loaded || !activeTrack) return;

    const clampedPitch = Math.max(-12, Math.min(12, Math.round(pitchSemitones)));
    const originalNotes = loaded.notesByTrack[trackIdx] ?? [];

    if (!presetId && clampedPitch === 0) {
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
      });
      return;
    }

    const preset = presetId ? findTuningPresetById(presetId) : null;
    const targetTuning = preset ? preset.tuning : activeTrack.tuning;

    const result = remapNotesToTuning(originalNotes, targetTuning, clampedPitch);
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
    });
    if (preset && result.targetStringCount !== 6 && !preset.isBass) {
      setInstrumentModel('ltd-te200');
    }
  }, []);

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

  const handleToggleMute = useCallback(
    (trackIndex: number, nextMuted: boolean) => {
      useAppStore.getState().updateTrackState(trackIndex, { isMuted: nextMuted });
      if (heroMutedTrackRef.current === trackIndex) {
        syncAudioRouting();
      } else {
        bridgeRef.current?.setTrackMute(trackIndex, nextMuted);
      }
    },
    [syncAudioRouting],
  );

  const handleToggleSolo = useCallback(
    (trackIndex: number, nextSolo: boolean) => {
      bridgeRef.current?.setTrackSolo(trackIndex, nextSolo);
      useAppStore.getState().updateTrackState(trackIndex, { isSolo: nextSolo });
      syncAudioRouting();
    },
    [syncAudioRouting],
  );

  const handleVolumeChange = useCallback(
    (trackIndex: number, volume: number) => {
      bridgeRef.current?.setTrackVolume(trackIndex, volume);
      useAppStore.getState().updateTrackState(trackIndex, { volume });
      if (heroMutedTrackRef.current === trackIndex) {
        syncAudioRouting();
      }
    },
    [syncAudioRouting],
  );

  const handleSpeedChange = useCallback((speed: number) => {
    playbackRef.playbackSpeed = speed;
    playbackRef.lastSyncPerfMs = performance.now();
    bridgeRef.current?.setPlaybackSpeed(speed);
    audioSyncRef.current?.setPlaybackRate(speed);
    useAppStore.getState().setPlaybackSpeed(speed);
  }, []);

  const handleMetronomeToggle = useCallback((enabled: boolean) => {
    bridgeRef.current?.setMetronome(enabled);
    useAppStore.getState().setMetronomeEnabled(enabled);
  }, []);

  const handleCountInToggle = useCallback((enabled: boolean) => {
    bridgeRef.current?.setCountIn(enabled);
    useAppStore.getState().setCountInEnabled(enabled);
  }, []);

  const handleSetLoopRange = useCallback(
    (startMeasure: number | null, endMeasure: number | null) => {
      bridgeRef.current?.setLoopMeasures(startMeasure, endMeasure);
      useAppStore.getState().setLoopRange(startMeasure, endMeasure);
    },
    [],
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
  }, []);

  const handleLoadDemo = useCallback(async () => {
    const bridge = bridgeRef.current;
    if (!bridge) return;
    useAppStore.getState().setError(null);
    useAppStore.getState().setFileName('fretz-techniques-showcase.gp');
    useAppStore.getState().setStatus('loading');
    try {
      const res = await fetch('/demos/fretz-techniques-showcase.gp');
      if (!res.ok) throw new Error('Demo file could not be fetched.');
      const buffer = await res.arrayBuffer();
      pendingFileBufferRef.current = { fileName: 'fretz-techniques-showcase.gp', buffer };
      bridge.loadBuffer(buffer);
      setLibraryOpen(false);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load demo file.';
      useAppStore.getState().setError(msg);
    }
  }, []);

  const handleSpeedTrainerToggle = useCallback((enabled: boolean) => {
    const state = useAppStore.getState();
    state.updateSpeedTrainer({ enabled, completedLoops: 0 });
    if (enabled) {
      const start = state.speedTrainer.startSpeed;
      playbackRef.playbackSpeed = start;
      bridgeRef.current?.setPlaybackSpeed(start);
      audioSyncRef.current?.setPlaybackRate(start);
      state.setPlaybackSpeed(start);
    }
  }, []);

  const handleSeekMeasure = useCallback((measureIndex: number) => {
    bridgeRef.current?.seekToMeasure(measureIndex);
    const measure = useAppStore.getState().measures[measureIndex];
    if (measure) {
      playbackRef.currentMs = measure.startMs;
      playbackRef.currentMeasure = measureIndex;
      playbackRef.lastSyncPerfMs = performance.now();
      playbackRef.lastUpdatedAt = playbackRef.lastSyncPerfMs;
      wakeFrameScheduler(450);
      audioSyncRef.current?.syncToSongMs(measure.startMs, playbackRef.isPlaying, true);
    }
  }, []);

  const handleSeekMs = useCallback((timeMs: number) => {
    const endMs = playbackRef.endMs || 0;
    const clamped = Math.max(0, endMs > 0 ? Math.min(endMs, timeMs) : timeMs);
    playbackRef.currentMs = clamped;
    playbackRef.lastSyncPerfMs = performance.now();
    playbackRef.lastUpdatedAt = playbackRef.lastSyncPerfMs;
    wakeFrameScheduler(450);
    bridgeRef.current?.seekToMs(clamped);
    audioSyncRef.current?.syncToSongMs(clamped, playbackRef.isPlaying, true);
  }, []);

  const handlePlayPause = useCallback(() => {
    const synth = fallbackSynthRef.current;
    synth?.unlock();
    const state = useAppStore.getState();
    const activeMode = audioEngineRef.current?.getActiveMode();
    if (
      isMobile &&
      !state.soundFontReady &&
      !fallbackSynthEnabled &&
      !audioSyncState.enabled &&
      activeMode !== 'nam-studio' &&
      activeMode !== 'eco-ir'
    ) {
      audioEngineRef.current?.setFallbackSynthEnabled(true);
      fallbackSynthEnabledRef.current = true;
      setFallbackSynthEnabled(true);
      setFallbackAutoEnabled(true);
      syncAudioRouting();
      bridgeRef.current?.setMasterVolume(0);
    }
    bridgeRef.current?.playPause();
    syncAudioRouting();
  }, [audioSyncState.enabled, fallbackSynthEnabled, isMobile, syncAudioRouting]);

  const handleToggleFallbackSynth = useCallback(
    (enabled: boolean) => {
      audioEngineRef.current?.setFallbackSynthEnabled(enabled);
      fallbackSynthEnabledRef.current = enabled;
      setFallbackSynthEnabled(enabled);
      setFallbackAutoEnabled(false);
      syncAudioRouting();
      if (enabled) {
        bridgeRef.current?.setMasterVolume(0);
      } else if (!audioSyncState.enabled) {
        bridgeRef.current?.setMasterVolume(1);
      }
    },
    [audioSyncState.enabled, syncAudioRouting],
  );

  const handleAudioEngineModeChange = useCallback((mode: AudioEngineMode) => {
    void saveUserPreferences({ audioEnginePreferred: mode });
    void audioEngineRef.current?.setPreferredMode(mode);
  }, []);

  const handleDspProfileOverrideChange = useCallback((override: DspProfileOverride) => {
    useAppStore.getState().setDspProfileOverride(override);
    audioEngineRef.current?.setDspProfileOverride(override);
  }, []);

  const handleStop = useCallback(() => {
    bridgeRef.current?.stop();
    audioSyncRef.current?.stop();
    audioEngineRef.current?.allNotesOff();
  }, []);

  const handleCaptureAudioStream = useCallback(() => {
    return bridgeRef.current?.captureAudioStream() ?? null;
  }, []);

  const handleExportAudioRangePcm = useCallback(
    async (
      startMeasure: number,
      endMeasure: number,
      options?: {
        sampleRate?: number;
        onProgress?: (fraction: number) => void;
        isCancelled?: () => boolean;
      },
    ) => {
      const bridge = bridgeRef.current;
      if (!bridge) throw new Error('Audio bridge is not initialized.');
      const mix = useAppStore.getState().tracks.map((t) => ({
        index: t.index,
        volume: t.volume,
        isMuted: t.isMuted,
        isSolo: t.isSolo,
      }));
      return bridge.exportAudioRangePcm(startMeasure, endMeasure, mix, options);
    },
    [],
  );

  const dismissError = useCallback(() => {
    useAppStore.getState().setError(null);
  }, []);

  const openLibraryDrawer = useCallback(() => {
    useAppStore.getState().setMixerOpen(false);
    useAppStore.getState().setTuningOpen(false);
    setLibraryOpen(true);
  }, []);

  const selectedTrack = tracks.find((t) => t.index === selectedTrackIndex);
  const instrumentFilter: 'all' | 'bass' | 'guitar' = !metadata
    ? 'all'
    : selectedTrack?.instrument === 'Bass'
      ? 'bass'
      : 'guitar';
  const activeStringCount =
    effectiveStringCount ??
    selectedTrack?.stringCount ??
    (instrumentModel === 'fender-pbass' || instrumentModel === 'jazz-bass-glb' ? 4 : 6);
  const activeTuning = effectiveTuning ?? selectedTrack?.tuning ?? [];
  const canPlay = Boolean(metadata) && status !== 'loading';

  return {
    // State
    isMobile,
    isDragging,
    instrumentModel,
    cameraPreset,
    targetFps,
    practiceMode,
    uiHidden,
    shortcutsOpen,
    setShortcutsOpen,
    exportStudioOpen,
    setExportStudioOpen,
    libraryOpen,
    setLibraryOpen,
    songHistory,
    activeSongId,
    savedLoops,
    audioSyncState,
    fallbackSynthEnabled,
    fallbackAutoEnabled,
    fileName,
    errorMessage,
    soundFontReady,
    soundFontProgress,
    metadata,
    tracks,
    selectedTrack,
    selectedTrackIndex,
    instrumentFilter,
    activeStringCount,
    activeTuning,
    currentChord,
    showChords,
    showDiagnostics,
    setShowDiagnostics,
    canPlay,
    // Handlers
    handleInstrumentModelChange,
    handleCameraPresetChange,
    handleTargetFpsChange,
    handleTogglePracticeMode,
    handleToggleUiHidden,
    handleSelectBuiltInSoundFont,
    handleLoadCustomSoundFont,
    handleResetSoundFontLayers,
    handleLoadExternalAudio,
    handleUnloadExternalAudio,
    handleToggleExternalAudio,
    handleAudioOffsetChange,
    handleAudioVolumeChange,
    handleLoadFile,
    handleLoadBuffer,
    handleLoadSavedSong,
    handleDeleteSavedSong,
    handleSaveCurrentLoop,
    handleApplySavedLoop,
    handleDeleteSavedLoop,
    handleDrop,
    handleDragOver,
    handleDragLeave,
    handleSelectTrack,
    handleTargetTuningChange,
    handleTransposeChange,
    handleToggleMute,
    handleToggleSolo,
    handleVolumeChange,
    handleSpeedChange,
    handleMetronomeToggle,
    handleCountInToggle,
    handleSetLoopRange,
    handleToggleLoop,
    handleLoadDemo,
    handleSpeedTrainerToggle,
    handleSeekMeasure,
    handleSeekMs,
    handlePlayPause,
    handleToggleFallbackSynth,
    handleAudioEngineModeChange,
    handleDspProfileOverrideChange,
    handleStop,
    handleCaptureAudioStream,
    handleExportAudioRangePcm,
    dismissError,
    openLibraryDrawer,
  };
}
