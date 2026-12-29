import { getColorThemeById } from '../../../core/visual/colorThemes';
import { useAppStore } from '../../../store/useAppStore';

export function FingerLegend() {
  const colorThemeId = useAppStore((s) => s.colorThemeId);
  const theme = getColorThemeById(colorThemeId);

  const techniques = [
    { symbol: 'H/P', label: 'Legato', color: theme.legato },
    { symbol: 'B', label: 'Bend', color: theme.bend },
    { symbol: 'S', label: 'Slide', color: theme.slide },
    { symbol: '~', label: 'Vibrato', color: theme.vibrato },
    { symbol: 'PM', label: 'Palm Mute', color: theme.palmMute },
    { symbol: '◇', label: 'Harmonic', color: theme.harmonic },
    { symbol: 'X', label: 'Muted', color: theme.muted },
  ] as const;

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-white/8 bg-[#111215]/80 px-2.5 py-1 text-[10px] text-neutral-400 backdrop-blur-sm">
      {techniques.map((tech) => (
        <div key={tech.symbol} className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tech.color }} />
          <span className="font-mono font-semibold text-neutral-200">{tech.symbol}</span>
          <span className="hidden sm:inline">{tech.label}</span>
        </div>
      ))}
    </div>
  );
}
