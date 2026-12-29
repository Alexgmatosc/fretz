import { useEffect, useRef } from 'react';
import {
  Eye,
  FolderClock,
  Gauge,
  Guitar,
  Pause,
  Play,
  Repeat,
  Sliders,
  SlidersHorizontal,
  Square,
  Timer,
} from 'lucide-react';
import { findTuningPresetById } from '../../core/music/TuningRemapper';
import { subscribeFrame } from '../../store/frameScheduler';
import { playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';

export type MobileSheet = 'none' | 'tracks' | 'speed' | 'view';

interface MobileTransportBarProps {
  canPlay: boolean;
  hasExternalAudio: boolean;
  activeSheet: MobileSheet;
  onToggleSheet: (sheet: MobileSheet) => void;
  onCloseSheet: () => void;
  onPlayPause: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onMetronomeToggle: (enabled: boolean) => void;
  onSeekMeasure: (measureIndex: number) => void;
  onOpenLibrary: () => void;
}

export function MobileTransportBar({
  canPlay,
  hasExternalAudio,
  activeSheet,
  onToggleSheet,
  onCloseSheet,
  onPlayPause,
  onStop,
  onToggleLoop,
  onMetronomeToggle,
  onSeekMeasure,
  onOpenLibrary,
}: MobileTransportBarProps) {
  const status = useAppStore((s) => s.status);
  const metadata = useAppStore((s) => s.metadata);
  const measures = useAppStore((s) => s.measures);
  const currentMeasure = useAppStore((s) => s.currentMeasure);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const metronomeEnabled = useAppStore((s) => s.metronomeEnabled);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const setTuningOpen = useAppStore((s) => s.setTuningOpen);
  const setMixerOpen = useAppStore((s) => s.setMixerOpen);
  const tuningMode = useAppStore((s) => s.tuningMode);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);
  const activeModule = useAppStore((s) => s.activeModule);
  const isTrainer = activeModule === 'trainer';

  const progressBarRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let lastTick = 0;
    let lastPct = '';
    let lastText = '';

    return subscribeFrame((frame) => {
      if (frame.now - lastTick < 90) return;
      lastTick = frame.now;
      const { endMs } = playbackRef;
      if (progressBarRef.current) {
        const pct = endMs > 0 ? Math.min(100, Math.max(0, (frame.currentMs / endMs) * 100)) : 0;
        const pctStr = `${pct.toFixed(1)}%`;
        if (pctStr !== lastPct) {
          lastPct = pctStr;
          progressBarRef.current.style.width = pctStr;
        }
      }
      if (timeRef.current) {
        const cur = Math.floor(Math.max(0, frame.currentMs) / 1000);
        const end = Math.floor(Math.max(0, endMs) / 1000);
        const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        const text = `${fmt(cur)}/${fmt(end)}`;
        if (text !== lastText) {
          lastText = text;
          timeRef.current.textContent = text;
        }
      }
    }, 300);
  }, []);

  const isPlaying = status === 'playing';
  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const speedPct = Math.round(playbackSpeed * 100);
  const hasTuningOverride = tuningMode !== 'original' || transposeSemitones !== 0;
  const tuningBadge = targetTuningPresetId
    ? findTuningPresetById(targetTuningPresetId)?.shortLabel
    : transposeSemitones !== 0
      ? `${transposeSemitones > 0 ? '+' : ''}${transposeSemitones}st`
      : null;

  return (
    <footer className="shrink-0 border-t border-white/8 bg-[#14161a] pb-[env(safe-area-inset-bottom)]">
      {metadata && (
        <div className="border-b border-white/6 px-2.5 py-1.5">
          <div className="mb-1 flex items-center gap-2 font-mono text-[10px] tabular-nums">
            <span className="text-neutral-200">
              Bar <strong className="text-white">{currentMeasure + 1}</strong>/{measures.length}
            </span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
              <div ref={progressBarRef} className="h-full w-0 rounded-full bg-[#3b82f6]" />
            </div>
            <span ref={timeRef} className="text-neutral-400">
              0:00/0:00
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {measures.map((m) => {
              const isCurr = m.index === currentMeasure;
              const inLoop = hasLoop && m.index >= loopStartMeasure && m.index <= loopEndMeasure;
              return (
                <button
                  key={m.index}
                  type="button"
                  onClick={() => onSeekMeasure(m.index)}
                  className={`min-w-[28px] shrink-0 rounded px-1.5 py-1 font-mono text-[10px] tabular-nums ${
                    isCurr
                      ? 'bg-white font-bold text-[#111215]'
                      : inLoop
                        ? 'bg-[#3b82f6]/30 text-blue-100 ring-1 ring-inset ring-[#3b82f6]/60'
                        : 'bg-white/5 text-neutral-400'
                  }`}
                >
                  {m.index + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Row 1: Primary Thumb Transport */}
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canPlay}
            onClick={onPlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="inline-flex h-10 min-w-[84px] items-center justify-center gap-1.5 rounded-xl bg-[#3b82f6] px-3.5 text-xs font-semibold text-white active:scale-[0.98] disabled:bg-white/10 disabled:text-white/30"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            )}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            disabled={!canPlay}
            onClick={onStop}
            aria-label="Stop"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#1d2026] text-neutral-200 disabled:opacity-35"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          </button>
        </div>

        {isTrainer && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canPlay}
              aria-pressed={hasLoop}
              onClick={onToggleLoop}
              className={`inline-flex h-10 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-medium disabled:opacity-35 ${
                hasLoop
                  ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-blue-100'
                  : 'border-white/10 bg-[#1d2026] text-neutral-300'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                {hasLoop ? `${loopStartMeasure + 1}–${loopEndMeasure + 1}` : 'Clip'}
              </span>
            </button>

            <button
              type="button"
              disabled={!canPlay}
              aria-pressed={activeSheet === 'speed'}
              onClick={() => onToggleSheet('speed')}
              className={`inline-flex h-10 items-center gap-1 rounded-xl border px-2.5 font-mono text-[11px] font-medium tabular-nums disabled:opacity-35 ${
                activeSheet === 'speed' || speedPct !== 100
                  ? 'border-[#3b82f6]/50 bg-[#3b82f6]/15 text-blue-100'
                  : 'border-white/10 bg-[#1d2026] text-neutral-200'
              }`}
            >
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{speedPct}%</span>
            </button>

            <button
              type="button"
              disabled={!canPlay}
              aria-pressed={metronomeEnabled}
              onClick={() => onMetronomeToggle(!metronomeEnabled)}
              aria-label="Toggle metronome click"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border disabled:opacity-35 ${
                metronomeEnabled
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-[#1d2026] text-neutral-400'
              }`}
            >
              <Timer className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Row 2: Mobile App Bottom Navigation Tabs */}
      <nav
        aria-label="Mobile studio panels"
        className={`grid border-t border-white/6 bg-[#111215] ${isTrainer ? 'grid-cols-5' : 'grid-cols-4'}`}
      >
        <button
          type="button"
          onClick={() => onToggleSheet('tracks')}
          className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
            activeSheet === 'tracks' ? 'text-[#60a5fa]' : 'text-neutral-400'
          }`}
        >
          <Guitar className="h-4 w-4" aria-hidden="true" />
          <span>Tracks</span>
        </button>

        {isTrainer && (
          <button
            type="button"
            onClick={() => {
              onCloseSheet();
              setTuningOpen(true);
            }}
            className={`relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
              hasTuningOverride ? 'text-amber-300' : 'text-neutral-400'
            }`}
          >
            <Sliders className="h-4 w-4" aria-hidden="true" />
            <span>{tuningBadge ?? 'Tuning'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onCloseSheet();
            setMixerOpen(true);
          }}
          className="flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium text-neutral-400"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>Mixer</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onCloseSheet();
            onOpenLibrary();
          }}
          className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
            hasExternalAudio ? 'text-[#60a5fa]' : 'text-neutral-400'
          }`}
        >
          <FolderClock className="h-4 w-4" aria-hidden="true" />
          <span>Library</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleSheet('view')}
          className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
            activeSheet === 'view' ? 'text-[#60a5fa]' : 'text-neutral-400'
          }`}
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
          <span>View</span>
        </button>
      </nav>
    </footer>
  );
}
