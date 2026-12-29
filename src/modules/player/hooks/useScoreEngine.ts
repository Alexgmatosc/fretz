import { useCallback, useState, type DragEvent } from 'react';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  isSupportedAudioFile,
} from '../../../core/engine/AudioSyncEngine';
import {
  ACCEPTED_SOUNDFONT_EXTENSIONS,
  isSupportedSoundFontFile,
} from '../../../core/engine/soundFonts';
import { suggestOptimalCapo } from '../../../core/music/TuningRemapper';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { wakeFrameScheduler } from '../../../store/frameScheduler';
import {
  deleteSongFromHistory,
  loadSongBuffer,
  type SavedSongSummary,
} from '../../../store/persistence';
import { playbackRef, setPlaybackTrackData } from '../../../store/playbackRef';
import { useAppStore } from '../../../store/useAppStore';
import { usePlayerContext } from '../playerContext';

export const ACCEPTED_GP_EXTENSIONS = ['.gp', '.gp3', '.gp4', '.gp5', '.gpx'] as const;

function hasSupportedExtension(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ACCEPTED_GP_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

interface UseScoreEngineOptions {
  onLoadCustomSoundFont: (file: File, append: boolean) => Promise<void>;
  onLoadExternalAudio: (file: File) => Promise<void>;
}

/**
 * Player domain hook: score loading (drag & drop, file picker, demo, cloud, history),
 * track selection, transport controls (play/pause, stop, seek), and PCM audio export.
 */
export function useScoreEngine({
  onLoadCustomSoundFont,
  onLoadExternalAudio,
}: UseScoreEngineOptions) {
  const {
    bridgeRef,
    audioSyncRef,
    fallbackSynthRef,
    pendingFileBufferRef,
    instrumentModel,
    setInstrumentModel,
    setLibraryOpen,
    setSongHistory,
    activeSongId,
    setSavedLoops,
    audioSyncState,
    fallbackSynthEnabled,
    setFallbackSynthEnabled,
    setFallbackAutoEnabled,
  } = usePlayerContext();

  const isMobile = useIsMobile();
  const [isDragging, setIsDragging] = useState(false);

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

  const handleLoadFile = useCallback(
    async (file: File) => {
      if (isSupportedSoundFontFile(file.name)) {
        await onLoadCustomSoundFont(file, false);
        return;
      }

      if (isSupportedAudioFile(file.name)) {
        await onLoadExternalAudio(file);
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
    [bridgeRef, onLoadCustomSoundFont, onLoadExternalAudio, pendingFileBufferRef],
  );

  const handleLoadBuffer = useCallback(
    (nextFileName: string, buffer: ArrayBuffer) => {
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
    },
    [bridgeRef, pendingFileBufferRef, setLibraryOpen],
  );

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
  }, [bridgeRef, pendingFileBufferRef, setLibraryOpen]);

  const handleLoadSavedSong = useCallback(
    async (song: SavedSongSummary) => {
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
    },
    [bridgeRef, pendingFileBufferRef, setLibraryOpen],
  );

  const handleDeleteSavedSong = useCallback(
    async (songId: string) => {
      const next = await deleteSongFromHistory(songId);
      setSongHistory(next);
      if (songId === activeSongId) {
        setSavedLoops([]);
      }
    },
    [activeSongId, setSavedLoops, setSongHistory],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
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

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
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
        const nextTrack = loaded.tracks.find((t) => t.index === trackIndex);
        const isNextBass = nextTrack?.instrument === 'Bass';
        const suggested =
          nextTrack && !isNextBass
            ? suggestOptimalCapo(loaded.notesByTrack[trackIndex] ?? [], nextTrack.tuning, 0)
            : 0;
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
        setPlaybackTrackData(loaded.notesByTrack[trackIndex] ?? [], loaded.measures);
        if (nextTrack?.instrument === 'Bass') {
          setInstrumentModel((nextTrack.stringCount ?? 4) === 4 ? 'jazz-bass-glb' : 'fender-pbass');
        } else if ((nextTrack?.stringCount ?? 6) !== 6) {
          setInstrumentModel('ltd-te200');
        } else {
          setInstrumentModel((prev) =>
            prev === 'fender-pbass' || prev === 'jazz-bass-glb' ? 'strat-red-glb' : prev,
          );
        }
      }
      useAppStore.getState().setSelectedTrackIndex(trackIndex);
      bridgeRef.current?.selectTrack(trackIndex);
    },
    [bridgeRef, setInstrumentModel],
  );

  const handlePlayPause = useCallback(() => {
    const synth = fallbackSynthRef.current;
    synth?.unlock();
    const state = useAppStore.getState();
    if (isMobile && !state.soundFontReady && !fallbackSynthEnabled && !audioSyncState.enabled) {
      synth?.setEnabled(true);
      setFallbackSynthEnabled(true);
      setFallbackAutoEnabled(true);
      bridgeRef.current?.setMasterVolume(0);
    }
    bridgeRef.current?.playPause();
  }, [
    audioSyncState.enabled,
    bridgeRef,
    fallbackSynthEnabled,
    fallbackSynthRef,
    isMobile,
    setFallbackAutoEnabled,
    setFallbackSynthEnabled,
  ]);

  const handleStop = useCallback(() => {
    bridgeRef.current?.stop();
    audioSyncRef.current?.stop();
  }, [audioSyncRef, bridgeRef]);

  const handleSeekMeasure = useCallback(
    (measureIndex: number) => {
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
    },
    [audioSyncRef, bridgeRef],
  );

  const handleSeekMs = useCallback(
    (timeMs: number) => {
      const endMs = playbackRef.endMs || 0;
      const clamped = Math.max(0, endMs > 0 ? Math.min(endMs, timeMs) : timeMs);
      playbackRef.currentMs = clamped;
      playbackRef.lastSyncPerfMs = performance.now();
      playbackRef.lastUpdatedAt = playbackRef.lastSyncPerfMs;
      wakeFrameScheduler(450);
      bridgeRef.current?.seekToMs(clamped);
      audioSyncRef.current?.syncToSongMs(clamped, playbackRef.isPlaying, true);
    },
    [audioSyncRef, bridgeRef],
  );

  const handleCaptureAudioStream = useCallback(() => {
    return bridgeRef.current?.captureAudioStream() ?? null;
  }, [bridgeRef]);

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
    [bridgeRef],
  );

  const dismissError = useCallback(() => {
    useAppStore.getState().setError(null);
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
    isMobile,
    isDragging,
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
    canPlay,
    handleLoadFile,
    handleLoadBuffer,
    handleLoadDemo,
    handleLoadSavedSong,
    handleDeleteSavedSong,
    handleDrop,
    handleDragOver,
    handleDragLeave,
    handleSelectTrack,
    handlePlayPause,
    handleStop,
    handleSeekMeasure,
    handleSeekMs,
    handleCaptureAudioStream,
    handleExportAudioRangePcm,
    dismissError,
  };
}
