import { Camera, Minus, Plus, X } from 'lucide-react';
import {
  INSTRUMENT_PRESET_LIST,
  type CameraPresetId,
  type InstrumentModelId,
} from '../fretboard3d/instrumentPresets';
import { formatTuningSummary } from '../../core/music/TuningHelper';
import { saveUserPreferences } from '../../store/persistence';
import { playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';
import type { MobileSheet } from './MobileTransportBar';

const CAMERA_OPTIONS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'focus', label: 'Follow' },
  { id: 'pov', label: 'POV' },
  { id: 'instrument', label: 'Full' },
  { id: 'topdown', label: 'Top' },
];

const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25] as const;

interface MobileSettingsSheetProps {
  sheet: MobileSheet;
  onClose: () => void;
  activeStringCount: number;
  instrumentFilter: 'all' | 'bass' | 'guitar';
  instrumentModel: InstrumentModelId;
  onInstrumentModelChange: (model: InstrumentModelId) => void;
  cameraPreset: CameraPresetId;
  onCameraPresetChange: (preset: CameraPresetId) => void;
  targetFps: 30 | 60;
  onTargetFpsChange: (fps: 30 | 60) => void;
  fallbackSynthEnabled: boolean;
  onToggleFallbackSynth: (enabled: boolean) => void;
  showLegend: boolean;
  onToggleLegend: () => void;
  onSelectTrack: (trackIndex: number) => void;
  onSpeedChange: (speed: number) => void;
  onCountInToggle: (enabled: boolean) => void;
  onSetLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
}

export function MobileSettingsSheet({
  sheet,
  onClose,
  activeStringCount,
  instrumentFilter,
  instrumentModel,
  onInstrumentModelChange,
  cameraPreset,
  onCameraPresetChange,
  targetFps,
  onTargetFpsChange,
  fallbackSynthEnabled,
  onToggleFallbackSynth,
  showLegend,
  onToggleLegend,
  onSelectTrack,
  onSpeedChange,
  onCountInToggle,
  onSetLoopRange,
}: MobileSettingsSheetProps) {
  const metadata = useAppStore((s) => s.metadata);
  const measures = useAppStore((s) => s.measures);
  const tracks = useAppStore((s) => s.tracks);
  const selectedTrackIndex = useAppStore((s) => s.selectedTrackIndex);
  const currentMeasure = useAppStore((s) => s.currentMeasure);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const countInEnabled = useAppStore((s) => s.countInEnabled);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const showChords = useAppStore((s) => s.showChords);
  const setShowChords = useAppStore((s) => s.setShowChords);
  const dynamicBgEnabled = useAppStore((s) => s.dynamicBackgroundEnabled);
  const setDynamicBgEnabled = useAppStore((s) => s.setDynamicBackgroundEnabled);
  const audioEngineActive = useAppStore((s) => s.audioEngineActive);

  if (sheet === 'none') return null;

  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const speedPct = Math.round(playbackSpeed * 100);
  const baseBpm = metadata?.tempo ?? 0;
  const effectiveBpm = baseBpm > 0 ? Math.round(baseBpm * playbackSpeed) : 0;

  const availableModels =
    instrumentFilter === 'bass'
      ? INSTRUMENT_PRESET_LIST.filter((m) => m.isBassModel)
      : instrumentFilter === 'guitar'
        ? INSTRUMENT_PRESET_LIST.filter((m) => !m.isBassModel)
        : INSTRUMENT_PRESET_LIST;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end bg-black/50 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={
          sheet === 'tracks'
            ? 'Select Track'
            : sheet === 'speed'
              ? 'Playback Speed and Clip'
              : 'View Settings'
        }
        onClick={(e) => e.stopPropagation()}
        className="max-h-[64dvh] w-full overflow-y-auto rounded-t-2xl border-t border-white/12 bg-[#16181c] px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" />

        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            {sheet === 'tracks'
              ? 'Tracks'
              : sheet === 'speed'
                ? 'Tempo & Clip'
                : 'View & Instrument'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/8 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {sheet === 'tracks' && (
          <div className="space-y-2">
            {tracks.length === 0 ? (
              <p className="py-4 text-center text-xs text-neutral-500">
                Open a Guitar Pro file to switch tracks.
              </p>
            ) : (
              tracks.map((track) => {
                const active = track.index === selectedTrackIndex;
                return (
                  <button
                    key={track.index}
                    type="button"
                    onClick={() => {
                      onSelectTrack(track.index);
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left ${
                      active
                        ? 'border-[#3b82f6]/60 bg-[#3b82f6]/12 text-white'
                        : 'border-white/8 bg-[#111215] text-neutral-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{track.name}</div>
                      <div className="font-mono text-[11px] text-neutral-400">
                        {track.instrument} · {track.stringCount} str ·{' '}
                        {formatTuningSummary(track.tuning, track.stringCount)}
                      </div>
                    </div>
                    {active && (
                      <span className="rounded bg-[#3b82f6]/30 px-2 py-0.5 text-[10px] font-medium text-blue-100">
                        Active
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}

        {sheet === 'speed' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl bg-[#111215] px-3.5 py-2.5">
              <span className="text-xs text-neutral-400">Current Tempo</span>
              <span className="font-mono text-sm font-semibold text-white tabular-nums">
                {effectiveBpm > 0 ? `${effectiveBpm} BPM` : '—'}
                {baseBpm > 0 && speedPct !== 100 && (
                  <span className="ml-1.5 text-xs text-neutral-500">({baseBpm})</span>
                )}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {SPEED_PRESETS.map((p) => {
                const active = Math.abs(playbackSpeed - p) < 0.01;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onSpeedChange(p)}
                    className={`h-10 rounded-xl border font-mono text-xs font-semibold tabular-nums ${
                      active
                        ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-white'
                        : 'border-white/8 bg-[#111215] text-neutral-300'
                    }`}
                  >
                    {Math.round(p * 100)}%
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={playbackSpeed <= 0.25}
                onClick={() => onSpeedChange(Math.max(0.25, playbackSpeed - 0.05))}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#111215] text-white disabled:opacity-35"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="range"
                min={25}
                max={150}
                step={5}
                value={speedPct}
                onChange={(e) => onSpeedChange(Number(e.target.value) / 100)}
                className="h-2 flex-1 accent-[#3b82f6]"
              />
              <button
                type="button"
                disabled={playbackSpeed >= 1.5}
                onClick={() => onSpeedChange(Math.min(1.5, playbackSpeed + 0.05))}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#111215] text-white disabled:opacity-35"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {measures.length > 0 && (
              <div className="flex items-center gap-2 border-t border-white/8 pt-3">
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
                  className="h-9 flex-1 rounded-lg border border-white/10 bg-[#111215] font-mono text-xs text-neutral-200"
                >
                  Set A ({loopStartMeasure !== null ? loopStartMeasure + 1 : '—'})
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
                  className="h-9 flex-1 rounded-lg border border-white/10 bg-[#111215] font-mono text-xs text-neutral-200"
                >
                  Set B ({loopEndMeasure !== null ? loopEndMeasure + 1 : '—'})
                </button>
                {hasLoop && (
                  <button
                    type="button"
                    onClick={() => onSetLoopRange(null, null)}
                    className="h-9 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-medium text-rose-200"
                  >
                    Off
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              aria-pressed={countInEnabled}
              onClick={() => onCountInToggle(!countInEnabled)}
              className={`flex h-10 w-full items-center justify-between rounded-xl border px-3.5 text-xs font-medium ${
                countInEnabled
                  ? 'border-[#3b82f6]/60 bg-[#3b82f6]/15 text-blue-100'
                  : 'border-white/8 bg-[#111215] text-neutral-300'
              }`}
            >
              <span>Count-in (1-2-3-4)</span>
              <span className="font-mono text-[11px]">{countInEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        )}

        {sheet === 'view' && (
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-neutral-400">
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Camera Angle</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {CAMERA_OPTIONS.map((cam) => {
                  const active = cam.id === cameraPreset;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => onCameraPresetChange(cam.id)}
                      className={`h-9 rounded-lg border text-xs font-medium ${
                        active
                          ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-white'
                          : 'border-white/8 bg-[#111215] text-neutral-300'
                      }`}
                    >
                      {cam.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-medium text-neutral-400">3D Instrument</div>
              <div className="grid grid-cols-2 gap-1.5">
                {availableModels.map((item) => {
                  const disabledForStrings = Boolean(
                    item.isGlbModel &&
                    item.glbStringCount &&
                    item.glbStringCount !== activeStringCount,
                  );
                  const active = item.id === instrumentModel;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={disabledForStrings}
                      title={
                        disabledForStrings
                          ? `${item.shortLabel} solo soporta ${item.glbStringCount} cuerdas`
                          : item.label
                      }
                      onClick={() => onInstrumentModelChange(item.id)}
                      className={`h-9 rounded-lg border px-2 text-xs font-medium disabled:opacity-35 ${
                        active
                          ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-white'
                          : 'border-white/8 bg-[#111215] text-neutral-300'
                      }`}
                    >
                      {item.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={targetFps === 30}
                onClick={() => onTargetFpsChange(30)}
                className={`h-9 rounded-lg border font-mono text-xs font-medium ${
                  targetFps === 30
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/8 bg-[#111215] text-neutral-400'
                }`}
              >
                30 FPS (Eco)
              </button>
              <button
                type="button"
                aria-pressed={targetFps === 60}
                onClick={() => onTargetFpsChange(60)}
                className={`h-9 rounded-lg border font-mono text-xs font-medium ${
                  targetFps === 60
                    ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-blue-100'
                    : 'border-white/8 bg-[#111215] text-neutral-400'
                }`}
              >
                60 FPS
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-white/8 pt-3">
              <button
                type="button"
                aria-pressed={fallbackSynthEnabled}
                onClick={() => onToggleFallbackSynth(!fallbackSynthEnabled)}
                className={`col-span-2 flex h-9 items-center justify-between rounded-lg border px-3 text-xs font-medium ${
                  fallbackSynthEnabled
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/8 bg-[#111215] text-neutral-300'
                }`}
              >
                <span>Audio Engine</span>
                <span className="font-mono text-[11px]">
                  {fallbackSynthEnabled
                    ? 'Mobile Fallback'
                    : audioEngineActive === 'nam-studio'
                      ? 'NAM Studio + DI'
                      : audioEngineActive === 'eco-ir'
                        ? 'Eco Real IR + DI'
                        : 'SoundFont (SF3)'}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={showChords}
                onClick={() => setShowChords(!showChords)}
                className={`h-9 rounded-lg border text-xs font-medium ${
                  showChords
                    ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-white'
                    : 'border-white/8 bg-[#111215] text-neutral-300'
                }`}
              >
                Chords: {showChords ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                aria-pressed={showLegend}
                onClick={onToggleLegend}
                className={`h-9 rounded-lg border text-xs font-medium ${
                  showLegend
                    ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-white'
                    : 'border-white/8 bg-[#111215] text-neutral-300'
                }`}
              >
                Legend: {showLegend ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                aria-pressed={dynamicBgEnabled}
                onClick={() => {
                  const next = !dynamicBgEnabled;
                  playbackRef.dynamicBackgroundEnabled = next;
                  setDynamicBgEnabled(next);
                  void saveUserPreferences({ dynamicBackgroundEnabled: next });
                }}
                className={`col-span-2 h-9 rounded-lg border text-xs font-medium ${
                  dynamicBgEnabled
                    ? 'border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-100'
                    : 'border-white/8 bg-[#111215] text-neutral-300'
                }`}
              >
                Dynamic BG: {dynamicBgEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
