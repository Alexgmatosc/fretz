import { Heart, MessageCircle, Send } from 'lucide-react';
import { SAFE_ZONE_SPECS, type SafeZonePresetId } from './safeZoneSpecs';

interface SafeZoneOverlayProps {
  preset: SafeZonePresetId;
}

/**
 * Builds an SVG path in a 1080×1920 coordinate system representing the
 * rounded L-notched organic safe zone (leaving the top bar, bottom caption strip,
 * and lower-right Like/Comment/Share icon column clearly shaded).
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
  const r = 36;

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
 * Preview-only guide overlay showing realistic organic platform UI zones.
 * Never rendered onto the exported video compositor canvas.
 */
export function SafeZoneOverlay({ preset }: SafeZoneOverlayProps) {
  if (preset === 'off') return null;

  const spec = SAFE_ZONE_SPECS[preset];
  const innerPath = buildNotchedSafePath(spec);
  const outerAndInnerPath = `M 0 0 H 1080 V 1920 H 0 Z ${innerPath}`;
  const iconCenterRightPct = spec.notchWidthPct * 0.5;
  const iconAreaTopPct = spec.notchStartYPct + 2.5;
  const iconAreaHeightPct = 100 - spec.bottomPct - spec.notchStartYPct - 5;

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
        <path d={outerAndInnerPath} fill="rgba(4, 6, 10, 0.58)" fillRule="evenodd" />
        <path
          d={innerPath}
          fill="none"
          stroke="rgba(74, 222, 128, 0.85)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
      </svg>

      {/* Top label */}
      <div
        className="absolute inset-x-0 top-0 flex items-center justify-center"
        style={{ height: `${spec.topPct}%` }}
      >
        <span className="rounded bg-black/65 px-2 py-0.5 font-mono text-[8px] font-semibold tracking-wider text-emerald-300/95 uppercase">
          {spec.label} Safe Zone · Top {spec.topPx}px
        </span>
      </div>

      {/* Right-hand engagement icon silhouettes inside the lower-right notch */}
      <div
        className="absolute flex -translate-x-1/2 flex-col items-center justify-around text-emerald-300/75"
        style={{
          right: `${iconCenterRightPct - 2.2}%`,
          top: `${iconAreaTopPct}%`,
          height: `${Math.max(10, iconAreaHeightPct)}%`,
        }}
      >
        <Heart className="h-4 w-4 stroke-[1.75]" />
        <MessageCircle className="h-4 w-4 stroke-[1.75]" />
        <Send className="h-4 w-4 stroke-[1.75]" />
      </div>

      {/* Bottom caption / profile skeleton guide */}
      <div
        className="absolute inset-x-0 bottom-0 flex flex-col justify-center gap-1.5 px-[6%]"
        style={{ height: `${spec.bottomPct}%` }}
      >
        <div className="flex items-center gap-2">
          <div className="h-4 w-4 shrink-0 rounded-full bg-emerald-400/75" />
          <div className="h-1.5 w-[56%] rounded-full bg-emerald-400/60" />
        </div>
        <div className="ml-6 h-1.5 w-[64%] rounded-full bg-emerald-400/45" />
        <div className="ml-6 h-1.5 w-[44%] rounded-full bg-emerald-400/35" />
        <span className="mt-1 self-start rounded bg-black/65 px-1.5 py-0.5 font-mono text-[7px] font-semibold text-emerald-200/85">
          CAPTION &amp; UI · {spec.bottomPx}px
        </span>
      </div>

      {/* Instagram Reels 4:5 Feed crop reference */}
      {spec.showFeedCropGuide && (
        <div
          className="absolute inset-x-[4.5%] border-y border-dotted border-sky-300/55"
          style={{ top: '14.84%', bottom: '14.84%' }}
        >
          <span className="absolute top-1 right-2 rounded bg-sky-950/80 px-1 py-0.5 font-mono text-[7px] text-sky-200">
            4:5 Feed
          </span>
        </div>
      )}
    </div>
  );
}
