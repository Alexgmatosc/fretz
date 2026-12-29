import type { ReactNode } from 'react';
import { Play, Upload, X } from 'lucide-react';
import { TimelineBar } from '../../components/controls/TimelineBar';
import { FretboardScene } from '../../components/fretboard3d/FretboardScene';
import type {
  CameraPresetId,
  InstrumentModelId,
} from '../../components/fretboard3d/instrumentPresets';
import { ScrollingTabCanvas } from '../../components/tab2d/ScrollingTabCanvas';
import type { ScoreMetadata } from '../../core/engine/types';
import { PlayerTransport } from './components/PlayerTransport';
import { ACCEPTED_GP_EXTENSIONS } from './hooks/useScoreEngine';

export interface PlayerWorkspaceProps {
  metadata: ScoreMetadata | null;
  errorMessage: string | null;
  onDismissError: () => void;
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
  uiHidden: boolean;
  onOpenFile: () => void;
  onLoadDemo: () => void;
  onPlayPause: () => void;
  onStop: () => void;
  onSeekMeasure: (measureIndex: number) => void;
  onSeekMs: (timeMs: number) => void;
  onSetLoopRange: (startMeasure: number | null, endMeasure: number | null) => void;
  onShiftClickMeasure?: (measureIndex: number) => void;
  onOpenLibrary: () => void;
  /** Optional stage overlays (e.g., Trainer FingerLegend & ChordCard) */
  stageOverlay?: ReactNode;
  /** Optional practice toolbar rendered directly above base PlayerTransport */
  footerTopSlot?: ReactNode;
}

/**
 * Clean Player workspace: 2D Scrolling Tab + 3D Fretboard Stage + Timeline + PlayerTransport.
 * Exposes composition slots (`stageOverlay`, `footerTopSlot`) so TrainerWorkspace can layer
 * practice tools on top without duplicating any Player rendering or state logic.
 */
export function PlayerWorkspace({
  metadata,
  errorMessage,
  onDismissError,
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
  uiHidden,
  onOpenFile,
  onLoadDemo,
  onPlayPause,
  onStop,
  onSeekMeasure,
  onSeekMs,
  onSetLoopRange,
  onShiftClickMeasure,
  onOpenLibrary,
  stageOverlay,
  footerTopSlot,
}: PlayerWorkspaceProps) {
  return (
    <>
      <main className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
        {errorMessage && (
          <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss error"
              className="rounded p-0.5 text-rose-200/80 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {metadata ? (
          <ScrollingTabCanvas
            stringCount={activeStringCount}
            tuning={activeTuning}
            onSeekMs={onSeekMs}
            onShiftClickMeasure={onShiftClickMeasure}
          />
        ) : (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#16181c] px-4 py-3">
            <div className="flex items-center gap-3">
              <Upload className="h-4 w-4 text-neutral-400" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-white">
                  Drop a Guitar Pro file anywhere to start
                </p>
                <p className="text-[11px] text-neutral-500">{ACCEPTED_GP_EXTENSIONS.join(' · ')}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onLoadDemo}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1d2026] px-3 text-xs font-medium text-neutral-200 transition hover:bg-[#262a33] hover:text-white"
              >
                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Load Demo</span>
              </button>
              <button
                type="button"
                onClick={onOpenFile}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#3b82f6] px-3 text-xs font-semibold text-white transition hover:bg-[#4f8ff7]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open File</span>
              </button>
            </div>
          </div>
        )}

        <div className="relative min-h-0 flex-1">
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
          />
          {stageOverlay}
        </div>
      </main>

      {!uiHidden && (
        <footer className="shrink-0 border-t border-white/8 bg-[#16181c]">
          {metadata && (
            <TimelineBar onSeekMeasure={onSeekMeasure} onSetLoopRange={onSetLoopRange} />
          )}

          {footerTopSlot}

          <PlayerTransport
            disabled={!canPlay}
            hasExternalAudio={hasExternalAudio}
            onPlayPause={onPlayPause}
            onStop={onStop}
            onOpenLibrary={onOpenLibrary}
          />
        </footer>
      )}
    </>
  );
}
