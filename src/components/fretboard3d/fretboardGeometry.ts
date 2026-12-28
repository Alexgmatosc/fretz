import type { NoteEvent } from '../../core/engine/types';

export const TOTAL_FRETS = 22;
export const SCALE_LENGTH = 21.5;

/**
 * Returns the X coordinate of the Nth fret wire (0 = nut, 1..22 = frets).
 * Uses realistic 12th-root-of-2 scale proportions so the whole instrument
 * (headstock + neck + sculpted body) fits naturally in frame.
 */
export function getFretWireX(fret: number): number {
  const clamped = Math.max(0, Math.min(TOTAL_FRETS, fret));
  if (clamped === 0) return 0;
  return SCALE_LENGTH * (1 - Math.pow(2, -clamped / 12));
}

/**
 * Returns the X coordinate where a finger/marker sits for a given fret.
 * Open string (fret 0) sits right on the nut.
 */
export function getFretCenterX(fret: number): number {
  const clamped = Math.max(0, Math.min(TOTAL_FRETS, fret));
  if (clamped === 0) return -0.14;
  const prev = getFretWireX(clamped - 1);
  const curr = getFretWireX(clamped);
  return (prev + curr) * 0.5;
}

export function getNeckLength(): number {
  return getFretWireX(TOTAL_FRETS) + 0.35;
}

/** Bridge X coordinate (at the full scale length from the nut). */
export function getBridgeX(): number {
  return SCALE_LENGTH;
}

export function getNeckWidth(stringCount: number): number {
  const count = Math.max(4, Math.min(8, stringCount));
  return 1.25 + (count - 4) * 0.24;
}

/**
 * Returns the Z coordinate for `stringIndex` at a given X position along the neck,
 * modeling realistic guitar/bass nut-to-bridge string taper (narrower at the nut,
 * wider at the bridge saddles) so strings sit squarely inside the real nut slots.
 * - `stringIndex = 0` (highest / thinnest string, e.g. high `e`) -> -Z (top-right edge)
 * - `stringIndex = count - 1` (lowest / thickest string, e.g. low `E`) -> +Z (bottom-left edge)
 */
export function getStringZ(
  stringIndex: number,
  stringCount: number,
  x = SCALE_LENGTH * 0.5,
): number {
  const count = Math.max(4, Math.min(8, stringCount));
  const width = getNeckWidth(count);
  const nutSpread = width * 0.65;
  const bridgeSpread = width * 0.98;
  const xRatio = Math.max(0, Math.min(1, x / SCALE_LENGTH));
  const usable = nutSpread + xRatio * (bridgeSpread - nutSpread);
  const t = count > 1 ? stringIndex / (count - 1) : 0.5;
  return -usable * 0.5 + t * usable;
}

/**
 * Evaluates a note's real-time bend pitch offset in quarter-tones along its duration
 * using the Guitar Pro `bendCurve` envelope (supports bend, hold, pre-bend, and bend+release).
 */
export function evaluateBendQuarterTones(note: NoteEvent, currentMs: number): number {
  if (!note.isBend) return 0;

  const duration = Math.max(80, note.durationMs);
  const progress = Math.max(0, Math.min(1, (currentMs - note.startMs) / duration));

  const curve = note.bendCurve;
  if (curve && curve.length >= 2) {
    for (let i = 0; i < curve.length - 1; i++) {
      const a = curve[i]!;
      const b = curve[i + 1]!;
      if (progress >= a.t && progress <= b.t) {
        const span = Math.max(0.0001, b.t - a.t);
        const localT = (progress - a.t) / span;
        // Smooth ease-in-out between control points so string stretch feels organic
        const smooth = localT * localT * (3 - 2 * localT);
        return a.quarterTones + (b.quarterTones - a.quarterTones) * smooth;
      }
    }
    const last = curve[curve.length - 1]!;
    if (progress >= last.t) return last.quarterTones;
    return curve[0]!.quarterTones;
  }

  // Fallback smooth bend-up curve when bendPoints weren't explicitly populated
  const target = note.bendQuarterTones > 0 ? note.bendQuarterTones : 4;
  const ramp = Math.min(1, progress / 0.45);
  return target * (ramp * ramp * (3 - 2 * ramp));
}

/**
 * Computes physical lateral Z displacement (in 3D scene units) of a string/finger during
 * a bend or vibrato. High strings push toward +Z (center of neck); low strings pull toward -Z.
 */
export function evaluateNoteZDisplacement(
  note: NoteEvent,
  currentMs: number,
  stringCount: number,
  elapsedSec: number,
): number {
  const count = Math.max(4, Math.min(8, stringCount));
  // High strings (top-right, -Z) bend inward (+Z); low strings (bottom-left, +Z) bend inward (-Z)
  const inwardDir = note.stringIndex < count * 0.5 ? 1 : -1;

  let bendDisp = 0;
  if (note.isBend) {
    const qTones = evaluateBendQuarterTones(note, currentMs);
    // 4 quarter-tones (full step) = ~0.44 scene units (~1.6 string spacings — clearly tactile!)
    bendDisp = inwardDir * Math.min(0.64, (qTones / 4) * 0.44);
  }

  let vibratoDisp = 0;
  if (note.isVibrato && currentMs >= note.startMs && currentMs <= note.startMs + note.durationMs) {
    // Subtle, organic lateral vibrato oscillation that smoothly ramps in after attack
    const ageMs = Math.max(0, currentMs - note.startMs);
    const rampIn = Math.min(1, ageMs / 95);
    vibratoDisp = Math.sin(elapsedSec * 36) * 0.075 * rampIn;
  }

  return bendDisp + vibratoDisp;
}
