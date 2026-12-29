import type { MeasureInfo, NoteEvent, PlaybackStateSnapshot } from '../core/engine/types';
import { analyzeTrackDifficulty } from '../core/music/DifficultyAnalyzer';
import type { PercussionHit } from '../core/music/PercussionAnalyzer';
import {
  DEFAULT_COLOR_THEME_ID,
  getColorThemeById,
  type ColorTheme,
} from '../core/visual/colorThemes';

export interface HighFreqPlaybackState extends PlaybackStateSnapshot {
  playbackSpeed: number;
  lastSyncPerfMs: number;
  measureDifficulty: number[];
  percussionHits: PercussionHit[];
  dynamicBackgroundEnabled: boolean;
  colorTheme: ColorTheme;
  /** Non-null during offline frame-by-frame MP4 rendering for exact deterministic sync. */
  exportTimeMs: number | null;
  exportElapsedSec: number | null;
}

/**
 * Mutable high-frequency playback state read at 60/120 FPS by Three.js (`useFrame`)
 * and Canvas 2D renderers without triggering React re-renders.
 */
export const playbackRef: HighFreqPlaybackState = {
  currentMs: 0,
  currentTick: 0,
  endMs: 0,
  endTick: 0,
  currentMeasure: 0,
  currentBeatInMeasure: 0,
  beatsPerMeasure: 4,
  activeNotes: [],
  upcomingNotes: [],
  trackNotes: [],
  measures: [],
  isPlaying: false,
  selectedTrackIndex: 0,
  lookAheadMs: 450,
  playbackSpeed: 1.0,
  lastSyncPerfMs: 0,
  lastUpdatedAt: 0,
  measureDifficulty: [],
  percussionHits: [],
  dynamicBackgroundEnabled: true,
  colorTheme: getColorThemeById(DEFAULT_COLOR_THEME_ID),
  exportTimeMs: null,
  exportElapsedSec: null,
};

/**
 * Returns a frame-accurate interpolated song timestamp (ms) so 60/120 FPS renderers
 * (ScrollingTabCanvas & 3D look-ahead) glide smoothly between alphaTab's ~15 Hz audio ticks.
 */
export function getInterpolatedCurrentMs(nowPerfMs = performance.now()): number {
  if (playbackRef.exportTimeMs !== null) {
    return playbackRef.exportTimeMs;
  }
  if (!playbackRef.isPlaying || playbackRef.lastSyncPerfMs <= 0) {
    return playbackRef.currentMs;
  }

  const deltaRealMs = Math.max(0, Math.min(180, nowPerfMs - playbackRef.lastSyncPerfMs));
  const projected = playbackRef.currentMs + deltaRealMs * playbackRef.playbackSpeed;
  return playbackRef.endMs > 0 ? Math.min(playbackRef.endMs, projected) : projected;
}

export function resetPlaybackRef(): void {
  playbackRef.currentMs = 0;
  playbackRef.currentTick = 0;
  playbackRef.endMs = 0;
  playbackRef.endTick = 0;
  playbackRef.currentMeasure = 0;
  playbackRef.currentBeatInMeasure = 0;
  playbackRef.beatsPerMeasure = 4;
  playbackRef.activeNotes = [];
  playbackRef.upcomingNotes = [];
  playbackRef.trackNotes = [];
  playbackRef.measures = [];
  playbackRef.measureDifficulty = [];
  playbackRef.percussionHits = [];
  playbackRef.isPlaying = false;
  playbackRef.selectedTrackIndex = 0;
  playbackRef.playbackSpeed = 1.0;
  playbackRef.lastSyncPerfMs = performance.now();
  playbackRef.lastUpdatedAt = playbackRef.lastSyncPerfMs;
}

export function setPlaybackTrackData(trackNotes: NoteEvent[], measures: MeasureInfo[]): void {
  playbackRef.trackNotes = trackNotes;
  playbackRef.measures = measures;
  playbackRef.measureDifficulty = analyzeTrackDifficulty(trackNotes, measures);
  playbackRef.lastUpdatedAt = performance.now();
}

export function setPlaybackNotesSnapshot(
  activeNotes: NoteEvent[],
  upcomingNotes: NoteEvent[],
): void {
  playbackRef.activeNotes = activeNotes;
  playbackRef.upcomingNotes = upcomingNotes;
  playbackRef.lastUpdatedAt = performance.now();
}
