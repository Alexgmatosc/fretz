import { useRef } from 'react';
import { getFretCenterX } from '../../components/fretboard3d/fretboardGeometry';
import { playbackRef } from '../../store/playbackRef';

export interface PhraseWindowBounds {
  minX: number;
  maxX: number;
  count: number;
}

/**
 * Scans `trackNotes` in O(log N) for the local phrase window `[currentMs - lookBackMs, currentMs + lookAheadMs]`
 * excluding open strings (fret 0, which span the full neck and are always visible).
 */
export function measurePhraseWindowX(
  currentMs: number,
  lookBackMs = 320,
  lookAheadMs = 1450,
): PhraseWindowBounds {
  const { trackNotes, activeNotes, upcomingNotes } = playbackRef;
  let minX = Infinity;
  let maxX = -Infinity;
  let count = 0;

  const includeFret = (fret: number) => {
    if (fret <= 0) return;
    const x = getFretCenterX(Math.min(22, fret));
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    count += 1;
  };

  for (let i = 0; i < activeNotes.length; i++) {
    includeFret(activeNotes[i]!.fret);
  }

  const n = trackNotes.length;
  if (n > 0) {
    const windowStart = currentMs - lookBackMs;
    const windowEnd = currentMs + lookAheadMs;

    let low = 0;
    let high = n;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((trackNotes[mid]?.startMs ?? 0) < windowStart) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    for (let i = low; i < n; i++) {
      const note = trackNotes[i]!;
      if (note.startMs > windowEnd) break;
      includeFret(note.fret);
    }
  } else {
    for (let i = 0; i < upcomingNotes.length; i++) {
      includeFret(upcomingNotes[i]!.fret);
    }
  }

  return { minX, maxX, count };
}

export interface SmartFramingOptions {
  currentMs: number;
  currentFocusX: number;
  lookBackMs?: number;
  lookAheadMs?: number;
  minClampFret: number;
  maxClampFret: number;
  minFocusFret?: number;
  maxFocusFret?: number;
  comfortableSpan: number;
  spanZoomSlope: number;
  safeHalfAt1x: number;
  containmentBoost?: number;
  maxZoom: number;
}

export interface SmartFramingResult {
  hasTarget: boolean;
  desiredLocalX: number;
  desiredZoom: number;
  phraseSpanX: number;
}

/**
 * Pure framing calculation shared by both live practice camera (`FretboardScene`)
 * and Studio export camera (`StudioFretboardStage`).
 */
export function computeSmartFraming(options: SmartFramingOptions): SmartFramingResult {
  const { minX, maxX, count } = measurePhraseWindowX(
    options.currentMs,
    options.lookBackMs ?? 320,
    options.lookAheadMs ?? 1450,
  );
  if (count === 0) {
    return {
      hasTarget: false,
      desiredLocalX: options.currentFocusX,
      desiredZoom: 1.0,
      phraseSpanX: 0,
    };
  }

  const clampedMin = Math.max(getFretCenterX(options.minClampFret), minX);
  const clampedMax = Math.min(getFretCenterX(options.maxClampFret), maxX);
  const phraseMidX = (clampedMin + clampedMax) * 0.5;
  const phraseSpanX = Math.max(0, clampedMax - clampedMin);

  const desiredLocalX =
    options.minFocusFret !== undefined && options.maxFocusFret !== undefined
      ? Math.max(
          getFretCenterX(options.minFocusFret),
          Math.min(getFretCenterX(options.maxFocusFret), phraseMidX),
        )
      : phraseMidX;

  const spanZoom =
    phraseSpanX > options.comfortableSpan
      ? 1.0 + (phraseSpanX - options.comfortableSpan) * options.spanZoomSlope
      : 1.0;

  let maxActiveDist = 0;
  const { activeNotes } = playbackRef;
  for (let i = 0; i < activeNotes.length; i++) {
    const note = activeNotes[i]!;
    if (note.fret <= 0) continue;
    const d = Math.abs(getFretCenterX(note.fret) - options.currentFocusX);
    if (d > maxActiveDist) maxActiveDist = d;
  }

  const boost = options.containmentBoost ?? 1.0;
  const containmentZoom =
    maxActiveDist > options.safeHalfAt1x ? (maxActiveDist / options.safeHalfAt1x) * boost : 1.0;

  const desiredZoom = Math.max(1.0, Math.min(options.maxZoom, Math.max(spanZoom, containmentZoom)));
  return { hasTarget: true, desiredLocalX, desiredZoom, phraseSpanX };
}

/**
 * Reusable smoothed focus/zoom state hook for R3F camera controllers.
 */
export function useSmartFretboardCamera(initialFocusFret = 5) {
  const focusXRef = useRef(getFretCenterX(initialFocusFret));
  const zoomRef = useRef(1.0);

  const step = (
    safeDelta: number,
    desiredFocusX: number,
    desiredZoom: number,
    lateralRate: number,
    zoomOutRate: number,
    zoomInRate: number,
  ) => {
    const zoomRate = desiredZoom > zoomRef.current ? zoomOutRate : zoomInRate;
    const zoomAlpha = 1 - Math.exp(-safeDelta * zoomRate);
    const focusAlpha = 1 - Math.exp(-safeDelta * lateralRate);
    zoomRef.current = zoomRef.current + (desiredZoom - zoomRef.current) * zoomAlpha;
    focusXRef.current = focusXRef.current + (desiredFocusX - focusXRef.current) * focusAlpha;
    return { focusX: focusXRef.current, zoom: zoomRef.current };
  };

  return { focusXRef, zoomRef, step };
}
