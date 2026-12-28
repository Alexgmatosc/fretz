import { Minus, Plus, RotateCcw, Sliders, X } from 'lucide-react';
import { formatTuningSummary } from '../../core/music/TuningHelper';
import { getTuningPresetsForTrack } from '../../core/music/TuningRemapper';
import { useAppStore } from '../../store/useAppStore';

interface TuningDrawerProps {
  onTargetTuningChange: (presetId: string | null) => void;
  onTransposeChange: (semitones: number) => void;
}

export function TuningDrawer({ onTargetTuningChange, onTransposeChange }: TuningDrawerProps) {
  const tuningOpen = useAppStore((s) => s.tuningOpen);
  const setTuningOpen = useAppStore((s) => s.setTuningOpen);
  const tracks = useAppStore((s) => s.tracks);
  const selectedTrackIndex = useAppStore((s) => s.selectedTrackIndex);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const octaveShiftedCount = useAppStore((s) => s.octaveShiftedCount);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);

  if (!tuningOpen) return null;

  const activeTrack = tracks.find((t) => t.index === selectedTrackIndex);
  const isBass = activeTrack?.instrument === 'Bass';
  const presets = getTuningPresetsForTrack(Boolean(isBass));
  const originalLabel = activeTrack
    ? formatTuningSummary(activeTrack.tuning, activeTrack.stringCount)
    : 'E A D G B e';

  const hasCustomState = targetTuningPresetId !== null || transposeSemitones !== 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={() => setTuningOpen(false)}
    >
      <div
        className="flex h-full w-full max-w-sm flex-col border-l border-white/8 bg-[#16181c] shadow-2xl"
        role="dialog"
        aria-label="Tuning and Pitch"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-neutral-300" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Tuning &amp; Pitch</h2>
          </div>
          <div className="flex items-center gap-1.5">
            {hasCustomState && (
              <button
                type="button"
                onClick={() => {
                  onTargetTuningChange(null);
                  onTransposeChange(0);
                }}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-neutral-400 transition hover:bg-white/6 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setTuningOpen(false)}
              aria-label="Close tuning panel"
              className="rounded-md p-1.5 text-neutral-400 transition hover:bg-white/6 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 divide-y divide-white/8 overflow-y-auto">
          {/* 1. Target Instrument Tuning (Remap frets to play original pitch on another tuning) */}
          <section className="space-y-3.5 px-5 py-4">
            <div>
              <h3 className="text-xs font-semibold text-white">Instrument Tuning</h3>
              <p className="mt-0.5 text-[11px] text-neutral-400">
                Adapts fret positions so you can play the song in your tuning sounding as close to
                the original as possible.
              </p>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-400">Song original</span>
              <span className="rounded-md bg-[#111215] px-2 py-0.5 font-mono text-[11px] font-medium text-neutral-200 ring-1 ring-white/8">
                {originalLabel}
              </span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="studio-target-tuning"
                className="block text-[11px] font-medium text-neutral-400"
              >
                Play in tuning
              </label>
              <select
                id="studio-target-tuning"
                disabled={tracks.length === 0}
                value={targetTuningPresetId ?? '__original__'}
                onChange={(e) => {
                  const val = e.target.value;
                  onTargetTuningChange(val === '__original__' ? null : val);
                }}
                className="w-full rounded-lg border border-white/10 bg-[#111215] px-3 py-2 text-xs font-medium text-white transition focus:border-[#3b82f6] focus:outline-none disabled:opacity-40"
              >
                <option value="__original__">Original ({originalLabel})</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* 2. Song Pitch Shift (Transposes audio AND translates the new notes onto the fretboard) */}
          <section className="space-y-3.5 px-5 py-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-white">Song Pitch Shift</h3>
                <p className="mt-0.5 text-[11px] text-neutral-400">
                  Shifts the song pitch and updates all frets on the neck &amp; tab to match.
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-[#111215] px-2 py-0.5 font-mono text-xs font-semibold text-white ring-1 ring-white/8 tabular-nums">
                {transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones} st
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={transposeSemitones <= -12 || tracks.length === 0}
                onClick={() => onTransposeChange(transposeSemitones - 1)}
                aria-label="Pitch down one semitone"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#111215] text-neutral-200 transition hover:bg-[#1d2026] disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <input
                type="range"
                min={-12}
                max={12}
                step={1}
                disabled={tracks.length === 0}
                value={transposeSemitones}
                onChange={(e) => onTransposeChange(Number(e.target.value))}
                aria-label="Song pitch shift in semitones"
                className="h-1 flex-1 accent-[#3b82f6]"
              />

              <button
                type="button"
                disabled={transposeSemitones >= 12 || tracks.length === 0}
                onClick={() => onTransposeChange(transposeSemitones + 1)}
                aria-label="Pitch up one semitone"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#111215] text-neutral-200 transition hover:bg-[#1d2026] disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* Status summary when active */}
          {hasCustomState && (
            <section className="px-5 py-3.5">
              <div className="rounded-lg bg-[#111215] px-3 py-2 text-[11px] text-neutral-300 ring-1 ring-white/8">
                {octaveShiftedCount > 0
                  ? `${octaveShiftedCount} out-of-range notes automatically shifted to the next playable octave (tab + audio).`
                  : 'All notes fit natively on the fretboard with no octave jump needed.'}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
