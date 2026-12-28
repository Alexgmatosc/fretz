const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const STANDARD_TUNINGS: Record<number, number[]> = {
  4: [43, 38, 33, 28], // G2 D2 A1 E1 (Bass 4)
  5: [43, 38, 33, 28, 23], // G2 D2 A1 E1 B0 (Bass 5)
  6: [64, 59, 55, 50, 45, 40], // E4 B3 G3 D3 A2 E2 (Guitar 6)
  7: [64, 59, 55, 50, 45, 40, 35], // E4 B3 G3 D3 A2 E2 B1 (Guitar 7)
  8: [64, 59, 55, 50, 45, 40, 35, 30], // Guitar 8
};

export function midiToNoteName(midi: number): string {
  const safeMidi = Math.max(0, Math.min(127, Math.round(midi)));
  const octave = Math.floor(safeMidi / 12) - 1;
  const pitchClass = NOTE_NAMES[safeMidi % 12] ?? 'C';
  return `${pitchClass}${octave}`;
}

export function midiToPitchClass(midi: number): string {
  const safeMidi = Math.max(0, Math.min(127, Math.round(midi)));
  return NOTE_NAMES[safeMidi % 12] ?? 'C';
}

export function getNormalizedTuning(tuning: number[], stringCount: number): number[] {
  if (tuning.length > 0) {
    // Ensure high-to-low order (stringIndex 0 = highest pitch string)
    const copy = [...tuning];
    if (copy.length >= 2 && copy[0]! < copy[copy.length - 1]!) {
      copy.reverse();
    }
    return copy;
  }

  return STANDARD_TUNINGS[stringCount] ?? STANDARD_TUNINGS[6]!;
}

/**
 * Returns display labels for each string from highest (index 0) to lowest (index N-1).
 * Uses lowercase 'e' for high E4 (MIDI 64) to distinguish from low E.
 */
export function getStringLabels(tuning: number[], stringCount: number): string[] {
  const normalized = getNormalizedTuning(tuning, stringCount);
  return normalized.map((midi, idx) => {
    const pitch = midiToPitchClass(midi);
    if (idx === 0 && pitch === 'E' && midi >= 64) {
      return 'e';
    }
    return pitch;
  });
}

/**
 * Returns progressive string visual radius (in 3D scene units) from highest string (0) to lowest (N-1).
 */
export function getStringRadius(stringIndex: number, stringCount: number, isBass: boolean): number {
  const count = Math.max(1, stringCount);
  const t = count > 1 ? stringIndex / (count - 1) : 0;
  const minRadius = isBass ? 0.018 : 0.008;
  const maxRadius = isBass ? 0.044 : 0.025;
  return minRadius + t * (maxRadius - minRadius);
}

export function formatTuningSummary(tuning: number[], stringCount: number): string {
  const labels = getStringLabels(tuning, stringCount);
  return [...labels].reverse().join(' ');
}
