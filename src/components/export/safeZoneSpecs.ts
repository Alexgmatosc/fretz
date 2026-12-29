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
 * Organic creator safe-zone proportions for 9:16 (1080×1920) vertical video,
 * calibrated directly from real iPhone Instagram Reels measurements (924×2000 viewport,
 * 924×1799 video frame with ~4.3% horizontal cover crop):
 * - Top header ("Reels · Amigos" + avatars): 10.6% -> 11.5% safe margin (221 px).
 * - Right engagement rail (Like, Comment, Repost, Share, Save, Audio): starts at 49.9% Y
 *   (958 px) and spans ~21% width including phone cover crop (227 px).
 * - Bottom profile + caption + progress bar: 15.3% (1 line) to 19.5% (2–3 lines, 374 px).
 */
export const SAFE_ZONE_SPECS: Record<Exclude<SafeZonePresetId, 'off'>, SafeZoneSpec> = {
  universal: {
    id: 'universal',
    label: 'All',
    sourceNote:
      'Calibrated organic safe area across Reels, TikTok & Shorts (1080×1920, incl. phone cover crop)',
    topPct: 11.5,
    bottomPct: 20.5,
    leftPct: 6.0,
    rightPct: 6.0,
    notchWidthPct: 21.0,
    notchStartYPct: 49.5,
    topPx: 221,
    bottomPx: 394,
    leftPx: 65,
    notchWidthPx: 227,
  },
  reels: {
    id: 'reels',
    label: 'Reels',
    sourceNote:
      'Instagram Reels 2026 measured UI (top 11.5%, right 5-icon rail from 49.5% Y × 21% W, bottom 19.5%)',
    topPct: 11.5,
    bottomPct: 19.5,
    leftPct: 6.0,
    rightPct: 6.0,
    notchWidthPct: 21.0,
    notchStartYPct: 49.5,
    topPx: 221,
    bottomPx: 374,
    leftPx: 65,
    notchWidthPx: 227,
    showFeedCropGuide: true,
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok',
    sourceNote: 'TikTok organic UI (top 11%, right rail from 48% Y × 20% W, bottom 21%)',
    topPct: 11.0,
    bottomPct: 21.0,
    leftPct: 6.0,
    rightPct: 6.0,
    notchWidthPct: 20.0,
    notchStartYPct: 48.0,
    topPx: 211,
    bottomPx: 403,
    leftPx: 65,
    notchWidthPx: 216,
  },
  shorts: {
    id: 'shorts',
    label: 'Shorts',
    sourceNote:
      'YouTube Shorts organic UI (top 10.5%, right rail from 51% Y × 19.5% W, bottom 19%)',
    topPct: 10.5,
    bottomPct: 19.0,
    leftPct: 6.0,
    rightPct: 6.0,
    notchWidthPct: 19.5,
    notchStartYPct: 51.0,
    topPx: 202,
    bottomPx: 365,
    leftPx: 65,
    notchWidthPx: 211,
  },
};

export const SAFE_ZONE_OPTIONS: Array<{ id: SafeZonePresetId; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'universal', label: 'All' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'reels', label: 'Reels' },
  { id: 'shorts', label: 'Shorts' },
];
