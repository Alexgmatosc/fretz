import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Film, ImagePlus, Loader2, Play, Square, Trash2, Video, X } from 'lucide-react';
import {
  isWebCodecsMp4Supported,
  renderOfflineMp4Video,
} from '../../core/export/OfflineMp4Exporter';
import {
  buildExportFileName,
  createCachedExportLayers,
  drawFastCachedStudioFrame,
  EXPORT_BACKGROUND_PRESETS,
  EXPORT_DIMENSIONS,
  EXPORT_INTRO_MS,
  EXPORT_OUTRO_MS,
  pickSupportedMimeType,
  resolveExportRange,
  type ExportAnimState,
  type ExportAspectRatio,
  type ExportBackgroundPresetId,
  type ExportRangeMode,
  type ExportTabStyle,
} from '../../core/export/VideoExportEngine';
import { sampleDifficultyBgColor } from '../../core/music/DifficultyAnalyzer';
import { COLOR_THEMES, getColorThemeById, type ColorThemeId } from '../../core/visual/colorThemes';
import {
  clearCustomExportBg,
  loadCustomExportBg,
  saveCustomExportBg,
  saveUserPreferences,
} from '../../store/persistence';
import { wakeFrameScheduler } from '../../store/frameScheduler';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';
import type { InstrumentModelId } from '../fretboard3d/instrumentPresets';
import { TimelineBar } from '../controls/TimelineBar';
import { ScrollingTabCanvas } from '../tab2d/ScrollingTabCanvas';
import { SafeZoneOverlay } from './SafeZoneOverlay';
import { SAFE_ZONE_OPTIONS, SAFE_ZONE_SPECS, type SafeZonePresetId } from './safeZoneSpecs';
import { StudioFretboardStage } from './StudioFretboardStage';

interface VideoExportStudioModalProps {
  open: boolean;
  onClose: () => void;
  stringCount: number;
  tuning: number[];
  trackName: string;
  instrumentModel: InstrumentModelId;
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

function formatSec(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VideoExportStudioModal({
  open,
  onClose,
  stringCount,
  tuning,
  trackName,
  instrumentModel,
  onSeekMeasure,
  onPlayPause,
  onStop,
  onCaptureAudioStream,
  onExportAudioRangePcm,
}: VideoExportStudioModalProps) {
  const metadata = useAppStore((s) => s.metadata);
  const measures = useAppStore((s) => s.measures);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const status = useAppStore((s) => s.status);
  const colorThemeId = useAppStore((s) => s.colorThemeId);
  const activeColorTheme = getColorThemeById(colorThemeId);

  const handleSelectColorTheme = useCallback((nextId: ColorThemeId) => {
    const theme = getColorThemeById(nextId);
    playbackRef.colorTheme = theme;
    playbackRef.lastUpdatedAt = performance.now();
    useAppStore.getState().setColorThemeId(theme.id);
    wakeFrameScheduler(450);
    void saveUserPreferences({ colorThemeId: theme.id });
  }, []);

  const [aspectRatio, setAspectRatio] = useState<ExportAspectRatio>('9:16');
  const [exportResolution, setExportResolution] = useState<'1080p' | '720p'>('1080p');
  const [exportFps, setExportFps] = useState<90 | 60 | 30>(60);
  const [rangeMode, setRangeMode] = useState<ExportRangeMode>(() =>
    loopStartMeasure !== null && loopEndMeasure !== null ? 'loop' : 'full',
  );
  const [customStartBar, setCustomStartBar] = useState(() =>
    loopStartMeasure !== null ? loopStartMeasure + 1 : 1,
  );
  const [customEndBar, setCustomEndBar] = useState(() =>
    loopEndMeasure !== null ? loopEndMeasure + 1 : Math.max(1, Math.min(8, measures.length || 8)),
  );
  const [bgPreset, setBgPreset] = useState<ExportBackgroundPresetId>('dynamic');
  const [bgBlurPx, setBgBlurPx] = useState(8);
  const [vignetteStrength, setVignetteStrength] = useState(0.55);
  const [cameraZoom, setCameraZoom] = useState(1.0);
  const [tabStyle, setTabStyle] = useState<ExportTabStyle>('minimal');
  const [safeZone, setSafeZone] = useState<SafeZonePresetId>('off');
  const [showHeader, setShowHeader] = useState(true);
  const [showWatermark, setShowWatermark] = useState(true);
  const [customTitle, setCustomTitle] = useState('');
  const [customArtist, setCustomArtist] = useState('');
  const [customTrackName, setCustomTrackName] = useState('');

  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const customImageRef = useRef<HTMLImageElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const tabHostRef = useRef<HTMLDivElement | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const exportAnimRef = useRef<ExportAnimState>({ phase: 'idle', progress: 0 });
  const renderFrameRef = useRef<((deltaSec: number) => void) | null>(null);
  const renderTabRef = useRef<((songMs?: number) => void) | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatusText, setExportStatusText] = useState('Rendering clip...');
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastDownloadUrl, setLastDownloadUrl] = useState<string | null>(null);
  const [lastDownloadName, setLastDownloadName] = useState<string>('');

  const cancelExportRef = useRef<(() => void) | null>(null);

  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const displayTitle = customTitle.trim() || metadata?.title || '';
  const displayArtist = customArtist.trim() || metadata?.artist || '';
  const displayTrackName = customTrackName.trim() || trackName;

  // Hydrate saved custom background image from IndexedDB when modal opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    void loadCustomExportBg().then((dataUrl) => {
      if (!active || !dataUrl) return;
      setCustomBgUrl(dataUrl);
      const img = new Image();
      img.onload = () => {
        if (active) customImageRef.current = img;
      };
      img.src = dataUrl;
    });
    return () => {
      active = false;
    };
  }, [open]);

  // Revoke any generated video download URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (lastDownloadUrl) {
        URL.revokeObjectURL(lastDownloadUrl);
      }
    };
  }, [lastDownloadUrl]);

  // Ensure any running export is cancelled & cleaned up if modal closes
  useEffect(() => {
    if (!open && cancelExportRef.current) {
      cancelExportRef.current();
      cancelExportRef.current = null;
    }
  }, [open]);

  const resolvedRange = useMemo(
    () =>
      resolveExportRange(
        measures,
        rangeMode,
        customStartBar - 1,
        customEndBar - 1,
        loopStartMeasure,
        loopEndMeasure,
      ),
    [measures, rangeMode, customStartBar, customEndBar, loopStartMeasure, loopEndMeasure],
  );

  const handleCanvasReady = useCallback((canvas: HTMLCanvasElement | null) => {
    webglCanvasRef.current = canvas;
  }, []);

  const handleUploadCustomBg = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!dataUrl) return;
      setCustomBgUrl(dataUrl);
      setBgPreset('custom');
      void saveCustomExportBg(dataUrl);
      const img = new Image();
      img.onload = () => {
        customImageRef.current = img;
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }, []);

  const handleClearCustomBg = useCallback(() => {
    setCustomBgUrl(null);
    customImageRef.current = null;
    setBgPreset('dynamic');
    void clearCustomExportBg();
  }, []);

  const handleTrimRangeChange = useCallback(
    (startMeasure: number | null, endMeasure: number | null) => {
      if (startMeasure === null || endMeasure === null || measures.length === 0) return;
      const lo = Math.max(0, Math.min(measures.length - 1, Math.min(startMeasure, endMeasure)));
      const hi = Math.max(0, Math.min(measures.length - 1, Math.max(startMeasure, endMeasure)));
      setRangeMode('custom');
      setCustomStartBar(lo + 1);
      setCustomEndBar(hi + 1);
    },
    [measures.length],
  );

  const handlePreviewRange = useCallback(() => {
    if (!resolvedRange) return;
    if (status === 'playing') {
      onPlayPause();
      return;
    }
    onSeekMeasure(resolvedRange.startMeasure);
    onPlayPause();
  }, [onPlayPause, onSeekMeasure, resolvedRange, status]);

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

    // Preferred path: TRUE OFFLINE DETERMINISTIC MP4 (WebCodecs GPU H.264 + AAC-LC + mp4-muxer)
    // Does NOT play the song in real time — zero dropped frames at 30 / 60 / 90 FPS!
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

    // Fallback for browsers without WebCodecs MP4 (uses cached fast MediaRecorder)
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

      // Trigger immediate browser download
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
    };

    // Dedicated 3-phase capture: INTRO (zoom-in, clean guitar) -> PLAYING (synced audio) -> OUTRO (zoom-out, clean guitar)
    const exportStartPerf = performance.now();
    let outroStartPerf = 0;
    let phase: 'intro' | 'playing' | 'outro' = 'intro';

    // Clear pressed/upcoming strings cleanly before starting intro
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
        // Keep strings completely idle during the intro zoom-in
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
        // Outro zoom-out with zero pressed/glowing strings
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
    displayArtist,
    displayTitle,
    displayTrackName,
    exportFps,
    exportResolution,
    metadata,
    onCaptureAudioStream,
    onExportAudioRangePcm,
    onPlayPause,
    onSeekMeasure,
    onStop,
    resolvedRange,
    showHeader,
    showWatermark,
    tabStyle,
    vignetteStrength,
  ]);

  if (!open) return null;

  const activePreset =
    EXPORT_BACKGROUND_PRESETS.find((p) => p.id === bgPreset) ?? EXPORT_BACKGROUND_PRESETS[0]!;
  const isVertical = aspectRatio === '9:16';

  return (
    <div
      role="dialog"
      aria-label="Video Export Studio"
      className="fixed inset-0 z-50 flex flex-col bg-[#0c0d11]/98 text-neutral-100 backdrop-blur-md"
    >
      {/* Top Studio Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#14161b] px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3b82f6]/20 text-blue-300 ring-1 ring-[#3b82f6]/40">
            <Film className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Video Export Studio</h2>
            <p className="text-[11px] text-neutral-400">
              High-quality ACES studio lighting · Synced multi-track audio · Reels / TikTok / Shorts
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isExporting && cancelExportRef.current) {
              cancelExportRef.current();
            }
            onClose();
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1d2026] px-3 text-xs font-medium text-neutral-200 hover:bg-[#262a33]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Close Studio</span>
        </button>
      </header>

      {/* Main 2-column Studio Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left: Live WYSIWYG Preview Stage + Visual Clip Trimmer Timeline */}
        <div className="flex min-w-0 flex-1 flex-col bg-[#090a0e]">
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-4">
            <div
              className="relative overflow-hidden rounded-2xl border border-white/12 shadow-2xl shadow-black/70"
              style={{
                containerType: 'inline-size',
                aspectRatio: isVertical ? '9 / 16' : '16 / 9',
                height: isVertical ? 'min(72vh, 660px)' : 'auto',
                width: isVertical ? 'auto' : 'min(72vw, 840px)',
                background:
                  bgPreset === 'custom' && customBgUrl
                    ? undefined
                    : `linear-gradient(155deg, ${activePreset.topColor}, ${activePreset.midColor} 55%, ${activePreset.bottomColor})`,
              }}
            >
              {/* Optional custom image background */}
              {bgPreset === 'custom' && customBgUrl && (
                <img
                  src={customBgUrl}
                  alt="Custom studio background"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                  style={{ filter: `blur(${bgBlurPx}px)` }}
                />
              )}
              {bgPreset === 'custom' && customBgUrl && (
                <div className="pointer-events-none absolute inset-0 bg-[#080a0e]/45" />
              )}

              {/* High-Quality Studio 3D Fretboard */}
              <div className="absolute inset-0">
                <StudioFretboardStage
                  aspectRatio={aspectRatio}
                  bgPreset={bgPreset}
                  stringCount={stringCount}
                  tuning={tuning}
                  instrumentModel={instrumentModel}
                  cameraZoom={cameraZoom}
                  isExporting={isExporting}
                  exportAnimRef={exportAnimRef}
                  renderFrameRef={renderFrameRef}
                  onCanvasReady={handleCanvasReady}
                />
              </div>

              {/* Vignette overlay */}
              {vignetteStrength > 0.01 && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(circle at 50% 52%, transparent 36%, rgba(4,5,8,${Math.min(0.82, vignetteStrength * 0.72)}) 100%)`,
                  }}
                />
              )}

              {/* Top 2D Tablature Overlay (exact safe-zone proportions matching computeExportLayout) */}
              {tabStyle !== 'off' && (
                <>
                  {tabStyle === 'minimal' && (
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 z-10"
                      style={{
                        height: isVertical ? '33%' : '30%',
                        background:
                          'linear-gradient(180deg, rgba(6,7,11,0.74) 0%, rgba(6,7,11,0.28) 68%, transparent 100%)',
                      }}
                    />
                  )}
                  <div
                    className="pointer-events-none absolute inset-x-0 z-10"
                    style={{
                      top: isVertical ? '12.5%' : '4.4%',
                      height: isVertical ? '14.5%' : '18%',
                      paddingLeft: isVertical ? '6.5%' : '3.8%',
                      paddingRight: isVertical ? '6.5%' : '3.8%',
                    }}
                  >
                    <div
                      ref={tabHostRef}
                      className={
                        tabStyle === 'card'
                          ? 'h-full overflow-hidden rounded-xl border border-white/14 bg-[#0d0f14]/85'
                          : 'h-full overflow-hidden'
                      }
                    >
                      <ScrollingTabCanvas
                        stringCount={stringCount}
                        tuning={tuning}
                        transparent={tabStyle === 'minimal'}
                        renderNowRef={renderTabRef}
                        className="h-full w-full"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Bottom RRSS Scrim + Proportional Typography (cqw matches 1080×1920 MP4 1:1!) */}
              {(showHeader || showWatermark) && (
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3"
                  style={{
                    paddingLeft: isVertical ? '6.5%' : '3.8%',
                    paddingRight: isVertical ? '22.5%' : '3.8%',
                    paddingBottom: isVertical ? '20.5%' : '5.8%',
                    paddingTop: isVertical ? '18%' : '10%',
                    background:
                      'linear-gradient(180deg, transparent 0%, rgba(4,5,8,0.52) 48%, rgba(4,5,8,0.88) 100%)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    {isVertical && showWatermark && (
                      <div
                        className="inline-flex items-center rounded border bg-[#0c0a0e]/80 font-mono font-bold tracking-wider text-slate-50"
                        style={{
                          borderColor: `${activeColorTheme.fretted}70`,
                          fontSize: '1.65cqw',
                          lineHeight: 1.2,
                          padding: '0.45cqw 1cqw',
                          gap: '0.8cqw',
                          marginBottom: '1.1cqw',
                        }}
                      >
                        <span
                          className="inline-block rounded-full"
                          style={{
                            width: '0.75cqw',
                            height: '0.75cqw',
                            backgroundColor: activeColorTheme.fretted,
                            boxShadow: `0 0 6px ${activeColorTheme.fretted}`,
                          }}
                        />
                        <span>FRETZ // 3D</span>
                      </div>
                    )}
                    {showHeader && displayTitle && (
                      <div
                        className="flex items-stretch"
                        style={{ gap: isVertical ? '1.4cqw' : '0.85cqw' }}
                      >
                        <span
                          className="shrink-0 rounded-full"
                          style={{
                            width: isVertical ? '0.4cqw' : '0.25cqw',
                            background: `linear-gradient(180deg, ${activeColorTheme.fretted} 0%, ${activeColorTheme.editorialEnd} 100%)`,
                            boxShadow: `0 0 10px ${activeColorTheme.fretted}88`,
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className="font-extrabold tracking-tight break-words whitespace-normal text-white drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)]"
                            style={{
                              fontSize: isVertical ? '4.2cqw' : '2.6cqw',
                              lineHeight: 1.15,
                            }}
                          >
                            {displayTitle}
                          </div>
                          <div
                            className="font-semibold break-words whitespace-normal text-slate-200/90 drop-shadow"
                            style={{
                              fontSize: isVertical ? '2.35cqw' : '1.35cqw',
                              lineHeight: 1.32,
                              marginTop: isVertical ? '0.6cqw' : '0.35cqw',
                            }}
                          >
                            {[displayArtist, displayTrackName].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {!isVertical && showWatermark && (
                    <div
                      className="inline-flex shrink-0 items-center rounded-md border bg-[#0c0a0e]/80 font-mono font-bold tracking-wider text-slate-50"
                      style={{
                        borderColor: `${activeColorTheme.fretted}70`,
                        fontSize: '0.95cqw',
                        lineHeight: 1.2,
                        padding: '0.35cqw 0.7cqw',
                        gap: '0.45cqw',
                      }}
                    >
                      <span
                        className="inline-block rounded-full"
                        style={{
                          width: '0.45cqw',
                          height: '0.45cqw',
                          backgroundColor: activeColorTheme.fretted,
                          boxShadow: `0 0 6px ${activeColorTheme.fretted}`,
                        }}
                      />
                      <span>FRETZ // 3D</span>
                    </div>
                  )}
                </div>
              )}

              {/* Preview-only 9:16 Safe Zone guide (never drawn onto the exported video) */}
              {isVertical && <SafeZoneOverlay preset={safeZone} />}

              {/* Live Recording Badge */}
              {isExporting && (
                <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-950/85 px-2.5 py-1 font-mono text-[11px] font-semibold text-rose-100">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                  <span>REC {exportProgress}%</span>
                </div>
              )}
            </div>
          </div>

          {/* DAW-style Visual Clip Trimmer (reuses TimelineBar intensity map + draggable In/Out handles) */}
          {measures.length > 0 && (
            <div className="shrink-0 border-t border-white/10 bg-[#131519]">
              <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-[11px]">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handlePreviewRange}
                  title={status === 'playing' ? 'Pause preview' : 'Preview selected clip'}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/12 bg-[#1d2026] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#262a33] disabled:opacity-40"
                >
                  {status === 'playing' ? (
                    <>
                      <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>Preview Clip</span>
                    </>
                  )}
                </button>
                <span className="text-neutral-400">
                  Drag the blue <strong className="text-blue-200">In / Out</strong> handles or click
                  any bar to trim your video clip
                </span>
                {resolvedRange && (
                  <span className="ml-auto font-mono text-[11px] font-semibold text-blue-200 tabular-nums">
                    Bars {resolvedRange.startMeasure + 1}–{resolvedRange.endMeasure + 1} ·{' '}
                    {formatSec(resolvedRange.durationMs)}
                  </span>
                )}
              </div>
              <TimelineBar
                onSeekMeasure={onSeekMeasure}
                onSetLoopRange={handleTrimRangeChange}
                rangeStartMeasure={resolvedRange?.startMeasure ?? 0}
                rangeEndMeasure={resolvedRange?.endMeasure ?? measures.length - 1}
                startLabel="In"
                endLabel="Out"
                disabled={isExporting}
                className="px-3 pb-2.5"
              />
            </div>
          )}
        </div>

        {/* Right: Studio Inspector & Export Controls */}
        <aside className="flex w-[340px] shrink-0 flex-col border-l border-white/10 bg-[#14161b]">
          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            {/* Aspect Ratio & FPS */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                Format &amp; Frame Rate
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                {(['9:16', '16:9'] as const).map((ratio) => {
                  const active = aspectRatio === ratio;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setAspectRatio(ratio)}
                      className={`rounded-lg border px-2.5 py-2 text-left transition disabled:opacity-45 ${
                        active
                          ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                          : 'border-white/8 bg-[#111215] text-neutral-300 hover:border-white/16'
                      }`}
                    >
                      <div className="text-xs font-semibold">{ratio}</div>
                      <div className="font-mono text-[10px] text-neutral-400">
                        {ratio === '9:16' ? '1080×1920 Shorts' : '1920×1080 HD'}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(['1080p', '720p'] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setExportResolution(res)}
                    className={`h-8 rounded-lg border font-mono text-[11px] font-medium disabled:opacity-45 ${
                      exportResolution === res
                        ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                        : 'border-white/8 bg-[#111215] text-neutral-400'
                    }`}
                  >
                    {res === '1080p' ? '1080p Full HD' : '720p Fast (2.2×)'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {([30, 60, 90] as const).map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setExportFps(fps)}
                    className={`h-8 rounded-lg border font-mono text-[11px] font-medium disabled:opacity-45 ${
                      exportFps === fps
                        ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                        : 'border-white/8 bg-[#111215] text-neutral-400'
                    }`}
                  >
                    {fps} FPS{fps === 60 ? ' ★' : ''}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-neutral-500">
                Offline GPU H.264 + AAC MP4 · 60 FPS recommended for Reels / TikTok / Shorts
              </p>
            </section>

            {/* Range Selector */}
            <section className="space-y-2 border-t border-white/8 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                  Export Range
                </h3>
                {resolvedRange && (
                  <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                    Bars {resolvedRange.startMeasure + 1}–{resolvedRange.endMeasure + 1} ·{' '}
                    {formatSec(resolvedRange.durationMs)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setRangeMode('full')}
                  className={`h-8 rounded-lg border text-xs font-medium ${
                    rangeMode === 'full'
                      ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                      : 'border-white/8 bg-[#111215] text-neutral-300'
                  }`}
                >
                  Full Song
                </button>
                <button
                  type="button"
                  disabled={isExporting || !hasLoop}
                  onClick={() => setRangeMode('loop')}
                  className={`h-8 rounded-lg border text-xs font-medium disabled:opacity-35 ${
                    rangeMode === 'loop'
                      ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                      : 'border-white/8 bg-[#111215] text-neutral-300'
                  }`}
                >
                  A–B Loop
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setRangeMode('custom')}
                  className={`h-8 rounded-lg border text-xs font-medium ${
                    rangeMode === 'custom'
                      ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                      : 'border-white/8 bg-[#111215] text-neutral-300'
                  }`}
                >
                  Custom
                </button>
              </div>

              {rangeMode === 'custom' && measures.length > 0 && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400">From Bar</span>
                    <input
                      type="number"
                      min={1}
                      max={measures.length}
                      value={customStartBar}
                      disabled={isExporting}
                      onChange={(e) => setCustomStartBar(Math.max(1, Number(e.target.value) || 1))}
                      className="h-8 w-full rounded-md border border-white/10 bg-[#111215] px-2 font-mono text-xs text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400">To Bar</span>
                    <input
                      type="number"
                      min={1}
                      max={measures.length}
                      value={customEndBar}
                      disabled={isExporting}
                      onChange={(e) =>
                        setCustomEndBar(Math.min(measures.length, Number(e.target.value) || 1))
                      }
                      className="h-8 w-full rounded-md border border-white/10 bg-[#111215] px-2 font-mono text-xs text-white"
                    />
                  </label>
                </div>
              )}
            </section>

            {/* Color Palette Quick Switcher */}
            <section className="space-y-2 border-t border-white/8 pt-4">
              <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                Color Palette
              </h3>
              <div className="grid grid-cols-5 gap-1.5">
                {COLOR_THEMES.map((theme) => {
                  const active = theme.id === colorThemeId;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      disabled={isExporting}
                      title={theme.name}
                      onClick={() => handleSelectColorTheme(theme.id)}
                      className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 transition disabled:opacity-45 ${
                        active
                          ? 'border-white/40 bg-white/10 text-white'
                          : 'border-white/8 bg-[#111215] text-neutral-400 hover:border-white/18'
                      }`}
                    >
                      <span
                        className="h-4 w-4 rounded-full border border-white/25"
                        style={{
                          background: `linear-gradient(135deg, ${theme.swatches[0]} 50%, ${theme.swatches[1]} 50%)`,
                        }}
                      />
                      <span className="max-w-full truncate text-[9px] font-medium">
                        {theme.name.split(' ')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Background & Custom Image */}
            <section className="space-y-2.5 border-t border-white/8 pt-4">
              <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                Studio Background
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                {EXPORT_BACKGROUND_PRESETS.map((preset) => {
                  const active = bgPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setBgPreset(preset.id)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs ${
                        active
                          ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                          : 'border-white/8 bg-[#111215] text-neutral-300'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/20"
                        style={{
                          background: `linear-gradient(135deg, ${preset.topColor}, ${preset.accentGlow})`,
                        }}
                      />
                      <span className="truncate">{preset.label}</span>
                    </button>
                  );
                })}
              </div>

              <input
                ref={bgFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadCustomBg(f);
                  e.target.value = '';
                }}
              />

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => bgFileInputRef.current?.click()}
                  className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                    bgPreset === 'custom'
                      ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                      : 'border-white/10 bg-[#111215] text-neutral-300 hover:bg-[#1d2026]'
                  }`}
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{customBgUrl ? 'Change Image' : 'Custom Image'}</span>
                </button>
                {customBgUrl && (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={handleClearCustomBg}
                    aria-label="Remove custom background image"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111215] text-neutral-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {bgPreset === 'custom' && customBgUrl && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-neutral-400">
                    <span>Background Blur</span>
                    <span className="font-mono">{bgBlurPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={bgBlurPx}
                    disabled={isExporting}
                    onChange={(e) => setBgBlurPx(Number(e.target.value))}
                    className="h-1.5 w-full accent-[#3b82f6]"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Studio Vignette</span>
                  <span className="font-mono">{Math.round(vignetteStrength * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(vignetteStrength * 100)}
                  disabled={isExporting}
                  onChange={(e) => setVignetteStrength(Number(e.target.value) / 100)}
                  className="h-1.5 w-full accent-[#3b82f6]"
                />
              </label>
            </section>

            {/* Camera & Overlays */}
            <section className="space-y-2.5 border-t border-white/8 pt-4">
              <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                Composition
              </h3>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>Camera Zoom</span>
                  <span className="font-mono">{Math.round(cameraZoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={75}
                  max={135}
                  value={Math.round(cameraZoom * 100)}
                  disabled={isExporting}
                  onChange={(e) => setCameraZoom(Number(e.target.value) / 100)}
                  className="h-1.5 w-full accent-[#3b82f6]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="text-[11px] text-neutral-400">2D Tablature Style</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'off', label: 'Off' },
                      { id: 'minimal', label: 'Floating' },
                      { id: 'card', label: 'Card' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setTabStyle(opt.id)}
                      className={`h-8 rounded-lg border text-[11px] font-medium ${
                        tabStyle === opt.id
                          ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                          : 'border-white/8 bg-[#111215] text-neutral-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {isVertical && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Safe Zone Guide</span>
                    <span className="font-mono text-[10px] text-neutral-500">Preview only</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {SAFE_ZONE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isExporting}
                        aria-pressed={safeZone === opt.id}
                        onClick={() => setSafeZone(opt.id)}
                        className={`h-7 rounded-md border text-[10px] font-medium transition ${
                          safeZone === opt.id
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                            : 'border-white/8 bg-[#111215] text-neutral-400 hover:text-neutral-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {safeZone !== 'off' && (
                    <p className="text-[10px] leading-snug text-neutral-500">
                      {SAFE_ZONE_SPECS[safeZone].sourceNote}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setShowHeader((v) => !v)}
                  className={`h-8 rounded-lg border text-[11px] font-medium ${
                    showHeader
                      ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                      : 'border-white/8 bg-[#111215] text-neutral-400'
                  }`}
                >
                  Song Title
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setShowWatermark((v) => !v)}
                  className={`h-8 rounded-lg border text-[11px] font-medium ${
                    showWatermark
                      ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                      : 'border-white/8 bg-[#111215] text-neutral-400'
                  }`}
                >
                  Fretz Badge
                </button>
              </div>

              {showHeader && (
                <div className="space-y-2 rounded-lg border border-white/8 bg-[#111215] p-2.5">
                  <label className="block space-y-1">
                    <span className="text-[10px] font-medium text-neutral-400">Title</span>
                    <input
                      type="text"
                      value={customTitle}
                      disabled={isExporting}
                      placeholder={metadata?.title ?? 'Song title'}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      className="h-7 w-full rounded-md border border-white/10 bg-[#16181c] px-2 text-xs text-white placeholder:text-neutral-500 focus:border-[#3b82f6] focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="block space-y-1">
                      <span className="text-[10px] font-medium text-neutral-400">
                        Band / Artist
                      </span>
                      <input
                        type="text"
                        value={customArtist}
                        disabled={isExporting}
                        placeholder={metadata?.artist ?? 'Artist'}
                        onChange={(e) => setCustomArtist(e.target.value)}
                        className="h-7 w-full rounded-md border border-white/10 bg-[#16181c] px-2 text-xs text-white placeholder:text-neutral-500 focus:border-[#3b82f6] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] font-medium text-neutral-400">Track</span>
                      <input
                        type="text"
                        value={customTrackName}
                        disabled={isExporting}
                        placeholder={trackName || 'Guitar'}
                        onChange={(e) => setCustomTrackName(e.target.value)}
                        className="h-7 w-full rounded-md border border-white/10 bg-[#16181c] px-2 text-xs text-white placeholder:text-neutral-500 focus:border-[#3b82f6] focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
              )}
            </section>

            {exportError && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {exportError}
              </div>
            )}

            {lastDownloadUrl && !isExporting && (
              <a
                href={lastDownloadUrl}
                download={lastDownloadName}
                className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
              >
                <span className="truncate">Download {lastDownloadName}</span>
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </a>
            )}
          </div>

          {/* Sticky Bottom Export Actions */}
          <div className="space-y-2 border-t border-white/10 bg-[#111215] p-4">
            {isExporting && (
              <div className="space-y-1">
                <div className="flex justify-between font-mono text-[11px] text-neutral-300">
                  <span className="truncate">{exportStatusText}</span>
                  <span className="shrink-0">{exportProgress}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-[#3b82f6] transition-all duration-150"
                    style={{ width: `${exportProgress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              {!isExporting ? (
                <>
                  <button
                    type="button"
                    disabled={!resolvedRange}
                    onClick={handlePreviewRange}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-[#1d2026] px-3.5 text-xs font-medium text-neutral-100 hover:bg-[#262a33] disabled:opacity-40"
                  >
                    {status === 'playing' ? (
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                    <span>{status === 'playing' ? 'Pause' : 'Preview'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!resolvedRange}
                    onClick={handleStartExport}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#3b82f6] px-4 text-xs font-semibold text-white transition hover:bg-[#4f8ff7] disabled:opacity-40"
                  >
                    <Video className="h-4 w-4" aria-hidden="true" />
                    <span>Export {aspectRatio} Video</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => cancelExportRef.current?.()}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 text-xs font-semibold text-rose-100 hover:bg-rose-500/25"
                >
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Cancel Export ({exportProgress}%)</span>
                </button>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
