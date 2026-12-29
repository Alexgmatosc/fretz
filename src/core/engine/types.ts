export type FingerNumber = 0 | 1 | 2 | 3 | 4;

export interface BendCurvePoint {
  /** Normalized time offset along the note duration (0.0 -> 1.0). */
  t: number;
  /** Pitch offset in quarter-tones (2 = 1/2 step, 4 = full step, 6 = 1 1/2). */
  quarterTones: number;
}

export interface NoteEvent {
  id: string;
  trackIndex: number;
  measureIndex: number;
  stringIndex: number; // 0 = cuerda más aguda (ej. e), N = más grave
  fret: number;
  midiPitch: number;
  noteName: string; // ej. "Re#", "C#4"
  startMs: number;
  durationMs: number;
  finger: FingerNumber; // mantenido por compatibilidad de datos
  isMuted: boolean; // Dead note (X)
  isSlide: boolean;
  slideTargetFret: number | null; // Traste destino de un slide para trazar la línea 3D/2D
  isBend: boolean;
  bendQuarterTones: number; // 2 = 1/2 step, 4 = full step, 6 = 1 1/2
  bendCurve: BendCurvePoint[]; // Curva real de bend/hold/release del archivo GP
  isHammerOn: boolean; // H (origen hacia una nota más aguda en la misma cuerda)
  isPullOff: boolean; // P (origen hacia una nota más grave en la misma cuerda)
  hammerPullTargetFret: number | null; // Traste destino de un H/P para el arco 3D/2D
  isHammerPullDest: boolean; // Nota destino de un H/P
  isVibrato: boolean; // ~
  isPalmMute: boolean; // PM
  isHarmonic: boolean; // <>
  isLetRing: boolean; // LR
  isGhost: boolean; // (fret)
  velocity?: number; // Normalized 0.0 - 1.0 dynamics for velocity layers
}

export interface ChordEvent {
  name: string; // ej. "Em", "A", "F#m7"
  measureIndex: number;
  startMs: number;
  frets: (number | 'x')[]; // Diagrama para ChordCard (cuerda grave -> aguda)
}

export interface TrackInfo {
  index: number;
  name: string;
  instrument: string;
  stringCount: number;
  tuning: number[]; // MIDI pitches de cada cuerda al aire (aguda -> grave)
  volume: number; // 0.0 - 1.0
  isMuted: boolean;
  isSolo: boolean;
  midiProgram?: number; // GM program 0 - 127 for DSP profile detection
}

export interface MeasureInfo {
  index: number;
  startMs: number;
  endMs: number;
  startTick: number;
  endTick: number;
  numerator: number;
  denominator: number;
}

export interface ScoreMetadata {
  title: string;
  artist: string;
  album: string;
  tempo: number;
  measureCount: number;
  durationMs: number;
}

export interface LoadedScoreData {
  metadata: ScoreMetadata;
  tracks: TrackInfo[];
  notesByTrack: Record<number, NoteEvent[]>;
  chordsByTrack: Record<number, ChordEvent[]>;
  measures: MeasureInfo[];
  measureStartMs: number[];
}

export type PlayerStatus = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'error';

export interface SpeedTrainerConfig {
  enabled: boolean;
  startSpeed: number; // e.g. 0.6
  targetSpeed: number; // e.g. 1.0
  step: number; // e.g. 0.05 (+5%)
  everyLoops: number; // e.g. 2
  completedLoops: number;
}

export interface PlaybackStateSnapshot {
  currentMs: number;
  currentTick: number;
  endMs: number;
  endTick: number;
  currentMeasure: number; // 0-indexed
  currentBeatInMeasure: number; // 0-indexed
  beatsPerMeasure: number;
  activeNotes: NoteEvent[];
  upcomingNotes: NoteEvent[];
  trackNotes: NoteEvent[]; // Full sorted notes of selected track for Canvas 2D scrolling
  measures: MeasureInfo[];
  isPlaying: boolean;
  selectedTrackIndex: number;
  lookAheadMs: number;
  lastUpdatedAt: number;
}
