import { useEffect, useRef } from 'react';
import { playbackRef } from '../../store/playbackRef';
import type { NoteEvent } from '../../core/engine/types';

function formatMs(ms: number): string {
  const safeMs = Math.max(0, ms);
  const minutes = Math.floor(safeMs / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const tenths = Math.floor((safeMs % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(tenths).padStart(2, '0')}`;
}

function noteSignature(notes: NoteEvent[]): string {
  if (notes.length === 0) return '';
  return notes.map((n) => n.id).join('|');
}

function createNoteBadgeElement(note: NoteEvent, variant: 'active' | 'upcoming'): HTMLDivElement {
  const el = document.createElement('div');
  el.className =
    variant === 'active'
      ? 'flex items-center gap-2 rounded-lg border border-sky-400/50 bg-sky-500/15 px-2.5 py-1.5 font-mono text-xs text-sky-100'
      : 'flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/60 px-2.5 py-1.5 font-mono text-xs text-slate-300';

  const pitch = document.createElement('span');
  pitch.className =
    variant === 'active' ? 'font-semibold text-sky-300' : 'font-medium text-slate-200';
  pitch.textContent = note.noteName;

  const pos = document.createElement('span');
  pos.className = 'text-slate-400';
  pos.textContent = `S${note.stringIndex + 1}:F${note.fret}`;

  const midi = document.createElement('span');
  midi.className = 'text-slate-500';
  midi.textContent = `m${note.midiPitch}`;

  el.append(pitch, pos, midi);

  if (note.isMuted) {
    const badge = document.createElement('span');
    badge.className = 'rounded bg-rose-500/20 px-1 text-[10px] text-rose-300';
    badge.textContent = 'X';
    el.appendChild(badge);
  }
  if (note.isSlide) {
    const badge = document.createElement('span');
    badge.className = 'rounded bg-amber-500/20 px-1 text-[10px] text-amber-300';
    badge.textContent = 'S';
    el.appendChild(badge);
  }
  if (note.isBend) {
    const badge = document.createElement('span');
    badge.className = 'rounded bg-violet-500/20 px-1 text-[10px] text-violet-300';
    badge.textContent = 'B';
    el.appendChild(badge);
  }

  return el;
}

interface DiagnosticsPanelProps {
  measureCount: number;
  selectedTrackName: string;
}

/**
 * Real-time sync diagnostics panel powered strictly by `requestAnimationFrame`
 * reading from `playbackRef` so React performs zero re-renders per audio tick.
 */
export function DiagnosticsPanel({ measureCount, selectedTrackName }: DiagnosticsPanelProps) {
  const renderCountRef = useRef(0);
  const renderCountElRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    renderCountRef.current += 1;
    if (renderCountElRef.current) {
      renderCountElRef.current.textContent = `React renders: ${renderCountRef.current}`;
    }
  });

  const measureElRef = useRef<HTMLDivElement>(null);
  const timeElRef = useRef<HTMLDivElement>(null);
  const tickElRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const activeCountElRef = useRef<HTMLSpanElement>(null);
  const upcomingCountElRef = useRef<HTMLSpanElement>(null);
  const activeContainerRef = useRef<HTMLDivElement>(null);
  const upcomingContainerRef = useRef<HTMLDivElement>(null);
  const statusDotRef = useRef<HTMLSpanElement>(null);
  const frameRateElRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let rafId = 0;
    let lastActiveSig = '__init__';
    let lastUpcomingSig = '__init__';
    let frames = 0;
    let lastFpsSample = performance.now();

    const update = (now: number) => {
      frames += 1;
      if (now - lastFpsSample >= 500) {
        const fps = Math.round((frames * 1000) / (now - lastFpsSample));
        if (frameRateElRef.current) {
          frameRateElRef.current.textContent = `${fps} FPS`;
        }
        frames = 0;
        lastFpsSample = now;
      }

      const snap = playbackRef;

      if (measureElRef.current) {
        const displayMeasure = measureCount > 0 ? snap.currentMeasure + 1 : 0;
        measureElRef.current.textContent =
          measureCount > 0 ? `${displayMeasure} / ${measureCount}` : '—';
      }

      if (timeElRef.current) {
        timeElRef.current.textContent = `${formatMs(snap.currentMs)} / ${formatMs(snap.endMs)}`;
      }

      if (tickElRef.current) {
        tickElRef.current.textContent = `${Math.round(snap.currentTick)} / ${Math.round(snap.endTick)}`;
      }

      if (progressBarRef.current) {
        const pct =
          snap.endMs > 0 ? Math.min(100, Math.max(0, (snap.currentMs / snap.endMs) * 100)) : 0;
        progressBarRef.current.style.width = `${pct.toFixed(2)}%`;
      }

      if (statusDotRef.current) {
        statusDotRef.current.className = snap.isPlaying
          ? 'h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
          : 'h-2 w-2 rounded-full bg-slate-500';
      }

      const activeSig = noteSignature(snap.activeNotes);
      if (activeSig !== lastActiveSig && activeContainerRef.current) {
        lastActiveSig = activeSig;
        if (activeCountElRef.current) {
          activeCountElRef.current.textContent = String(snap.activeNotes.length);
        }

        const container = activeContainerRef.current;
        container.replaceChildren();
        if (snap.activeNotes.length === 0) {
          const empty = document.createElement('span');
          empty.className = 'text-xs text-slate-500 italic';
          empty.textContent = 'No active notes at current tick';
          container.appendChild(empty);
        } else {
          snap.activeNotes.forEach((note) => {
            container.appendChild(createNoteBadgeElement(note, 'active'));
          });
        }
      }

      const upcomingSig = noteSignature(snap.upcomingNotes);
      if (upcomingSig !== lastUpcomingSig && upcomingContainerRef.current) {
        lastUpcomingSig = upcomingSig;
        if (upcomingCountElRef.current) {
          upcomingCountElRef.current.textContent = String(snap.upcomingNotes.length);
        }

        const container = upcomingContainerRef.current;
        container.replaceChildren();
        if (snap.upcomingNotes.length === 0) {
          const empty = document.createElement('span');
          empty.className = 'text-xs text-slate-500 italic';
          empty.textContent = 'No notes in look-ahead window';
          container.appendChild(empty);
        } else {
          snap.upcomingNotes.slice(0, 12).forEach((note) => {
            container.appendChild(createNoteBadgeElement(note, 'upcoming'));
          });
        }
      }

      rafId = window.requestAnimationFrame(update);
    };

    rafId = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(rafId);
  }, [measureCount]);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl shadow-black/20">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span ref={statusDotRef} className="h-2 w-2 rounded-full bg-slate-500" />
          <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
            Real-Time Diagnostics
          </h2>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-400">
            Track: {selectedTrackName}
          </span>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span
            ref={renderCountElRef}
            className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300"
          >
            React renders: 0
          </span>
          <span
            ref={frameRateElRef}
            className="rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-300"
          >
            60 FPS
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mb-5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          ref={progressBarRef}
          className="h-full w-0 rounded-full bg-gradient-to-r from-sky-500 to-emerald-400"
        />
      </div>

      {/* Core telemetry */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="text-[11px] font-medium tracking-wider text-slate-500 uppercase">
            Measure
          </div>
          <div ref={measureElRef} className="mt-1 font-mono text-xl font-semibold text-sky-300">
            —
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="text-[11px] font-medium tracking-wider text-slate-500 uppercase">
            Time (ms)
          </div>
          <div ref={timeElRef} className="mt-1 font-mono text-xl font-semibold text-slate-100">
            00:00.00 / 00:00.00
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="text-[11px] font-medium tracking-wider text-slate-500 uppercase">
            MIDI Tick
          </div>
          <div ref={tickElRef} className="mt-1 font-mono text-xl font-semibold text-slate-200">
            0 / 0
          </div>
        </div>
      </div>

      {/* Active notes */}
      <div className="space-y-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-300">
            <span>Active Notes</span>
            <span
              ref={activeCountElRef}
              className="rounded-full bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-300"
            >
              0
            </span>
          </div>
          <div
            ref={activeContainerRef}
            className="flex min-h-[42px] flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
          >
            <span className="text-xs text-slate-500 italic">No active notes at current tick</span>
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-400">
            <span>Look-Ahead Window (+450 ms)</span>
            <span
              ref={upcomingCountElRef}
              className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
            >
              0
            </span>
          </div>
          <div
            ref={upcomingContainerRef}
            className="flex min-h-[42px] flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
          >
            <span className="text-xs text-slate-500 italic">No notes in look-ahead window</span>
          </div>
        </div>
      </div>
    </section>
  );
}
