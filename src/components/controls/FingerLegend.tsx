const TECHNIQUES = [
  { symbol: 'H/P', label: 'Legato', dot: 'bg-sky-300' },
  { symbol: 'B', label: 'Bend', dot: 'bg-amber-400' },
  { symbol: 'S', label: 'Slide', dot: 'bg-orange-400' },
  { symbol: '~', label: 'Vibrato', dot: 'bg-emerald-400' },
  { symbol: 'PM', label: 'Palm Mute', dot: 'bg-indigo-400' },
  { symbol: '◇', label: 'Harmonic', dot: 'bg-cyan-300' },
  { symbol: 'X', label: 'Muted', dot: 'bg-rose-400' },
] as const;

export function FingerLegend() {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-white/8 bg-[#111215]/80 px-2.5 py-1 text-[10px] text-neutral-400 backdrop-blur-sm">
      {TECHNIQUES.map((tech) => (
        <div key={tech.symbol} className="inline-flex items-center gap-1">
          <span className={`h-1.5 w-1.5 rounded-full ${tech.dot}`} />
          <span className="font-mono font-semibold text-neutral-200">{tech.symbol}</span>
          <span className="hidden sm:inline">{tech.label}</span>
        </div>
      ))}
    </div>
  );
}
