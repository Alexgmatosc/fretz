import type { MeasureInfo, NoteEvent } from './types';

export const TICKS_PER_QUARTER = 960;

export interface TempoChangePoint {
  tick: number;
  bpm: number;
}

export interface TempoSegment {
  startTick: number;
  startMs: number;
  bpm: number;
}

export function buildTempoSegments(
  initialTempo: number,
  changes: TempoChangePoint[],
): TempoSegment[] {
  const all: TempoChangePoint[] = [
    { tick: 0, bpm: initialTempo > 0 ? initialTempo : 120 },
    ...changes.filter((c) => c.bpm > 0),
  ];

  all.sort((a, b) => a.tick - b.tick);

  const deduped: TempoChangePoint[] = [];
  for (const point of all) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.tick === point.tick) {
      prev.bpm = point.bpm;
    } else {
      deduped.push({ ...point });
    }
  }

  const segments: TempoSegment[] = [];
  let runningMs = 0;

  for (let i = 0; i < deduped.length; i++) {
    const current = deduped[i]!;
    if (i > 0) {
      const prev = deduped[i - 1]!;
      const deltaTicks = Math.max(0, current.tick - prev.tick);
      runningMs += (deltaTicks / TICKS_PER_QUARTER) * (60000 / prev.bpm);
    }
    segments.push({
      startTick: current.tick,
      startMs: runningMs,
      bpm: current.bpm,
    });
  }

  return segments;
}

export function ticksToMs(ticks: number, tempoMap: TempoSegment[]): number {
  if (tempoMap.length === 0) {
    return (ticks / TICKS_PER_QUARTER) * (60000 / 120);
  }

  let segment = tempoMap[0]!;
  for (let i = 1; i < tempoMap.length; i++) {
    if (tempoMap[i]!.startTick <= ticks) {
      segment = tempoMap[i]!;
    } else {
      break;
    }
  }

  const deltaTicks = Math.max(0, ticks - segment.startTick);
  return segment.startMs + (deltaTicks / TICKS_PER_QUARTER) * (60000 / segment.bpm);
}

export function findMeasureAtMs(currentMs: number, measureStartMs: number[]): number {
  if (measureStartMs.length === 0) return 0;

  let low = 0;
  let high = measureStartMs.length - 1;
  let result = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if ((measureStartMs[mid] ?? 0) <= currentMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result;
}

export function computeBeatInMeasure(
  currentMs: number,
  measure: MeasureInfo | undefined,
): { beatIndex: number; beatsPerMeasure: number } {
  if (!measure) {
    return { beatIndex: 0, beatsPerMeasure: 4 };
  }

  const beatsPerMeasure = Math.max(1, measure.numerator || 4);
  const measureDuration = Math.max(1, measure.endMs - measure.startMs);
  const elapsed = Math.max(0, currentMs - measure.startMs);
  const ratio = Math.min(0.9999, elapsed / measureDuration);

  return {
    beatIndex: Math.floor(ratio * beatsPerMeasure),
    beatsPerMeasure,
  };
}

export function queryNoteWindow(
  notes: NoteEvent[],
  currentMs: number,
  lookAheadMs: number,
): { activeNotes: NoteEvent[]; upcomingNotes: NoteEvent[] } {
  const activeNotes: NoteEvent[] = [];
  const upcomingNotes: NoteEvent[] = [];
  const lookAheadLimit = currentMs + lookAheadMs;

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    if (note.startMs > lookAheadLimit) {
      break;
    }

    const noteEndMs = note.startMs + note.durationMs;
    if (note.startMs <= currentMs && currentMs < noteEndMs) {
      activeNotes.push(note);
    } else if (note.startMs > currentMs && note.startMs <= lookAheadLimit) {
      upcomingNotes.push(note);
    }
  }

  return { activeNotes, upcomingNotes };
}
