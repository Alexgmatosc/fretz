import { useCallback, useRef } from 'react';
import { Download, ImagePlus, Loader2, Play, Square, Trash2, Video } from 'lucide-react';
import { SAFE_ZONE_OPTIONS, SAFE_ZONE_SPECS } from '../../../components/export/safeZoneSpecs';
import {
  EXPORT_BACKGROUND_PRESETS,
  type ResolvedExportRange,
} from '../../../core/export/VideoExportEngine';
import {
  COLOR_THEMES,
  getColorThemeById,
  type ColorThemeId,
} from '../../../core/visual/colorThemes';
import { wakeFrameScheduler } from '../../../store/frameScheduler';
import { saveUserPreferences } from '../../../store/persistence';
import { playbackRef } from '../../../store/playbackRef';
import { useAppStore } from '../../../store/useAppStore';
import { useStudioStore } from '../studioStore';

interface StudioInspectorProps {
  trackName: string;
  customBgUrl: string | null;
  resolvedRange: ResolvedExportRange | null;
  isExporting: boolean;
  exportProgress: number;
  exportStatusText: string;
  exportError: string | null;
  lastDownloadUrl: string | null;
  lastDownloadName: string;
  onUploadCustomBg: (file: File) => void;
  onClearCustomBg: () => void;
  onPreviewRange: () => void;
  onStartExport: () => void;
  onCancelExport: () => void;
}

function formatSec(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function StudioInspector({
  trackName,
  customBgUrl,
  resolvedRange,
  isExporting,
  exportProgress,
  exportStatusText,
  exportError,
  lastDownloadUrl,
  lastDownloadName,
  onUploadCustomBg,
  onClearCustomBg,
  onPreviewRange,
  onStartExport,
  onCancelExport,
}: StudioInspectorProps) {
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  const metadata = useAppStore((s) => s.metadata);
  const measures = useAppStore((s) => s.measures);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const status = useAppStore((s) => s.status);
  const colorThemeId = useAppStore((s) => s.colorThemeId);

  const aspectRatio = useStudioStore((s) => s.aspectRatio);
  const setAspectRatio = useStudioStore((s) => s.setAspectRatio);
  const exportResolution = useStudioStore((s) => s.exportResolution);
  const setExportResolution = useStudioStore((s) => s.setExportResolution);
  const exportFps = useStudioStore((s) => s.exportFps);
  const setExportFps = useStudioStore((s) => s.setExportFps);
  const rangeMode = useStudioStore((s) => s.rangeMode);
  const setRangeMode = useStudioStore((s) => s.setRangeMode);
  const customStartBar = useStudioStore((s) => s.customStartBar);
  const setCustomStartBar = useStudioStore((s) => s.setCustomStartBar);
  const customEndBar = useStudioStore((s) => s.customEndBar);
  const setCustomEndBar = useStudioStore((s) => s.setCustomEndBar);
  const bgPreset = useStudioStore((s) => s.bgPreset);
  const setBgPreset = useStudioStore((s) => s.setBgPreset);
  const bgBlurPx = useStudioStore((s) => s.bgBlurPx);
  const setBgBlurPx = useStudioStore((s) => s.setBgBlurPx);
  const vignetteStrength = useStudioStore((s) => s.vignetteStrength);
  const setVignetteStrength = useStudioStore((s) => s.setVignetteStrength);
  const cameraZoom = useStudioStore((s) => s.cameraZoom);
  const setCameraZoom = useStudioStore((s) => s.setCameraZoom);
  const tabStyle = useStudioStore((s) => s.tabStyle);
  const setTabStyle = useStudioStore((s) => s.setTabStyle);
  const safeZone = useStudioStore((s) => s.safeZone);
  const setSafeZone = useStudioStore((s) => s.setSafeZone);
  const showHeader = useStudioStore((s) => s.showHeader);
  const setShowHeader = useStudioStore((s) => s.setShowHeader);
  const showWatermark = useStudioStore((s) => s.showWatermark);
  const setShowWatermark = useStudioStore((s) => s.setShowWatermark);
  const customTitle = useStudioStore((s) => s.customTitle);
  const setCustomTitle = useStudioStore((s) => s.setCustomTitle);
  const customArtist = useStudioStore((s) => s.customArtist);
  const setCustomArtist = useStudioStore((s) => s.setCustomArtist);
  const customTrackName = useStudioStore((s) => s.customTrackName);
  const setCustomTrackName = useStudioStore((s) => s.setCustomTrackName);

  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const isVertical = aspectRatio === '9:16';

  const handleSelectColorTheme = useCallback((nextId: ColorThemeId) => {
    const theme = getColorThemeById(nextId);
    playbackRef.colorTheme = theme;
    playbackRef.lastUpdatedAt = performance.now();
    useAppStore.getState().setColorThemeId(theme.id);
    wakeFrameScheduler(450);
    void saveUserPreferences({ colorThemeId: theme.id });
  }, []);

  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-l border-white/10 bg-[#14161b]">
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {/* Format & Frame Rate */}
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

        {/* Export Range */}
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

        {/* Color Palette */}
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

        {/* Studio Background */}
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
              if (f) onUploadCustomBg(f);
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
                onClick={onClearCustomBg}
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

        {/* Camera & Composition */}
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
              onClick={() => setShowHeader(!showHeader)}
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
              onClick={() => setShowWatermark(!showWatermark)}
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
                  <span className="text-[10px] font-medium text-neutral-400">Band / Artist</span>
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
                onClick={onPreviewRange}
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
                onClick={onStartExport}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#3b82f6] px-4 text-xs font-semibold text-white transition hover:bg-[#4f8ff7] disabled:opacity-40"
              >
                <Video className="h-4 w-4" aria-hidden="true" />
                <span>Export {aspectRatio} Video</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onCancelExport}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 text-xs font-semibold text-rose-100 hover:bg-rose-500/25"
            >
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Cancel Export ({exportProgress}%)</span>
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
