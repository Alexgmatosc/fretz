import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { subscribeFrame } from '../../store/frameScheduler';
import { playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';

interface TimelineBarProps {
  onSeekMeasure: (measureIndex: number) => void;
  onSetLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
  /** Optional controlled range (0-indexed measures) used by Video Export Studio trimmer. */
  rangeStartMeasure?: number | null;
  rangeEndMeasure?: number | null;
  /** Labels for start/end range buttons (defaults to 'A' / 'B'; e.g. 'In' / 'Out' in Export Studio). */
  startLabel?: string;
  endLabel?: string;
  disabled?: boolean;
  className?: string;
}

function formatTime(ms: number): string {
  const sec = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function intensityColor(score: number): string {
  if (score >= 0.72) return 'rgba(244, 63, 94, 0.85)'; // Solo peak: rose
  if (score >= 0.48) return 'rgba(245, 158, 11, 0.8)'; // Intense: amber
  if (score >= 0.28) return 'rgba(59, 130, 246, 0.62)'; // Groove: blue
  return 'rgba(148, 163, 184, 0.34)'; // Calm: slate
}

/**
 * Full-width DAW-style song overview scrubber (replaces the cramped horizontal bar strip):
 * - Every measure fits on one screen with zero horizontal scrolling.
 * - Plots per-measure difficulty/intensity so solos & dense riffs pop out visually.
 * - Click or drag anywhere to seek; drag the A/B handles to isolate a solo in 1 second.
 */
export function TimelineBar({
  onSeekMeasure,
  onSetLoopRange,
  rangeStartMeasure,
  rangeEndMeasure,
  startLabel = 'A',
  endLabel = 'B',
  disabled = false,
  className,
}: TimelineBarProps) {
  const measures = useAppStore((s) => s.measures);
  const currentMeasure = useAppStore((s) => s.currentMeasure);
  const storeLoopStart = useAppStore((s) => s.loopStartMeasure);
  const storeLoopEnd = useAppStore((s) => s.loopEndMeasure);
  const loopStartMeasure = rangeStartMeasure !== undefined ? rangeStartMeasure : storeLoopStart;
  const loopEndMeasure = rangeEndMeasure !== undefined ? rangeEndMeasure : storeLoopEnd;

  const trackRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const playedFillRef = useRef<HTMLDivElement>(null);
  const timeReadoutRef = useRef<HTMLSpanElement>(null);

  const [hoverInfo, setHoverInfo] = useState<{
    index: number;
    pct: number;
    time: string;
    intensity: number;
  } | null>(null);
  const dragModeRef = useRef<'none' | 'seek' | 'loopA' | 'loopB'>('none');

  // Subscribe to Fretz's single master rAF scheduler for smooth playhead glide
  useEffect(() => {
    let lastTick = 0;
    let lastPct = '';
    let lastText = '';

    return subscribeFrame((frame) => {
      if (frame.now - lastTick < 50) return;
      lastTick = frame.now;

      const { endMs } = playbackRef;
      const pct = endMs > 0 ? Math.min(100, Math.max(0, (frame.currentMs / endMs) * 100)) : 0;
      const pctStr = `${pct.toFixed(2)}%`;
      if (pctStr !== lastPct) {
        lastPct = pctStr;
        if (playheadRef.current) playheadRef.current.style.left = pctStr;
        if (playedFillRef.current) playedFillRef.current.style.width = pctStr;
      }
      if (timeReadoutRef.current) {
        const text = `${formatTime(frame.currentMs)} / ${formatTime(endMs)}`;
        if (text !== lastText) {
          lastText = text;
          timeReadoutRef.current.textContent = text;
        }
      }
    }, 300);
  }, []);

  const measureFromClientX = useCallback(
    (clientX: number): { index: number; pct: number } => {
      const el = trackRef.current;
      if (!el || measures.length === 0) return { index: 0, pct: 0 };
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const idx = Math.min(measures.length - 1, Math.floor(ratio * measures.length));
      return { index: idx, pct: ratio * 100 };
    },
    [measures.length],
  );

  const applyPointerAction = useCallback(
    (clientX: number, shiftKey: boolean) => {
      const { index, pct } = measureFromClientX(clientX);
      const m = measures[index];
      const intensity = playbackRef.measureDifficulty[index] ?? 0;
      if (m) {
        setHoverInfo({ index, pct, time: formatTime(m.startMs), intensity });
      }

      const mode = dragModeRef.current;
      if (mode === 'loopA') {
        const endIdx = loopEndMeasure ?? index;
        onSetLoopRange(Math.min(index, endIdx), Math.max(index, endIdx));
      } else if (mode === 'loopB') {
        const startIdx = loopStartMeasure ?? index;
        onSetLoopRange(Math.min(startIdx, index), Math.max(startIdx, index));
      } else if (mode === 'seek') {
        if (shiftKey && loopStartMeasure !== null) {
          onSetLoopRange(Math.min(loopStartMeasure, index), Math.max(loopStartMeasure, index));
        } else {
          onSeekMeasure(index);
        }
      }
    },
    [loopEndMeasure, loopStartMeasure, measureFromClientX, measures, onSeekMeasure, onSetLoopRange],
  );

  if (measures.length === 0) {
    return null;
  }

  const total = measures.length;
  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const loopLo = hasLoop ? Math.min(loopStartMeasure, loopEndMeasure) : 0;
  const loopHi = hasLoop ? Math.max(loopStartMeasure, loopEndMeasure) : 0;
  const loopLeftPct = hasLoop ? (loopLo / total) * 100 : 0;
  const loopWidthPct = hasLoop ? ((loopHi - loopLo + 1) / total) * 100 : 0;
  const diffs = playbackRef.measureDifficulty;

  // Render at most ~140 visual bins so even 400-bar songs stay razor-sharp and ultra-fast
  const barCount = Math.min(total, 140);
  const binSize = total / barCount;

  return (
    <div className={className ?? 'border-b border-white/8 bg-[#131519] px-3.5 py-2'}>
      <div
        className={`flex items-center gap-2.5 text-[11px] ${disabled ? 'pointer-events-none opacity-50' : ''}`}
      >
        {/* Precision bar counter + step buttons */}
        <div className="flex shrink-0 items-center gap-1 font-mono tabular-nums">
          <button
            type="button"
            disabled={currentMeasure <= 0}
            onClick={() => onSeekMeasure(Math.max(0, currentMeasure - 1))}
            aria-label="Previous bar"
            title="Previous bar"
            className="flex h-6 w-6 items-center justify-center rounded border border-white/8 bg-[#1d2026] text-neutral-300 transition hover:bg-[#262a33] hover:text-white disabled:opacity-30"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-[68px] text-center text-neutral-200">
            Bar <span className="font-semibold text-white">{currentMeasure + 1}</span>
            <span className="text-neutral-500">/{total}</span>
          </span>
          <button
            type="button"
            disabled={currentMeasure >= total - 1}
            onClick={() => onSeekMeasure(Math.min(total - 1, currentMeasure + 1))}
            aria-label="Next bar"
            title="Next bar"
            className="flex h-6 w-6 items-center justify-center rounded border border-white/8 bg-[#1d2026] text-neutral-300 transition hover:bg-[#262a33] hover:text-white disabled:opacity-30"
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="ml-1 hidden text-neutral-400 sm:inline" ref={timeReadoutRef}>
            0:00 / 0:00
          </span>
        </div>

        {/* Full-width interactive song overview minimap (all bars visible, intensity peaks mark solos!) */}
        <div
          ref={trackRef}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            dragModeRef.current = 'seek';
            applyPointerAction(e.clientX, e.shiftKey);
          }}
          onPointerMove={(e) => {
            if (dragModeRef.current !== 'none') {
              applyPointerAction(e.clientX, e.shiftKey);
            } else {
              const { index, pct } = measureFromClientX(e.clientX);
              const m = measures[index];
              const intensity = diffs[index] ?? 0;
              if (m) setHoverInfo({ index, pct, time: formatTime(m.startMs), intensity });
            }
          }}
          onPointerUp={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            dragModeRef.current = 'none';
          }}
          onPointerCancel={() => {
            dragModeRef.current = 'none';
          }}
          onPointerLeave={() => {
            if (dragModeRef.current === 'none') setHoverInfo(null);
          }}
          title="Click or drag to jump to any bar · Peaks highlight intense sections/solos · Shift+Click to set A–B"
          className="relative h-8 flex-1 cursor-pointer rounded-lg border border-white/8 bg-[#0e1014] select-none"
        >
          {/* Intensity / difficulty bars */}
          <div className="pointer-events-none flex h-full w-full items-end gap-[1px] overflow-hidden rounded-[7px] px-0.5 py-0.5">
            {Array.from({ length: barCount }, (_, b) => {
              const startIdx = Math.floor(b * binSize);
              const endIdx = Math.max(startIdx + 1, Math.floor((b + 1) * binSize));
              let peak = 0;
              for (let k = startIdx; k < endIdx && k < diffs.length; k++) {
                const v = diffs[k] ?? 0;
                if (v > peak) peak = v;
              }
              const hPct = Math.max(14, Math.round(peak * 92 + 12));
              return (
                <span
                  key={b}
                  className="flex-1 rounded-t-[1px]"
                  style={{
                    height: `${hPct}%`,
                    backgroundColor: intensityColor(peak),
                  }}
                />
              );
            })}
          </div>

          {/* Subtle played progress wash */}
          <div
            ref={playedFillRef}
            className="pointer-events-none absolute inset-y-0 left-0 w-0 rounded-l-[7px] bg-white/[0.06]"
          />

          {/* Active A–B Clip / Loop highlight with draggable A & B handles */}
          {hasLoop && (
            <div
              className="absolute inset-y-0 rounded-sm border-x-2 border-[#3b82f6] bg-[#3b82f6]/20"
              style={{ left: `${loopLeftPct}%`, width: `${Math.max(0.8, loopWidthPct)}%` }}
            >
              <button
                type="button"
                aria-label={`Drag clip start ${startLabel}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  trackRef.current?.setPointerCapture(e.pointerId);
                  dragModeRef.current = 'loopA';
                }}
                className="group absolute top-0 bottom-0 -left-2.5 flex w-5 cursor-ew-resize items-center justify-center"
              >
                <span className="h-4 w-1 rounded-full bg-blue-300 shadow transition group-hover:scale-y-125 group-hover:bg-white" />
              </button>
              <button
                type="button"
                aria-label={`Drag clip end ${endLabel}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  trackRef.current?.setPointerCapture(e.pointerId);
                  dragModeRef.current = 'loopB';
                }}
                className="group absolute top-0 -right-2.5 bottom-0 flex w-5 cursor-ew-resize items-center justify-center"
              >
                <span className="h-4 w-1 rounded-full bg-blue-300 shadow transition group-hover:scale-y-125 group-hover:bg-white" />
              </button>
            </div>
          )}

          {/* Live vertical playhead */}
          <div
            ref={playheadRef}
            className="pointer-events-none absolute inset-y-0 left-0 w-[2px] -translate-x-1/2 bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.8)]"
          />

          {/* Hover preview tooltip */}
          {hoverInfo && (
            <div
              className="pointer-events-none absolute -top-7 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded border border-white/15 bg-[#0b0d12]/95 px-2 py-0.5 font-mono text-[10px] whitespace-nowrap text-white shadow-lg tabular-nums"
              style={{ left: `${Math.max(8, Math.min(92, hoverInfo.pct))}%` }}
            >
              <span className="font-semibold">Bar {hoverInfo.index + 1}</span>
              <span className="text-neutral-500">·</span>
              <span className="text-neutral-300">{hoverInfo.time}</span>
              {hoverInfo.intensity >= 0.62 && (
                <span className="rounded bg-rose-500/25 px-1 text-[9px] text-rose-200">Solo</span>
              )}
            </div>
          )}
        </div>

        {/* Precision A / B boundary setters */}
        <div className="flex shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums">
          <button
            type="button"
            onClick={() =>
              onSetLoopRange(
                currentMeasure,
                loopEndMeasure !== null && loopEndMeasure >= currentMeasure
                  ? loopEndMeasure
                  : Math.min(total - 1, currentMeasure + 3),
              )
            }
            title={`Set clip start (${startLabel}) to current bar`}
            className={`rounded px-1.5 py-1 transition ${
              hasLoop
                ? 'bg-[#3b82f6]/15 text-blue-200 ring-1 ring-[#3b82f6]/35 hover:bg-[#3b82f6]/25'
                : 'bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-neutral-200'
            }`}
          >
            {startLabel}:{loopStartMeasure !== null ? loopStartMeasure + 1 : '—'}
          </button>
          <button
            type="button"
            onClick={() =>
              onSetLoopRange(
                loopStartMeasure !== null && loopStartMeasure <= currentMeasure
                  ? loopStartMeasure
                  : Math.max(0, currentMeasure - 3),
                currentMeasure,
              )
            }
            title={`Set clip end (${endLabel}) to current bar`}
            className={`rounded px-1.5 py-1 transition ${
              hasLoop
                ? 'bg-[#3b82f6]/15 text-blue-200 ring-1 ring-[#3b82f6]/35 hover:bg-[#3b82f6]/25'
                : 'bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-neutral-200'
            }`}
          >
            {endLabel}:{loopEndMeasure !== null ? loopEndMeasure + 1 : '—'}
          </button>
        </div>
      </div>
    </div>
  );
}
