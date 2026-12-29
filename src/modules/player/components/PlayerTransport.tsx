import { useEffect, useRef } from 'react';
import { FolderClock, Pause, Play, SlidersHorizontal, Square } from 'lucide-react';
import { subscribeFrame } from '../../../store/frameScheduler';
import { playbackRef } from '../../../store/playbackRef';
import { useAppStore } from '../../../store/useAppStore';

interface PlayerTransportProps {
  disabled: boolean;
  hasExternalAudio: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onOpenLibrary: () => void;
}

/**
 * Clean, distraction-free Player transport bar:
 * Play/Pause, Stop, Beat Pulse, live Time/Bar/BPM readout, Mixer, and Library.
 */
export function PlayerTransport({
  disabled,
  hasExternalAudio,
  onPlayPause,
  onStop,
  onOpenLibrary,
}: PlayerTransportProps) {
  const status = useAppStore((s) => s.status);
  const metadata = useAppStore((s) => s.metadata);
  const measures = useAppStore((s) => s.measures);
  const currentMeasure = useAppStore((s) => s.currentMeasure);
  const playbackSpeed = useAppStore((s) => s.playbackSpeed);
  const mixerOpen = useAppStore((s) => s.mixerOpen);
  const setMixerOpen = useAppStore((s) => s.setMixerOpen);

  const beatDotsRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let lastTick = 0;
    let lastBeat = -1;
    let lastTotal = -1;
    let lastPlaying = false;
    let lastTimeText = '';

    const fmt = (ms: number) => {
      const s = Math.floor(Math.max(0, ms) / 1000);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };

    return subscribeFrame((frame) => {
      if (frame.now - lastTick < 50) return;
      lastTick = frame.now;

      if (timeRef.current) {
        const text = `${fmt(frame.currentMs)} / ${fmt(playbackRef.endMs)}`;
        if (text !== lastTimeText) {
          lastTimeText = text;
          timeRef.current.textContent = text;
        }
      }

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
  const baseBpm = metadata?.tempo ?? 0;
  const effectiveBpm = baseBpm > 0 ? Math.round(baseBpm * playbackSpeed) : 0;
  const speedPct = Math.round(playbackSpeed * 100);

  return (
    <div
      role="toolbar"
      aria-label="Player transport controls"
      className="relative bg-[#16181c] px-3.5 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* LEFT ZONE: Play / Pause · Stop · Beat Pulse */}
        <div role="group" aria-label="Playback" className="flex items-center gap-1.5">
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

          <div
            className="hidden h-8 items-center rounded-lg border border-white/6 bg-[#111215] px-2.5 sm:flex"
            title="Beat pulse"
          >
            <div ref={beatDotsRef} className="flex items-center gap-1.5" />
          </div>
        </div>

        {/* CENTER ZONE: Bar · Time · BPM Readout */}
        <div
          role="group"
          aria-label="Song position and tempo"
          className="flex items-center gap-2 font-mono text-[11px] tabular-nums"
        >
          {metadata && (
            <div className="flex h-8 items-center gap-2 rounded-lg border border-white/8 bg-[#111215] px-2.5 text-neutral-300">
              <span>
                Bar <strong className="text-white">{currentMeasure + 1}</strong>/{measures.length}
              </span>
              <span className="h-3 w-px bg-white/10" aria-hidden="true" />
              <span ref={timeRef} className="text-neutral-400">
                0:00 / 0:00
              </span>
            </div>
          )}

          <div
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/8 bg-[#111215] px-2.5"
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
              <span className="text-[10px] text-neutral-500">({speedPct}%)</span>
            )}
          </div>
        </div>

        {/* RIGHT ZONE: Mixer & Library */}
        <div role="group" aria-label="Audio and library" className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={mixerOpen}
            onClick={() => setMixerOpen(!mixerOpen)}
            title="Band Mixer & SoundFont"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              mixerOpen
                ? 'border-[#3b82f6]/60 bg-[#3b82f6]/18 text-white'
                : 'border-white/8 bg-[#1d2026] text-neutral-200 hover:bg-[#262a33] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mixer</span>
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
    </div>
  );
}
