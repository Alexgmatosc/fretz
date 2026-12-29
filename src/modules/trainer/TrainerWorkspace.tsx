import type { ChordEvent } from '../../core/engine/types';
import { useAppStore } from '../../store/useAppStore';
import { PlayerWorkspace, type PlayerWorkspaceProps } from '../player/PlayerWorkspace';
import { ChordCard } from './components/ChordCard';
import { FingerLegend } from './components/FingerLegend';
import { TrainerToolbar } from './components/TrainerToolbar';

interface TrainerWorkspaceProps extends Omit<
  PlayerWorkspaceProps,
  'stageOverlay' | 'footerTopSlot' | 'onShiftClickMeasure'
> {
  currentChord: ChordEvent | null;
  showChords: boolean;
  onToggleLoop: () => void;
  onSpeedChange: (speed: number) => void;
  onMetronomeToggle: (enabled: boolean) => void;
  onCountInToggle: (enabled: boolean) => void;
  onSpeedTrainerToggle: (enabled: boolean) => void;
}

/**
 * Trainer workspace: composes the base PlayerWorkspace and layers practice tools
 * (TrainerToolbar, FingerLegend, ChordCard, and Shift-click A-B loop selection)
 * without duplicating Player stage or playback logic.
 */
export function TrainerWorkspace({
  currentChord,
  showChords,
  onToggleLoop,
  onSpeedChange,
  onMetronomeToggle,
  onCountInToggle,
  onSpeedTrainerToggle,
  ...playerProps
}: TrainerWorkspaceProps) {
  const handleShiftClickMeasure = (measureIdx: number) => {
    const loopStart = useAppStore.getState().loopStartMeasure;
    if (loopStart === null) {
      playerProps.onSetLoopRange(measureIdx, measureIdx);
    } else {
      playerProps.onSetLoopRange(Math.min(loopStart, measureIdx), Math.max(loopStart, measureIdx));
    }
  };

  return (
    <PlayerWorkspace
      {...playerProps}
      onShiftClickMeasure={handleShiftClickMeasure}
      stageOverlay={
        <>
          <div className="pointer-events-none absolute bottom-3 left-3 z-10">
            <FingerLegend />
          </div>

          {playerProps.metadata && showChords && (
            <div className="pointer-events-none absolute right-3 bottom-3 z-10">
              <ChordCard chord={currentChord} compact />
            </div>
          )}
        </>
      }
      footerTopSlot={
        <TrainerToolbar
          disabled={!playerProps.canPlay}
          onToggleLoop={onToggleLoop}
          onSpeedChange={onSpeedChange}
          onMetronomeToggle={onMetronomeToggle}
          onCountInToggle={onCountInToggle}
          onSpeedTrainerToggle={onSpeedTrainerToggle}
        />
      }
    />
  );
}
