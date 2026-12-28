import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_ITEMS = [
  { keys: ['Space'], description: 'Play / Pause' },
  { keys: ['←', '→'], description: 'Previous / Next measure' },
  { keys: ['['], description: 'Set Loop A (start) at current measure' },
  { keys: [']'], description: 'Set Loop B (end) at current measure' },
  { keys: ['L'], description: 'Toggle Clip / Loop A–B on or off' },
  { keys: ['-', '+'], description: 'Decrease / Increase speed by 5%' },
  { keys: ['M'], description: 'Toggle Metronome click' },
  { keys: ['C'], description: 'Show / Hide Chord diagram overlay' },
  { keys: ['F'], description: 'Toggle Fullscreen Practice Mode' },
  { keys: ['?'], description: 'Open / Close this shortcuts guide' },
  { keys: ['Esc'], description: 'Close modal / Exit Practice Mode' },
] as const;

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#16181c] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-neutral-300" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="rounded-md p-1.5 text-neutral-400 transition hover:bg-white/8 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="divide-y divide-white/6 px-5 py-2">
          {SHORTCUT_ITEMS.map((item) => (
            <div
              key={item.description}
              className="flex items-center justify-between gap-4 py-2 text-xs"
            >
              <span className="text-neutral-300">{item.description}</span>
              <div className="flex shrink-0 items-center gap-1">
                {item.keys.map((key) => (
                  <kbd
                    key={key}
                    className="min-w-[26px] rounded-md border border-white/12 bg-[#111215] px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-white"
                  >
                    {key}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
