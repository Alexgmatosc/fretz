import { useState } from 'react';
import { Play, Upload, X } from 'lucide-react';
import { ChordCard } from '../../modules/trainer/components/ChordCard';
import { FingerLegend } from '../../modules/trainer/components/FingerLegend';
import { FretboardScene } from '../fretboard3d/FretboardScene';
import type { CameraPresetId, InstrumentModelId } from '../fretboard3d/instrumentPresets';
import { ScrollingTabCanvas } from '../tab2d/ScrollingTabCanvas';
import { useAppStore } from '../../store/useAppStore';
import { MobileHeader } from './MobileHeader';
import { MobileSettingsSheet } from './MobileSettingsSheet';
import { MobileTransportBar, type MobileSheet } from './MobileTransportBar';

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
  tuningBadgeText?: string | null;
  onOpenTuning?: () => void;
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
  tuningBadgeText,
  onOpenTuning,
  onOpenLibrary,
}: MobileStudioShellProps) {
  const [sheet, setSheet] = useState<MobileSheet>('none');
  const [showLegend, setShowLegend] = useState(false);
  const [dismissedSoundFontPrompt, setDismissedSoundFontPrompt] = useState(false);

  const errorMessage = useAppStore((s) => s.errorMessage);
  const soundFontReady = useAppStore((s) => s.soundFontReady);
  const metadata = useAppStore((s) => s.metadata);
  const currentChord = useAppStore((s) => s.currentChord);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const showChords = useAppStore((s) => s.showChords);
  const activeModule = useAppStore((s) => s.activeModule);
  const isTrainer = activeModule === 'trainer';

  const baseBpm = metadata?.tempo ?? 0;
  const effectiveBpm = baseBpm > 0 ? Math.round(baseBpm * playbackSpeed) : 0;

  const toggleSheet = (target: MobileSheet) => {
    setSheet((prev) => (prev === target ? 'none' : target));
  };

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#0e1013] text-neutral-100 select-none">
      <MobileHeader
        title={metadata?.title ?? null}
        effectiveBpm={effectiveBpm}
        selectedTrackName={selectedTrackName}
        tuningBadgeText={tuningBadgeText}
        onOpenTuning={onOpenTuning}
        onOpenLibrary={onOpenLibrary}
        onLoadDemo={onLoadDemo}
        onOpenFile={onOpenFile}
      />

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

        {/* CENTER: Always-visible 3D Guitar / Bass Viewport */}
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

          {isTrainer && showLegend && (
            <div className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[92%]">
              <FingerLegend />
            </div>
          )}

          {isTrainer && metadata && showChords && (
            <div className="pointer-events-none absolute right-2 bottom-2 z-10 origin-bottom-right scale-90">
              <ChordCard chord={currentChord} compact />
            </div>
          )}
        </section>
      </main>

      <MobileTransportBar
        canPlay={canPlay}
        hasExternalAudio={hasExternalAudio}
        activeSheet={sheet}
        onToggleSheet={toggleSheet}
        onCloseSheet={() => setSheet('none')}
        onPlayPause={onPlayPause}
        onStop={onStop}
        onToggleLoop={onToggleLoop}
        onMetronomeToggle={onMetronomeToggle}
        onSeekMeasure={onSeekMeasure}
        onOpenLibrary={onOpenLibrary}
      />

      <MobileSettingsSheet
        sheet={sheet}
        onClose={() => setSheet('none')}
        activeStringCount={activeStringCount}
        instrumentFilter={instrumentFilter}
        instrumentModel={instrumentModel}
        onInstrumentModelChange={onInstrumentModelChange}
        cameraPreset={cameraPreset}
        onCameraPresetChange={onCameraPresetChange}
        targetFps={targetFps}
        onTargetFpsChange={onTargetFpsChange}
        fallbackSynthEnabled={fallbackSynthEnabled}
        onToggleFallbackSynth={onToggleFallbackSynth}
        showLegend={showLegend}
        onToggleLegend={() => setShowLegend((prev) => !prev)}
        onSelectTrack={onSelectTrack}
        onSpeedChange={onSpeedChange}
        onCountInToggle={onCountInToggle}
        onSetLoopRange={onSetLoopRange}
      />
    </div>
  );
}
