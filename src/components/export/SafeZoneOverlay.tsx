export type SafeZonePresetId = 'off' | 'universal' | 'tiktok' | 'reels' | 'shorts';

export interface SafeZoneSpec {
  id: Exclude<SafeZonePresetId, 'off'>;
  label: string;
  sourceNote: string;
  /** Percentages of a 1080×1920 (9:16) frame */
  topPct: number;
  bottomPct: number;
  leftPct: number;
  rightPct: number;
  topPx: number;
  bottomPx: number;
  leftPx: number;
  rightPx: number;
  /** Optional lower-right action button rail (e.g. TikTok likes/comments/share) */
  rightRail?: {
    widthPct: number;
    widthPx: number;
    startTopPct: number;
    startTopPx: number;
  };
  /** Optional profile/feed crop guide (Instagram Reels) */
  showFeedCropGuide?: boolean;
}

/**
 * Source-verified 9:16 (1080×1920) safe-zone specifications:
 * - TikTok Ads Manager: top 240px, bottom 660px, left/right 120px, right UI stack 180px wide from y=840px.
 * - Meta / Instagram Reels: top 14% (~269px), bottom 35% (~672px), sides 6% (~65px).
 * - Google / YouTube Shorts: top 288px (15%), bottom 672px (35%), left 48px, right 192px.
 * - Universal: exact intersection of all three (768×960px).
 */
export const SAFE_ZONE_SPECS: Record<Exclude<SafeZonePresetId, 'off'>, SafeZoneSpec> = {
  universal: {
    id: 'universal',
    label: 'Universal',
    sourceNote: 'Safe box 768×960px across TikTok, Reels & Shorts',
    topPx: 288,
    bottomPx: 672,
    leftPx: 120,
    rightPx: 192,
    topPct: (288 / 1920) * 100,
    bottomPct: (672 / 1920) * 100,
    leftPct: (120 / 1080) * 100,
    rightPct: (192 / 1080) * 100,
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok',
    sourceNote: 'TikTok Ads Manager spec (1080×1920)',
    topPx: 240,
    bottomPx: 660,
    leftPx: 120,
    rightPx: 120,
    topPct: (240 / 1920) * 100,
    bottomPct: (660 / 1920) * 100,
    leftPct: (120 / 1080) * 100,
    rightPct: (120 / 1080) * 100,
    rightRail: {
      widthPx: 180,
      widthPct: (180 / 1080) * 100,
      startTopPx: 840,
      startTopPct: (840 / 1920) * 100,
    },
  },
  reels: {
    id: 'reels',
    label: 'Reels',
    sourceNote: 'Meta Reels spec: 14% top, 35% bottom, 6% sides',
    topPx: 269,
    bottomPx: 672,
    leftPx: 65,
    rightPx: 65,
    topPct: 14,
    bottomPct: 35,
    leftPct: 6,
    rightPct: 6,
    showFeedCropGuide: true,
  },
  shorts: {
    id: 'shorts',
    label: 'Shorts',
    sourceNote: 'Google / YouTube Shorts spec (840×960px)',
    topPx: 288,
    bottomPx: 672,
    leftPx: 48,
    rightPx: 192,
    topPct: (288 / 1920) * 100,
    bottomPct: (672 / 1920) * 100,
    leftPct: (48 / 1080) * 100,
    rightPct: (192 / 1080) * 100,
  },
};

export const SAFE_ZONE_OPTIONS: Array<{ id: SafeZonePresetId; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'universal', label: 'All' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'reels', label: 'Reels' },
  { id: 'shorts', label: 'Shorts' },
];

interface SafeZoneOverlayProps {
  preset: SafeZonePresetId;
}

/**
 * Preview-only guide overlay showing real platform UI obstruction zones.
 * Never rendered onto the exported video compositor canvas.
 */
export function SafeZoneOverlay({ preset }: SafeZoneOverlayProps) {
  if (preset === 'off') return null;

  const spec = SAFE_ZONE_SPECS[preset];
  const maskClass = 'bg-rose-500/22 backdrop-brightness-90';
  const labelClass =
    'rounded bg-rose-950/90 px-1.5 py-0.5 font-mono text-[8px] font-semibold tracking-wide text-rose-200 border border-rose-400/35';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden select-none"
    >
      {/* Top unsafe bar */}
      <div
        className={`absolute inset-x-0 top-0 flex items-center justify-center border-b border-dashed border-rose-300/70 ${maskClass}`}
        style={{ height: `${spec.topPct}%` }}
      >
        <span className={labelClass}>TOP {spec.topPx}px</span>
      </div>

      {/* Bottom unsafe bar (caption, handle, sound, CTA) */}
      <div
        className={`absolute inset-x-0 bottom-0 flex items-center justify-center border-t border-dashed border-rose-300/70 ${maskClass}`}
        style={{ height: `${spec.bottomPct}%` }}
      >
        <span className={labelClass}>
          {spec.label.toUpperCase()} UI · BOTTOM {spec.bottomPx}px
        </span>
      </div>

      {/* Left side margin */}
      <div
        className={`absolute left-0 border-r border-dashed border-rose-300/60 ${maskClass}`}
        style={{
          top: `${spec.topPct}%`,
          bottom: `${spec.bottomPct}%`,
          width: `${spec.leftPct}%`,
        }}
      />

      {/* Right side margin */}
      <div
        className={`absolute right-0 flex items-center justify-center border-l border-dashed border-rose-300/60 ${maskClass}`}
        style={{
          top: `${spec.topPct}%`,
          bottom: `${spec.bottomPct}%`,
          width: `${spec.rightPct}%`,
        }}
      >
        <span className={`${labelClass} -rotate-90 whitespace-nowrap`}>R {spec.rightPx}px</span>
      </div>

      {/* TikTok specific lower-right engagement button stack (180px wide from y=840px) */}
      {spec.rightRail && (
        <div
          className="absolute right-0 border-t border-l border-dashed border-amber-300/80 bg-amber-500/20"
          style={{
            top: `${spec.rightRail.startTopPct}%`,
            bottom: `${spec.bottomPct}%`,
            width: `${spec.rightRail.widthPct}%`,
          }}
        >
          <span className="absolute top-1 right-1 rounded border border-amber-300/40 bg-amber-950/90 px-1 py-0.5 font-mono text-[7px] font-semibold text-amber-200">
            UI {spec.rightRail.widthPx}px
          </span>
        </div>
      )}

      {/* Instagram Reels 4:5 Feed crop guide (1080×1350 centered) */}
      {spec.showFeedCropGuide && (
        <div
          className="absolute inset-x-0 border-y border-dotted border-sky-300/65"
          style={{ top: '14.84%', bottom: '14.84%' }}
        >
          <span className="absolute top-1 left-2 rounded bg-sky-950/85 px-1 py-0.5 font-mono text-[7px] text-sky-200">
            4:5 Feed
          </span>
        </div>
      )}

      {/* Crisp emerald outline of the true safe zone */}
      <div
        className="absolute border border-emerald-400/75"
        style={{
          top: `${spec.topPct}%`,
          bottom: `${spec.bottomPct}%`,
          left: `${spec.leftPct}%`,
          right: `${spec.rightPct}%`,
        }}
      >
        <span className="absolute top-1 left-1.5 rounded bg-emerald-950/85 px-1.5 py-0.5 font-mono text-[8px] font-semibold text-emerald-200">
          SAFE · {spec.label}
        </span>
      </div>
    </div>
  );
}
