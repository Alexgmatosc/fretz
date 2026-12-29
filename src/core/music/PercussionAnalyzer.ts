import type { NoteEvent, TrackInfo } from '../engine/types';

export interface PercussionHit {
  startMs: number;
  /** Normalized visual accent strength in (0..1]. */
  strength: number;
}

const MERGE_WINDOW_MS = 32;
const DECAY_TIME_CONSTANT_MS = 135;

/**
 * Returns the visual flash weight (0..1) for a General MIDI percussion note.
 * Closed/pedal hi-hats and very soft ticks return 0 to prevent harsh strobing.
 */
export function getDrumMidiWeight(midiPitch: number): number {
  switch (midiPitch) {
    // Kick / Bass Drum
    case 35:
    case 36:
      return 1.0;
    // Snare
    case 38:
    case 40:
      return 0.85;
    // Crash / China / Splash cymbals
    case 49:
    case 52:
    case 55:
    case 57:
      return 0.78;
    // Toms
    case 41:
    case 43:
    case 45:
    case 47:
    case 48:
    case 50:
      return 0.62;
    // Side stick / Open hi-hat / Ride bell
    case 37:
    case 46:
    case 53:
      return 0.36;
    // Closed / pedal hi-hat -> skip to keep background smooth and musical
    case 42:
    case 44:
      return 0;
    default:
      return 0;
  }
}

/**
 * Extracts merged, sorted percussion accent hits from all percussion tracks in a loaded score.
 * Simultaneous drum hits (e.g., kick + crash) collapse into a single pulse with the max strength.
 */
export function extractPercussionHits(
  tracks: ReadonlyArray<TrackInfo>,
  notesByTrack: Record<number, NoteEvent[]>,
): PercussionHit[] {
  const raw: PercussionHit[] = [];

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i]!;
    if (track.instrument !== 'Percussion') continue;
    const notes = notesByTrack[track.index];
    if (!notes) continue;

    for (let j = 0; j < notes.length; j++) {
      const note = notes[j]!;
      if (note.isMuted || note.isGhost) continue;
      const weight = getDrumMidiWeight(note.midiPitch);
      if (weight <= 0) continue;
      raw.push({ startMs: note.startMs, strength: weight });
    }
  }

  if (raw.length === 0) return [];
  raw.sort((a, b) => a.startMs - b.startMs);

  const merged: PercussionHit[] = [];
  for (let i = 0; i < raw.length; i++) {
    const hit = raw[i]!;
    const last = merged[merged.length - 1];
    if (last && hit.startMs - last.startMs <= MERGE_WINDOW_MS) {
      if (hit.strength > last.strength) {
        last.strength = hit.strength;
      }
    } else {
      merged.push({ startMs: hit.startMs, strength: hit.strength });
    }
  }

  return merged;
}

/**
 * Evaluates the instantaneous subtle backdrop flash intensity (0..1) at `currentMs`
 * using O(log N) binary search and exponential decay. Zero heap allocations per frame.
 */
export function evaluatePercussionFlash(
  hits: ReadonlyArray<PercussionHit>,
  currentMs: number,
): number {
  const n = hits.length;
  if (n === 0 || currentMs < hits[0]!.startMs) return 0;

  let low = 0;
  let high = n;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (hits[mid]!.startMs <= currentMs) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  const idx = low - 1;
  if (idx < 0) return 0;

  const hit = hits[idx]!;
  const ageMs = currentMs - hit.startMs;
  if (ageMs < 0 || ageMs > 900) return 0;

  return hit.strength * Math.exp(-ageMs / DECAY_TIME_CONSTANT_MS);
}
