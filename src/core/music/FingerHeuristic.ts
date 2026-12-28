import type { FingerNumber, NoteEvent } from '../engine/types';

export interface FingerStyle {
  finger: FingerNumber;
  label: string;
  shortLabel: string;
  hex: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
}

export const FINGER_PALETTE: Record<FingerNumber, FingerStyle> = {
  0: {
    finger: 0,
    label: 'Open',
    shortLabel: '0',
    hex: '#e2e8f0',
    bgClass: 'bg-slate-200/15',
    textClass: 'text-slate-100',
    borderClass: 'border-slate-300/60',
  },
  1: {
    finger: 1,
    label: 'Index',
    shortLabel: '1',
    hex: '#38bdf8',
    bgClass: 'bg-sky-500/20',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-400/70',
  },
  2: {
    finger: 2,
    label: 'Middle',
    shortLabel: '2',
    hex: '#34d399',
    bgClass: 'bg-emerald-500/20',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/70',
  },
  3: {
    finger: 3,
    label: 'Ring',
    shortLabel: '3',
    hex: '#fb923c',
    bgClass: 'bg-orange-500/20',
    textClass: 'text-orange-300',
    borderClass: 'border-orange-400/70',
  },
  4: {
    finger: 4,
    label: 'Pinky',
    shortLabel: '4',
    hex: '#f472b6',
    bgClass: 'bg-pink-500/20',
    textClass: 'text-pink-300',
    borderClass: 'border-pink-400/70',
  },
};

export function getFingerColorHex(finger: FingerNumber): string {
  return FINGER_PALETTE[finger].hex;
}

/**
 * Assigns left-hand fingers (1-4) using a 4-fret sliding hand-position window
 * whenever the Guitar Pro file does not include explicit fingering.
 * Open strings (fret 0) always receive finger 0.
 */
export function applyFingerHeuristic(notes: NoteEvent[]): NoteEvent[] {
  if (notes.length === 0) return notes;

  let anchorFret = 1;

  // Initialize anchor from the first fretted note
  for (const note of notes) {
    if (note.fret > 0) {
      anchorFret = Math.max(1, note.fret);
      break;
    }
  }

  return notes.map((note) => {
    if (note.fret <= 0) {
      return note.finger === 0 ? note : { ...note, finger: 0 };
    }

    // Respect explicit GP fingering if already provided (1..4)
    if (note.finger >= 1 && note.finger <= 4) {
      anchorFret = Math.max(1, note.fret - (note.finger - 1));
      return note;
    }

    // Shift hand position window if note falls outside [anchorFret, anchorFret + 3]
    if (note.fret < anchorFret) {
      anchorFret = Math.max(1, note.fret);
    } else if (note.fret > anchorFret + 3) {
      anchorFret = Math.max(1, note.fret - 3);
    }

    const offset = Math.max(0, Math.min(3, note.fret - anchorFret));
    const finger = (offset + 1) as FingerNumber;

    return {
      ...note,
      finger,
    };
  });
}
