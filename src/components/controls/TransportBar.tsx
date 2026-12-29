import { useEffect, useRef, useState } from 'react';
import {
  FolderClock,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  Sliders,
  SlidersHorizontal,
  Square,
  Timer,
  TrendingUp,
} from 'lucide-react';
import { findTuningPresetById } from '../../core/music/TuningRemapper';
import { subscribeFrame } from '../../store/frameScheduler';
import { playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';

interface TransportBarProps {
  disabled: boolean;
  hasExternalAudio: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onSpeedChange: (speed: number) => void;
  onMetronomeToggle: (enabled: boolean) => void;
  onCountInToggle: (enabled: boolean) => void;
  onSpeedTrainerToggle: (enabled: boolean) => void;
  onOpenLibrary: () => void;
}

const SPEED_PRESETS = [0.5, 0.75, 1.0] as const;

export function TransportBar({
  disabled,
  hasExternalAudio,
  onPlayPause,
  onStop,
  onToggleLoop,
  onSpeedChange,
  onMetronomeToggle,
  onCountInToggle,
  onSpeedTrainerToggle,
  onOpenLibrary,
}: TransportBarProps) {
  const [trainerOpen, setTrainerOpen] = useState(false);

  const status = useAppStore((s) => s.status);
  const metadata = useAppStore((s) => s.metadata);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const metronomeEnabled = useAppStore((s) => s.metronomeEnabled);
  const countInEnabled = useAppStore((s) => s.countInEnabled);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const speedTrainer = useAppStore((s) => s.speedTrainer);
  const updateSpeedTrainer = useAppStore((s) => s.updateSpeedTrainer);
  const mixerOpen = useAppStore((s) => s.mixerOpen);
  const setMixerOpen = useAppStore((s) => s.setMixerOpen);
  const tuningOpen = useAppStore((s) => s.tuningOpen);
  const setTuningOpen = useAppStore((s) => s.setTuningOpen);
  const showChords = useAppStore((s) => s.showChords);
  const setShowChords = useAppStore((s) => s.setShowChords);
  const tuningMode = useAppStore((s) => s.tuningMode);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);
  const audioEngineActive = useAppStore((s) => s.audioEngineActive);

  const beatDotsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let lastTick = 0;
    let lastBeat = -1;
    let lastTotal = -1;
    let lastPlaying = false;

    return subscribeFrame((frame) => {
      if (frame.now - lastTick < 50) return;
      lastTick = frame.now;
      const container = beatDotsRef.current;
      if (!container) return;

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
            dot.className = 'h-1.5 w-1.5 rounded-full bg-white/15';
            container.appendChild(dot);
          }
        }

        for (let i = 0; i < count; i++) {
          const dot = container.children[i] as HTMLElement | undefined;
          if (!dot) continue;
          const isActive = isPlaying && i === currentBeatInMeasure;
          if (isActive && i === 0) {
            dot.className = 'h-1.5 w-1.5 rounded-full bg-amber-400';
          } else if (isActive) {
            dot.className = 'h-1.5 w-1.5 rounded-full bg-[#3b82f6]';
          } else {
            dot.className = 'h-1.5 w-1.5 rounded-full bg-white/15';
          }
        }
      }
    }, 250);
  }, []);

  const isPlaying = status === 'playing';
  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const baseBpm = metadata?.tempo ?? 0;
  const effectiveBpm = baseBpm > 0 ? Math.round(baseBpm * playbackSpeed) : 0;
  const speedPct = Math.round(playbackSpeed * 100);

  const hasTuningOverride = tuningMode !== 'original' || transposeSemitones !== 0;
  const activePresetLabel = targetTuningPresetId
    ? findTuningPresetById(targetTuningPresetId)?.shortLabel
    : null;
  const tuningBadgeText =
    activePresetLabel ??
    (transposeSemitones !== 0
      ? `${transposeSemitones > 0 ? '+' : ''}${transposeSemitones}st`
      : null);

  return (
    <div
      role="toolbar"
      aria-label="Studio playback and practice console"
      className="relative bg-[#16181c] px-3.5 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* LEFT ZONE: Transport + Loop/Clip Toggle + Beat Pulse */}
        <div role="group" aria-label="Transport" className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={onPlayPause}
            aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#3b82f6] px-3.5 text-xs font-semibold text-white transition hover:bg-[#4f8ff7] disabled:cursor-not-allowed disabled:bg-white/8 disabled:text-white/30"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            )}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={onStop}
            aria-label="Stop playback"
            title="Stop"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/8 bg-[#1d2026] text-neutral-300 transition hover:bg-[#262a33] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Square className="h-3 w-3 fill-current" aria-hidden="true" />
          </button>

          {/* Dedicated Loop / Clip On-Off Toggle */}
          <button
            type="button"
            disabled={disabled}
            aria-pressed={hasLoop}
            onClick={onToggleLoop}
            title={
              hasLoop
                ? `Disable Clip Loop (Bars ${loopStartMeasure + 1}–${loopEndMeasure + 1})`
                : 'Enable Clip Loop (A–B)'
            }
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
              hasLoop
                ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-blue-100'
                : 'border-white/8 bg-[#1d2026] text-neutral-300 hover:bg-[#262a33] hover:text-white'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clip</span>
            {hasLoop && (
              <span className="rounded bg-[#3b82f6]/30 px-1 font-mono text-[10px] text-white tabular-nums">
                {loopStartMeasure + 1}–{loopEndMeasure + 1}
              </span>
            )}
          </button>

          {/* Compact Beat Pulse */}
          <div
            className="hidden h-8 items-center rounded-lg border border-white/6 bg-[#111215] px-2.5 sm:flex"
            title="Beat pulse"
          >
            <div ref={beatDotsRef} className="flex items-center gap-1.5" />
          </div>
        </div>

        {/* CENTER ZONE: Tempo BPM Readout + Speed + Metronome / Count-In / Trainer */}
        <div
          role="group"
          aria-label="Tempo and timing"
          className="flex flex-wrap items-center gap-2"
        >
          {/* Live Tempo / BPM Display */}
          <div
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/8 bg-[#111215] px-2.5 font-mono tabular-nums"
            title={
              baseBpm > 0
                ? `Current tempo: ${effectiveBpm} BPM (original ${baseBpm} BPM)`
                : 'Song tempo'
            }
          >
            <span className="text-xs font-semibold text-white">
              {effectiveBpm > 0 ? effectiveBpm : '—'}
            </span>
            <span className="text-[10px] font-medium text-neutral-500">BPM</span>
            {baseBpm > 0 && speedPct !== 100 && (
              <span className="text-[10px] text-neutral-500">({baseBpm})</span>
            )}
          </div>

          {/* Speed Control */}
          <div className="flex h-8 items-center gap-0.5 rounded-lg border border-white/8 bg-[#111215] px-1">
            <button
              type="button"
              disabled={disabled || playbackSpeed <= 0.25}
              onClick={() => onSpeedChange(Math.max(0.25, playbackSpeed - 0.05))}
              aria-label="Decrease speed 5%"
              className="flex h-6 w-6 items-center justify-center rounded text-neutral-400 transition hover:bg-white/8 hover:text-white disabled:opacity-30"
            >
              <Minus className="h-3 w-3" aria-hidden="true" />
            </button>

            <div className="hidden items-center gap-0.5 xl:flex">
              {SPEED_PRESETS.map((preset) => {
                const active = Math.abs(playbackSpeed - preset) < 0.01;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => onSpeedChange(preset)}
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums transition ${
                      active
                        ? 'bg-white/12 text-white'
                        : 'text-neutral-500 hover:bg-white/6 hover:text-neutral-200'
                    }`}
                  >
                    {Math.round(preset * 100)}%
                  </button>
                );
              })}
            </div>

            <input
              type="range"
              min={25}
              max={150}
              step={5}
              disabled={disabled}
              value={speedPct}
              onChange={(e) => onSpeedChange(Number(e.target.value) / 100)}
              aria-label="Playback speed percentage"
              className="mx-1 h-1 w-16 accent-[#3b82f6]"
            />

            <span className="w-8 text-center font-mono text-[11px] font-medium text-neutral-200 tabular-nums">
              {speedPct}%
            </span>

            <button
              type="button"
              disabled={disabled || playbackSpeed >= 1.5}
              onClick={() => onSpeedChange(Math.min(1.5, playbackSpeed + 0.05))}
              aria-label="Increase speed 5%"
              className="flex h-6 w-6 items-center justify-center rounded text-neutral-400 transition hover:bg-white/8 hover:text-white disabled:opacity-30"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          {/* Metronome / Count-In / Speed Trainer segmented group */}
          <div className="flex h-8 items-center rounded-lg border border-white/8 bg-[#111215] p-0.5">
            <button
              type="button"
              disabled={disabled}
              aria-pressed={metronomeEnabled}
              onClick={() => onMetronomeToggle(!metronomeEnabled)}
              title="Metronome"
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition disabled:opacity-35 ${
                metronomeEnabled
                  ? 'bg-white/14 text-white'
                  : 'text-neutral-400 hover:bg-white/6 hover:text-neutral-200'
              }`}
            >
              <Timer className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Click</span>
            </button>

            <button
              type="button"
              disabled={disabled}
              aria-pressed={countInEnabled}
              onClick={() => onCountInToggle(!countInEnabled)}
              title="Count-in (1 bar)"
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition disabled:opacity-35 ${
                countInEnabled
                  ? 'bg-white/14 text-white'
                  : 'text-neutral-400 hover:bg-white/6 hover:text-neutral-200'
              }`}
            >
              <span className="font-mono text-[10px]">1-2-3-4</span>
            </button>

            <button
              type="button"
              disabled={disabled}
              aria-pressed={trainerOpen || speedTrainer.enabled}
              onClick={() => setTrainerOpen((prev) => !prev)}
              title="Speed Trainer"
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition disabled:opacity-35 ${
                speedTrainer.enabled
                  ? 'bg-[#3b82f6]/25 text-blue-100'
                  : trainerOpen
                    ? 'bg-white/12 text-white'
                    : 'text-neutral-400 hover:bg-white/6 hover:text-neutral-200'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Trainer</span>
            </button>
          </div>
        </div>

        {/* RIGHT ZONE: Chords Toggle · Dedicated Tuning · Mixer · Library Studio Panels */}
        <div role="group" aria-label="Studio panels" className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={showChords}
            onClick={() => setShowChords(!showChords)}
            title="Show/hide chord diagram overlay"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
              showChords
                ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                : 'border-white/8 bg-[#1d2026] text-neutral-300 hover:bg-[#262a33] hover:text-white'
            }`}
          >
            <span>Chords</span>
          </button>

          <button
            type="button"
            aria-pressed={tuningOpen}
            onClick={() => setTuningOpen(!tuningOpen)}
            title="Tuning & Pitch Shift"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              tuningOpen
                ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                : hasTuningOverride
                  ? 'border-amber-400/40 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20'
                  : 'border-white/8 bg-[#1d2026] text-neutral-200 hover:bg-[#262a33] hover:text-white'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tuning</span>
            {tuningBadgeText && (
              <span className="rounded bg-black/30 px-1 font-mono text-[10px] tabular-nums">
                {tuningBadgeText}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={mixerOpen}
            onClick={() => setMixerOpen(!mixerOpen)}
            title="Band Mixer, Hybrid WASM DSP & SoundFont"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              mixerOpen
                ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                : 'border-white/8 bg-[#1d2026] text-neutral-200 hover:bg-[#262a33] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mixer</span>
            {(audioEngineActive === 'nam-studio' || audioEngineActive === 'eco-ir') && (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {audioEngineActive === 'nam-studio' ? 'NAM' : 'IR'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenLibrary}
            title="Songs, Saved Clips & Audio Sync"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              hasExternalAudio
                ? 'border-[#3b82f6]/50 bg-[#3b82f6]/15 text-blue-100'
                : 'border-white/8 bg-[#1d2026] text-neutral-200 hover:bg-[#262a33] hover:text-white'
            }`}
          >
            <FolderClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Library</span>
          </button>
        </div>
      </div>

      {/* Inline Speed Trainer Disclosure */}
      {trainerOpen && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#111215] px-3 py-2 text-[11px]">
          <div className="flex items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-neutral-200">
              <input
                type="checkbox"
                checked={speedTrainer.enabled}
                onChange={(e) => onSpeedTrainerToggle(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#3b82f6]"
              />
              <span>Auto-increment speed</span>
            </label>
            {!hasLoop && <span className="text-amber-300/90">Enable Clip loop first</span>}
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-neutral-300 tabular-nums">
            <label className="flex items-center gap-1">
              <span className="text-neutral-500">Start</span>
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
                className="w-12 rounded border border-white/10 bg-[#16181c] px-1.5 py-0.5 text-right text-white"
              />
              <span>%</span>
            </label>

            <label className="flex items-center gap-1">
              <span className="text-neutral-500">Target</span>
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
                className="w-12 rounded border border-white/10 bg-[#16181c] px-1.5 py-0.5 text-right text-white"
              />
              <span>%</span>
            </label>

            <label className="flex items-center gap-1">
              <span className="text-neutral-500">+Step</span>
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
                className="w-10 rounded border border-white/10 bg-[#16181c] px-1.5 py-0.5 text-right text-white"
              />
              <span>%</span>
            </label>

            <label className="flex items-center gap-1">
              <span className="text-neutral-500">Every</span>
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
                className="w-9 rounded border border-white/10 bg-[#16181c] px-1.5 py-0.5 text-right text-white"
              />
              <span>loops</span>
            </label>

            {speedTrainer.enabled && (
              <span className="rounded bg-[#3b82f6]/20 px-1.5 py-0.5 text-blue-200">
                #{speedTrainer.completedLoops}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
