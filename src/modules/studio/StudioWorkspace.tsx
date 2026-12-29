import { useCallback, useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, Film } from 'lucide-react';
import type { InstrumentModelId } from '../../components/fretboard3d/instrumentPresets';
import { resolveExportRange, type ExportAnimState } from '../../core/export/VideoExportEngine';
import { useAppStore } from '../../store/useAppStore';
import { StudioInspector } from './components/StudioInspector';
import { StudioPreviewCanvas } from './components/StudioPreviewCanvas';
import { useCustomBackground } from './hooks/useCustomBackground';
import { useStudioExporter } from './hooks/useStudioExporter';
import { useStudioStore } from './studioStore';

export interface StudioWorkspaceProps {
  stringCount: number;
  tuning: number[];
  trackName: string;
  instrumentModel: InstrumentModelId;
  onExitStudio: () => void;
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
 * Lazy-loaded 2-column Video Export Studio workspace.
 * Replaces the legacy 60 KB VideoExportStudioModal monolith and mounts exclusively
 * when `activeModule === 'studio'` (unmounting Player/Trainer WebGL <Canvas>).
 */
export function StudioWorkspace({
  stringCount,
  tuning,
  trackName,
  instrumentModel,
  onExitStudio,
  onSeekMeasure,
  onPlayPause,
  onStop,
  onCaptureAudioStream,
  onExportAudioRangePcm,
}: StudioWorkspaceProps) {
  const metadata = useAppStore((s) => s.metadata);
  const measures = useAppStore((s) => s.measures);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const status = useAppStore((s) => s.status);

  const rangeMode = useStudioStore((s) => s.rangeMode);
  const customStartBar = useStudioStore((s) => s.customStartBar);
  const customEndBar = useStudioStore((s) => s.customEndBar);
  const customTitle = useStudioStore((s) => s.customTitle);
  const customArtist = useStudioStore((s) => s.customArtist);
  const customTrackName = useStudioStore((s) => s.customTrackName);
  const setRangeMode = useStudioStore((s) => s.setRangeMode);
  const setCustomStartBar = useStudioStore((s) => s.setCustomStartBar);
  const setCustomEndBar = useStudioStore((s) => s.setCustomEndBar);
  const syncInitialRange = useStudioStore((s) => s.syncInitialRange);

  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const tabHostRef = useRef<HTMLDivElement | null>(null);
  const exportAnimRef = useRef<ExportAnimState>({ phase: 'idle', progress: 0 });
  const renderFrameRef = useRef<((deltaSec: number) => void) | null>(null);
  const renderTabRef = useRef<((songMs?: number) => void) | null>(null);

  // Sync initial export range to active loop or song measures when Studio mounts
  useEffect(() => {
    syncInitialRange(loopStartMeasure, loopEndMeasure, measures.length);
  }, [loopEndMeasure, loopStartMeasure, measures.length, syncInitialRange]);

  const { customBgUrl, customImageRef, handleUploadCustomBg, handleClearCustomBg } =
    useCustomBackground();

  const displayTitle = customTitle.trim() || metadata?.title || '';
  const displayArtist = customArtist.trim() || metadata?.artist || '';
  const displayTrackName = customTrackName.trim() || trackName;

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

  const exporter = useStudioExporter({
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
  });

  const handleCanvasReady = useCallback((canvas: HTMLCanvasElement | null) => {
    webglCanvasRef.current = canvas;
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
    [measures.length, setCustomEndBar, setCustomStartBar, setRangeMode],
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

  return (
    <div
      aria-label="Video Export Studio Workspace"
      className="flex min-h-0 flex-1 flex-col bg-[#0c0d11] text-neutral-100"
    >
      {/* Compact Studio Sub-bar */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/8 bg-[#14161b] px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[#3b82f6]/20 text-blue-300 ring-1 ring-[#3b82f6]/40">
            <Film className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <span className="text-xs font-semibold text-white">Video Export Studio</span>
          <span className="hidden text-[11px] text-neutral-500 md:inline">
            ACES studio lighting · Offline GPU H.264 + AAC MP4 · Reels / TikTok / Shorts
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (exporter.isExporting) {
              exporter.handleCancelExport();
            }
            onExitStudio();
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-[#1d2026] px-2.5 text-xs font-medium text-neutral-200 hover:bg-[#262a33]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Player</span>
        </button>
      </div>

      {/* Main 2-column Studio Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <StudioPreviewCanvas
          stringCount={stringCount}
          tuning={tuning}
          instrumentModel={instrumentModel}
          customBgUrl={customBgUrl}
          displayTitle={displayTitle}
          displayArtist={displayArtist}
          displayTrackName={displayTrackName}
          resolvedRange={resolvedRange}
          isExporting={exporter.isExporting}
          exportProgress={exporter.exportProgress}
          exportAnimRef={exportAnimRef}
          renderFrameRef={renderFrameRef}
          renderTabRef={renderTabRef}
          tabHostRef={tabHostRef}
          onCanvasReady={handleCanvasReady}
          onSeekMeasure={onSeekMeasure}
          onTrimRangeChange={handleTrimRangeChange}
          onPreviewRange={handlePreviewRange}
        />

        <StudioInspector
          trackName={trackName}
          customBgUrl={customBgUrl}
          resolvedRange={resolvedRange}
          isExporting={exporter.isExporting}
          exportProgress={exporter.exportProgress}
          exportStatusText={exporter.exportStatusText}
          exportError={exporter.exportError}
          lastDownloadUrl={exporter.lastDownloadUrl}
          lastDownloadName={exporter.lastDownloadName}
          onUploadCustomBg={handleUploadCustomBg}
          onClearCustomBg={handleClearCustomBg}
          onPreviewRange={handlePreviewRange}
          onStartExport={exporter.handleStartExport}
          onCancelExport={exporter.handleCancelExport}
        />
      </div>
    </div>
  );
}
