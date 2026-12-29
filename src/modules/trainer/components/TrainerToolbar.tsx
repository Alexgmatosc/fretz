import { useState } from 'react';
import { Minus, Plus, Repeat, Sliders, Timer, TrendingUp } from 'lucide-react';
import { findTuningPresetById } from '../../../core/music/TuningRemapper';
import { useAppStore } from '../../../store/useAppStore';

interface TrainerToolbarProps {
  disabled: boolean;
  onToggleLoop: () => void;
  onSpeedChange: (speed: number) => void;
  onMetronomeToggle: (enabled: boolean) => void;
  onCountInToggle: (enabled: boolean) => void;
  onSpeedTrainerToggle: (enabled: boolean) => void;
}

const SPEED_PRESETS = [0.5, 0.75, 1.0] as const;

/**
 * Trainer practice toolbar: Loop A-B (Clip), Speed slider & presets (25%-150%),
 * Metronome, Count-in, Speed Trainer disclosure, Chords toggle, and Tuning/Capo trigger.
 */
export function TrainerToolbar({
  disabled,
  onToggleLoop,
  onSpeedChange,
  onMetronomeToggle,
  onCountInToggle,
  onSpeedTrainerToggle,
}: TrainerToolbarProps) {
  const [trainerOpen, setTrainerOpen] = useState(false);

  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const metronomeEnabled = useAppStore((s) => s.metronomeEnabled);
  const countInEnabled = useAppStore((s) => s.countInEnabled);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const speedTrainer = useAppStore((s) => s.speedTrainer);
  const updateSpeedTrainer = useAppStore((s) => s.updateSpeedTrainer);
  const tuningOpen = useAppStore((s) => s.tuningOpen);
  const setTuningOpen = useAppStore((s) => s.setTuningOpen);
  const showChords = useAppStore((s) => s.showChords);
  const setShowChords = useAppStore((s) => s.setShowChords);
  const tuningMode = useAppStore((s) => s.tuningMode);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);
  const capoFret = useAppStore((s) => s.capoFret);

  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const speedPct = Math.round(playbackSpeed * 100);
  const hasTuningOverride = tuningMode !== 'original' || transposeSemitones !== 0 || capoFret > 0;
  const activePresetLabel = targetTuningPresetId
    ? findTuningPresetById(targetTuningPresetId)?.shortLabel
    : null;
  const tuningBadgeText =
    activePresetLabel ??
    (capoFret > 0
      ? `Capo ${capoFret}`
      : transposeSemitones !== 0
        ? `${transposeSemitones > 0 ? '+' : ''}${transposeSemitones}st`
        : null);

  return (
    <div
      role="toolbar"
      aria-label="Trainer practice controls"
      className="border-b border-white/6 bg-[#13151a] px-3.5 py-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* LEFT: Clip Loop + Speed Control */}
        <div className="flex flex-wrap items-center gap-2">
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
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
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

          <div className="flex h-7 items-center gap-0.5 rounded-lg border border-white/8 bg-[#111215] px-1">
            <button
              type="button"
              disabled={disabled || playbackSpeed <= 0.25}
              onClick={() => onSpeedChange(Math.max(0.25, playbackSpeed - 0.05))}
              aria-label="Decrease speed 5%"
              className="flex h-5 w-5 items-center justify-center rounded text-neutral-400 transition hover:bg-white/8 hover:text-white disabled:opacity-30"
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
              className="flex h-5 w-5 items-center justify-center rounded text-neutral-400 transition hover:bg-white/8 hover:text-white disabled:opacity-30"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* CENTER: Metronome · Count-In · Speed Trainer */}
        <div className="flex h-7 items-center rounded-lg border border-white/8 bg-[#111215] p-0.5">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={metronomeEnabled}
            onClick={() => onMetronomeToggle(!metronomeEnabled)}
            title="Metronome"
            className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition disabled:opacity-35 ${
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
            className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition disabled:opacity-35 ${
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
            className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition disabled:opacity-35 ${
              speedTrainer.enabled
                ? 'bg-[#3b82f6]/25 text-blue-100'
                : trainerOpen
                  ? 'bg-white/12 text-white'
                  : 'text-neutral-400 hover:bg-white/6 hover:text-neutral-200'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Speed Trainer</span>
          </button>
        </div>

        {/* RIGHT: Chords Toggle · Tuning & Capo */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={showChords}
            onClick={() => setShowChords(!showChords)}
            title="Show/hide chord diagram overlay"
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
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
            title="Tuning, Pitch Shift & Smart Capo"
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              tuningOpen
                ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                : hasTuningOverride
                  ? 'border-amber-400/40 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20'
                  : 'border-white/8 bg-[#1d2026] text-neutral-200 hover:bg-[#262a33] hover:text-white'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tuning & Capo</span>
            {tuningBadgeText && (
              <span className="rounded bg-black/30 px-1 font-mono text-[10px] tabular-nums">
                {tuningBadgeText}
              </span>
            )}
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
