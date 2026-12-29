import { useRef } from 'react';
import {
  Cpu,
  Layers,
  Music2,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { DSP_PROFILES, getDspProfileMeta } from '../../core/audio/DspProfileSelector';
import type { AudioEngineMode, DspProfileOverride } from '../../core/audio/types';
import { ACCEPTED_SOUNDFONT_EXTENSIONS, BUILT_IN_SOUNDFONTS } from '../../core/engine/soundFonts';
import { formatTuningSummary } from '../../core/music/TuningHelper';
import { useAppStore } from '../../store/useAppStore';

interface MixerDrawerProps {
  onSelectTrack: (trackIndex: number) => void;
  onToggleMute: (trackIndex: number, isMuted: boolean) => void;
  onToggleSolo: (trackIndex: number, isSolo: boolean) => void;
  onVolumeChange: (trackIndex: number, volume: number) => void;
  onSelectBuiltInSoundFont: (soundFontId: string) => void;
  onLoadCustomSoundFont: (file: File, append: boolean) => void;
  onResetSoundFontLayers: () => void;
  onAudioEngineModeChange: (mode: AudioEngineMode) => void;
  onDspProfileOverrideChange: (override: DspProfileOverride) => void;
}

export function MixerDrawer({
  onSelectTrack,
  onToggleMute,
  onToggleSolo,
  onVolumeChange,
  onSelectBuiltInSoundFont,
  onLoadCustomSoundFont,
  onResetSoundFontLayers,
  onAudioEngineModeChange,
  onDspProfileOverrideChange,
}: MixerDrawerProps) {
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const layerInputRef = useRef<HTMLInputElement>(null);

  const mixerOpen = useAppStore((s) => s.mixerOpen);
  const setMixerOpen = useAppStore((s) => s.setMixerOpen);
  const tracks = useAppStore((s) => s.tracks);
  const selectedTrackIndex = useAppStore((s) => s.selectedTrackIndex);
  const noteCountByTrack = useAppStore((s) => s.noteCountByTrack);
  const activeSoundFontId = useAppStore((s) => s.activeSoundFontId);
  const activeSoundFontLabel = useAppStore((s) => s.activeSoundFontLabel);
  const soundFontReady = useAppStore((s) => s.soundFontReady);
  const soundFontProgress = useAppStore((s) => s.soundFontProgress);
  const layeredSoundFonts = useAppStore((s) => s.layeredSoundFonts);
  const audioEnginePreferred = useAppStore((s) => s.audioEnginePreferred);
  const audioEngineActive = useAppStore((s) => s.audioEngineActive);
  const audioEngineStatus = useAppStore((s) => s.audioEngineStatus);
  const audioEngineFallbackReason = useAppStore((s) => s.audioEngineFallbackReason);
  const wasmInsertAttached = useAppStore((s) => s.wasmInsertAttached);
  const dspProfileOverride = useAppStore((s) => s.dspProfileOverride);
  const detectedDspProfile = useAppStore((s) => s.detectedDspProfile);
  const activeDspProfile = useAppStore((s) => s.activeDspProfile);
  const audioTelemetry = useAppStore((s) => s.audioTelemetry);

  const isRealEngineActive =
    audioEngineActive === 'nam-studio' ||
    audioEngineActive === 'eco-ir' ||
    audioEngineActive === 'hybrid-wasm';
  const detectedMeta = getDspProfileMeta(detectedDspProfile);
  const activeMeta = getDspProfileMeta(activeDspProfile);

  if (!mixerOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={() => setMixerOpen(false)}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-white/8 bg-[#16181c] shadow-2xl"
        role="dialog"
        aria-label="Band Mixer and SoundFont Engine"
        onClick={(e) => e.stopPropagation()}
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

        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-neutral-300" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Mixer &amp; SoundFont</h2>
          </div>
          <button
            type="button"
            onClick={() => setMixerOpen(false)}
            aria-label="Close mixer"
            className="rounded-md p-1.5 text-neutral-400 transition hover:bg-white/6 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-white/8 overflow-y-auto">
          {/* Hybrid WASM Audio Engine & Dynamic DSP Profiles */}
          <section className="space-y-3 px-5 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                <span className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                  Audio Engine &amp; DSP
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                  isRealEngineActive
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                    : audioEngineStatus === 'initializing'
                      ? 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/30'
                      : 'bg-white/6 text-neutral-300 ring-1 ring-white/10'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isRealEngineActive
                      ? 'bg-emerald-400'
                      : audioEngineStatus === 'initializing'
                        ? 'animate-pulse bg-amber-400'
                        : 'bg-neutral-400'
                  }`}
                />
                {audioEngineActive === 'nam-studio'
                  ? wasmInsertAttached
                    ? 'NAM Studio Active'
                    : 'NAM Studio Ready'
                  : audioEngineActive === 'eco-ir'
                    ? wasmInsertAttached
                      ? 'Eco Real IR Active'
                      : 'Eco Real IR Ready'
                    : audioEngineStatus === 'initializing'
                      ? 'Initializing'
                      : audioEngineStatus === 'fallback'
                        ? 'Native Fallback'
                        : 'Native SoundFont'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#111215] p-1">
              <button
                type="button"
                aria-pressed={audioEnginePreferred === 'nam-studio'}
                onClick={() => onAudioEngineModeChange('nam-studio')}
                className={`rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                  audioEnginePreferred === 'nam-studio'
                    ? 'bg-[#3b82f6] text-white shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                NAM Studio
              </button>
              <button
                type="button"
                aria-pressed={audioEnginePreferred === 'eco-ir'}
                onClick={() => onAudioEngineModeChange('eco-ir')}
                className={`rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                  audioEnginePreferred === 'eco-ir'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                Eco IR
              </button>
              <button
                type="button"
                aria-pressed={audioEnginePreferred === 'native-fallback'}
                onClick={() => onAudioEngineModeChange('native-fallback')}
                className={`rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                  audioEnginePreferred === 'native-fallback'
                    ? 'bg-[#2a2f38] text-white shadow-sm'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                SoundFont
              </button>
            </div>

            {audioEngineFallbackReason && (
              <p className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[10px] leading-snug text-amber-200">
                Transparent fallback active: {audioEngineFallbackReason}
              </p>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="dsp-profile-select"
                  className="text-[11px] font-medium text-neutral-300"
                >
                  DSP Profile
                </label>
                <span className="font-mono text-[10px] text-neutral-500">
                  {dspProfileOverride === 'auto'
                    ? `Auto: ${detectedMeta.shortLabel}`
                    : activeMeta.shortLabel}
                </span>
              </div>
              <select
                id="dsp-profile-select"
                value={dspProfileOverride}
                onChange={(e) => onDspProfileOverrideChange(e.target.value as DspProfileOverride)}
                className="h-8 w-full rounded-lg border border-white/10 bg-[#111215] px-2.5 text-xs text-neutral-100 focus:border-[#3b82f6] focus:outline-none"
              >
                <option value="auto" className="bg-[#16181c]">
                  Auto ({detectedMeta.label})
                </option>
                {DSP_PROFILES.map((profile) => (
                  <option key={profile.id} value={profile.id} className="bg-[#16181c]">
                    {profile.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-neutral-500">{activeMeta.description}</p>
            </div>

            {isRealEngineActive && (
              <div className="space-y-1.5">
                {audioTelemetry.ampModelName && (
                  <div className="flex items-center justify-between rounded-md border border-white/6 bg-[#111215] px-2.5 py-1.5 text-[10px]">
                    <span className="truncate font-medium text-neutral-200">
                      {audioTelemetry.ampModelName}
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-neutral-400">
                      {audioTelemetry.irName}
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="rounded-md border border-white/6 bg-[#111215] px-2 py-1.5 text-center">
                    <div className="font-mono text-[10px] font-semibold text-white tabular-nums">
                      {audioTelemetry.estimatedLatencyMs.toFixed(1)} ms
                    </div>
                    <div className="text-[9px] text-neutral-500 uppercase">Latency</div>
                  </div>
                  <div className="rounded-md border border-white/6 bg-[#111215] px-2 py-1.5 text-center">
                    <div className="font-mono text-[10px] font-semibold text-white tabular-nums">
                      {(audioTelemetry.sampleMemoryBytes / (1024 * 1024)).toFixed(1)} MB
                    </div>
                    <div className="text-[9px] text-neutral-500 uppercase">DI Cache</div>
                  </div>
                  <div className="rounded-md border border-white/6 bg-[#111215] px-2 py-1.5 text-center">
                    <div className="font-mono text-[10px] font-semibold text-white tabular-nums">
                      {audioTelemetry.activeVoices} / {audioTelemetry.cachedSampleSlots}
                    </div>
                    <div className="text-[9px] text-neutral-500 uppercase">Voices/DI</div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Track Strips */}
          <section className="space-y-2 px-5 py-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                Tracks ({tracks.length})
              </span>
            </div>

            {tracks.length === 0 ? (
              <p className="py-4 text-center text-xs text-neutral-500">
                Open a Guitar Pro file to mix tracks.
              </p>
            ) : (
              tracks.map((track) => {
                const isSelected = track.index === selectedTrackIndex;
                const noteCount = noteCountByTrack[track.index] ?? 0;
                const tuningLabel = formatTuningSummary(track.tuning, track.stringCount);

                return (
                  <div
                    key={track.index}
                    className={`rounded-lg border p-3 transition ${
                      isSelected
                        ? 'border-[#3b82f6]/60 bg-[#3b82f6]/10'
                        : 'border-white/8 bg-[#111215] hover:border-white/14'
                    }`}
                  >
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectTrack(track.index)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-white">
                            {track.name}
                          </span>
                          {isSelected && (
                            <span className="rounded bg-[#3b82f6]/25 px-1.5 py-0.5 text-[10px] font-medium text-blue-200">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-neutral-400">
                          {track.instrument} · {tuningLabel} · {noteCount} notes
                        </div>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-pressed={track.isMuted}
                          onClick={() => onToggleMute(track.index, !track.isMuted)}
                          title={track.isMuted ? 'Unmute' : 'Mute'}
                          className={`h-6 w-6 rounded font-mono text-[11px] font-bold transition ${
                            track.isMuted
                              ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-500/50'
                              : 'bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          aria-pressed={track.isSolo}
                          onClick={() => onToggleSolo(track.index, !track.isSolo)}
                          title={track.isSolo ? 'Disable Solo' : 'Solo'}
                          className={`h-6 w-6 rounded font-mono text-[11px] font-bold transition ${
                            track.isSolo
                              ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                              : 'bg-white/5 text-neutral-400 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          S
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {track.isMuted || track.volume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                      )}
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(track.volume * 100)}
                        onChange={(e) => onVolumeChange(track.index, Number(e.target.value) / 100)}
                        aria-label={`${track.name} volume`}
                        className="h-1 flex-1 accent-[#3b82f6]"
                      />
                      <span className="w-8 text-right font-mono text-[10px] text-neutral-400 tabular-nums">
                        {Math.round(track.volume * 100)}%
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </section>

          {/* SoundFont Engine */}
          <section className="space-y-3 px-5 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Music2 className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                <span className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                  SoundFont Bank
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-neutral-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    soundFontReady ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'
                  }`}
                />
                {soundFontReady ? activeSoundFontLabel : `${soundFontProgress}%`}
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
                    className={`w-full rounded-lg border px-3 py-2 text-left transition ${
                      isActive
                        ? 'border-[#3b82f6]/60 bg-[#3b82f6]/12'
                        : 'border-white/8 bg-[#111215] hover:border-white/16'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-white">{sf.name}</span>
                      <span className="font-mono text-[10px] text-neutral-400">{sf.sizeLabel}</span>
                    </div>
                  </button>
                );
              })}

              {activeSoundFontId === 'custom' && (
                <div className="rounded-lg border border-[#3b82f6]/50 bg-[#3b82f6]/10 px-3 py-2 text-xs text-blue-100">
                  Custom: <span className="font-mono font-medium">{activeSoundFontLabel}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => replaceInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#1d2026] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:bg-[#262a33]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Load .sf2 / .sf3</span>
              </button>

              <button
                type="button"
                onClick={() => layerInputRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#1d2026] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:bg-[#262a33]"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Layer Bank</span>
              </button>
            </div>

            {layeredSoundFonts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {layeredSoundFonts.map((layer, idx) => (
                  <span
                    key={`${layer}-${idx}`}
                    className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-neutral-300"
                  >
                    +{layer}
                  </span>
                ))}
                <button
                  type="button"
                  onClick={onResetSoundFontLayers}
                  className="ml-auto inline-flex items-center gap-1 text-[10px] text-neutral-400 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
