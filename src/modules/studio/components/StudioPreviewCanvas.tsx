import type { MutableRefObject } from 'react';
import { Play, Square } from 'lucide-react';
import { TimelineBar } from '../../../components/controls/TimelineBar';
import { SafeZoneOverlay } from '../../../components/export/SafeZoneOverlay';
import { StudioFretboardStage } from '../../../components/export/StudioFretboardStage';
import type { InstrumentModelId } from '../../../components/fretboard3d/instrumentPresets';
import { ScrollingTabCanvas } from '../../../components/tab2d/ScrollingTabCanvas';
import {
  EXPORT_BACKGROUND_PRESETS,
  type ExportAnimState,
  type ResolvedExportRange,
} from '../../../core/export/VideoExportEngine';
import { getColorThemeById } from '../../../core/visual/colorThemes';
import { useAppStore } from '../../../store/useAppStore';
import { useStudioStore } from '../studioStore';

interface StudioPreviewCanvasProps {
  stringCount: number;
  tuning: number[];
  instrumentModel: InstrumentModelId;
  customBgUrl: string | null;
  displayTitle: string;
  displayArtist: string;
  displayTrackName: string;
  resolvedRange: ResolvedExportRange | null;
  isExporting: boolean;
  exportProgress: number;
  exportAnimRef: MutableRefObject<ExportAnimState>;
  renderFrameRef: MutableRefObject<((deltaSec: number) => void) | null>;
  renderTabRef: MutableRefObject<((songMs?: number) => void) | null>;
  tabHostRef: MutableRefObject<HTMLDivElement | null>;
  onCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  onSeekMeasure: (measureIndex: number) => void;
  onTrimRangeChange: (startMeasure: number | null, endMeasure: number | null) => void;
  onPreviewRange: () => void;
}

function formatSec(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function StudioPreviewCanvas({
  stringCount,
  tuning,
  instrumentModel,
  customBgUrl,
  displayTitle,
  displayArtist,
  displayTrackName,
  resolvedRange,
  isExporting,
  exportProgress,
  exportAnimRef,
  renderFrameRef,
  renderTabRef,
  tabHostRef,
  onCanvasReady,
  onSeekMeasure,
  onTrimRangeChange,
  onPreviewRange,
}: StudioPreviewCanvasProps) {
  const measures = useAppStore((s) => s.measures);
  const status = useAppStore((s) => s.status);
  const colorThemeId = useAppStore((s) => s.colorThemeId);
  const activeColorTheme = getColorThemeById(colorThemeId);

  const aspectRatio = useStudioStore((s) => s.aspectRatio);
  const bgPreset = useStudioStore((s) => s.bgPreset);
  const bgBlurPx = useStudioStore((s) => s.bgBlurPx);
  const vignetteStrength = useStudioStore((s) => s.vignetteStrength);
  const cameraZoom = useStudioStore((s) => s.cameraZoom);
  const tabStyle = useStudioStore((s) => s.tabStyle);
  const safeZone = useStudioStore((s) => s.safeZone);
  const showHeader = useStudioStore((s) => s.showHeader);
  const showWatermark = useStudioStore((s) => s.showWatermark);

  const activePreset =
    EXPORT_BACKGROUND_PRESETS.find((p) => p.id === bgPreset) ?? EXPORT_BACKGROUND_PRESETS[0]!;
  const isVertical = aspectRatio === '9:16';

  return (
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
              onCanvasReady={onCanvasReady}
            />
          </div>

          {vignetteStrength > 0.01 && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(circle at 50% 52%, transparent 36%, rgba(4,5,8,${Math.min(0.82, vignetteStrength * 0.72)}) 100%)`,
              }}
            />
          )}

          {/* Top 2D Tablature Overlay */}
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

          {/* Bottom RRSS Scrim + Proportional Typography */}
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

          {isVertical && <SafeZoneOverlay preset={safeZone} />}

          {isExporting && (
            <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-950/85 px-2.5 py-1 font-mono text-[11px] font-semibold text-rose-100">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
              <span>REC {exportProgress}%</span>
            </div>
          )}
        </div>
      </div>

      {/* DAW-style Visual Clip Trimmer */}
      {measures.length > 0 && (
        <div className="shrink-0 border-t border-white/10 bg-[#131519]">
          <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-[11px]">
            <button
              type="button"
              disabled={isExporting}
              onClick={onPreviewRange}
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
              Drag the blue <strong className="text-blue-200">In / Out</strong> handles or click any
              bar to trim your video clip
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
            onSetLoopRange={onTrimRangeChange}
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
  );
}
