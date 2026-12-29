import { useEffect, useRef } from 'react';
import { subscribeFrame } from '../../store/frameScheduler';
import { playbackRef } from '../../store/playbackRef';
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
    let lastTick = 0;
    let lastPct = '';
    let lastText = '';

    return subscribeFrame((frame) => {
      if (frame.now - lastTick < 80) return;
      lastTick = frame.now;

      const { endMs } = playbackRef;
      if (progressFillRef.current) {
        const pct = endMs > 0 ? Math.min(100, Math.max(0, (frame.currentMs / endMs) * 100)) : 0;
        const pctStr = `${pct.toFixed(2)}%`;
        if (pctStr !== lastPct) {
          lastPct = pctStr;
          progressFillRef.current.style.width = pctStr;
        }
      }
      if (timeReadoutRef.current) {
        const curSec = Math.floor(Math.max(0, frame.currentMs) / 1000);
        const endSec = Math.floor(Math.max(0, endMs) / 1000);
        const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        const text = `${fmt(curSec)} / ${fmt(endSec)}`;
        if (text !== lastText) {
          lastText = text;
          timeReadoutRef.current.textContent = text;
        }
      }
    }, 300);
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
    <div className="border-b border-white/8 bg-[#131519] px-3.5 py-2">
      <div className="mb-1.5 flex items-center gap-3 text-[11px]">
        <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
          <span className="text-neutral-200">
            Bar <span className="font-semibold text-white">{currentMeasure + 1}</span>
            <span className="text-neutral-500">/{measures.length}</span>
          </span>
          <span className="text-white/15">·</span>
          <span ref={timeReadoutRef} className="text-neutral-400">
            0:00 / 0:00
          </span>
        </div>

        {/* Clean thin scrub progress track */}
        <div className="hidden h-1 flex-1 overflow-hidden rounded-full bg-white/8 sm:block">
          <div
            ref={progressFillRef}
            className="h-full w-0 rounded-full bg-[#3b82f6] transition-[width] duration-75"
          />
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
                  : Math.min(measures.length - 1, currentMeasure + 3),
              )
            }
            title="Set clip start (A) to current bar"
            className={`rounded px-1.5 py-0.5 transition ${
              hasLoop
                ? 'bg-[#3b82f6]/15 text-blue-200 ring-1 ring-[#3b82f6]/35 hover:bg-[#3b82f6]/25'
                : 'bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-neutral-200'
            }`}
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
            title="Set clip end (B) to current bar"
            className={`rounded px-1.5 py-0.5 transition ${
              hasLoop
                ? 'bg-[#3b82f6]/15 text-blue-200 ring-1 ring-[#3b82f6]/35 hover:bg-[#3b82f6]/25'
                : 'bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-neutral-200'
            }`}
          >
            B:{loopEndMeasure !== null ? loopEndMeasure + 1 : '—'}
          </button>
        </div>
      </div>

      {/* Slim clickable measure ruler */}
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
              title="Click to jump · Shift+Click to set clip range"
              className={`min-w-[26px] shrink-0 rounded px-1 py-0.5 font-mono text-[10px] tabular-nums transition ${
                isCurrent
                  ? 'bg-white font-bold text-[#111215]'
                  : inLoop
                    ? 'bg-[#3b82f6]/25 text-blue-200 ring-1 ring-inset ring-[#3b82f6]/50'
                    : 'bg-white/[0.03] text-neutral-500 hover:bg-white/8 hover:text-neutral-200'
              }`}
            >
              {measure.index + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
