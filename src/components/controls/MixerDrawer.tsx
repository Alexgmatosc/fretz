import { useRef } from 'react';
import {
  ArrowUpDown,
  Layers,
  Minus,
  Music2,
  Plus,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ACCEPTED_SOUNDFONT_EXTENSIONS, BUILT_IN_SOUNDFONTS } from '../../core/engine/soundFonts';
import { formatTuningSummary } from '../../core/music/TuningHelper';
import { getTuningPresetsForTrack, type TuningMode } from '../../core/music/TuningRemapper';
import { useAppStore } from '../../store/useAppStore';

interface MixerDrawerProps {
  onSelectTrack: (trackIndex: number) => void;
  onToggleMute: (trackIndex: number, isMuted: boolean) => void;
  onToggleSolo: (trackIndex: number, isSolo: boolean) => void;
  onVolumeChange: (trackIndex: number, volume: number) => void;
  onTransposeChange: (semitones: number) => void;
  onTuningChange: (presetId: string | null, mode: TuningMode) => void;
  onSelectBuiltInSoundFont: (soundFontId: string) => void;
  onLoadCustomSoundFont: (file: File, append: boolean) => void;
  onResetSoundFontLayers: () => void;
}

export function MixerDrawer({
  onSelectTrack,
  onToggleMute,
  onToggleSolo,
  onVolumeChange,
  onTransposeChange,
  onTuningChange,
  onSelectBuiltInSoundFont,
  onLoadCustomSoundFont,
  onResetSoundFontLayers,
}: MixerDrawerProps) {
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const layerInputRef = useRef<HTMLInputElement>(null);

  const mixerOpen = useAppStore((s) => s.mixerOpen);
  const setMixerOpen = useAppStore((s) => s.setMixerOpen);
  const tracks = useAppStore((s) => s.tracks);
  const selectedTrackIndex = useAppStore((s) => s.selectedTrackIndex);
  const noteCountByTrack = useAppStore((s) => s.noteCountByTrack);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);
  const tuningMode = useAppStore((s) => s.tuningMode);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const octaveShiftedCount = useAppStore((s) => s.octaveShiftedCount);
  const activeSoundFontId = useAppStore((s) => s.activeSoundFontId);
  const activeSoundFontLabel = useAppStore((s) => s.activeSoundFontLabel);
  const soundFontReady = useAppStore((s) => s.soundFontReady);
  const soundFontProgress = useAppStore((s) => s.soundFontProgress);
  const layeredSoundFonts = useAppStore((s) => s.layeredSoundFonts);

  if (!mixerOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#18191d] shadow-2xl"
        role="dialog"
        aria-label="Multitrack Mixer and SoundFont Engine"
      >
        <input
          ref={replaceInputRef}
          type="file"
          accept={ACCEPTED_SOUNDFONT_EXTENSIONS.join(',')}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onLoadCustomSoundFont(file, false);
            e.target.value = '';
          }}
        />
        <input
          ref={layerInputRef}
          type="file"
          accept={ACCEPTED_SOUNDFONT_EXTENSIONS.join(',')}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onLoadCustomSoundFont(file, true);
            e.target.value = '';
          }}
        />

        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-white uppercase">
              Band Mixer &amp; Audio Engine
            </h2>
            <p className="text-xs text-neutral-400">
              Switch SoundFont libraries, transpose pitch, or solo/mute tracks
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMixerOpen(false)}
            aria-label="Close mixer"
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* SoundFont Library Selector */}
          <div className="border-b border-white/10 bg-[#141518]/70 px-5 py-4">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Music2 className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span className="text-xs font-semibold tracking-wider text-neutral-200 uppercase">
                  SoundFont Library
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-neutral-300">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    soundFontReady ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'
                  }`}
                />
                {soundFontReady ? activeSoundFontLabel : `Loading ${soundFontProgress}%`}
              </span>
            </div>

            <div className="space-y-1.5">
              {BUILT_IN_SOUNDFONTS.map((sf) => {
                const isActive = activeSoundFontId === sf.id;
                return (
                  <button
                    key={sf.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelectBuiltInSoundFont(sf.id)}
                    className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                      isActive
                        ? 'border-amber-400/60 bg-amber-500/12'
                        : 'border-white/10 bg-[#1c1e23] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{sf.name}</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-neutral-300">
                        {sf.sizeLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-neutral-400">{sf.description}</p>
                  </button>
                );
              })}

              {activeSoundFontId === 'custom' && (
                <div className="rounded-xl border border-sky-400/50 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
                  Active custom bank:{' '}
                  <span className="font-mono font-semibold">{activeSoundFontLabel}</span>
                </div>
              )}
            </div>

            {/* Custom .sf2 / .sf3 upload & layer controls */}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => replaceInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-neutral-100 transition hover:bg-white/10"
              >
                <Upload className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>Load .sf2 / .sf3</span>
              </button>

              <button
                type="button"
                onClick={() => layerInputRef.current?.click()}
                title="Overlay a specialized guitar or drum SoundFont on top of the active bank"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-neutral-100 transition hover:bg-white/10"
              >
                <Layers className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span>Layer SoundFont</span>
              </button>
            </div>

            {layeredSoundFonts.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-neutral-400">Layers:</span>
                {layeredSoundFonts.map((layer, idx) => (
                  <span
                    key={`${layer}-${idx}`}
                    className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-200"
                  >
                    +{layer}
                  </span>
                ))}
                <button
                  type="button"
                  onClick={onResetSoundFontLayers}
                  className="ml-auto inline-flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>
            )}

            <p className="mt-2 text-[10px] text-neutral-500">
              Tip: You can also drop any local <code className="text-neutral-300">.sf2</code> /{' '}
              <code className="text-neutral-300">.sf3</code> (e.g. MuseScore_General, FluidR3_GM,
              Timbres of Heaven) anywhere onto the app to test it live.
            </p>
          </div>

          {/* Tuning Interpolation & Pitch Shift */}
          <div className="border-b border-white/10 bg-[#1c1e23]/40 px-5 py-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ArrowUpDown className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span className="text-xs font-semibold tracking-wider text-neutral-200 uppercase">
                  Tuning &amp; Pitch Interpolation
                </span>
              </div>
              {tuningMode !== 'original' && (
                <button
                  type="button"
                  onClick={() => onTuningChange(null, 'original')}
                  className="inline-flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {tracks.length > 0 &&
              (() => {
                const activeTrack = tracks.find((t) => t.index === selectedTrackIndex);
                const isBass = activeTrack?.instrument === 'Bass';
                const presets = getTuningPresetsForTrack(Boolean(isBass));
                const origLabel = activeTrack
                  ? formatTuningSummary(activeTrack.tuning, activeTrack.stringCount)
                  : 'E A D G B e';

                return (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-neutral-400">Song Original Tuning</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-neutral-200">
                        {origLabel}
                      </span>
                    </div>

                    {/* Target Tuning Dropdown */}
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor="target-tuning-select"
                        className="shrink-0 text-[11px] text-neutral-400"
                      >
                        My Guitar:
                      </label>
                      <select
                        id="target-tuning-select"
                        value={targetTuningPresetId ?? '__original__'}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__original__') {
                            onTuningChange(null, 'original');
                          } else {
                            const nextMode: TuningMode =
                              tuningMode === 'original' ? 'remap-frets' : tuningMode;
                            onTuningChange(val, nextMode);
                          }
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-white/12 bg-[#141518] px-2.5 py-1.5 text-xs font-medium text-white focus:border-sky-400 focus:outline-none"
                      >
                        <option value="__original__">Original ({origLabel})</option>
                        {presets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 2-Mode Segmented Control when a target tuning is selected */}
                    {targetTuningPresetId && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          aria-pressed={tuningMode === 'shift-pitch'}
                          onClick={() => onTuningChange(targetTuningPresetId, 'shift-pitch')}
                          className={`rounded-xl border px-2.5 py-2 text-left transition ${
                            tuningMode === 'shift-pitch'
                              ? 'border-amber-400/60 bg-amber-500/15 text-amber-100'
                              : 'border-white/10 bg-[#141518] text-neutral-400 hover:text-neutral-200'
                          }`}
                        >
                          <div className="text-[11px] font-semibold">Same Frets · Shift Pitch</div>
                          <div className="mt-0.5 text-[10px] opacity-80">
                            Mismas posiciones, cambia el tono del audio
                          </div>
                        </button>

                        <button
                          type="button"
                          aria-pressed={tuningMode === 'remap-frets'}
                          onClick={() => onTuningChange(targetTuningPresetId, 'remap-frets')}
                          className={`rounded-xl border px-2.5 py-2 text-left transition ${
                            tuningMode === 'remap-frets'
                              ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                              : 'border-white/10 bg-[#141518] text-neutral-400 hover:text-neutral-200'
                          }`}
                        >
                          <div className="text-[11px] font-semibold">Original Pitch · Remap</div>
                          <div className="mt-0.5 text-[10px] opacity-80">
                            Sonido original, recalcula trastes (+1 oct si falta)
                          </div>
                        </button>
                      </div>
                    )}

                    {tuningMode === 'remap-frets' && (
                      <div className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-200">
                        Frets remapped to target tuning
                        {octaveShiftedCount > 0
                          ? ` · ${octaveShiftedCount} out-of-range notes shifted +1 oct`
                          : ' · all notes fit natively'}
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Fine Manual Pitch Shift (±12 st) */}
            <div className="flex items-center justify-between border-t border-white/8 pt-2.5">
              <div>
                <div className="text-[11px] font-medium text-neutral-300">
                  Manual Audio Pitch Shift
                </div>
                <div className="text-[10px] text-neutral-500">Fine-tune audio pitch (±12 st)</div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={transposeSemitones <= -12 || tracks.length === 0}
                  onClick={() => onTransposeChange(transposeSemitones - 1)}
                  aria-label="Transpose down one semitone"
                  className="rounded-lg border border-white/12 bg-white/5 p-1.5 text-neutral-200 hover:bg-white/10 disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-12 text-center font-mono text-xs font-semibold text-sky-300">
                  {transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones} st
                </span>
                <button
                  type="button"
                  disabled={transposeSemitones >= 12 || tracks.length === 0}
                  onClick={() => onTransposeChange(transposeSemitones + 1)}
                  aria-label="Transpose up one semitone"
                  className="rounded-lg border border-white/12 bg-white/5 p-1.5 text-neutral-200 hover:bg-white/10 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                {transposeSemitones !== 0 && (
                  <button
                    type="button"
                    onClick={() => onTransposeChange(0)}
                    title="Reset transpose"
                    className="ml-1 rounded-lg border border-white/12 bg-white/5 p-1.5 text-neutral-400 hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Track strips */}
          <div className="space-y-2.5 px-5 py-4">
            {tracks.length === 0 ? (
              <p className="py-4 text-center text-xs text-neutral-500">
                Open a Guitar Pro file to mix individual band tracks.
              </p>
            ) : (
              tracks.map((track) => {
                const isSelected = track.index === selectedTrackIndex;
                const noteCount = noteCountByTrack[track.index] ?? 0;
                const tuningLabel = formatTuningSummary(track.tuning, track.stringCount);

                return (
                  <div
                    key={track.index}
                    className={`rounded-xl border p-3.5 transition ${
                      isSelected
                        ? 'border-[#2d8cff]/60 bg-[#2d8cff]/10'
                        : 'border-white/10 bg-[#1c1e23] hover:border-white/20'
                    }`}
                  >
                    <div className="mb-2.5 flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectTrack(track.index)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-white">
                            {track.name}
                          </span>
                          {isSelected && (
                            <span className="rounded bg-[#2d8cff]/25 px-1.5 py-0.5 text-[10px] font-medium text-sky-200">
                              Visual
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-neutral-400">
                          {track.instrument} · {track.stringCount} str ({tuningLabel}) · {noteCount}{' '}
                          notes
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={track.isMuted}
                          onClick={() => onToggleMute(track.index, !track.isMuted)}
                          title={track.isMuted ? 'Unmute' : 'Mute'}
                          className={`rounded-lg px-2 py-1 font-mono text-xs font-bold transition ${
                            track.isMuted
                              ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/50'
                              : 'bg-white/5 text-neutral-400 hover:text-neutral-100'
                          }`}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          aria-pressed={track.isSolo}
                          onClick={() => onToggleSolo(track.index, !track.isSolo)}
                          title={track.isSolo ? 'Disable Solo' : 'Solo'}
                          className={`rounded-lg px-2 py-1 font-mono text-xs font-bold transition ${
                            track.isSolo
                              ? 'bg-amber-500/25 text-amber-300 ring-1 ring-amber-500/50'
                              : 'bg-white/5 text-neutral-400 hover:text-neutral-100'
                          }`}
                        >
                          S
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      {track.isMuted || track.volume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5 text-neutral-500" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-neutral-400" />
                      )}
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(track.volume * 100)}
                        onChange={(e) => onVolumeChange(track.index, Number(e.target.value) / 100)}
                        aria-label={`${track.name} volume`}
                        className="h-1.5 flex-1 accent-[#2d8cff]"
                      />
                      <span className="w-9 text-right font-mono text-[11px] text-neutral-400">
                        {Math.round(track.volume * 100)}%
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
