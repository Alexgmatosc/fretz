import { Guitar, Play, Upload } from 'lucide-react';

interface MobileHeaderProps {
  title: string | null;
  effectiveBpm: number;
  selectedTrackName: string;
  tuningBadgeText?: string | null;
  onOpenTuning?: () => void;
  onOpenLibrary: () => void;
  onLoadDemo: () => void;
  onOpenFile: () => void;
}

export function MobileHeader({
  title,
  effectiveBpm,
  selectedTrackName,
  tuningBadgeText,
  onOpenTuning,
  onOpenLibrary,
  onLoadDemo,
  onOpenFile,
}: MobileHeaderProps) {
  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/8 bg-[#14161a] px-3 pt-[env(safe-area-inset-top)]">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/10 text-white">
          <Guitar className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
        {title ? (
          <button
            type="button"
            onClick={onOpenLibrary}
            className="flex min-w-0 flex-col text-left leading-tight"
          >
            <span className="truncate text-xs font-semibold text-white">{title}</span>
            <span className="truncate font-mono text-[10px] text-neutral-400 tabular-nums">
              {effectiveBpm} BPM · {selectedTrackName}
            </span>
          </button>
        ) : (
          <span className="text-sm font-semibold tracking-tight text-white">Fretz</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {tuningBadgeText && onOpenTuning && (
          <button
            type="button"
            onClick={onOpenTuning}
            className="inline-flex h-7 items-center rounded-md border border-sky-400/35 bg-sky-500/15 px-2 font-mono text-[10px] font-semibold text-sky-200"
          >
            {tuningBadgeText}
          </button>
        )}
        {!title && (
          <button
            type="button"
            onClick={onLoadDemo}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-[#1d2026] px-2.5 text-[11px] font-medium text-neutral-100"
          >
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>Demo</span>
          </button>
        )}
        <button
          type="button"
          onClick={onOpenFile}
          aria-label="Open Guitar Pro file"
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#3b82f6] px-2.5 text-[11px] font-semibold text-white"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open</span>
        </button>
      </div>
    </header>
  );
}
