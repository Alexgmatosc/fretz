import { useEffect, useRef } from 'react';
import { Repeat, X } from 'lucide-react';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';

interface TimelineBarProps {
  onSeekMeasure: (measureIndex: number) => void;
  onSetLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
}

export function TimelineBar({ onSeekMeasure, onSetLoopRange }: TimelineBarProps) {
  const measures = useAppStore((s) => s.measures);
  const currentMeasure = useAppStore((s) => s.currentMeasure);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);

  const progressFillRef = useRef<HTMLDivElement>(null);
  const timeReadoutRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;

    const tick = (now: number) => {
      if (now - lastTick >= 80) {
        lastTick = now;
        const currentMs = getInterpolatedCurrentMs(now);
        const { endMs } = playbackRef;
        if (progressFillRef.current) {
          const pct = endMs > 0 ? Math.min(100, Math.max(0, (currentMs / endMs) * 100)) : 0;
          progressFillRef.current.style.width = `${pct.toFixed(2)}%`;
        }
        if (timeReadoutRef.current) {
          const curSec = Math.floor(Math.max(0, currentMs) / 1000);
          const endSec = Math.floor(Math.max(0, endMs) / 1000);
          const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
          timeReadoutRef.current.textContent = `${fmt(curSec)} / ${fmt(endSec)}`;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  if (measures.length === 0) {
    return null;
  }

  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;

  const handleMeasureClick = (measureIdx: number, shiftKey: boolean) => {
    if (shiftKey) {
      if (loopStartMeasure === null) {
        onSetLoopRange(measureIdx, measureIdx);
      } else {
        onSetLoopRange(
          Math.min(loopStartMeasure, measureIdx),
          Math.max(loopStartMeasure, measureIdx),
        );
      }
      return;
    }
    onSeekMeasure(measureIdx);
  };

  return (
    <section className="shrink-0 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-sky-300">
            Bar {currentMeasure + 1}/{measures.length}
          </span>
          <span ref={timeReadoutRef} className="font-mono text-slate-400">
            0:00 / 0:00
          </span>
        </div>

        {/* Progress strip inline */}
        <div className="mx-2 hidden h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800 md:block">
          <div
            ref={progressFillRef}
            className="h-full w-0 rounded-full bg-gradient-to-r from-amber-400 to-sky-400"
          />
        </div>

        {/* Loop A-B quick controls */}
        <div className="flex items-center gap-1">
          <Repeat className={`h-3 w-3 ${hasLoop ? 'text-violet-400' : 'text-slate-500'}`} />
          <button
            type="button"
            onClick={() =>
              onSetLoopRange(
                currentMeasure,
                loopEndMeasure !== null && loopEndMeasure >= currentMeasure
                  ? loopEndMeasure
                  : Math.min(measures.length - 1, currentMeasure + 3),
              )
            }
            className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:border-violet-400/50"
          >
            A:{loopStartMeasure !== null ? loopStartMeasure + 1 : '—'}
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
            className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:border-violet-400/50"
          >
            B:{loopEndMeasure !== null ? loopEndMeasure + 1 : '—'}
          </button>
          {hasLoop && (
            <button
              type="button"
              onClick={() => onSetLoopRange(null, null)}
              title="Clear Loop A-B"
              className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] text-violet-200 hover:bg-violet-500/30"
            >
              <span>
                {loopStartMeasure + 1}–{loopEndMeasure + 1}
              </span>
              <X className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Clickable measures strip (horizontal scroll only inside this bar) */}
      <div className="flex gap-1 overflow-x-auto pb-0.5">
        {measures.map((measure) => {
          const isCurrent = measure.index === currentMeasure;
          const inLoop =
            hasLoop && measure.index >= loopStartMeasure && measure.index <= loopEndMeasure;

          return (
            <button
              key={measure.index}
              type="button"
              onClick={(e) => handleMeasureClick(measure.index, e.shiftKey)}
              className={`min-w-[28px] shrink-0 rounded border px-1 py-0.5 font-mono text-[10px] transition ${
                isCurrent
                  ? 'border-amber-400 bg-amber-500/25 font-bold text-amber-100'
                  : inLoop
                    ? 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                    : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {measure.index + 1}
            </button>
          );
        })}
      </div>
    </section>
  );
}
