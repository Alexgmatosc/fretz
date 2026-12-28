import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Gauge,
  Pause,
  Play,
  Repeat,
  SlidersHorizontal,
  Square,
  Timer,
  TrendingUp,
} from 'lucide-react';
import { playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';

interface TransportBarProps {
  disabled: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onSpeedChange: (speed: number) => void;
  onMetronomeToggle: (enabled: boolean) => void;
  onCountInToggle: (enabled: boolean) => void;
  onSpeedTrainerToggle: (enabled: boolean) => void;
}

const SPEED_PRESETS = [0.5, 0.75, 1.0] as const;

export function TransportBar({
  disabled,
  onPlayPause,
  onStop,
  onSpeedChange,
  onMetronomeToggle,
  onCountInToggle,
  onSpeedTrainerToggle,
}: TransportBarProps) {
  const [trainerOpen, setTrainerOpen] = useState(false);

  const status = useAppStore((s) => s.status);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const metronomeEnabled = useAppStore((s) => s.metronomeEnabled);
  const countInEnabled = useAppStore((s) => s.countInEnabled);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const speedTrainer = useAppStore((s) => s.speedTrainer);
  const updateSpeedTrainer = useAppStore((s) => s.updateSpeedTrainer);
  const mixerOpen = useAppStore((s) => s.mixerOpen);
  const setMixerOpen = useAppStore((s) => s.setMixerOpen);
  const showDiagnostics = useAppStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useAppStore((s) => s.setShowDiagnostics);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);

  const beatDotsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;
    let lastBeat = -1;
    let lastTotal = -1;
    let lastPlaying = false;

    const tick = (now: number) => {
      if (now - lastTick >= 50) {
        lastTick = now;
        const container = beatDotsRef.current;
        if (container) {
          const { currentBeatInMeasure, beatsPerMeasure, isPlaying } = playbackRef;
          if (
            currentBeatInMeasure !== lastBeat ||
            beatsPerMeasure !== lastTotal ||
            isPlaying !== lastPlaying
          ) {
            lastBeat = currentBeatInMeasure;
            lastTotal = beatsPerMeasure;
            lastPlaying = isPlaying;

            const count = Math.max(2, Math.min(8, beatsPerMeasure));
            if (container.children.length !== count) {
              container.replaceChildren();
              for (let i = 0; i < count; i++) {
                const dot = document.createElement('span');
                dot.className = 'h-1.5 w-1.5 rounded-full';
                container.appendChild(dot);
              }
            }

            for (let i = 0; i < count; i++) {
              const dot = container.children[i] as HTMLElement | undefined;
              if (!dot) continue;
              const isActive = isPlaying && i === currentBeatInMeasure;
              if (isActive && i === 0) {
                dot.className =
                  'h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]';
              } else if (isActive) {
                dot.className =
                  'h-1.5 w-1.5 rounded-full bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.85)]';
              } else {
                dot.className = 'h-1.5 w-1.5 rounded-full bg-white/20';
              }
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const isPlaying = status === 'playing';
  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;

  return (
    <div
      role="toolbar"
      aria-label="Playback and practice controls"
      className="relative shrink-0 rounded-2xl border border-white/12 bg-[#1c1e23]/95 px-3 py-2 shadow-xl shadow-black/40 backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Group 1: Songsterr-style primary Play/Stop & beat pulse */}
        <div role="group" aria-label="Transport" className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={onPlayPause}
            aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#2d8cff] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#4098ff] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/35"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={onStop}
            aria-label="Stop playback"
            title="Stop"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-xl border border-white/12 bg-white/5 text-neutral-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <div
            className="flex min-h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-[#141518] px-2.5"
            title="Beat pulse"
          >
            <div ref={beatDotsRef} className="flex items-center gap-1.5" />
          </div>
        </div>

        <span
          role="separator"
          aria-orientation="vertical"
          className="hidden h-6 w-px bg-white/10 md:block"
        />

        {/* Group 2: Speed & Practice toggles */}
        <div
          role="group"
          aria-label="Speed and timing"
          className="flex flex-wrap items-center gap-1.5"
        >
          <div className="flex min-h-9 items-center gap-0.5 rounded-xl border border-white/10 bg-[#141518] p-0.5">
            <Gauge className="mx-1.5 h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
            {SPEED_PRESETS.map((preset) => {
              const active = Math.abs(playbackSpeed - preset) < 0.01;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => onSpeedChange(preset)}
                  className={`rounded-lg px-2 py-1 font-mono text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#2d8cff]/25 text-sky-200 ring-1 ring-[#2d8cff]/50'
                      : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-100'
                  }`}
                >
                  {Math.round(preset * 100)}%
                </button>
              );
            })}
            <input
              type="range"
              min={25}
              max={150}
              step={5}
              disabled={disabled}
              value={Math.round(playbackSpeed * 100)}
              onChange={(e) => onSpeedChange(Number(e.target.value) / 100)}
              aria-label="Playback speed percentage"
              className="mx-1.5 h-1.5 w-20 accent-[#2d8cff]"
            />
            <span className="w-9 pr-1 text-right font-mono text-[11px] font-semibold text-neutral-100">
              {Math.round(playbackSpeed * 100)}%
            </span>
          </div>

          <button
            type="button"
            disabled={disabled}
            aria-pressed={metronomeEnabled}
            onClick={() => onMetronomeToggle(!metronomeEnabled)}
            title="Toggle Metronome"
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-medium transition ${
              metronomeEnabled
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-white/10 bg-[#141518] text-neutral-300 hover:bg-white/5'
            }`}
          >
            <Timer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Metronome</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            aria-pressed={countInEnabled}
            onClick={() => onCountInToggle(!countInEnabled)}
            title="Toggle Count-in (1 bar before playback)"
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-medium transition ${
              countInEnabled
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-white/10 bg-[#141518] text-neutral-300 hover:bg-white/5'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Count-in</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            aria-pressed={trainerOpen || speedTrainer.enabled}
            onClick={() => setTrainerOpen((prev) => !prev)}
            title="Speed Trainer"
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-medium transition ${
              speedTrainer.enabled
                ? 'border-purple-400/60 bg-purple-500/20 text-purple-200'
                : 'border-white/10 bg-[#141518] text-neutral-300 hover:bg-white/5'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Trainer</span>
          </button>
        </div>

        <span
          role="separator"
          aria-orientation="vertical"
          className="hidden h-6 w-px bg-white/10 md:block"
        />

        {/* Group 3: Mixer & Diagnostics */}
        <div role="group" aria-label="Panels" className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={mixerOpen}
            onClick={() => setMixerOpen(!mixerOpen)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-medium transition ${
              mixerOpen
                ? 'border-[#2d8cff]/60 bg-[#2d8cff]/20 text-sky-200'
                : 'border-white/12 bg-white/5 text-neutral-100 hover:bg-white/10'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mixer</span>
            {transposeSemitones !== 0 && (
              <span className="rounded bg-[#2d8cff]/30 px-1 font-mono text-[10px] text-sky-100">
                {transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones}st
              </span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={showDiagnostics}
            aria-label="Toggle real-time diagnostics"
            title="Diagnostics"
            onClick={() => setShowDiagnostics(!showDiagnostics)}
            className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-xl border transition ${
              showDiagnostics
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-white/10 bg-[#141518] text-neutral-300 hover:bg-white/5'
            }`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* On-demand Speed Trainer disclosure */}
      {trainerOpen && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-400/30 bg-purple-950/30 px-3 py-2 text-[11px]">
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-purple-200">
              <input
                type="checkbox"
                checked={speedTrainer.enabled}
                onChange={(e) => onSpeedTrainerToggle(e.target.checked)}
                className="h-3.5 w-3.5 accent-purple-400"
              />
              <span>Speed Trainer</span>
            </label>
            {!hasLoop && <span className="text-amber-300">Set Loop A-B on the timeline first</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 font-mono text-neutral-200">
            <label className="flex items-center gap-1">
              <span className="text-neutral-400">Start</span>
              <input
                type="number"
                min={25}
                max={145}
                step={5}
                value={Math.round(speedTrainer.startSpeed * 100)}
                onChange={(e) =>
                  updateSpeedTrainer({
                    startSpeed: Math.max(0.25, Math.min(1.45, Number(e.target.value) / 100)),
                  })
                }
                className="w-12 rounded border border-white/15 bg-[#141518] px-1 py-0.5 text-right text-white"
              />
              <span>%</span>
            </label>

            <label className="flex items-center gap-1">
              <span className="text-neutral-400">Target</span>
              <input
                type="number"
                min={30}
                max={150}
                step={5}
                value={Math.round(speedTrainer.targetSpeed * 100)}
                onChange={(e) =>
                  updateSpeedTrainer({
                    targetSpeed: Math.max(0.3, Math.min(1.5, Number(e.target.value) / 100)),
                  })
                }
                className="w-12 rounded border border-white/15 bg-[#141518] px-1 py-0.5 text-right text-white"
              />
              <span>%</span>
            </label>

            <label className="flex items-center gap-1">
              <span className="text-neutral-400">+Step</span>
              <input
                type="number"
                min={1}
                max={25}
                step={1}
                value={Math.round(speedTrainer.step * 100)}
                onChange={(e) =>
                  updateSpeedTrainer({
                    step: Math.max(0.01, Math.min(0.25, Number(e.target.value) / 100)),
                  })
                }
                className="w-10 rounded border border-white/15 bg-[#141518] px-1 py-0.5 text-right text-white"
              />
              <span>%</span>
            </label>

            <label className="flex items-center gap-1">
              <span className="text-neutral-400">Every</span>
              <input
                type="number"
                min={1}
                max={8}
                step={1}
                value={speedTrainer.everyLoops}
                onChange={(e) =>
                  updateSpeedTrainer({
                    everyLoops: Math.max(1, Math.min(8, Number(e.target.value) || 1)),
                  })
                }
                className="w-9 rounded border border-white/15 bg-[#141518] px-1 py-0.5 text-right text-white"
              />
              <span>loops</span>
            </label>

            {speedTrainer.enabled && (
              <span className="rounded bg-purple-500/25 px-1.5 py-0.5 text-purple-100">
                #{speedTrainer.completedLoops}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
