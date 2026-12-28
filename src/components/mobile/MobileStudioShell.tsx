import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  FolderClock,
  Gauge,
  Guitar,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  Sliders,
  SlidersHorizontal,
  Square,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { ChordCard } from '../chords/ChordCard';
import { FingerLegend } from '../controls/FingerLegend';
import { FretboardScene } from '../fretboard3d/FretboardScene';
import {
  INSTRUMENT_PRESET_LIST,
  type CameraPresetId,
  type InstrumentModelId,
} from '../fretboard3d/instrumentPresets';
import { ScrollingTabCanvas } from '../tab2d/ScrollingTabCanvas';
import { formatTuningSummary } from '../../core/music/TuningHelper';
import { findTuningPresetById } from '../../core/music/TuningRemapper';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';

type MobileSheet = 'none' | 'tracks' | 'speed' | 'view';

const CAMERA_OPTIONS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'focus', label: 'Follow' },
  { id: 'pov', label: 'POV' },
  { id: 'instrument', label: 'Full' },
  { id: 'topdown', label: 'Top' },
];

const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25] as const;

interface MobileStudioShellProps {
  activeStringCount: number;
  activeTuning: number[];
  selectedTrackName: string;
  instrumentFilter: 'all' | 'bass' | 'guitar';
  instrumentModel: InstrumentModelId;
  onInstrumentModelChange: (model: InstrumentModelId) => void;
  cameraPreset: CameraPresetId;
  onCameraPresetChange: (preset: CameraPresetId) => void;
  targetFps: 30 | 60;
  onTargetFpsChange: (fps: 30 | 60) => void;
  canPlay: boolean;
  hasExternalAudio: boolean;
  fallbackSynthEnabled: boolean;
  fallbackAutoEnabled: boolean;
  onToggleFallbackSynth: (enabled: boolean) => void;
  onOpenFile: () => void;
  onLoadDemo: () => void;
  onSelectTrack: (trackIndex: number) => void;
  onPlayPause: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onSpeedChange: (speed: number) => void;
  onMetronomeToggle: (enabled: boolean) => void;
  onCountInToggle: (enabled: boolean) => void;
  onSeekMeasure: (measureIndex: number) => void;
  onSetLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
  onOpenLibrary: () => void;
}

export function MobileStudioShell({
  activeStringCount,
  activeTuning,
  selectedTrackName,
  instrumentFilter,
  instrumentModel,
  onInstrumentModelChange,
  cameraPreset,
  onCameraPresetChange,
  targetFps,
  onTargetFpsChange,
  canPlay,
  hasExternalAudio,
  fallbackSynthEnabled,
  fallbackAutoEnabled,
  onToggleFallbackSynth,
  onOpenFile,
  onLoadDemo,
  onSelectTrack,
  onPlayPause,
  onStop,
  onToggleLoop,
  onSpeedChange,
  onMetronomeToggle,
  onCountInToggle,
  onSeekMeasure,
  onSetLoopRange,
  onOpenLibrary,
}: MobileStudioShellProps) {
  const [sheet, setSheet] = useState<MobileSheet>('none');
  const [showLegend, setShowLegend] = useState(false);
  const [dismissedSoundFontPrompt, setDismissedSoundFontPrompt] = useState(false);

  const status = useAppStore((s) => s.status);
  const errorMessage = useAppStore((s) => s.errorMessage);
  const soundFontReady = useAppStore((s) => s.soundFontReady);
  const metadata = useAppStore((s) => s.metadata);
  const measures = useAppStore((s) => s.measures);
  const tracks = useAppStore((s) => s.tracks);
  const selectedTrackIndex = useAppStore((s) => s.selectedTrackIndex);
  const currentMeasure = useAppStore((s) => s.currentMeasure);
  const currentChord = useAppStore((s) => s.currentChord);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const metronomeEnabled = useAppStore((s) => s.metronomeEnabled);
  const countInEnabled = useAppStore((s) => s.countInEnabled);
  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const showChords = useAppStore((s) => s.showChords);
  const setShowChords = useAppStore((s) => s.setShowChords);
  const setTuningOpen = useAppStore((s) => s.setTuningOpen);
  const setMixerOpen = useAppStore((s) => s.setMixerOpen);
  const tuningMode = useAppStore((s) => s.tuningMode);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);

  const progressBarRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;

    const tick = (now: number) => {
      if (now - lastTick >= 90) {
        lastTick = now;
        const currentMs = getInterpolatedCurrentMs(now);
        const { endMs } = playbackRef;
        if (progressBarRef.current) {
          const pct = endMs > 0 ? Math.min(100, Math.max(0, (currentMs / endMs) * 100)) : 0;
          progressBarRef.current.style.width = `${pct.toFixed(1)}%`;
        }
        if (timeRef.current) {
          const cur = Math.floor(Math.max(0, currentMs) / 1000);
          const end = Math.floor(Math.max(0, endMs) / 1000);
          const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
          timeRef.current.textContent = `${fmt(cur)}/${fmt(end)}`;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const isPlaying = status === 'playing';
  const hasLoop = loopStartMeasure !== null && loopEndMeasure !== null;
  const speedPct = Math.round(playbackSpeed * 100);
  const baseBpm = metadata?.tempo ?? 0;
  const effectiveBpm = baseBpm > 0 ? Math.round(baseBpm * playbackSpeed) : 0;
  const hasTuningOverride = tuningMode !== 'original' || transposeSemitones !== 0;
  const tuningBadge = targetTuningPresetId
    ? findTuningPresetById(targetTuningPresetId)?.shortLabel
    : transposeSemitones !== 0
      ? `${transposeSemitones > 0 ? '+' : ''}${transposeSemitones}st`
      : null;

  const availableModels =
    instrumentFilter === 'bass'
      ? INSTRUMENT_PRESET_LIST.filter((m) => m.isBassModel)
      : instrumentFilter === 'guitar'
        ? INSTRUMENT_PRESET_LIST.filter((m) => !m.isBassModel)
        : INSTRUMENT_PRESET_LIST;

  const toggleSheet = (target: MobileSheet) => {
    setSheet((prev) => (prev === target ? 'none' : target));
  };

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#0e1013] text-neutral-100 select-none">
      {/* Compact Mobile Top Header */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/8 bg-[#14161a] px-3 pt-[env(safe-area-inset-top)]">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/10 text-white">
            <Guitar className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          {metadata ? (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="flex min-w-0 flex-col text-left leading-tight"
            >
              <span className="truncate text-xs font-semibold text-white">{metadata.title}</span>
              <span className="truncate font-mono text-[10px] text-neutral-400 tabular-nums">
                {effectiveBpm} BPM · {selectedTrackName}
              </span>
            </button>
          ) : (
            <span className="text-sm font-semibold tracking-tight text-white">Fretz</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!metadata && (
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-[#1d2026] px-2.5 text-[11px] font-medium text-neutral-100"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>Demo</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenFile}
            aria-label="Open Guitar Pro file"
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#3b82f6] px-2.5 text-[11px] font-semibold text-white"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open</span>
          </button>
        </div>
      </header>

      {/* Main Stacked Stage: ALWAYS shows BOTH 2D Tab + 3D Instrument */}
      <main className="flex min-h-0 flex-1 flex-col gap-1.5 p-1.5">
        {errorMessage && (
          <div className="shrink-0 rounded-lg border border-rose-500/30 bg-rose-500/12 px-2.5 py-1.5 text-[11px] text-rose-200">
            {errorMessage}
          </div>
        )}

        {fallbackAutoEnabled &&
          fallbackSynthEnabled &&
          soundFontReady &&
          !dismissedSoundFontPrompt && (
            <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] text-emerald-100">
              <button
                type="button"
                onClick={() => {
                  setDismissedSoundFontPrompt(false);
                  onToggleFallbackSynth(false);
                }}
                className="flex-1 text-left font-medium hover:underline"
              >
                SoundFont listo — cambiar
              </button>
              <button
                type="button"
                onClick={() => setDismissedSoundFontPrompt(true)}
                aria-label="Ocultar aviso de SoundFont"
                className="rounded p-0.5 text-emerald-200/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

        {/* TOP: Always-visible 2D Scrolling Tab */}
        <section className="relative shrink-0">
          <ScrollingTabCanvas
            stringCount={activeStringCount}
            tuning={activeTuning}
            className="h-[132px] w-full overflow-hidden rounded-xl border border-white/10 bg-[#18191d] shadow-md"
          />
          {!metadata && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-[#14161a]/80 backdrop-blur-[1px]">
              <p className="text-xs font-medium text-neutral-200">
                Load a .gp file or try the demo
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onLoadDemo}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/12 bg-[#1d2026] px-3 text-xs font-medium text-white"
                >
                  <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Load Demo</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenFile}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#3b82f6] px-3 text-xs font-semibold text-white"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open .gp</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* CENTER: Always-visible 3D Guitar / Bass Viewport (takes all remaining space) */}
        <section className="relative min-h-[180px] flex-1">
          <FretboardScene
            stringCount={activeStringCount}
            tuning={activeTuning}
            trackName={selectedTrackName}
            instrumentFilter={instrumentFilter}
            instrumentModel={instrumentModel}
            onInstrumentModelChange={onInstrumentModelChange}
            cameraPreset={cameraPreset}
            onCameraPresetChange={onCameraPresetChange}
            targetFps={targetFps}
            onTargetFpsChange={onTargetFpsChange}
            compactHud
          />

          {/* Opt-in compact technique legend */}
          {showLegend && (
            <div className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[92%]">
              <FingerLegend />
            </div>
          )}

          {/* Opt-in compact chord diagram (off by default) */}
          {metadata && showChords && (
            <div className="pointer-events-none absolute right-2 bottom-2 z-10 origin-bottom-right scale-90">
              <ChordCard chord={currentChord} compact />
            </div>
          )}
        </section>
      </main>

      {/* Bottom Mobile Dock: Progress + Measure Strip + Thumb Transport + Tab Navigation */}
      <footer className="shrink-0 border-t border-white/8 bg-[#14161a] pb-[env(safe-area-inset-bottom)]">
        {/* Thin Progress & Measure Jump Strip */}
        {metadata && (
          <div className="border-b border-white/6 px-2.5 py-1.5">
            <div className="mb-1 flex items-center gap-2 text-[10px] font-mono tabular-nums">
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
              aria-pressed={sheet === 'speed'}
              onClick={() => toggleSheet('speed')}
              className={`inline-flex h-10 items-center gap-1 rounded-xl border px-2.5 font-mono text-[11px] font-medium tabular-nums disabled:opacity-35 ${
                sheet === 'speed' || speedPct !== 100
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
        </div>

        {/* Row 2: Mobile App Bottom Navigation Tabs */}
        <nav
          aria-label="Mobile studio panels"
          className="grid grid-cols-5 border-t border-white/6 bg-[#111215]"
        >
          <button
            type="button"
            onClick={() => toggleSheet('tracks')}
            className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
              sheet === 'tracks' ? 'text-[#60a5fa]' : 'text-neutral-400'
            }`}
          >
            <Guitar className="h-4 w-4" aria-hidden="true" />
            <span>Tracks</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSheet('none');
              setTuningOpen(true);
            }}
            className={`relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
              hasTuningOverride ? 'text-amber-300' : 'text-neutral-400'
            }`}
          >
            <Sliders className="h-4 w-4" aria-hidden="true" />
            <span>{tuningBadge ?? 'Tuning'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSheet('none');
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
              setSheet('none');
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
            onClick={() => toggleSheet('view')}
            className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
              sheet === 'view' ? 'text-[#60a5fa]' : 'text-neutral-400'
            }`}
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span>View</span>
          </button>
        </nav>
      </footer>

      {/* Mobile Bottom Sheet Overlay */}
      {sheet !== 'none' && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/50 backdrop-blur-[1px]"
          onClick={() => setSheet('none')}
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
                onClick={() => setSheet('none')}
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
                          setSheet('none');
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

                {/* Clip A / B Quick Boundaries */}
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
                  <div className="mb-1.5 text-[11px] font-medium text-neutral-400">
                    3D Instrument
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {availableModels.map((item) => {
                      const active = item.id === instrumentModel;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onInstrumentModelChange(item.id)}
                          className={`h-9 rounded-lg border px-2 text-xs font-medium ${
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
                      {fallbackSynthEnabled ? 'WebAudio (Mobile Fallback)' : 'SoundFont (SF2)'}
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
                    onClick={() => setShowLegend(!showLegend)}
                    className={`h-9 rounded-lg border text-xs font-medium ${
                      showLegend
                        ? 'border-[#3b82f6]/60 bg-[#3b82f6]/20 text-white'
                        : 'border-white/8 bg-[#111215] text-neutral-300'
                    }`}
                  >
                    Legend: {showLegend ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
