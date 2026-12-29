import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  isWebCodecsMp4Supported,
  renderOfflineMp4Video,
} from '../../../core/export/OfflineMp4Exporter';
import {
  buildExportFileName,
  createCachedExportLayers,
  drawFastCachedStudioFrame,
  EXPORT_DIMENSIONS,
  EXPORT_INTRO_MS,
  EXPORT_OUTRO_MS,
  pickSupportedMimeType,
  type ExportAnimState,
  type ResolvedExportRange,
} from '../../../core/export/VideoExportEngine';
import { sampleDifficultyBgColor } from '../../../core/music/DifficultyAnalyzer';
import { getInterpolatedCurrentMs, playbackRef } from '../../../store/playbackRef';
import { useAppStore } from '../../../store/useAppStore';
import { useStudioStore } from '../studioStore';

interface UseStudioExporterOptions {
  resolvedRange: ResolvedExportRange | null;
  displayTitle: string;
  displayArtist: string;
  displayTrackName: string;
  customImageRef: MutableRefObject<HTMLImageElement | null>;
  webglCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  tabHostRef: MutableRefObject<HTMLDivElement | null>;
  exportAnimRef: MutableRefObject<ExportAnimState>;
  renderFrameRef: MutableRefObject<((deltaSec: number) => void) | null>;
  renderTabRef: MutableRefObject<((songMs?: number) => void) | null>;
  onSeekMeasure: (measureIndex: number) => void;
  onPlayPause: () => void;
  onStop: () => void;
  onCaptureAudioStream: () => { stream: MediaStream; release: () => void } | null;
  onExportAudioRangePcm: (
    startMeasure: number,
    endMeasure: number,
    options?: {
      sampleRate?: number;
      onProgress?: (fraction: number) => void;
      isCancelled?: () => boolean;
    },
  ) => Promise<{ samples: Float32Array; sampleRate: number; durationMs: number }>;
}

/**
 * Encapsulates the Studio export state machine (intro -> playing -> outro),
 * offline WebCodecs + mp4-muxer pipeline, MediaRecorder fallback, cancellation,
 * and download object URL cleanup.
 */
export function useStudioExporter({
  resolvedRange,
  displayTitle,
  displayArtist,
  displayTrackName,
  customImageRef,
  webglCanvasRef,
  tabHostRef,
  exportAnimRef,
  renderFrameRef,
  renderTabRef,
  onSeekMeasure,
  onPlayPause,
  onStop,
  onCaptureAudioStream,
  onExportAudioRangePcm,
}: UseStudioExporterOptions) {
  const metadata = useAppStore((s) => s.metadata);
  const colorThemeId = useAppStore((s) => s.colorThemeId);

  const aspectRatio = useStudioStore((s) => s.aspectRatio);
  const exportResolution = useStudioStore((s) => s.exportResolution);
  const exportFps = useStudioStore((s) => s.exportFps);
  const bgPreset = useStudioStore((s) => s.bgPreset);
  const bgBlurPx = useStudioStore((s) => s.bgBlurPx);
  const vignetteStrength = useStudioStore((s) => s.vignetteStrength);
  const tabStyle = useStudioStore((s) => s.tabStyle);
  const showHeader = useStudioStore((s) => s.showHeader);
  const showWatermark = useStudioStore((s) => s.showWatermark);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatusText, setExportStatusText] = useState('Rendering clip...');
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastDownloadUrl, setLastDownloadUrl] = useState<string | null>(null);
  const [lastDownloadName, setLastDownloadName] = useState('');

  const cancelExportRef = useRef<(() => void) | null>(null);

  // Revoke generated object URL on replacement or unmount
  useEffect(() => {
    return () => {
      if (lastDownloadUrl) {
        URL.revokeObjectURL(lastDownloadUrl);
      }
    };
  }, [lastDownloadUrl]);

  // Cancel any active export on unmount
  useEffect(() => {
    return () => {
      if (cancelExportRef.current) {
        cancelExportRef.current();
        cancelExportRef.current = null;
      }
    };
  }, []);

  const handleCancelExport = useCallback(() => {
    if (cancelExportRef.current) {
      cancelExportRef.current();
      cancelExportRef.current = null;
    }
  }, []);

  const handleStartExport = useCallback(() => {
    if (!resolvedRange || !metadata) return;
    const webglCanvas = webglCanvasRef.current;
    if (!webglCanvas) {
      setExportError('3D studio canvas is not ready yet.');
      return;
    }

    setExportError(null);
    setExportProgress(0);
    setIsExporting(true);

    const baseDims = EXPORT_DIMENSIONS[aspectRatio];
    const dims =
      exportResolution === '720p'
        ? {
            width: Math.round((baseDims.width * 2) / 3),
            height: Math.round((baseDims.height * 2) / 3),
          }
        : baseDims;

    const cachedLayers = createCachedExportLayers(dims.width, dims.height, {
      aspectRatio,
      backgroundPreset: bgPreset,
      customImage: customImageRef.current,
      backgroundBlurPx: bgBlurPx,
      vignetteStrength,
      tabStyle,
      showHeader,
      showWatermark,
      title: displayTitle,
      artist: displayArtist,
      trackName: displayTrackName,
      colorThemeId,
    });
    const tabCanvas = tabHostRef.current?.querySelector('canvas') ?? null;

    // Preferred path: Offline deterministic MP4 (WebCodecs GPU H.264 + AAC-LC + mp4-muxer)
    if (isWebCodecsMp4Supported() && renderFrameRef.current) {
      let cancelled = false;
      cancelExportRef.current = () => {
        cancelled = true;
      };

      const prevActive = playbackRef.activeNotes;
      const prevUpcoming = playbackRef.upcomingNotes;
      const prevMeasure = playbackRef.currentMeasure;
      const prevPlaying = playbackRef.isPlaying;

      if (prevPlaying) {
        onStop();
      }

      void (async () => {
        try {
          setExportStatusText('Synthesizing offline audio...');
          let audioPcm: { samples: Float32Array; sampleRate: number; durationMs: number } | null =
            null;
          try {
            audioPcm = await onExportAudioRangePcm(
              resolvedRange.startMeasure,
              resolvedRange.endMeasure,
              {
                sampleRate: 48000,
                isCancelled: () => cancelled,
                onProgress: (frac) => setExportProgress(Math.round(frac * 20)),
              },
            );
          } catch (audioErr) {
            setExportError(
              audioErr instanceof Error
                ? `Audio export fallback (${audioErr.message}) — continuing with video.`
                : 'Audio synthesis unavailable — continuing with video.',
            );
          }

          if (cancelled) return;

          setExportStatusText(`Rendering MP4 @ ${exportFps} FPS...`);
          const result = await renderOfflineMp4Video({
            width: dims.width,
            height: dims.height,
            fps: exportFps,
            aspectRatio,
            title: displayTitle,
            startMs: resolvedRange.startMs,
            endMs: resolvedRange.endMs,
            introMs: EXPORT_INTRO_MS,
            outroMs: EXPORT_OUTRO_MS,
            dynamicBgEnabled: bgPreset === 'dynamic',
            trackNotes: playbackRef.trackNotes,
            measures: playbackRef.measures,
            measureDifficulty: playbackRef.measureDifficulty,
            lookAheadMs: playbackRef.lookAheadMs,
            webglCanvas,
            tabCanvas,
            layers: cachedLayers,
            audioPcm,
            exportAnimRef,
            onBeforeSceneFrame: (
              songTimeMs,
              activeNotes,
              upcomingNotes,
              measureIndex,
              isPlayingPhase,
              elapsedSec,
            ) => {
              playbackRef.exportTimeMs = songTimeMs;
              playbackRef.exportElapsedSec = elapsedSec;
              playbackRef.activeNotes = activeNotes;
              playbackRef.upcomingNotes = upcomingNotes;
              playbackRef.currentMeasure = measureIndex;
              playbackRef.isPlaying = isPlayingPhase;
            },
            renderSceneSync: (deltaSec) => {
              renderFrameRef.current?.(deltaSec);
            },
            renderTabSync: (songTimeMs) => {
              renderTabRef.current?.(songTimeMs);
            },
            onProgress: (prog) => {
              const overall =
                prog.phase === 'finalizing' ? 99 : 20 + Math.round(prog.percent * 0.79);
              setExportProgress(overall);
              setExportStatusText(
                prog.phase === 'finalizing'
                  ? 'Finalizing MP4...'
                  : `${prog.currentFrame}/${prog.totalFrames} · ${prog.renderFps ?? 0} fps (3D ${prog.webglMs ?? 0}ms · Blit ${prog.blitMs ?? 0}ms · Enc ${prog.encodeMs ?? 0}ms)`,
              );
            },
            isCancelled: () => cancelled,
          });

          const url = URL.createObjectURL(result.blob);
          setLastDownloadUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return url;
          });
          setLastDownloadName(result.fileName);
          setExportProgress(100);

          const a = document.createElement('a');
          a.href = url;
          a.download = result.fileName;
          a.click();
        } catch (err) {
          if (!cancelled) {
            setExportError(err instanceof Error ? err.message : 'Offline MP4 export failed.');
          }
        } finally {
          playbackRef.exportTimeMs = null;
          playbackRef.exportElapsedSec = null;
          playbackRef.activeNotes = prevActive;
          playbackRef.upcomingNotes = prevUpcoming;
          playbackRef.currentMeasure = prevMeasure;
          playbackRef.isPlaying = false;
          exportAnimRef.current = { phase: 'idle', progress: 0 };
          cancelExportRef.current = null;
          setIsExporting(false);
        }
      })();
      return;
    }

    // Fallback for browsers without WebCodecs MP4 (MediaRecorder)
    if (typeof MediaRecorder === 'undefined') {
      setIsExporting(false);
      setExportError('Neither WebCodecs MP4 nor MediaRecorder is supported in this browser.');
      return;
    }

    setExportStatusText('Recording clip...');
    const compositor = document.createElement('canvas');
    compositor.width = dims.width;
    compositor.height = dims.height;
    const ctx = compositor.getContext('2d');
    if (!ctx) {
      setIsExporting(false);
      setExportError('Unable to initialize 2D compositor context.');
      return;
    }

    const mimeType = pickSupportedMimeType();
    const videoStream = compositor.captureStream(Math.min(60, exportFps));
    const audioCapture = onCaptureAudioStream();
    const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (audioCapture) {
      combinedTracks.push(...audioCapture.stream.getAudioTracks());
    }
    const combinedStream = new MediaStream(combinedTracks);
    const dynRgb = { r: 0, g: 0, b: 0 };
    const dynTint = { r: 0, g: 0, b: 0, alpha: 0.42 };

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: exportFps === 60 ? 12_000_000 : 7_500_000,
        audioBitsPerSecond: 192_000,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream);
    }

    const chunks: BlobPart[] = [];
    let rafId = 0;
    let cancelled = false;
    let finished = false;
    const targetEndMs = resolvedRange.endMs;
    const startMs = resolvedRange.startMs;
    const totalMs = Math.max(250, resolvedRange.durationMs);

    const cleanupResources = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      exportAnimRef.current.phase = 'idle';
      exportAnimRef.current.progress = 0;
      for (const track of videoStream.getTracks()) {
        track.stop();
      }
      audioCapture?.release();
      cancelExportRef.current = null;
    };

    const finishExport = (wasCancelled: boolean) => {
      if (finished) return;
      finished = true;
      cancelled = wasCancelled;
      if (playbackRef.isPlaying) {
        onStop();
      }
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          cleanupResources();
          setIsExporting(false);
        }
      } else {
        cleanupResources();
        setIsExporting(false);
      }
    };

    cancelExportRef.current = () => finishExport(true);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      cleanupResources();
      setIsExporting(false);
      setExportError('Video recording failed. Try switching to 30 FPS.');
    };

    recorder.onstop = () => {
      cleanupResources();
      setIsExporting(false);
      if (cancelled || chunks.length === 0) return;

      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
      const url = URL.createObjectURL(blob);
      const fileName = buildExportFileName(metadata.title, aspectRatio, blob.type || mimeType);

      setLastDownloadUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setLastDownloadName(fileName);
      setExportProgress(100);

      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
    };

    const exportStartPerf = performance.now();
    let outroStartPerf = 0;
    let phase: 'intro' | 'playing' | 'outro' = 'intro';

    playbackRef.activeNotes = [];
    playbackRef.upcomingNotes = [];
    playbackRef.lastUpdatedAt = exportStartPerf;
    exportAnimRef.current.phase = 'intro';
    exportAnimRef.current.progress = 0;

    onSeekMeasure(resolvedRange.startMeasure);
    recorder.start(250);

    const totalExportMs = EXPORT_INTRO_MS + totalMs + EXPORT_OUTRO_MS;

    const captureLoop = () => {
      if (finished) return;
      const nowPerf = performance.now();
      let overlayOpacity: number;
      let progressMs: number;

      if (phase === 'intro') {
        playbackRef.activeNotes = [];
        playbackRef.upcomingNotes = [];
        const introElapsed = nowPerf - exportStartPerf;
        const t = Math.max(0, Math.min(1, introElapsed / EXPORT_INTRO_MS));
        exportAnimRef.current.phase = 'intro';
        exportAnimRef.current.progress = t;
        overlayOpacity = t * t * (3 - 2 * t);
        progressMs = introElapsed;

        if (introElapsed >= EXPORT_INTRO_MS) {
          phase = 'playing';
          exportAnimRef.current.phase = 'playing';
          exportAnimRef.current.progress = 1;
          if (!playbackRef.isPlaying) {
            onPlayPause();
          }
        }
      } else if (phase === 'playing') {
        const nowMs = getInterpolatedCurrentMs();
        progressMs = EXPORT_INTRO_MS + Math.max(0, nowMs - startMs);
        overlayOpacity = 1;

        if (nowMs >= targetEndMs - 30) {
          phase = 'outro';
          outroStartPerf = nowPerf;
          if (playbackRef.isPlaying) {
            onStop();
          }
          playbackRef.activeNotes = [];
          playbackRef.upcomingNotes = [];
          playbackRef.lastUpdatedAt = nowPerf;
          exportAnimRef.current.phase = 'outro';
          exportAnimRef.current.progress = 0;
        }
      } else {
        playbackRef.activeNotes = [];
        playbackRef.upcomingNotes = [];
        const outroElapsed = nowPerf - outroStartPerf;
        const t = Math.max(0, Math.min(1, outroElapsed / EXPORT_OUTRO_MS));
        exportAnimRef.current.phase = 'outro';
        exportAnimRef.current.progress = t;
        const inv = 1 - t;
        overlayOpacity = inv * inv * (3 - 2 * inv);
        progressMs = EXPORT_INTRO_MS + totalMs + outroElapsed;

        if (outroElapsed >= EXPORT_OUTRO_MS) {
          finishExport(false);
          return;
        }
      }

      const diffs = playbackRef.measureDifficulty;
      const diffIntensity =
        diffs.length > 0
          ? (diffs[Math.max(0, Math.min(diffs.length - 1, playbackRef.currentMeasure))] ?? 0)
          : 0;

      let dynamicBgTint: typeof dynTint | null = null;
      if (bgPreset === 'dynamic') {
        const rgb = sampleDifficultyBgColor(diffIntensity, dynRgb);
        dynTint.r = Math.round(rgb.r);
        dynTint.g = Math.round(rgb.g);
        dynTint.b = Math.round(rgb.b);
        dynTint.alpha = 0.42 + diffIntensity * 0.25;
        dynamicBgTint = dynTint;
      }

      drawFastCachedStudioFrame(
        ctx,
        dims.width,
        dims.height,
        webglCanvas,
        tabCanvas,
        cachedLayers,
        overlayOpacity,
        dynamicBgTint,
      );

      const pct = Math.min(99, Math.round((progressMs / totalExportMs) * 100));
      setExportProgress(pct);

      rafId = window.requestAnimationFrame(captureLoop);
    };

    rafId = window.requestAnimationFrame(captureLoop);
  }, [
    aspectRatio,
    bgBlurPx,
    bgPreset,
    colorThemeId,
    customImageRef,
    displayArtist,
    displayTitle,
    displayTrackName,
    exportAnimRef,
    exportFps,
    exportResolution,
    metadata,
    onCaptureAudioStream,
    onExportAudioRangePcm,
    onPlayPause,
    onSeekMeasure,
    onStop,
    renderFrameRef,
    renderTabRef,
    resolvedRange,
    showHeader,
    showWatermark,
    tabHostRef,
    tabStyle,
    vignetteStrength,
    webglCanvasRef,
  ]);

  return {
    isExporting,
    exportProgress,
    exportStatusText,
    exportError,
    lastDownloadUrl,
    lastDownloadName,
    handleStartExport,
    handleCancelExport,
  };
}
