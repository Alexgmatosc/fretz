import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { MeasureInfo, NoteEvent } from '../../core/engine/types';
import { findMeasureAtMs } from '../../core/engine/PlaybackClock';
import { getStringLabels } from '../../core/music/TuningHelper';
import type { ColorTheme } from '../../core/visual/colorThemes';
import { subscribeFrame, wakeFrameScheduler } from '../../store/frameScheduler';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';

interface ScrollingTabCanvasProps {
  stringCount: number;
  tuning: number[];
  className?: string;
  /** Renders with a transparent backdrop (no box or rail background) for social video overlays. */
  transparent?: boolean;
  /** Optional ref populated with a synchronous draw trigger for deterministic offline MP4 export. */
  renderNowRef?: MutableRefObject<((songMs?: number) => void) | null>;
  /** Enables direct drag / wheel scrubbing across the 2D tab to navigate measures smoothly. */
  onSeekMs?: (timeMs: number) => void;
  /** Optional Shift+Click handler on the 2D tab to set A–B clip boundaries directly. */
  onShiftClickMeasure?: (measureIndex: number) => void;
}

const PIXELS_PER_SECOND = 210;
const PLAYHEAD_RATIO = 0.22;
const LEFT_RAIL_WIDTH = 38;

function findFirstNoteIndex(notes: NoteEvent[], targetMs: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((notes[mid]?.startMs ?? 0) < targetMs) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return Math.max(0, low - 8);
}

function findFirstMeasureIndex(measures: MeasureInfo[], targetMs: number): number {
  let low = 0;
  let high = measures.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((measures[mid]?.endMs ?? 0) < targetMs) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function formatBendLabel(quarterTones: number): string {
  if (quarterTones <= 2) return '½';
  if (quarterTones === 3) return '¾';
  if (quarterTones === 4) return 'full';
  if (quarterTones === 6) return '1½';
  return `${(quarterTones / 4).toFixed(1)}`;
}

function getUnifiedNoteColor(note: NoteEvent, theme: ColorTheme, displayFret = note.fret): string {
  if (note.isMuted) return theme.muted;
  if (note.isHarmonic) return theme.harmonic;
  if (note.isBend) return theme.bend;
  if (displayFret === 0) return theme.openString;
  return theme.fretted;
}

function formatShortTime(ms: number): string {
  const totalSec = Math.floor(Math.max(0, ms) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Ultra-fluid 60/120 FPS horizontal scrolling tablature with unified colors
 * and crisp graphical Guitar Pro techniques:
 * - Curved H / P slur arcs
 * - Diagonal slide connectors (/)
 * - Curved bend arrows with step labels (½, full, 1½)
 * - Vibrato waves (~~~)
 * - Palm mute (PM), Harmonics (<>), Ghost notes ((n)), Dead notes (X)
 * - Interactive direct drag & wheel scrubbing when `onSeekMs` is provided.
 */
export function ScrollingTabCanvas({
  stringCount,
  tuning,
  className,
  transparent = false,
  renderNowRef,
  onSeekMs,
  onShiftClickMeasure,
}: ScrollingTabCanvasProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const stringLabels = useMemo(() => getStringLabels(tuning, count), [tuning, count]);

  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const capoFret = useAppStore((s) => s.capoFret);
  const loopRef = useRef<{ start: number | null; end: number | null }>({
    start: loopStartMeasure,
    end: loopEndMeasure,
  });
  const capoRef = useRef<number>(capoFret);
  useEffect(() => {
    loopRef.current = { start: loopStartMeasure, end: loopEndMeasure };
    wakeFrameScheduler(200);
  }, [loopStartMeasure, loopEndMeasure]);
  useEffect(() => {
    capoRef.current = capoFret;
    wakeFrameScheduler(200);
  }, [capoFret]);

  const interactive = Boolean(!transparent && !renderNowRef && onSeekMs);
  const [isDragging, setIsDragging] = useState(false);
  const [scrubHud, setScrubHud] = useState<{ bar: number; time: string } | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startMs: number;
    moved: boolean;
    lastMs: number;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startMs: 0,
    moved: false,
    lastMs: 0,
  });
  const wheelTimerRef = useRef<number | null>(null);
  const wheelTargetMsRef = useRef<number | null>(null);

  const updateScrubPreview = useCallback((targetMs: number) => {
    const { endMs, measures } = playbackRef;
    const clamped = Math.max(0, endMs > 0 ? Math.min(endMs, targetMs) : targetMs);
    playbackRef.currentMs = clamped;
    playbackRef.lastSyncPerfMs = performance.now();
    playbackRef.lastUpdatedAt = playbackRef.lastSyncPerfMs;
    wakeFrameScheduler(500);

    const starts = measures.map((m) => m.startMs);
    const barIdx = starts.length > 0 ? findMeasureAtMs(clamped, starts) : 0;
    playbackRef.currentMeasure = barIdx;
    setScrubHud({ bar: barIdx + 1, time: formatShortTime(clamped) });
    return clamped;
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!interactive || e.button !== 0 || playbackRef.measures.length === 0) return;
      const container = containerRef.current;
      if (!container) return;

      // Shift+Click sets A–B loop boundary directly on the clicked bar
      if (e.shiftKey && onShiftClickMeasure) {
        const rect = container.getBoundingClientRect();
        const width = rect.width || 900;
        const playheadX = Math.max(LEFT_RAIL_WIDTH + 64, width * PLAYHEAD_RATIO);
        const clickX = e.clientX - rect.left;
        const clickedMs =
          getInterpolatedCurrentMs() + ((clickX - playheadX) / PIXELS_PER_SECOND) * 1000;
        const starts = playbackRef.measures.map((m) => m.startMs);
        const barIdx = findMeasureAtMs(Math.max(0, clickedMs), starts);
        onShiftClickMeasure(barIdx);
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      const startMs = getInterpolatedCurrentMs();
      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startMs,
        moved: false,
        lastMs: startMs,
      };
      setIsDragging(true);
    },
    [interactive, onShiftClickMeasure],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const ds = dragStateRef.current;
      if (!ds.active || e.pointerId !== ds.pointerId) return;
      const dx = e.clientX - ds.startX;
      if (Math.abs(dx) > 3) ds.moved = true;
      if (!ds.moved) return;

      // Drag left moves forward in time; drag right moves backward (natural DAW/paper-scroll feel)
      const deltaMs = -(dx / PIXELS_PER_SECOND) * 1000;
      ds.lastMs = updateScrubPreview(ds.startMs + deltaMs);
    },
    [updateScrubPreview],
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const ds = dragStateRef.current;
      if (!ds.active || e.pointerId !== ds.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      ds.active = false;
      setIsDragging(false);

      if (ds.moved) {
        onSeekMs?.(ds.lastMs);
      } else {
        // Simple click jumps directly to that spot on the 2D tab!
        const container = containerRef.current;
        if (container && onSeekMs && playbackRef.measures.length > 0) {
          const rect = container.getBoundingClientRect();
          const width = rect.width || 900;
          const playheadX = Math.max(LEFT_RAIL_WIDTH + 64, width * PLAYHEAD_RATIO);
          const clickX = e.clientX - rect.left;
          if (clickX > LEFT_RAIL_WIDTH) {
            const targetMs =
              getInterpolatedCurrentMs() + ((clickX - playheadX) / PIXELS_PER_SECOND) * 1000;
            const clamped = updateScrubPreview(targetMs);
            onSeekMs(clamped);
          }
        }
      }
      window.setTimeout(() => {
        if (!dragStateRef.current.active && wheelTimerRef.current === null) {
          setScrubHud(null);
        }
      }, 350);
    },
    [onSeekMs, updateScrubPreview],
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!interactive || !onSeekMs || playbackRef.measures.length === 0) return;
      // Support both Mac trackpad horizontal swipe (deltaX) and standard mouse wheel (deltaY)
      const deltaPx = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(deltaPx) < 0.5) return;
      e.preventDefault();

      const baseMs = wheelTargetMsRef.current ?? getInterpolatedCurrentMs();
      const nextMs = updateScrubPreview(baseMs + (deltaPx / PIXELS_PER_SECOND) * 1000 * 1.15);
      wheelTargetMsRef.current = nextMs;

      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
      }
      wheelTimerRef.current = window.setTimeout(() => {
        wheelTimerRef.current = null;
        const commitMs = wheelTargetMsRef.current;
        wheelTargetMsRef.current = null;
        if (commitMs !== null) {
          onSeekMs(commitMs);
        }
        if (!dragStateRef.current.active) {
          setScrubHud(null);
        }
      }, 110);
    },
    [interactive, onSeekMs, updateScrubPreview],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d', { alpha: transparent });
    if (!ctx) return;

    let width = container.clientWidth || 900;
    let height = container.clientHeight || 156;
    let dpr = Math.min(2, window.devicePixelRatio || 1);

    // Offscreen static layer caches (rebuilt ONLY on resize / stringCount / tuning change)
    const staticBgCanvas = document.createElement('canvas');
    const staticBgCtx = staticBgCanvas.getContext('2d', { alpha: transparent });
    const staticRailCanvas = document.createElement('canvas');
    const staticRailCtx = staticRailCanvas.getContext('2d', { alpha: transparent });

    const topPad = 26;
    const bottomPad = 18;

    const rebuildStaticLayers = () => {
      const playheadX = Math.max(LEFT_RAIL_WIDTH + 64, width * PLAYHEAD_RATIO);
      const usableHeight = Math.max(60, height - topPad - bottomPad);
      const stringSpacing = count > 1 ? usableHeight / (count - 1) : 0;

      // 1. Static background + horizontal string lines
      staticBgCanvas.width = Math.max(1, Math.floor(width * dpr));
      staticBgCanvas.height = Math.max(1, Math.floor(height * dpr));
      if (staticBgCtx) {
        staticBgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (transparent) {
          staticBgCtx.clearRect(0, 0, width, height);
        } else {
          staticBgCtx.fillStyle = '#18191d';
          staticBgCtx.fillRect(0, 0, width, height);

          staticBgCtx.fillStyle = '#141518';
          staticBgCtx.fillRect(LEFT_RAIL_WIDTH, 0, playheadX - LEFT_RAIL_WIDTH, height);
        }

        for (let s = 0; s < count; s++) {
          const y = topPad + s * stringSpacing;
          staticBgCtx.strokeStyle = transparent
            ? 'rgba(241, 245, 249, 0.3)'
            : 'rgba(148, 163, 184, 0.24)';
          staticBgCtx.lineWidth = 1 + (s / Math.max(1, count - 1)) * 1.0;
          staticBgCtx.beginPath();
          staticBgCtx.moveTo(LEFT_RAIL_WIDTH, y);
          staticBgCtx.lineTo(width, y);
          staticBgCtx.stroke();
        }
      }

      // 2. Static left tuning rail + string labels (drawn over scrolling notes to clip cleanly)
      staticRailCanvas.width = Math.max(1, Math.floor((LEFT_RAIL_WIDTH + 2) * dpr));
      staticRailCanvas.height = Math.max(1, Math.floor(height * dpr));
      if (staticRailCtx) {
        staticRailCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (transparent) {
          staticRailCtx.clearRect(0, 0, LEFT_RAIL_WIDTH + 2, height);
        } else {
          staticRailCtx.fillStyle = '#0d1322';
          staticRailCtx.fillRect(0, 0, LEFT_RAIL_WIDTH, height);
          staticRailCtx.strokeStyle = '#1e293b';
          staticRailCtx.lineWidth = 1;
          staticRailCtx.beginPath();
          staticRailCtx.moveTo(LEFT_RAIL_WIDTH, 0);
          staticRailCtx.lineTo(LEFT_RAIL_WIDTH, height);
          staticRailCtx.stroke();
        }

        staticRailCtx.textAlign = 'center';
        staticRailCtx.textBaseline = 'middle';
        staticRailCtx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        staticRailCtx.fillStyle = transparent ? 'rgba(248, 250, 252, 0.85)' : '#94a3b8';
        for (let s = 0; s < count; s++) {
          const y = topPad + s * stringSpacing;
          staticRailCtx.fillText(stringLabels[s] ?? '', LEFT_RAIL_WIDTH * 0.5, y);
        }
      }
    };

    let lastDrawnCurrentMs = -1;
    let lastDrawnPlaying = false;
    let lastDrawnTrackLen = -1;
    let lastDrawnUpdatedAt = -1;
    let lastDrawnCapo = capoRef.current;

    // Reusable per-string tracker (avoids allocating `new Map()` every frame!)
    const lastNoteByString: Array<{ note: NoteEvent; x: number; y: number } | null> = Array.from(
      { length: 8 },
      () => null,
    );

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = container.clientWidth || 900;
      height = container.clientHeight || 156;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rebuildStaticLayers();
      lastDrawnCurrentMs = -1;
      wakeFrameScheduler(200);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    const drawFrame = (currentMs: number, isPlaying: boolean) => {
      const { trackNotes, measures, colorTheme: theme } = playbackRef;

      const playheadX = Math.max(LEFT_RAIL_WIDTH + 64, width * PLAYHEAD_RATIO);
      const usableHeight = Math.max(60, height - topPad - bottomPad);
      const stringSpacing = count > 1 ? usableHeight / (count - 1) : 0;

      // 1. Blit pre-rendered static backdrop + string lines in a single drawImage call
      ctx.globalAlpha = 1;
      if (transparent) {
        ctx.clearRect(0, 0, width, height);
      }
      ctx.drawImage(staticBgCanvas, 0, 0, width, height);

      const visibleStartMs = currentMs - ((playheadX - LEFT_RAIL_WIDTH) / PIXELS_PER_SECOND) * 1000;
      const visibleEndMs = currentMs + ((width - playheadX) / PIXELS_PER_SECOND) * 1000;

      // 1b. Highlight active A–B clip region directly inside the 2D tab so isolated solos pop visually
      const loop = loopRef.current;
      if (
        !transparent &&
        loop.start !== null &&
        loop.end !== null &&
        measures.length > 0 &&
        loop.start < measures.length &&
        loop.end < measures.length
      ) {
        const lo = Math.min(loop.start, loop.end);
        const hi = Math.max(loop.start, loop.end);
        const mStart = measures[lo];
        const mEnd = measures[hi];
        if (mStart && mEnd && mEnd.endMs >= visibleStartMs && mStart.startMs <= visibleEndMs) {
          const x0 = Math.max(
            LEFT_RAIL_WIDTH,
            playheadX + ((mStart.startMs - currentMs) / 1000) * PIXELS_PER_SECOND,
          );
          const x1 = Math.min(
            width,
            playheadX + ((mEnd.endMs - currentMs) / 1000) * PIXELS_PER_SECOND,
          );
          if (x1 > x0) {
            ctx.fillStyle = 'rgba(59, 130, 246, 0.11)';
            ctx.fillRect(x0, 0, x1 - x0, height);
            ctx.fillStyle = 'rgba(96, 165, 250, 0.65)';
            ctx.fillRect(x0, 0, Math.max(0, x1 - x0), 2);
          }
        }
      }

      // 2. Measure gridlines + bar numbers (O(log N) binary search culling)
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.28)';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#64748b';

      const firstMeasureIdx = findFirstMeasureIndex(measures, visibleStartMs);
      for (let i = firstMeasureIdx; i < measures.length; i++) {
        const m = measures[i]!;
        if (m.startMs > visibleEndMs) break;

        const x = playheadX + ((m.startMs - currentMs) / 1000) * PIXELS_PER_SECOND;
        if (x < LEFT_RAIL_WIDTH) continue;

        ctx.beginPath();
        ctx.moveTo(x, topPad - 6);
        ctx.lineTo(x, height - bottomPad + 6);
        ctx.stroke();

        ctx.fillText(String(m.index + 1), x + 5, 5);
      }

      // 3. Playhead vertical themed laser guide + subtle left sweep trail
      if (isPlaying) {
        const sweepGrad = ctx.createLinearGradient(playheadX - 38, 0, playheadX, 0);
        sweepGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        sweepGrad.addColorStop(1, `${theme.fretted}26`);
        ctx.fillStyle = sweepGrad;
        ctx.fillRect(Math.max(LEFT_RAIL_WIDTH, playheadX - 38), 10, 38, height - 20);
      }

      ctx.strokeStyle = isPlaying ? theme.fretted : 'rgba(148, 163, 184, 0.48)';
      ctx.lineWidth = isPlaying ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(playheadX, 12);
      ctx.lineTo(playheadX, height - 10);
      ctx.stroke();

      ctx.fillStyle = isPlaying ? theme.fretted : '#64748b';
      ctx.beginPath();
      ctx.moveTo(playheadX, 3);
      ctx.lineTo(playheadX + 4.5, 8);
      ctx.lineTo(playheadX, 13);
      ctx.lineTo(playheadX - 4.5, 8);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(playheadX, height - 13);
      ctx.lineTo(playheadX + 4.5, height - 8);
      ctx.lineTo(playheadX, height - 3);
      ctx.lineTo(playheadX - 4.5, height - 8);
      ctx.closePath();
      ctx.fill();

      // 4. First pass: draw technique connectors (H/P slur arcs & Slides) behind note pills
      const firstNoteIdx = findFirstNoteIndex(trackNotes, visibleStartMs - 1500);
      for (let s = 0; s < 8; s++) lastNoteByString[s] = null;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = firstNoteIdx; i < trackNotes.length; i++) {
        const note = trackNotes[i]!;
        if (note.startMs > visibleEndMs + 150) break;

        const strIdx = Math.min(count - 1, Math.max(0, note.stringIndex));
        const x = playheadX + ((note.startMs - currentMs) / 1000) * PIXELS_PER_SECOND;
        const y = topPad + strIdx * stringSpacing;
        const prev = lastNoteByString[strIdx];

        if ((prev && prev.note.isHammerOn) || (prev && prev.note.isPullOff)) {
          const midX = (prev.x + x) * 0.5;
          const arcY = y - 16;
          ctx.strokeStyle = theme.legato;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(prev.x, y - 9);
          ctx.quadraticCurveTo(midX, arcY - 6, x, y - 9);
          ctx.stroke();

          ctx.fillStyle = theme.legato;
          ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(prev.note.isHammerOn ? 'H' : 'P', midX, arcY - 4);
        } else if (prev && prev.note.isSlide) {
          const rising = note.fret >= prev.note.fret;
          ctx.strokeStyle = theme.slide;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(prev.x + 11, rising ? y + 5 : y - 5);
          ctx.lineTo(x - 11, rising ? y - 5 : y + 5);
          ctx.stroke();
        }

        lastNoteByString[strIdx] = { note, x, y };
      }

      // 5. Second pass: draw notes, sustain trails, bends, vibrato, PM, harmonics
      for (let i = firstNoteIdx; i < trackNotes.length; i++) {
        const note = trackNotes[i]!;
        if (note.startMs > visibleEndMs + 80) break;
        const noteEndMs = note.startMs + note.durationMs;
        if (noteEndMs < visibleStartMs - 60) continue;

        const x = playheadX + ((note.startMs - currentMs) / 1000) * PIXELS_PER_SECOND;
        const y = topPad + Math.min(count - 1, Math.max(0, note.stringIndex)) * stringSpacing;
        const durationPx = Math.max(14, (note.durationMs / 1000) * PIXELS_PER_SECOND);

        const isActive = note.startMs <= currentMs && currentMs < noteEndMs;
        const isPast = noteEndMs < currentMs;
        const activeCapo = capoRef.current;
        const displayFret = activeCapo > 0 ? Math.max(0, note.fret - activeCapo) : note.fret;
        const color = getUnifiedNoteColor(note, theme, displayFret);

        let alpha = 1;
        if (isPast) {
          const pastRatio = Math.max(
            0,
            (x - LEFT_RAIL_WIDTH) / Math.max(1, playheadX - LEFT_RAIL_WIDTH),
          );
          alpha = 0.14 + pastRatio * 0.3;
        }

        // Sustain trail bar with smooth fading linear gradient (more depth than a flat bar)
        if (durationPx > 24 && !note.isMuted) {
          const trailW = Math.max(0, durationPx - 12);
          const trailGrad = ctx.createLinearGradient(x + 8, y, x + 8 + trailW, y);
          trailGrad.addColorStop(0, color);
          trailGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.globalAlpha = isActive ? 0.52 : isPast ? alpha * 0.35 : 0.26;
          ctx.fillStyle = trailGrad;
          ctx.beginPath();
          ctx.roundRect(x + 8, y - 2.5, trailW, 5, 2.5);
          ctx.fill();
        }

        // Graphical Bend + Hold + Release arrow
        if (note.isBend) {
          ctx.globalAlpha = alpha;
          const bendColor = isActive ? '#fbbf24' : '#e2e8f0';
          ctx.strokeStyle = bendColor;
          ctx.fillStyle = bendColor;
          ctx.lineWidth = 1.6;

          const bx = x + 12;
          const by = y;
          const peakY = Math.max(12, by - 16);
          const hasRelease =
            note.bendCurve.length >= 3 &&
            (note.bendCurve[note.bendCurve.length - 1]?.quarterTones ?? 4) < note.bendQuarterTones;

          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(bx + 11, by, bx + 11, peakY);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(bx + 11, peakY - 4);
          ctx.lineTo(bx + 8, peakY + 2);
          ctx.lineTo(bx + 14, peakY + 2);
          ctx.closePath();
          ctx.fill();

          if (note.bendQuarterTones > 0) {
            ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillText(formatBendLabel(note.bendQuarterTones), bx + 11, peakY - 8);
          }

          if (hasRelease && durationPx > 28) {
            const releaseX = Math.min(x + durationPx - 6, bx + Math.max(24, durationPx * 0.65));
            ctx.beginPath();
            ctx.moveTo(bx + 14, peakY);
            ctx.lineTo(releaseX - 8, peakY);
            ctx.quadraticCurveTo(releaseX, peakY, releaseX, by - 2);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(releaseX, by + 1);
            ctx.lineTo(releaseX - 3, by - 4);
            ctx.lineTo(releaseX + 3, by - 4);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Graphical Vibrato wave (~)
        if (note.isVibrato) {
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 1.4;
          const vy = Math.max(12, y - 14);
          ctx.beginPath();
          const waves = Math.min(28, Math.max(14, durationPx * 0.55));
          for (let dx = 0; dx <= waves; dx += 3) {
            const px = x - 6 + dx;
            const py = vy + Math.sin(dx * 0.75) * 2.2;
            if (dx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }

        // Palm Mute tag (PM)
        if (note.isPalmMute) {
          ctx.globalAlpha = alpha * 0.9;
          ctx.fillStyle = '#94a3b8';
          ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText('PM', x, Math.max(10, y - 15));
        }

        // Note pill with tactile attack pop + expanding impact bloom on playhead strike
        const displayLabel = note.isMuted
          ? 'X'
          : note.isHarmonic
            ? `<${displayFret}>`
            : note.isGhost
              ? `(${displayFret})`
              : String(displayFret);
        const attackAgeMs = isActive ? Math.max(0, currentMs - note.startMs) : 999;
        const popScale =
          isActive && attackAgeMs < 130
            ? 1 + Math.sin((attackAgeMs / 130) * Math.PI) * 0.14
            : isActive
              ? 1.04
              : 1;
        const pillW = Math.max(22, displayLabel.length * 8 + 10) * popScale;
        const pillH = 20 * popScale;
        const pillX = x - pillW * 0.5;
        const pillY = y - pillH * 0.5;

        if (isActive) {
          // Crisp expanding impact bloom in the first 180ms of attack
          if (attackAgeMs < 180) {
            const bloomT = attackAgeMs / 180;
            const bloomExpand = (1 - Math.pow(1 - bloomT, 3)) * 10;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            ctx.globalAlpha = alpha * (1 - bloomT) * 0.72;
            ctx.beginPath();
            ctx.roundRect(
              pillX - bloomExpand,
              pillY - bloomExpand * 0.75,
              pillW + bloomExpand * 2,
              pillH + bloomExpand * 1.5,
              7 + bloomExpand * 0.4,
            );
            ctx.stroke();
          }

          ctx.fillStyle = color;
          ctx.globalAlpha = alpha * (transparent ? 0.2 : 0.15);
          ctx.beginPath();
          ctx.roundRect(pillX - 4.5, pillY - 4.5, pillW + 9, pillH + 9, 8);
          ctx.fill();

          ctx.globalAlpha = alpha * (transparent ? 0.42 : 0.32);
          ctx.beginPath();
          ctx.roundRect(pillX - 2, pillY - 2, pillW + 4, pillH + 4, 6.5);
          ctx.fill();
        }

        ctx.globalAlpha = alpha;
        ctx.fillStyle = isActive
          ? color
          : transparent
            ? 'rgba(8, 12, 20, 0.84)'
            : 'rgba(10, 14, 24, 0.95)';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 4.5);
        ctx.fill();

        if (!isActive) {
          ctx.strokeStyle = note.isGhost ? 'rgba(148,163,184,0.55)' : 'rgba(255,255,255,0.16)';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          // Signature Fretz colored bottom accent bar on upcoming pills for crisp visual hierarchy
          ctx.fillStyle = note.isGhost ? 'rgba(148,163,184,0.5)' : color;
          ctx.fillRect(pillX + 3.5, pillY + pillH - 2.3, pillW - 7, 2);
        }

        ctx.fillStyle = isActive
          ? note.isBend && !note.isMuted && !note.isHarmonic
            ? theme.bendText
            : displayFret === 0 || note.isMuted || note.isHarmonic
              ? '#ffffff'
              : theme.frettedText
          : '#f8fafc';
        ctx.font = isActive
          ? '800 12px ui-monospace, SFMono-Regular, Menlo, monospace'
          : '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(displayLabel, x, y + 0.5);
      }

      // 6. Blit pre-rendered left tuning rail over scrolled notes
      ctx.globalAlpha = 1;
      if (transparent) {
        ctx.clearRect(0, 0, LEFT_RAIL_WIDTH, height);
      }
      ctx.drawImage(staticRailCanvas, 0, 0, LEFT_RAIL_WIDTH + 2, height);

      // 6b. Compact CAPO badge pinned inside the left rail when capo is active
      if (capoRef.current > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(3, 4, LEFT_RAIL_WIDTH - 6, 13, 3.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#bae6fd';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(`C${capoRef.current}`, LEFT_RAIL_WIDTH * 0.5, 10.8);
        ctx.restore();
      }
    };

    if (renderNowRef) {
      renderNowRef.current = (songMs?: number) => {
        drawFrame(songMs ?? getInterpolatedCurrentMs(), true);
      };
    }

    // Subscribe to Fretz's single master rAF scheduler at native 60/120 Hz (zero 45 FPS judder!)
    const unsubscribe = subscribeFrame((frame) => {
      if (playbackRef.exportTimeMs !== null) return;

      const { trackNotes } = playbackRef;
      const stateChanged =
        Math.abs(frame.currentMs - lastDrawnCurrentMs) > 0.2 ||
        frame.isPlaying !== lastDrawnPlaying ||
        trackNotes.length !== lastDrawnTrackLen ||
        frame.lastUpdatedAt !== lastDrawnUpdatedAt ||
        capoRef.current !== lastDrawnCapo;

      if (stateChanged) {
        lastDrawnCurrentMs = frame.currentMs;
        lastDrawnPlaying = frame.isPlaying;
        lastDrawnTrackLen = trackNotes.length;
        lastDrawnUpdatedAt = frame.lastUpdatedAt;
        lastDrawnCapo = capoRef.current;
        drawFrame(frame.currentMs, frame.isPlaying);
      }
    }, 500);

    return () => {
      if (renderNowRef) {
        renderNowRef.current = null;
      }
      unsubscribe();
      observer.disconnect();
    };
  }, [count, stringLabels, transparent, renderNowRef]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onWheel={handleWheel}
      title={
        interactive
          ? 'Drag or scroll to navigate · Click to jump · Shift+Click to set A–B'
          : undefined
      }
      className={
        className ??
        `relative h-[152px] w-full shrink-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-lg shadow-black/25 select-none sm:h-[164px] ${
          interactive ? (isDragging ? 'cursor-grabbing touch-none' : 'cursor-grab touch-none') : ''
        }`
      }
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {interactive && scrubHud && (
        <div className="pointer-events-none absolute top-2 right-2.5 z-10 flex items-center gap-1.5 rounded-md border border-[#3b82f6]/50 bg-[#0d0f14]/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-100 tabular-nums shadow-lg">
          <span>Bar {scrubHud.bar}</span>
          <span className="text-white/25">·</span>
          <span className="text-neutral-300">{scrubHud.time}</span>
        </div>
      )}
    </div>
  );
}
