export type SafeZonePresetId = 'off' | 'universal' | 'tiktok' | 'reels' | 'shorts';

export interface SafeZoneSpec {
  id: Exclude<SafeZonePresetId, 'off'>;
  label: string;
  sourceNote: string;
  /** Organic creator UI proportions relative to 1080×1920 (0..100%) */
  topPct: number;
  bottomPct: number;
  leftPct: number;
  rightPct: number;
  /** Lower-right notched column for Like / Comment / Share icons */
  notchWidthPct: number;
  notchStartYPct: number;
  topPx: number;
  bottomPx: number;
  leftPx: number;
  notchWidthPx: number;
  showFeedCropGuide?: boolean;
}

/**
 * Organic creator safe-zone proportions for 9:16 (1080×1920) vertical video:
 * Unlike paid ad specs (which reserve ~35% at the bottom for sponsored CTA cards),
 * organic Reels / TikTok / Shorts only block the top header, bottom handle+caption
 * strip (~18-21%), and the lower-right Like/Comment/Share icon notch.
 */
export const SAFE_ZONE_SPECS: Record<Exclude<SafeZonePresetId, 'off'>, SafeZoneSpec> = {
  universal: {
    id: 'universal',
    label: 'All',
    sourceNote: 'Organic creator safe area across TikTok, Reels & Shorts (1080×1920)',
    topPct: 10.5,
    bottomPct: 19.5,
    leftPct: 4.5,
    rightPct: 4.5,
    notchWidthPct: 15.5,
    notchStartYPct: 56,
    topPx: 202,
    bottomPx: 374,
    leftPx: 49,
    notchWidthPx: 167,
  },
  reels: {
    id: 'reels',
    label: 'Reels',
    sourceNote: 'Instagram Reels organic UI (top ~10.5%, bottom ~19.5%, icon notch)',
    topPct: 10.5,
    bottomPct: 19.5,
    leftPct: 4.5,
    rightPct: 4.5,
    notchWidthPct: 15,
    notchStartYPct: 59,
    topPx: 202,
    bottomPx: 374,
    leftPx: 49,
    notchWidthPx: 162,
    showFeedCropGuide: true,
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok',
    sourceNote: 'TikTok organic UI (top ~10%, bottom ~21%, icon notch)',
    topPct: 10,
    bottomPct: 21,
    leftPct: 4.5,
    rightPct: 4.5,
    notchWidthPct: 15.5,
    notchStartYPct: 51,
    topPx: 192,
    bottomPx: 403,
    leftPx: 49,
    notchWidthPx: 167,
  },
  shorts: {
    id: 'shorts',
    label: 'Shorts',
    sourceNote: 'YouTube Shorts organic UI (top ~9.5%, bottom ~18.5%, icon notch)',
    topPct: 9.5,
    bottomPct: 18.5,
    leftPct: 4.5,
    rightPct: 4.5,
    notchWidthPct: 16,
    notchStartYPct: 54,
    topPx: 182,
    bottomPx: 355,
    leftPx: 49,
    notchWidthPx: 173,
  },
};

export const SAFE_ZONE_OPTIONS: Array<{ id: SafeZonePresetId; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'universal', label: 'All' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'reels', label: 'Reels' },
  { id: 'shorts', label: 'Shorts' },
];
