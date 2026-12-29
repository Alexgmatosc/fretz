import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import type { MeasureInfo, NoteEvent } from '../../core/engine/types';
import { getStringLabels } from '../../core/music/TuningHelper';
import { subscribeFrame, wakeFrameScheduler } from '../../store/frameScheduler';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';

interface ScrollingTabCanvasProps {
  stringCount: number;
  tuning: number[];
  className?: string;
  /** Renders with a transparent backdrop (no box or rail background) for social video overlays. */
  transparent?: boolean;
  /** Optional ref populated with a synchronous draw trigger for deterministic offline MP4 export. */
  renderNowRef?: MutableRefObject<((songMs?: number) => void) | null>;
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

function getUnifiedNoteColor(note: NoteEvent): string {
  if (note.isMuted) return '#fb7185'; // Vibrant rose dead note (X)
  if (note.isHarmonic) return '#38bdf8'; // Crisp sky-cyan harmonic (<>)
  if (note.fret === 0) return '#ef4444'; // Matches 3D open-string red!
  return '#fbbf24'; // Rich golden-amber fretted note
}

/**
 * Ultra-fluid 60/120 FPS horizontal scrolling tablature with unified colors
 * and crisp graphical Guitar Pro techniques:
 * - Curved H / P slur arcs
 * - Diagonal slide connectors (/)
 * - Curved bend arrows with step labels (½, full, 1½)
 * - Vibrato waves (~~~)
 * - Palm mute (PM), Harmonics (<>), Ghost notes ((n)), Dead notes (X)
 */
export function ScrollingTabCanvas({
  stringCount,
  tuning,
  className,
  transparent = false,
  renderNowRef,
}: ScrollingTabCanvasProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const stringLabels = useMemo(() => getStringLabels(tuning, count), [tuning, count]);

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
      const { trackNotes, measures } = playbackRef;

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

      // 3. Playhead vertical guide
      ctx.strokeStyle = isPlaying ? 'rgba(253, 224, 71, 0.9)' : 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = isPlaying ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(playheadX, 12);
      ctx.lineTo(playheadX, height - 10);
      ctx.stroke();

      ctx.fillStyle = isPlaying ? '#fde047' : '#64748b';
      ctx.fillRect(playheadX - 3, 4, 6, 8);
      ctx.fillRect(playheadX - 3, height - 12, 6, 8);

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
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(prev.x, y - 9);
          ctx.quadraticCurveTo(midX, arcY - 6, x, y - 9);
          ctx.stroke();

          ctx.fillStyle = '#38bdf8';
          ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(prev.note.isHammerOn ? 'H' : 'P', midX, arcY - 4);
        } else if (prev && prev.note.isSlide) {
          const rising = note.fret >= prev.note.fret;
          ctx.strokeStyle = '#fb923c';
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
        const color = getUnifiedNoteColor(note);

        let alpha = 1;
        if (isPast) {
          const pastRatio = Math.max(
            0,
            (x - LEFT_RAIL_WIDTH) / Math.max(1, playheadX - LEFT_RAIL_WIDTH),
          );
          alpha = 0.14 + pastRatio * 0.3;
        }

        // Sustain trail bar
        if (durationPx > 24 && !note.isMuted) {
          ctx.globalAlpha = isActive ? 0.45 : isPast ? alpha * 0.4 : 0.22;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect(x + 8, y - 3, Math.max(0, durationPx - 12), 6, 3);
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

        // Note pill / cutout with layered translucent halo glow (zero `ctx.shadowBlur` cost!)
        const displayLabel = note.isMuted
          ? 'X'
          : note.isHarmonic
            ? `<${note.fret}>`
            : note.isGhost
              ? `(${note.fret})`
              : String(note.fret);
        const pillW = Math.max(21, displayLabel.length * 8 + 9);
        const pillH = 19;
        const pillX = x - pillW * 0.5;
        const pillY = y - pillH * 0.5;

        if (isActive) {
          ctx.fillStyle = color;
          ctx.globalAlpha = alpha * (transparent ? 0.22 : 0.16);
          ctx.beginPath();
          ctx.roundRect(pillX - 4.5, pillY - 4.5, pillW + 9, pillH + 9, 9.5);
          ctx.fill();

          ctx.globalAlpha = alpha * (transparent ? 0.42 : 0.32);
          ctx.beginPath();
          ctx.roundRect(pillX - 2, pillY - 2, pillW + 4, pillH + 4, 7.5);
          ctx.fill();
        }

        ctx.globalAlpha = alpha;
        ctx.fillStyle = isActive
          ? color
          : transparent
            ? 'rgba(10, 12, 20, 0.82)'
            : 'rgba(11, 15, 25, 0.94)';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 6);
        ctx.fill();

        if (!isActive) {
          ctx.strokeStyle = note.isGhost ? 'rgba(148,163,184,0.65)' : color;
          ctx.lineWidth = transparent ? 1.6 : 1.35;
          ctx.stroke();
        }

        ctx.fillStyle = isActive
          ? note.fret === 0 || note.isMuted
            ? '#ffffff'
            : '#09090b'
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
        frame.lastUpdatedAt !== lastDrawnUpdatedAt;

      if (stateChanged) {
        lastDrawnCurrentMs = frame.currentMs;
        lastDrawnPlaying = frame.isPlaying;
        lastDrawnTrackLen = trackNotes.length;
        lastDrawnUpdatedAt = frame.lastUpdatedAt;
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
      className={
        className ??
        'h-[152px] w-full shrink-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-lg shadow-black/25 sm:h-[164px]'
      }
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
