import { useCallback, useEffect, useRef, useState } from 'react';
import { FileMusic, Guitar, Maximize2, Minimize2, Play, Upload, X } from 'lucide-react';
import { ChordCard } from './components/chords/ChordCard';
import { DiagnosticsPanel } from './components/controls/DiagnosticsPanel';
import { FingerLegend } from './components/controls/FingerLegend';
import { LibraryDrawer } from './components/controls/LibraryDrawer';
import { MixerDrawer } from './components/controls/MixerDrawer';
import { TimelineBar } from './components/controls/TimelineBar';
import { TransportBar } from './components/controls/TransportBar';
import { TuningDrawer } from './components/controls/TuningDrawer';
import { FretboardScene } from './components/fretboard3d/FretboardScene';
import type { CameraPresetId, InstrumentModelId } from './components/fretboard3d/instrumentPresets';
import { MobileStudioShell } from './components/mobile/MobileStudioShell';
import { ScrollingTabCanvas } from './components/tab2d/ScrollingTabCanvas';
import { useIsMobile } from './hooks/useIsMobile';
import { FallbackSynth } from './core/audio/FallbackSynth';
import { AlphaTabBridge } from './core/engine/AlphaTabBridge';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  AudioSyncEngine,
  isSupportedAudioFile,
  type AudioSyncState,
} from './core/engine/AudioSyncEngine';
import {
  ACCEPTED_SOUNDFONT_EXTENSIONS,
  BUILT_IN_SOUNDFONTS,
  DEFAULT_SOUNDFONT,
  isSupportedSoundFontFile,
} from './core/engine/soundFonts';
import { findTuningPresetById, remapNotesToTuning } from './core/music/TuningRemapper';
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
} from './store/persistence';
import {
  playbackRef,
  resetPlaybackRef,
  setPlaybackNotesSnapshot,
  setPlaybackTrackData,
} from './store/playbackRef';
import { useAppStore } from './store/useAppStore';

const ACCEPTED_EXTENSIONS = ['.gp', '.gp3', '.gp4', '.gp5', '.gpx'];

function hasSupportedExtension(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export default function App() {
  const alphaTabHostRef = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef<AlphaTabBridge | null>(null);
  const audioSyncRef = useRef<AudioSyncEngine | null>(null);
  const fallbackSynthRef = useRef<FallbackSynth | null>(null);
  const pendingFileBufferRef = useRef<{ fileName: string; buffer: ArrayBuffer } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const customSfInputRef = useRef<HTMLInputElement>(null);

  const isMobile = useIsMobile();
  const [fallbackSynthEnabled, setFallbackSynthEnabled] = useState(false);
  const [fallbackAutoEnabled, setFallbackAutoEnabled] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [instrumentModel, setInstrumentModel] = useState<InstrumentModelId>('strat-red-glb');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('focus');
  const [targetFps, setTargetFps] = useState<30 | 60>(30);
  const [practiceMode, setPracticeMode] = useState(false);

  // v0.5.0 IndexedDB state
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [songHistory, setSongHistory] = useState<SavedSongSummary[]>([]);
  const [activeSongId, setActiveSongId] = useState<string | null>(null);
  const [savedLoops, setSavedLoops] = useState<SavedLoopPreset[]>([]);

  // v0.6.0 Real Audio Sync state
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

  // Hydrate user preferences & recent song history from IndexedDB on startup
  useEffect(() => {
    void (async () => {
      const [prefs, history] = await Promise.all([loadUserPreferences(), listSongHistory()]);
      if (prefs.instrumentModel) setInstrumentModel(prefs.instrumentModel);
      if (prefs.cameraPreset) setCameraPreset(prefs.cameraPreset);
      if (prefs.targetFps) setTargetFps(prefs.targetFps);
      setSongHistory(history);
    })();
  }, []);

  // Initialize alphaTab bridge & external AudioSyncEngine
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
            setInstrumentModel('fender-pbass');
          } else {
            setInstrumentModel('strat-red-glb');
          }

          resetPlaybackRef();
          playbackRef.endMs = data.metadata.durationMs;
          playbackRef.selectedTrackIndex = initialTrackIndex;
          setPlaybackTrackData(data.notesByTrack[initialTrackIndex] ?? [], data.measures);

          useAppStore
            .getState()
            .setScoreLoaded(data.metadata, data.measures, data.tracks, noteCounts);

          // Persist newly loaded song in IndexedDB & load its saved loops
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

  // Keyboard shortcuts: Space = Play/Pause, F = Practice/Fullscreen mode, Escape = Exit practice mode
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
        return;
      }

      if (event.code === 'Space') {
        if (!useAppStore.getState().metadata) return;
        event.preventDefault();
        bridgeRef.current?.playPause();
      } else if (event.key.toLowerCase() === 'f' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        setPracticeMode((prev) => !prev);
      } else if (event.key === 'Escape') {
        setPracticeMode(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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

  const handleTogglePracticeMode = useCallback(() => {
    setPracticeMode((prev) => {
      const next = !prev;
      if (next && document.documentElement.requestFullscreen && !document.fullscreenElement) {
        void document.documentElement.requestFullscreen().catch(() => {
          // Ignore if browser blocks fullscreen
        });
      } else if (!next && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {
          // Ignore
        });
      }
      return next;
    });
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

  // v0.6.0 Real Audio Sync handlers
  const handleLoadExternalAudio = useCallback(async (file: File) => {
    const engine = audioSyncRef.current;
    if (!engine) return;
    try {
      const nextState = await engine.loadFile(file);
      engine.setPlaybackRate(useAppStore.getState().playbackSpeed);
      setAudioSyncState(nextState);
      // Mute synth automatically when Original Audio is active
      bridgeRef.current?.setMasterVolume(nextState.enabled ? 0 : 1);
      engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to load external audio.';
      useAppStore.getState().setError(msg);
    }
  }, []);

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
  }, []);

  const handleToggleExternalAudio = useCallback((enabled: boolean) => {
    const engine = audioSyncRef.current;
    if (!engine) return;
    engine.setEnabled(enabled);
    setAudioSyncState(engine.getState());
    bridgeRef.current?.setMasterVolume(enabled ? 0 : 1);
    if (enabled) {
      engine.syncToSongMs(playbackRef.currentMs, playbackRef.isPlaying, true);
    }
  }, []);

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
            `Unsupported file format. Accepted: ${ACCEPTED_EXTENSIONS.join(', ')}, ${ACCEPTED_SOUNDFONT_EXTENSIONS.join(', ')}, or ${ACCEPTED_AUDIO_EXTENSIONS.join(', ')}`,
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
        pendingFileBufferRef.current = { fileName: file.name, buffer };
        bridge.loadBuffer(buffer);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to read file.';
        useAppStore.getState().setError(message);
      }
    },
    [handleLoadCustomSoundFont, handleLoadExternalAudio],
  );

  // v0.5.0 History & Saved Loops handlers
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

  const handleSelectTrack = useCallback((trackIndex: number) => {
    playbackRef.selectedTrackIndex = trackIndex;
    const loaded = bridgeRef.current?.getLoadedScore();
    if (loaded) {
      // Clear any previous track's tuning override on track switch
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
        setInstrumentModel('fender-pbass');
      } else {
        setInstrumentModel((prev) => (prev === 'fender-pbass' ? 'strat-red-glb' : prev));
      }
    }
    useAppStore.getState().setSelectedTrackIndex(trackIndex);
    bridgeRef.current?.selectTrack(trackIndex);
  }, []);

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

    // Remap every note to `(orig.midiPitch + clampedPitch)` on `targetTuning`,
    // automatically moving out-of-range notes to the nearest playable octave (±12 st).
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
  }, []);

  const handleTargetTuningChange = useCallback(
    (presetId: string | null) => {
      const currentPitch = useAppStore.getState().transposeSemitones;
      applyTuningAndPitch(presetId, currentPitch);
    },
    [applyTuningAndPitch],
  );

  const handleToggleMute = useCallback((trackIndex: number, nextMuted: boolean) => {
    bridgeRef.current?.setTrackMute(trackIndex, nextMuted);
    useAppStore.getState().updateTrackState(trackIndex, { isMuted: nextMuted });
  }, []);

  const handleToggleSolo = useCallback((trackIndex: number, nextSolo: boolean) => {
    bridgeRef.current?.setTrackSolo(trackIndex, nextSolo);
    useAppStore.getState().updateTrackState(trackIndex, { isSolo: nextSolo });
  }, []);

  const handleVolumeChange = useCallback((trackIndex: number, volume: number) => {
    bridgeRef.current?.setTrackVolume(trackIndex, volume);
    useAppStore.getState().updateTrackState(trackIndex, { volume });
  }, []);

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

  const handleTransposeChange = useCallback(
    (semitones: number) => {
      const currentPresetId = useAppStore.getState().targetTuningPresetId;
      applyTuningAndPitch(currentPresetId, semitones);
    },
    [applyTuningAndPitch],
  );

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
      audioSyncRef.current?.syncToSongMs(measure.startMs, playbackRef.isPlaying, true);
    }
  }, []);

  const handlePlayPause = useCallback(() => {
    const synth = fallbackSynthRef.current;
    synth?.unlock();
    const state = useAppStore.getState();
    // Auto-enable lightweight Web Audio synth on mobile if SoundFont hasn't loaded yet
    if (isMobile && !state.soundFontReady && !fallbackSynthEnabled && !audioSyncState.enabled) {
      synth?.setEnabled(true);
      setFallbackSynthEnabled(true);
      setFallbackAutoEnabled(true);
      bridgeRef.current?.setMasterVolume(0);
    }
    bridgeRef.current?.playPause();
  }, [audioSyncState.enabled, fallbackSynthEnabled, isMobile]);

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
    [audioSyncState.enabled],
  );

  const handleStop = useCallback(() => {
    bridgeRef.current?.stop();
    audioSyncRef.current?.stop();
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
    (instrumentModel === 'fender-pbass' ? 4 : 6);
  const activeTuning = effectiveTuning ?? selectedTrack?.tuning ?? [];
  const canPlay = Boolean(metadata) && status !== 'loading';

  return (
    <div
      className="flex h-dvh w-screen flex-col overflow-hidden bg-[#111215] text-neutral-100"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      {/* Offscreen host container required by alphaTab Web API */}
      <div
        ref={alphaTabHostRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 -left-[9999px] h-px w-px overflow-hidden opacity-0"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_EXTENSIONS.join(',')}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void handleLoadFile(file);
          }
          event.target.value = '';
        }}
      />

      <input
        ref={customSfInputRef}
        type="file"
        accept={ACCEPTED_SOUNDFONT_EXTENSIONS.join(',')}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void handleLoadCustomSoundFont(file, false);
          }
          event.target.value = '';
        }}
      />

      {/* Full-screen Drag & Drop overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#111215]/88 backdrop-blur-xs">
          <div className="rounded-2xl border border-dashed border-[#3b82f6] bg-[#16181c] px-12 py-9 text-center shadow-2xl">
            <Upload className="mx-auto mb-3 h-8 w-8 text-[#3b82f6]" aria-hidden="true" />
            <p className="text-base font-semibold text-white">Drop file to load</p>
            <p className="mt-1 font-mono text-[11px] text-neutral-400">
              .gp / .gp3 / .gp4 / .gp5 / .gpx · .sf2 / .sf3 · .mp3 / .wav
            </p>
          </div>
        </div>
      )}

      {/* Conditional Mobile Studio Interface vs. Untouched Desktop Studio */}
      {isMobile ? (
        <MobileStudioShell
          activeStringCount={activeStringCount}
          activeTuning={activeTuning}
          selectedTrackName={selectedTrack?.name ?? 'Studio Preview'}
          instrumentFilter={instrumentFilter}
          instrumentModel={instrumentModel}
          onInstrumentModelChange={handleInstrumentModelChange}
          cameraPreset={cameraPreset}
          onCameraPresetChange={handleCameraPresetChange}
          targetFps={targetFps}
          onTargetFpsChange={handleTargetFpsChange}
          canPlay={canPlay}
          hasExternalAudio={audioSyncState.enabled}
          fallbackSynthEnabled={fallbackSynthEnabled}
          fallbackAutoEnabled={fallbackAutoEnabled}
          onToggleFallbackSynth={handleToggleFallbackSynth}
          onOpenFile={() => fileInputRef.current?.click()}
          onLoadDemo={() => void handleLoadDemo()}
          onSelectTrack={handleSelectTrack}
          onPlayPause={handlePlayPause}
          onStop={handleStop}
          onToggleLoop={handleToggleLoop}
          onSpeedChange={handleSpeedChange}
          onMetronomeToggle={handleMetronomeToggle}
          onCountInToggle={handleCountInToggle}
          onSeekMeasure={handleSeekMeasure}
          onSetLoopRange={handleSetLoopRange}
          onOpenLibrary={() => {
            useAppStore.getState().setMixerOpen(false);
            useAppStore.getState().setTuningOpen(false);
            setLibraryOpen(true);
          }}
        />
      ) : (
        <>
          {/* Sleek 44px Top Studio Bar (hidden in Fullscreen Practice Mode) */}
          {!practiceMode && (
            <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#16181c] px-3.5">
              {/* Brand + Song Title */}
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/8 text-white">
                    <Guitar className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <h1 className="text-sm font-semibold tracking-tight text-white">Fretz</h1>
                </div>

                {metadata && (
                  <>
                    <span className="h-4 w-px bg-white/10" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => setLibraryOpen(true)}
                      className="flex min-w-0 items-baseline gap-1.5 rounded px-1.5 py-0.5 text-left transition hover:bg-white/6"
                      title="Open song library"
                    >
                      <span className="truncate text-xs font-medium text-neutral-100">
                        {metadata.title}
                      </span>
                      {metadata.artist && (
                        <span className="hidden truncate text-[11px] text-neutral-500 md:inline">
                          — {metadata.artist}
                        </span>
                      )}
                    </button>
                  </>
                )}
              </div>

              {/* Right Controls: Track Selector · Open File · SoundFont status · Fullscreen */}
              <div className="flex shrink-0 items-center gap-2">
                {!soundFontReady && (
                  <span className="hidden items-center gap-1.5 font-mono text-[10px] text-neutral-400 sm:inline-flex">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                    <span>Audio {soundFontProgress}%</span>
                  </span>
                )}

                {tracks.length > 0 && (
                  <select
                    aria-label="Active track"
                    value={selectedTrackIndex}
                    onChange={(e) => handleSelectTrack(Number(e.target.value))}
                    className="h-7 max-w-[200px] truncate rounded-md border border-white/10 bg-[#111215] px-2.5 text-xs font-medium text-neutral-100 transition focus:border-[#3b82f6] focus:outline-none"
                  >
                    {tracks.map((track) => (
                      <option key={track.index} value={track.index} className="bg-[#16181c]">
                        {track.name} ({track.stringCount} str)
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-[#1d2026] px-2.5 text-xs font-medium text-neutral-100 transition hover:bg-[#262a33]"
                >
                  {fileName ? (
                    <FileMusic className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
                  ) : (
                    <Upload className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
                  )}
                  <span>{fileName ? 'Open' : 'Open .gp'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTogglePracticeMode}
                  title="Fullscreen practice mode (F)"
                  aria-label="Enter practice mode"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </header>
          )}

          {/* Floating Exit Practice Mode button */}
          {practiceMode && (
            <button
              type="button"
              onClick={handleTogglePracticeMode}
              className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#16181c]/90 px-3 py-1.5 text-xs font-medium text-neutral-100 shadow-lg backdrop-blur-md hover:bg-[#1d2026]"
            >
              <Minimize2 className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
              <span>Exit Practice (F)</span>
            </button>
          )}

          {/* Single-Screen Studio Main Content (No Page Scroll) */}
          <main className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
            {errorMessage && (
              <div className="shrink-0 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {errorMessage}
              </div>
            )}

            {/* Top 2D Scrolling Tablature (or clean minimal loader bar when empty) */}
            {metadata ? (
              <ScrollingTabCanvas stringCount={activeStringCount} tuning={activeTuning} />
            ) : (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#16181c] px-4 py-3">
                <div className="flex items-center gap-3">
                  <Upload className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Drop a Guitar Pro file anywhere to start
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      {ACCEPTED_EXTENSIONS.join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleLoadDemo()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1d2026] px-3 text-xs font-medium text-neutral-200 transition hover:bg-[#262a33] hover:text-white"
                  >
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>Load Demo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#3b82f6] px-3 text-xs font-semibold text-white transition hover:bg-[#4f8ff7]"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open File</span>
                  </button>
                </div>
              </div>
            )}

            {/* Flexible 3D Instrument Stage (UNTOUCHED) */}
            <div className="relative min-h-0 flex-1">
              <FretboardScene
                stringCount={activeStringCount}
                tuning={activeTuning}
                trackName={selectedTrack?.name ?? 'Studio Preview'}
                instrumentFilter={instrumentFilter}
                instrumentModel={instrumentModel}
                onInstrumentModelChange={handleInstrumentModelChange}
                cameraPreset={cameraPreset}
                onCameraPresetChange={handleCameraPresetChange}
                targetFps={targetFps}
                onTargetFpsChange={handleTargetFpsChange}
              />

              {/* Subtle Technique Legend (bottom-left) */}
              <div className="pointer-events-none absolute bottom-3 left-3 z-10">
                <FingerLegend />
              </div>

              {/* Floating Chord Card (bottom-right, opt-in and off by default) */}
              {metadata && showChords && (
                <div className="pointer-events-none absolute right-3 bottom-3 z-10">
                  <ChordCard chord={currentChord} compact />
                </div>
              )}
            </div>
          </main>

          {/* Unified Bottom Songsterr / Guitar Pro Studio Console */}
          <footer className="shrink-0 border-t border-white/8 bg-[#16181c]">
            {metadata && !practiceMode && (
              <TimelineBar onSeekMeasure={handleSeekMeasure} onSetLoopRange={handleSetLoopRange} />
            )}

            <TransportBar
              disabled={!canPlay}
              hasExternalAudio={audioSyncState.enabled}
              onPlayPause={handlePlayPause}
              onStop={handleStop}
              onToggleLoop={handleToggleLoop}
              onSpeedChange={handleSpeedChange}
              onMetronomeToggle={handleMetronomeToggle}
              onCountInToggle={handleCountInToggle}
              onSpeedTrainerToggle={handleSpeedTrainerToggle}
              onOpenLibrary={() => {
                useAppStore.getState().setMixerOpen(false);
                useAppStore.getState().setTuningOpen(false);
                setLibraryOpen(true);
              }}
            />
          </footer>
        </>
      )}

      {/* Diagnostics Overlay Modal */}
      {showDiagnostics && (
        <div className="fixed right-4 bottom-20 z-40 w-[min(92vw,560px)]">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowDiagnostics(false)}
              aria-label="Close diagnostics"
              className="absolute top-3 right-3 z-10 rounded-lg bg-slate-800/90 p-1 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <DiagnosticsPanel
              measureCount={metadata?.measureCount ?? 0}
              selectedTrackName={selectedTrack?.name ?? 'None'}
            />
          </div>
        </div>
      )}

      {/* Dedicated Tuning & Pitch Drawer */}
      <TuningDrawer
        onTargetTuningChange={handleTargetTuningChange}
        onTransposeChange={handleTransposeChange}
      />

      {/* Library, Saved Clips & Backing Audio Sync Drawer */}
      <LibraryDrawer
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        songHistory={songHistory}
        activeSongId={activeSongId}
        savedLoops={savedLoops}
        audioSync={audioSyncState}
        onLoadDemo={() => void handleLoadDemo()}
        onLoadSavedSong={(song) => void handleLoadSavedSong(song)}
        onDeleteSavedSong={(id) => void handleDeleteSavedSong(id)}
        onSaveCurrentLoop={(label) => void handleSaveCurrentLoop(label)}
        onApplySavedLoop={handleApplySavedLoop}
        onDeleteSavedLoop={(id) => void handleDeleteSavedLoop(id)}
        onLoadExternalAudio={(file) => void handleLoadExternalAudio(file)}
        onUnloadExternalAudio={handleUnloadExternalAudio}
        onToggleExternalAudio={handleToggleExternalAudio}
        onAudioOffsetChange={handleAudioOffsetChange}
        onAudioVolumeChange={handleAudioVolumeChange}
      />

      {/* Multitrack Mixer & SoundFont Drawer */}
      <MixerDrawer
        onSelectTrack={handleSelectTrack}
        onToggleMute={handleToggleMute}
        onToggleSolo={handleToggleSolo}
        onVolumeChange={handleVolumeChange}
        onSelectBuiltInSoundFont={handleSelectBuiltInSoundFont}
        onLoadCustomSoundFont={handleLoadCustomSoundFont}
        onResetSoundFontLayers={handleResetSoundFontLayers}
      />
    </div>
  );
}
