import type { ChordEvent } from '../../../core/engine/types';

interface ChordCardProps {
  chord: ChordEvent | null;
  compact?: boolean;
}

const VISIBLE_FRETS = 4;

export function ChordCard({ chord, compact = false }: ChordCardProps) {
  const frets: (number | 'x')[] =
    chord?.frets && chord.frets.length > 0 ? chord.frets : ['x', 'x', 'x', 'x', 'x', 'x'];
  const stringCount = Math.max(4, Math.min(7, frets.length));

  const numericFrets = frets.filter((f): f is number => typeof f === 'number' && f > 0);
  const minFret = numericFrets.length > 0 ? Math.min(...numericFrets) : 1;
  const maxFret = numericFrets.length > 0 ? Math.max(...numericFrets) : 1;
  const baseFret = maxFret > VISIBLE_FRETS ? minFret : 1;

  const svgWidth = compact ? 102 : 140;
  const svgHeight = compact ? 92 : 124;
  const padX = compact ? 16 : 22;
  const padTop = compact ? 20 : 24;
  const gridWidth = svgWidth - padX * 2;
  const gridHeight = compact ? 62 : 84;
  const stringGap = stringCount > 1 ? gridWidth / (stringCount - 1) : gridWidth;
  const fretGap = gridHeight / VISIBLE_FRETS;

  return (
    <aside
      className={
        compact
          ? 'flex items-center gap-3 rounded-2xl border border-white/15 bg-black/65 px-3.5 py-2.5 shadow-xl shadow-black/50 backdrop-blur-md'
          : 'flex flex-col items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-lg shadow-black/25'
      }
    >
      <div className={compact ? 'min-w-[64px]' : 'flex w-full items-center justify-between'}>
        <div>
          <span className="text-[10px] font-semibold tracking-widest text-amber-300/80 uppercase">
            Chord
          </span>
          <div
            className={
              compact
                ? 'mt-0.5 text-2xl font-extrabold tracking-tight text-white'
                : 'my-1 text-2xl font-bold tracking-tight text-sky-300'
            }
          >
            {chord ? chord.name : '—'}
          </div>
          {chord && compact && (
            <span className="font-mono text-[10px] text-slate-400">
              Bar {chord.measureIndex + 1}
            </span>
          )}
        </div>
        {chord && !compact && (
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            Bar {chord.measureIndex + 1}
          </span>
        )}
      </div>

      <svg
        width={svgWidth}
        height={svgHeight}
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        aria-label={chord ? `${chord.name} chord diagram` : 'Empty chord diagram'}
        className="overflow-visible"
      >
        {baseFret > 1 && (
          <text
            x={padX - 7}
            y={padTop + fretGap * 0.5 + 3}
            textAnchor="end"
            fill="#cbd5e1"
            fontSize={compact ? '9' : '10'}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {baseFret}fr
          </text>
        )}

        {/* Nut or top fret line */}
        <line
          x1={padX}
          y1={padTop}
          x2={padX + gridWidth}
          y2={padTop}
          stroke={baseFret === 1 ? '#f8fafc' : '#64748b'}
          strokeWidth={baseFret === 1 ? 3.5 : 1.5}
        />

        {/* Horizontal frets */}
        {Array.from({ length: VISIBLE_FRETS }, (_, i) => {
          const y = padTop + (i + 1) * fretGap;
          return (
            <line
              key={i}
              x1={padX}
              y1={y}
              x2={padX + gridWidth}
              y2={y}
              stroke="#475569"
              strokeWidth={1.1}
            />
          );
        })}

        {/* Vertical strings */}
        {Array.from({ length: stringCount }, (_, i) => {
          const x = padX + i * stringGap;
          return (
            <line
              key={i}
              x1={x}
              y1={padTop}
              x2={x}
              y2={padTop + gridHeight}
              stroke="#64748b"
              strokeWidth={1.1}
            />
          );
        })}

        {/* Open / Muted / Fretted markers */}
        {chord &&
          frets.slice(0, stringCount).map((fret, idx) => {
            const x = padX + idx * stringGap;

            if (fret === 'x') {
              return (
                <text
                  key={idx}
                  x={x}
                  y={padTop - 7}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize={compact ? '9' : '11'}
                  fontWeight="700"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  ×
                </text>
              );
            }

            if (fret === 0) {
              return (
                <circle
                  key={idx}
                  cx={x}
                  cy={padTop - 9}
                  r={compact ? 3.2 : 4.2}
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth={1.5}
                />
              );
            }

            const relFret = fret - baseFret + 1;
            if (relFret < 1 || relFret > VISIBLE_FRETS) {
              return null;
            }

            const y = padTop + (relFret - 0.5) * fretGap;
            return (
              <circle
                key={idx}
                cx={x}
                cy={y}
                r={compact ? 5.2 : 6.5}
                fill="#fbbf24"
                stroke="#020617"
                strokeWidth={1.4}
              />
            );
          })}
      </svg>
    </aside>
  );
}
