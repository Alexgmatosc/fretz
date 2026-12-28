const TECHNIQUES = [
  {
    symbol: 'H / P',
    label: 'Hammer / Pull',
    colorClass: 'text-sky-300 border-sky-400/40 bg-sky-500/10',
  },
  {
    symbol: '↗ B',
    label: 'Bend',
    colorClass: 'text-purple-300 border-purple-400/40 bg-purple-500/10',
  },
  {
    symbol: '/ S',
    label: 'Slide',
    colorClass: 'text-orange-300 border-orange-400/40 bg-orange-500/10',
  },
  {
    symbol: '~',
    label: 'Vibrato',
    colorClass: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/10',
  },
  {
    symbol: 'PM',
    label: 'Palm Mute',
    colorClass: 'text-indigo-300 border-indigo-400/40 bg-indigo-500/15',
  },
  {
    symbol: '◇',
    label: 'Harmonic',
    colorClass: 'text-cyan-300 border-cyan-400/40 bg-cyan-500/15',
  },
  { symbol: 'X', label: 'Muted', colorClass: 'text-rose-300 border-rose-400/40 bg-rose-500/10' },
] as const;

export function FingerLegend() {
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-black/60 px-2.5 py-1.5 text-[11px] backdrop-blur-md">
      {TECHNIQUES.map((tech) => (
        <div
          key={tech.symbol}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${tech.colorClass}`}
        >
          <span className="font-mono font-bold">{tech.symbol}</span>
          <span className="hidden text-[10px] opacity-85 sm:inline">{tech.label}</span>
        </div>
      ))}
    </div>
  );
}
