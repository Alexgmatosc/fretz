import { Bookmark, Disc3, Heart, MessageCircle, Repeat2, Send } from 'lucide-react';
import { SAFE_ZONE_SPECS, type SafeZonePresetId } from './safeZoneSpecs';

interface SafeZoneOverlayProps {
  preset: SafeZonePresetId;
}

/**
 * Builds an SVG path in a 1080×1920 coordinate system representing the
 * rounded L-notched organic safe zone (leaving the top bar, bottom caption strip,
 * and lower-right Like/Comment/Repost/Share/Save icon column clearly shaded).
 */
function buildNotchedSafePath(spec: (typeof SAFE_ZONE_SPECS)[Exclude<SafeZonePresetId, 'off'>]) {
  const W = 1080;
  const H = 1920;
  const xL = (spec.leftPct / 100) * W;
  const xR = W - (spec.rightPct / 100) * W;
  const xNotch = W - (spec.notchWidthPct / 100) * W;
  const yT = (spec.topPct / 100) * H;
  const yB = H - (spec.bottomPct / 100) * H;
  const yNotch = (spec.notchStartYPct / 100) * H;
  const r = 32;

  return [
    `M ${xL + r} ${yT}`,
    `H ${xR - r}`,
    `Q ${xR} ${yT} ${xR} ${yT + r}`,
    `V ${yNotch - r}`,
    `Q ${xR} ${yNotch} ${xR - r} ${yNotch}`,
    `H ${xNotch + r}`,
    `Q ${xNotch} ${yNotch} ${xNotch} ${yNotch + r}`,
    `V ${yB - r}`,
    `Q ${xNotch} ${yB} ${xNotch - r} ${yB}`,
    `H ${xL + r}`,
    `Q ${xL} ${yB} ${xL} ${yB - r}`,
    `V ${yT + r}`,
    `Q ${xL} ${yT} ${xL + r} ${yT}`,
    'Z',
  ].join(' ');
}

/**
 * Preview-only guide overlay showing realistic calibrated organic platform UI zones.
 * Uses container-relative `cqw` sizing so icons and labels stay crisp at any preview scale.
 * Never rendered onto the exported video compositor canvas.
 */
export function SafeZoneOverlay({ preset }: SafeZoneOverlayProps) {
  if (preset === 'off') return null;

  const spec = SAFE_ZONE_SPECS[preset];
  const innerPath = buildNotchedSafePath(spec);
  const outerAndInnerPath = `M 0 0 H 1080 V 1920 H 0 Z ${innerPath}`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden select-none"
    >
      {/* Shaded organic UI mask (evenodd cutout) + crisp emerald border */}
      <svg
        viewBox="0 0 1080 1920"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
      >
        <path d={outerAndInnerPath} fill="rgba(4, 6, 10, 0.44)" fillRule="evenodd" />
        <path
          d={innerPath}
          fill="none"
          stroke="rgba(74, 222, 128, 0.85)"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
      </svg>

      {/* Top platform header bar guide */}
      <div
        className="absolute inset-x-0 top-0 flex items-end justify-center pb-[1.6cqw]"
        style={{ height: `${spec.topPct}%` }}
      >
        <span
          className="rounded bg-black/70 font-mono font-semibold tracking-wider text-emerald-300/95 uppercase"
          style={{ fontSize: '2.1cqw', padding: '0.5cqw 1.5cqw' }}
        >
          {spec.label} Safe · Top {spec.topPx}px
        </span>
      </div>

      {/* Right-hand engagement rail centered strictly inside the right notch */}
      <div
        className="absolute flex flex-col items-center justify-between text-emerald-300/80"
        style={{
          right: 0,
          width: `${spec.notchWidthPct}%`,
          top: `${spec.notchStartYPct + 1.5}%`,
          bottom: '4%',
        }}
      >
        <Heart style={{ width: '5.5cqw', height: '5.5cqw' }} className="stroke-[1.8]" />
        <MessageCircle style={{ width: '5.5cqw', height: '5.5cqw' }} className="stroke-[1.8]" />
        <Repeat2 style={{ width: '5.5cqw', height: '5.5cqw' }} className="stroke-[1.8]" />
        <Send style={{ width: '5.2cqw', height: '5.2cqw' }} className="stroke-[1.8]" />
        <Bookmark style={{ width: '5.2cqw', height: '5.2cqw' }} className="stroke-[1.8]" />
        <Disc3 style={{ width: '5.5cqw', height: '5.5cqw' }} className="stroke-[1.8] opacity-80" />
      </div>

      {/* Bottom-left profile + caption skeleton guide (strictly left of the right icon notch) */}
      <div
        className="absolute bottom-0 flex flex-col justify-end"
        style={{
          left: `${spec.leftPct}%`,
          right: `${spec.notchWidthPct + 2}%`,
          height: `${spec.bottomPct}%`,
          paddingBottom: '4.5cqw',
          gap: '1.6cqw',
        }}
      >
        <span
          className="self-start rounded bg-black/70 font-mono font-semibold text-emerald-200/90"
          style={{ fontSize: '1.9cqw', padding: '0.4cqw 1.2cqw' }}
        >
          CAPTION &amp; UI · {spec.bottomPx}px
        </span>
        <div className="flex items-center" style={{ gap: '2cqw' }}>
          <div
            className="shrink-0 rounded-full bg-emerald-400/75"
            style={{ width: '7cqw', height: '7cqw' }}
          />
          <div
            className="rounded-full bg-emerald-400/65"
            style={{ width: '48%', height: '2cqw' }}
          />
        </div>
        <div
          className="rounded-full bg-emerald-400/45"
          style={{ width: '88%', height: '1.6cqw' }}
        />
        <div
          className="rounded-full bg-emerald-400/35"
          style={{ width: '62%', height: '1.6cqw' }}
        />
      </div>

      {/* Instagram Reels 4:5 Feed crop reference */}
      {spec.showFeedCropGuide && (
        <div
          className="absolute border-y border-dotted border-sky-300/50"
          style={{
            left: `${spec.leftPct}%`,
            right: `${spec.rightPct}%`,
            top: '14.84%',
            bottom: '14.84%',
          }}
        >
          <span
            className="absolute top-[0.8cqw] right-[1.2cqw] rounded bg-sky-950/85 font-mono text-sky-200"
            style={{ fontSize: '1.8cqw', padding: '0.3cqw 1cqw' }}
          >
            4:5 Feed
          </span>
        </div>
      )}
    </div>
  );
}
