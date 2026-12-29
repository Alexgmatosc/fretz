import type { MeasureInfo } from '../engine/types';
import { sampleDifficultyBgColor } from '../music/DifficultyAnalyzer';

export type ExportAspectRatio = '9:16' | '16:9';
export type ExportRangeMode = 'full' | 'loop' | 'custom';
export type ExportTabStyle = 'off' | 'minimal' | 'card';
export type ExportBackgroundPresetId =
  'dynamic' | 'midnight' | 'crimson' | 'amber' | 'pitch' | 'custom';

export interface ExportDimensions {
  width: number;
  height: number;
}

export const EXPORT_DIMENSIONS: Record<ExportAspectRatio, ExportDimensions> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

export const EXPORT_INTRO_MS = 1000;
export const EXPORT_OUTRO_MS = 1000;

export type ExportAnimPhase = 'idle' | 'intro' | 'playing' | 'outro';

export interface ExportAnimState {
  phase: ExportAnimPhase;
  progress: number; // 0..1 within current intro/outro phase
}

/**
 * Word-wraps text cleanly to fit `maxWidth` without ever truncating with "..." or squashing glyphs.
 */
function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0]!;
  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]!}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i]!;
    }
  }
  lines.push(current);
  return lines;
}

export interface ExportBackgroundPreset {
  id: Exclude<ExportBackgroundPresetId, 'custom'>;
  label: string;
  topColor: string;
  midColor: string;
  bottomColor: string;
  accentGlow: string;
}

export const EXPORT_BACKGROUND_PRESETS: ExportBackgroundPreset[] = [
  {
    id: 'dynamic',
    label: 'Dynamic (#19)',
    topColor: '#101824',
    midColor: '#1e162c',
    bottomColor: '#0c0d12',
    accentGlow: '#a855f7',
  },
  {
    id: 'midnight',
    label: 'Studio Midnight',
    topColor: '#0f172a',
    midColor: '#131b2e',
    bottomColor: '#090b10',
    accentGlow: '#38bdf8',
  },
  {
    id: 'crimson',
    label: 'Crimson Stage',
    topColor: '#2d0f24',
    midColor: '#451226',
    bottomColor: '#120912',
    accentGlow: '#fb7185',
  },
  {
    id: 'amber',
    label: 'Warm Studio',
    topColor: '#271a11',
    midColor: '#362214',
    bottomColor: '#110d0a',
    accentGlow: '#f59e0b',
  },
  {
    id: 'pitch',
    label: 'Pitch Black',
    topColor: '#090a0d',
    midColor: '#0d0f14',
    bottomColor: '#060709',
    accentGlow: '#64748b',
  },
];

export interface ResolvedExportRange {
  startMeasure: number;
  endMeasure: number;
  startMs: number;
  endMs: number;
  durationMs: number;
}

/**
 * Resolves a safe, clamped export measure & millisecond range for full song, A-B loop, or custom bars.
 */
export function resolveExportRange(
  measures: MeasureInfo[],
  mode: ExportRangeMode,
  customStartMeasure: number,
  customEndMeasure: number,
  loopStartMeasure: number | null,
  loopEndMeasure: number | null,
): ResolvedExportRange | null {
  if (measures.length === 0) return null;
  const maxIdx = measures.length - 1;

  let rawStart = 0;
  let rawEnd = maxIdx;

  if (mode === 'loop' && loopStartMeasure !== null && loopEndMeasure !== null) {
    rawStart = loopStartMeasure;
    rawEnd = loopEndMeasure;
  } else if (mode === 'custom') {
    rawStart = customStartMeasure;
    rawEnd = customEndMeasure;
  }

  const clampedA = Math.max(0, Math.min(maxIdx, Math.round(rawStart)));
  const clampedB = Math.max(0, Math.min(maxIdx, Math.round(rawEnd)));
  const startMeasure = Math.min(clampedA, clampedB);
  const endMeasure = Math.max(clampedA, clampedB);

  const startMs = measures[startMeasure]?.startMs ?? 0;
  const endMs = measures[endMeasure]?.endMs ?? startMs;
  const durationMs = Math.max(0, endMs - startMs);

  return {
    startMeasure,
    endMeasure,
    startMs,
    endMs,
    durationMs,
  };
}

// Prefer hardware-accelerated H.264 / MP4 / VP8 encoders so macOS/Windows GPU
// encodes 1080x1920@60 smoothly instead of choking the CPU on software VP9.
const PREFERRED_MIME_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=h264,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
] as const;

export function pickSupportedMimeType(isTypeSupported?: (mime: string) => boolean): string {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (m: string) => MediaRecorder.isTypeSupported(m)
      : null);

  if (!checker) return 'video/webm';

  for (const candidate of PREFERRED_MIME_TYPES) {
    if (checker(candidate)) {
      return candidate;
    }
  }
  return 'video/webm';
}

export function buildExportFileName(
  title: string,
  aspectRatio: ExportAspectRatio,
  mimeType: string,
): string {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'fretz-clip';
  const ratioTag = aspectRatio === '9:16' ? '9x16' : '16x9';
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  return `${slug}-${ratioTag}.${ext}`;
}

export interface CompositorOptions {
  aspectRatio: ExportAspectRatio;
  backgroundPreset: ExportBackgroundPresetId;
  customImage: HTMLImageElement | null;
  backgroundBlurPx: number;
  vignetteStrength: number; // 0..1
  tabStyle: ExportTabStyle;
  showHeader: boolean;
  showWatermark: boolean;
  title: string;
  artist: string;
  trackName: string;
  difficultyIntensity: number; // 0..1
  /** Optional 0..1 multiplier for smooth intro/outro fades of overlays (tab & title). */
  overlayOpacity?: number;
}

const rgbScratch = { r: 0, g: 0, b: 0 };

/**
 * Pre-rendered static layer cache created ONCE at the start of an export session.
 * Eliminates expensive per-frame `ctx.filter`, `shadowBlur`, gradient creation, and
 * word-wrapping so `captureLoop` only executes fast GPU-backed `drawImage` blits (<1ms/frame).
 */
export interface CachedExportLayers {
  bgCanvas: HTMLCanvasElement;
  overlayCanvas: HTMLCanvasElement;
  topScrimCanvas: HTMLCanvasElement | null;
  tabRect: { x: number; y: number; w: number; h: number } | null;
}

export function createCachedExportLayers(
  width: number,
  height: number,
  options: Omit<CompositorOptions, 'overlayOpacity' | 'difficultyIntensity'>,
): CachedExportLayers {
  const isVertical = options.aspectRatio === '9:16';

  // 1. Pre-render background + vignette once (including any expensive Gaussian blur)
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = width;
  bgCanvas.height = height;
  const bgCtx = bgCanvas.getContext('2d');
  if (bgCtx) {
    if (options.backgroundPreset === 'custom' && options.customImage) {
      bgCtx.save();
      if (options.backgroundBlurPx > 0) {
        bgCtx.filter = `blur(${options.backgroundBlurPx}px)`;
      }
      const img = options.customImage;
      const scale = Math.max(width / Math.max(1, img.width), height / Math.max(1, img.height));
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      bgCtx.drawImage(img, (width - drawW) * 0.5, (height - drawH) * 0.5, drawW, drawH);
      bgCtx.restore();
      bgCtx.fillStyle = 'rgba(8, 10, 14, 0.45)';
      bgCtx.fillRect(0, 0, width, height);
    } else {
      const preset =
        EXPORT_BACKGROUND_PRESETS.find((p) => p.id === options.backgroundPreset) ??
        EXPORT_BACKGROUND_PRESETS[0]!;
      const grad = bgCtx.createLinearGradient(0, 0, width * 0.4, height);
      grad.addColorStop(0, preset.topColor);
      grad.addColorStop(0.55, preset.midColor);
      grad.addColorStop(1, preset.bottomColor);
      bgCtx.fillStyle = grad;
      bgCtx.fillRect(0, 0, width, height);
    }

    if (options.vignetteStrength > 0.01) {
      const rad = Math.hypot(width, height) * 0.62;
      const vig = bgCtx.createRadialGradient(
        width * 0.5,
        height * 0.52,
        rad * 0.35,
        width * 0.5,
        height * 0.52,
        rad,
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, `rgba(4, 5, 8, ${Math.min(0.85, options.vignetteStrength * 0.72)})`);
      bgCtx.fillStyle = vig;
      bgCtx.fillRect(0, 0, width, height);
    }
  }

  // 2. Pre-calculate tab geometry + optional top scrim
  const padX = isVertical ? 56 : 72;
  const topY = isVertical ? 112 : 48;
  const tabW = width - padX * 2;
  const tabH = isVertical ? 260 : 196;
  const tabRect = options.tabStyle !== 'off' ? { x: padX, y: topY, w: tabW, h: tabH } : null;

  let topScrimCanvas: HTMLCanvasElement | null = null;
  if (tabRect) {
    topScrimCanvas = document.createElement('canvas');
    topScrimCanvas.width = width;
    topScrimCanvas.height = topY + tabH + 120;
    const tCtx = topScrimCanvas.getContext('2d');
    if (tCtx) {
      if (options.tabStyle === 'minimal') {
        const topScrim = tCtx.createLinearGradient(0, 0, 0, topScrimCanvas.height);
        topScrim.addColorStop(0, 'rgba(6, 7, 11, 0.78)');
        topScrim.addColorStop(0.75, 'rgba(6, 7, 11, 0.3)');
        topScrim.addColorStop(1, 'rgba(6, 7, 11, 0)');
        tCtx.fillStyle = topScrim;
        tCtx.fillRect(0, 0, width, topScrimCanvas.height);
      } else {
        tCtx.fillStyle = 'rgba(13, 15, 20, 0.86)';
        tCtx.beginPath();
        tCtx.roundRect(tabRect.x, tabRect.y, tabRect.w, tabRect.h, 22);
        tCtx.fill();
        tCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        tCtx.lineWidth = 2;
        tCtx.stroke();
      }
    }
  }

  // 3. Pre-render bottom scrim, multi-line wrapped bold Title, Artist·Track, and FRETZ 3D badge ONCE
  const overlayCanvas = document.createElement('canvas');
  overlayCanvas.width = width;
  overlayCanvas.height = height;
  const oCtx = overlayCanvas.getContext('2d');
  if (oCtx && (options.showHeader || options.showWatermark)) {
    const bottomPad = isVertical ? 148 : 66;
    const scrimH = isVertical ? 520 : 320;
    const bottomScrim = oCtx.createLinearGradient(0, height - scrimH, 0, height);
    bottomScrim.addColorStop(0, 'rgba(4, 5, 8, 0)');
    bottomScrim.addColorStop(0.5, 'rgba(4, 5, 8, 0.6)');
    bottomScrim.addColorStop(1, 'rgba(4, 5, 8, 0.92)');
    oCtx.fillStyle = bottomScrim;
    oCtx.fillRect(0, height - scrimH, width, scrimH);

    if (options.showWatermark) {
      oCtx.save();
      const label = 'FRETZ 3D';
      oCtx.font = `700 ${isVertical ? 22 : 18}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const metrics = oCtx.measureText(label);
      const pillW = metrics.width + 32;
      const pillH = isVertical ? 44 : 36;
      const pillX = width - padX - pillW;
      const pillY = height - bottomPad - pillH;

      oCtx.fillStyle = 'rgba(12, 14, 19, 0.72)';
      oCtx.beginPath();
      oCtx.roundRect(pillX, pillY, pillW, pillH, 12);
      oCtx.fill();
      oCtx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      oCtx.lineWidth = 1.5;
      oCtx.stroke();

      oCtx.fillStyle = 'rgba(248, 250, 252, 0.92)';
      oCtx.textAlign = 'center';
      oCtx.textBaseline = 'middle';
      oCtx.fillText(label, pillX + pillW * 0.5, pillY + pillH * 0.5 + 1);
      oCtx.restore();
    }

    if (options.showHeader && options.title.trim()) {
      const watermarkReserve = options.showWatermark ? (isVertical ? 210 : 180) : 0;
      const maxTitleWidth = Math.max(260, width - padX * 2 - watermarkReserve);
      const sub = [options.artist.trim(), options.trackName.trim()].filter(Boolean).join(' · ');

      oCtx.save();
      oCtx.textAlign = 'left';
      oCtx.textBaseline = 'bottom';
      oCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      oCtx.shadowBlur = 18;
      oCtx.shadowOffsetY = 4;

      const baseY = height - bottomPad;
      const subFontSize = isVertical ? 30 : 25;
      const subLineH = isVertical ? 40 : 32;
      let subLines: string[] = [];

      if (sub) {
        oCtx.fillStyle = 'rgba(226, 232, 240, 0.88)';
        oCtx.font = `600 ${subFontSize}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
        subLines = wrapTextLines(oCtx, sub, maxTitleWidth);
        for (let i = 0; i < subLines.length; i++) {
          const lineY = baseY - (subLines.length - 1 - i) * subLineH;
          oCtx.fillText(subLines[i]!, padX, lineY);
        }
        oCtx.shadowBlur = 20;
      }

      const subHeight = subLines.length > 0 ? subLines.length * subLineH + 10 : 0;
      const titleFontSize = isVertical ? 60 : 52;
      const titleLineH = isVertical ? 68 : 58;
      oCtx.fillStyle = 'rgba(255, 255, 255, 0.99)';
      oCtx.font = `800 ${titleFontSize}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
      const titleLines = wrapTextLines(oCtx, options.title, maxTitleWidth);
      const titleBaseY = baseY - subHeight;
      for (let i = 0; i < titleLines.length; i++) {
        const lineY = titleBaseY - (titleLines.length - 1 - i) * titleLineH;
        oCtx.fillText(titleLines[i]!, padX, lineY);
      }
      oCtx.restore();
    }
  }

  return { bgCanvas, overlayCanvas, topScrimCanvas, tabRect };
}

/**
 * Ultra-fast GPU-backed per-frame composite using pre-rendered `CachedExportLayers`.
 * Runs in <1ms per frame at 1080x1920 so WebGL + MediaRecorder stay locked at 60 FPS!
 */
export function drawFastCachedStudioFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  webglCanvas: HTMLCanvasElement,
  tabCanvas: HTMLCanvasElement | null,
  layers: CachedExportLayers,
  overlayOpacity: number,
  dynamicBgTint: { r: number; g: number; b: number; alpha: number } | null,
): void {
  // 1. Blit pre-rendered background (with vignette / blur already baked in!)
  ctx.drawImage(layers.bgCanvas, 0, 0);

  // Optional lightweight flat tint for dynamic difficulty mood (zero gradient allocation!)
  if (dynamicBgTint && dynamicBgTint.alpha > 0.01) {
    ctx.fillStyle = `rgba(${dynamicBgTint.r}, ${dynamicBgTint.g}, ${dynamicBgTint.b}, ${dynamicBgTint.alpha})`;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Blit 3D WebGL fretboard (cover-fit)
  if (webglCanvas.width > 0 && webglCanvas.height > 0) {
    const srcAspect = webglCanvas.width / webglCanvas.height;
    const dstAspect = width / height;
    let sx = 0;
    let sy = 0;
    let sw = webglCanvas.width;
    let sh = webglCanvas.height;
    if (srcAspect > dstAspect) {
      sw = webglCanvas.height * dstAspect;
      sx = (webglCanvas.width - sw) * 0.5;
    } else {
      sh = webglCanvas.width / dstAspect;
      sy = (webglCanvas.height - sh) * 0.5;
    }
    ctx.drawImage(webglCanvas, sx, sy, sw, sh, 0, 0, width, height);
  }

  // 3. Blit 2D tab + baked title/watermark overlay with smooth intro/outro fade
  if (overlayOpacity > 0.01) {
    ctx.globalAlpha = Math.min(1, overlayOpacity);
    if (layers.topScrimCanvas && layers.tabRect && tabCanvas && tabCanvas.width > 0) {
      ctx.drawImage(layers.topScrimCanvas, 0, 0);
      ctx.drawImage(
        tabCanvas,
        layers.tabRect.x,
        layers.tabRect.y,
        layers.tabRect.w,
        layers.tabRect.h,
      );
    }
    ctx.drawImage(layers.overlayCanvas, 0, 0);
    ctx.globalAlpha = 1;
  }
}

/**
 * Draws a single composited studio frame onto the offscreen export canvas (1080x1920 or 1920x1080).
 * Combines background (dynamic/preset/custom image), 3D WebGL stage, 2D scrolling tab, and branding.
 */
export function drawCompositedStudioFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  webglCanvas: HTMLCanvasElement,
  tabCanvas: HTMLCanvasElement | null,
  options: CompositorOptions,
): void {
  const isVertical = options.aspectRatio === '9:16';

  // 1. Studio background layer
  if (options.backgroundPreset === 'custom' && options.customImage) {
    ctx.save();
    if (options.backgroundBlurPx > 0) {
      ctx.filter = `blur(${options.backgroundBlurPx}px)`;
    }
    const img = options.customImage;
    const scale = Math.max(width / Math.max(1, img.width), height / Math.max(1, img.height));
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    ctx.drawImage(img, (width - drawW) * 0.5, (height - drawH) * 0.5, drawW, drawH);
    ctx.restore();

    // Subtle dark scrim to preserve string/fret readability
    ctx.fillStyle = 'rgba(8, 10, 14, 0.45)';
    ctx.fillRect(0, 0, width, height);
  } else {
    const preset =
      EXPORT_BACKGROUND_PRESETS.find((p) => p.id === options.backgroundPreset) ??
      EXPORT_BACKGROUND_PRESETS[0]!;

    const grad = ctx.createLinearGradient(0, 0, width * 0.4, height);
    if (options.backgroundPreset === 'dynamic') {
      const rgb = sampleDifficultyBgColor(options.difficultyIntensity, rgbScratch);
      const r = Math.round(rgb.r);
      const g = Math.round(rgb.g);
      const b = Math.round(rgb.b);
      grad.addColorStop(
        0,
        `rgb(${Math.min(255, r + 14)}, ${Math.min(255, g + 10)}, ${Math.min(255, b + 16)})`,
      );
      grad.addColorStop(0.55, `rgb(${r}, ${g}, ${b})`);
      grad.addColorStop(1, '#090a0f');
    } else {
      grad.addColorStop(0, preset.topColor);
      grad.addColorStop(0.55, preset.midColor);
      grad.addColorStop(1, preset.bottomColor);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. 3D WebGL stage layer (cover-fit into frame)
  if (webglCanvas.width > 0 && webglCanvas.height > 0) {
    const srcAspect = webglCanvas.width / webglCanvas.height;
    const dstAspect = width / height;
    let sx = 0;
    let sy = 0;
    let sw = webglCanvas.width;
    let sh = webglCanvas.height;
    if (srcAspect > dstAspect) {
      sw = webglCanvas.height * dstAspect;
      sx = (webglCanvas.width - sw) * 0.5;
    } else {
      sh = webglCanvas.width / dstAspect;
      sy = (webglCanvas.height - sh) * 0.5;
    }
    ctx.drawImage(webglCanvas, sx, sy, sw, sh, 0, 0, width, height);
  }

  // 3. Soft studio vignette
  if (options.vignetteStrength > 0.01) {
    const rad = Math.hypot(width, height) * 0.62;
    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.52,
      rad * 0.35,
      width * 0.5,
      height * 0.52,
      rad,
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, `rgba(4, 5, 8, ${Math.min(0.85, options.vignetteStrength * 0.72)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // 4. Optional 2D Scrolling Tablature at the top safe zone
  const padX = isVertical ? 56 : 72;
  const topY = isVertical ? 112 : 48;
  const overlayAlpha = Math.max(0, Math.min(1, options.overlayOpacity ?? 1));

  if (
    overlayAlpha > 0.01 &&
    options.tabStyle !== 'off' &&
    tabCanvas &&
    tabCanvas.width > 0 &&
    tabCanvas.height > 0
  ) {
    const tabW = width - padX * 2;
    const tabH = isVertical ? 260 : 196;

    ctx.save();
    ctx.globalAlpha = overlayAlpha;
    if (options.tabStyle === 'minimal') {
      // Soft top scrim so floating transparent notes pop cleanly (social Reels/Shorts aesthetic)
      const topScrim = ctx.createLinearGradient(0, 0, 0, topY + tabH + 120);
      topScrim.addColorStop(0, 'rgba(6, 7, 11, 0.78)');
      topScrim.addColorStop(0.75, 'rgba(6, 7, 11, 0.3)');
      topScrim.addColorStop(1, 'rgba(6, 7, 11, 0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, width, topY + tabH + 120);

      ctx.drawImage(tabCanvas, padX, topY, tabW, tabH);
    } else {
      const radius = 22;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(padX, topY, tabW, tabH, radius);
      ctx.clip();
      ctx.fillStyle = 'rgba(13, 15, 20, 0.86)';
      ctx.fillRect(padX, topY, tabW, tabH);
      ctx.drawImage(tabCanvas, padX, topY, tabW, tabH);
      ctx.restore();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(padX, topY, tabW, tabH, radius);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Bottom gradient scrim + large RRSS-ready Song Title (bottom-left, multi-line wrap) & Badge (bottom-right)
  const bottomPad = isVertical ? 148 : 66;
  if (overlayAlpha > 0.01 && (options.showHeader || options.showWatermark)) {
    const scrimH = isVertical ? 520 : 320;
    ctx.save();
    ctx.globalAlpha = overlayAlpha;
    const bottomScrim = ctx.createLinearGradient(0, height - scrimH, 0, height);
    bottomScrim.addColorStop(0, 'rgba(4, 5, 8, 0)');
    bottomScrim.addColorStop(0.5, 'rgba(4, 5, 8, 0.6)');
    bottomScrim.addColorStop(1, 'rgba(4, 5, 8, 0.92)');
    ctx.fillStyle = bottomScrim;
    ctx.fillRect(0, height - scrimH, width, scrimH);

    if (options.showWatermark) {
      ctx.save();
      const label = 'FRETZ 3D';
      ctx.font = `700 ${isVertical ? 22 : 18}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const metrics = ctx.measureText(label);
      const pillW = metrics.width + 32;
      const pillH = isVertical ? 44 : 36;
      const pillX = width - padX - pillW;
      const pillY = height - bottomPad - pillH;

      ctx.fillStyle = 'rgba(12, 14, 19, 0.72)';
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, pillX + pillW * 0.5, pillY + pillH * 0.5 + 1);
      ctx.restore();
    }

    if (options.showHeader && options.title.trim()) {
      const watermarkReserve = options.showWatermark ? (isVertical ? 210 : 180) : 0;
      const maxTitleWidth = Math.max(260, width - padX * 2 - watermarkReserve);
      const sub = [options.artist.trim(), options.trackName.trim()].filter(Boolean).join(' · ');

      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 4;

      const baseY = height - bottomPad;
      const subFontSize = isVertical ? 30 : 25;
      const subLineH = isVertical ? 40 : 32;

      if (sub) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
        ctx.font = `600 ${subFontSize}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
        const subLines = wrapTextLines(ctx, sub, maxTitleWidth);
        for (let i = 0; i < subLines.length; i++) {
          const lineY = baseY - (subLines.length - 1 - i) * subLineH;
          ctx.fillText(subLines[i]!, padX, lineY);
        }
        ctx.shadowBlur = 20;
      }

      const subHeight = sub ? wrapTextLines(ctx, sub, maxTitleWidth).length * subLineH + 10 : 0;
      const titleFontSize = isVertical ? 60 : 52;
      const titleLineH = isVertical ? 68 : 58;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.99)';
      ctx.font = `800 ${titleFontSize}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
      const titleLines = wrapTextLines(ctx, options.title, maxTitleWidth);
      const titleBaseY = baseY - subHeight;
      for (let i = 0; i < titleLines.length; i++) {
        const lineY = titleBaseY - (titleLines.length - 1 - i) * titleLineH;
        ctx.fillText(titleLines[i]!, padX, lineY);
      }
      ctx.restore();
    }
    ctx.restore();
  }
}
