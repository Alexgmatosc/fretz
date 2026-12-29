import { AlphaTabApi, ScrollMode, Settings, model, synth } from '@coderline/alphatab';
import {
  buildTempoSegments,
  computeBeatInMeasure,
  findMeasureAtMs,
  queryNoteWindow,
  ticksToMs,
  type TempoChangePoint,
} from './PlaybackClock';
import type {
  ChordEvent,
  LoadedScoreData,
  MeasureInfo,
  NoteEvent,
  ScoreMetadata,
  TrackInfo,
} from './types';
import { findChordAtMs, resolveTrackChords } from '../music/ChordResolver';
import { applyFingerHeuristic } from '../music/FingerHeuristic';
import { getNormalizedTuning, midiToNoteName } from '../music/TuningHelper';

import { DEFAULT_SOUNDFONT } from './soundFonts';

const DEFAULT_LOOKAHEAD_MS = 450;
const DEFAULT_SOUNDFONT_URL = DEFAULT_SOUNDFONT.url;

export interface AlphaTabBridgeCallbacks {
  onScoreLoaded?: (data: LoadedScoreData) => void;
  onSoundFontProgress?: (percent: number, loaded: boolean) => void;
  onPlayerReady?: () => void;
  onPlaybackStateChange?: (isPlaying: boolean) => void;
  onMeasureChange?: (measureIndex: number) => void;
  onChordChange?: (chord: ChordEvent | null) => void;
  onLoopCompleted?: () => void;
  onPositionTick?: (snapshot: {
    currentMs: number;
    currentTick: number;
    endMs: number;
    endTick: number;
    currentMeasure: number;
    currentBeatInMeasure: number;
    beatsPerMeasure: number;
    activeNotes: NoteEvent[];
    upcomingNotes: NoteEvent[];
  }) => void;
  onError?: (error: Error) => void;
}

export interface AlphaTabBridgeOptions {
  /** Hidden or visible mount element required by alphaTab's Web API wrapper. */
  container: HTMLElement;
  soundFontUrl?: string;
  lookAheadMs?: number;
  callbacks?: AlphaTabBridgeCallbacks;
}

function mapAlphaTabFinger(finger: model.Fingers): 0 | 1 | 2 | 3 | 4 {
  switch (finger) {
    case model.Fingers.IndexFinger:
      return 1;
    case model.Fingers.MiddleFinger:
      return 2;
    case model.Fingers.AnnularFinger:
      return 3;
    case model.Fingers.LittleFinger:
      return 4;
    default:
      return 0;
  }
}

function extractTempoChanges(score: model.Score): TempoChangePoint[] {
  const changes: TempoChangePoint[] = [];

  for (const masterBar of score.masterBars) {
    const barStart = masterBar.start;
    const barLength = masterBar.calculateDuration();
    const automations = masterBar.tempoAutomations;

    if (!automations || automations.length === 0) {
      continue;
    }

    for (const automation of automations) {
      if (automation.value > 0) {
        const tick = barStart + Math.round(barLength * automation.ratioPosition);
        changes.push({ tick, bpm: automation.value });
      }
    }
  }

  return changes;
}

function resolveInstrumentLabel(track: model.Track): string {
  const program = track.playbackInfo?.program ?? 0;
  if (track.isPercussion) return 'Percussion';
  if (program >= 24 && program <= 31) return 'Guitar';
  if (program >= 32 && program <= 39) return 'Bass';
  if (program >= 0 && program <= 7) return 'Piano';
  if (program >= 40 && program <= 55) return 'Strings';
  if (program >= 80 && program <= 95) return 'Synth';
  return `MIDI #${program}`;
}

function resolvePlaybackBar(bar: model.Bar): model.Bar {
  let current = bar;
  let safety = 0;
  while (safety < 64) {
    safety += 1;
    if (current.simileMark === model.SimileMark.Simple && current.previousBar) {
      current = current.previousBar;
    } else if (
      (current.simileMark === model.SimileMark.FirstOfDouble ||
        current.simileMark === model.SimileMark.SecondOfDouble) &&
      current.previousBar?.previousBar
    ) {
      current = current.previousBar.previousBar;
    } else {
      break;
    }
  }
  return current;
}

type AlphaTabTickCache = NonNullable<AlphaTabApi['tickCache']>;

function normalizeScore(
  score: model.Score,
  tickCache: AlphaTabTickCache | null,
): {
  data: LoadedScoreData;
  scoreNoteById: Map<string, model.Note>;
} {
  const tempoMap = buildTempoSegments(score.tempo, extractTempoChanges(score));
  const useTickCache = Boolean(tickCache && tickCache.masterBars.length > 0);
  const toMs = (tick: number): number =>
    useTickCache && tickCache ? tickCache.tickToTime(tick) : ticksToMs(tick, tempoMap);

  interface PlayedBarEntry {
    occurrenceIndex: number;
    masterBarIndex: number;
    startTick: number;
    endTick: number;
    startMs: number;
    endMs: number;
    numerator: number;
    denominator: number;
  }

  const playedBars: PlayedBarEntry[] =
    useTickCache && tickCache
      ? tickCache.masterBars.map((mbLookup, occIdx) => ({
          occurrenceIndex: occIdx,
          masterBarIndex: mbLookup.masterBar.index,
          startTick: mbLookup.start,
          endTick: mbLookup.end,
          startMs: mbLookup.startTime,
          endMs: mbLookup.endTime,
          numerator:
            mbLookup.masterBar.timeSignatureNumerator > 0
              ? mbLookup.masterBar.timeSignatureNumerator
              : 4,
          denominator:
            mbLookup.masterBar.timeSignatureDenominator > 0
              ? mbLookup.masterBar.timeSignatureDenominator
              : 4,
        }))
      : score.masterBars.map((bar, index) => {
          const startTick = bar.start;
          const endTick = bar.start + Math.max(1, bar.calculateDuration());
          return {
            occurrenceIndex: index,
            masterBarIndex: index,
            startTick,
            endTick,
            startMs: ticksToMs(startTick, tempoMap),
            endMs: ticksToMs(endTick, tempoMap),
            numerator: bar.timeSignatureNumerator > 0 ? bar.timeSignatureNumerator : 4,
            denominator: bar.timeSignatureDenominator > 0 ? bar.timeSignatureDenominator : 4,
          };
        });

  const measures: MeasureInfo[] = playedBars.map((pb) => ({
    index: pb.occurrenceIndex,
    startTick: pb.startTick,
    endTick: pb.endTick,
    startMs: pb.startMs,
    endMs: pb.endMs,
    numerator: pb.numerator,
    denominator: pb.denominator,
  }));

  const measureStartMs = measures.map((m) => m.startMs);
  const lastMeasure = measures[measures.length - 1];
  const totalDurationMs = lastMeasure ? lastMeasure.endMs : 0;

  const tracks: TrackInfo[] = [];
  const notesByTrack: Record<number, NoteEvent[]> = {};
  const annotatedChordsByTrack: Record<number, ChordEvent[]> = {};
  const chordsByTrack: Record<number, ChordEvent[]> = {};
  const scoreNoteById = new Map<string, model.Note>();

  score.tracks.forEach((track, trackIndex) => {
    const primaryStaff = track.staves.find((s) => s.isStringed) ?? track.staves[0];
    const rawTuning = primaryStaff?.tuning ? [...primaryStaff.tuning] : [];
    const stringCount = rawTuning.length > 0 ? rawTuning.length : 6;
    const tuning = getNormalizedTuning(rawTuning, stringCount);
    const rawVolume = track.playbackInfo?.volume ?? 15;

    tracks.push({
      index: trackIndex,
      name: track.name || `Track ${trackIndex + 1}`,
      instrument: resolveInstrumentLabel(track),
      stringCount,
      tuning,
      volume: Math.max(0, Math.min(1, rawVolume / 16)),
      isMuted: Boolean(track.playbackInfo?.isMute),
      isSolo: Boolean(track.playbackInfo?.isSolo),
    });

    const rawEvents: NoteEvent[] = [];
    const annotatedChords: ChordEvent[] = [];

    track.staves.forEach((staff) => {
      // Match alphaTab MidiFileGenerator._isAudible: skip non-main/cue staves
      if (typeof staff.role === 'number' && staff.role !== 0) {
        return;
      }

      const staffStringCount = staff.tuning?.length > 0 ? staff.tuning.length : stringCount;

      playedBars.forEach((pb) => {
        const rawBar = staff.bars[pb.masterBarIndex];
        if (!rawBar) return;

        // Resolve Guitar Pro simile marks (% / %%) exactly like alphaTab's MidiFileGenerator
        const playbackBar = resolvePlaybackBar(rawBar);

        playbackBar.voices.forEach((voice) => {
          if (voice.isEmpty) return;

          voice.beats.forEach((beat) => {
            const startTick = pb.startTick + beat.playbackStart;
            const startMs = toMs(startTick);

            if (beat.chord && beat.chord.name) {
              const frets: (number | 'x')[] = Array.isArray(beat.chord.strings)
                ? [...beat.chord.strings].reverse().map((v) => (v < 0 ? 'x' : v))
                : [];
              annotatedChords.push({
                name: beat.chord.name,
                measureIndex: pb.occurrenceIndex,
                startMs,
                frets,
              });
            }

            if (beat.isRest || beat.isEmpty) {
              return;
            }

            beat.notes.forEach((note, noteIdx) => {
              if (note.isTieDestination) {
                return;
              }
              if (!note.isDead && note.playbackVelocity === 0) {
                return;
              }

              // Extend note duration across tied destinations so sustained notes stay lit
              let totalDurationTicks = Math.max(1, beat.playbackDuration);
              let tiedCursor = note.tieDestination;
              const tieVisited = new Set<model.Note>([note]);
              while (tiedCursor && !tieVisited.has(tiedCursor)) {
                tieVisited.add(tiedCursor);
                totalDurationTicks += Math.max(0, tiedCursor.beat.playbackDuration);
                tiedCursor = tiedCursor.tieDestination;
              }
              const durationMs = Math.max(40, toMs(startTick + totalDurationTicks) - startMs);

              const rawString = note.string > 0 ? note.string : 1;
              const stringIndex = Math.max(
                0,
                Math.min(staffStringCount - 1, staffStringCount - rawString),
              );

              const fret = Math.max(0, note.fret);
              const midiPitch = note.realValue;
              const isSlide =
                note.slideInType !== model.SlideInType.None ||
                note.slideOutType !== model.SlideOutType.None;
              const slideTargetFret =
                typeof note.slideTarget?.fret === 'number' && note.slideTarget.fret >= 0
                  ? note.slideTarget.fret
                  : null;
              const isHammerPullOrigin = Boolean(note.isHammerPullOrigin);
              const destFret = note.hammerPullDestination?.fret;
              const hammerPullTargetFret =
                typeof destFret === 'number' && destFret >= 0 ? destFret : null;
              const isHammerOn =
                isHammerPullOrigin && hammerPullTargetFret !== null && hammerPullTargetFret > fret;
              const isPullOff =
                isHammerPullOrigin && hammerPullTargetFret !== null && hammerPullTargetFret < fret;
              const bendQuarterTones =
                note.hasBend && note.maxBendPoint ? Math.max(0, note.maxBendPoint.value) : 0;
              const bendCurve =
                note.hasBend && Array.isArray(note.bendPoints) && note.bendPoints.length > 0
                  ? note.bendPoints.map((pt) => ({
                      t: Math.max(0, Math.min(1, pt.offset / 60)),
                      quarterTones: Math.max(0, pt.value),
                    }))
                  : [];

              const noteEventId = `${trackIndex}-${pb.occurrenceIndex}-${beat.id}-${note.id}-${noteIdx}`;
              scoreNoteById.set(noteEventId, note);

              rawEvents.push({
                id: noteEventId,
                trackIndex,
                measureIndex: pb.occurrenceIndex,
                stringIndex,
                fret,
                midiPitch,
                noteName: midiToNoteName(midiPitch),
                startMs,
                durationMs,
                finger: fret === 0 ? 0 : mapAlphaTabFinger(note.leftHandFinger),
                isMuted: note.isDead,
                isSlide,
                slideTargetFret,
                isBend: note.hasBend,
                bendQuarterTones,
                bendCurve,
                isHammerOn,
                isPullOff,
                hammerPullTargetFret,
                isHammerPullDest: Boolean(note.isHammerPullDestination),
                isVibrato: note.vibrato !== model.VibratoType.None,
                isPalmMute: Boolean(note.isPalmMute),
                isHarmonic: Boolean(note.isHarmonic),
                isLetRing: Boolean(note.isLetRing),
                isGhost: Boolean(note.isGhost),
              });
            });
          });
        });
      });
    });

    rawEvents.sort((a, b) => a.startMs - b.startMs || a.stringIndex - b.stringIndex);
    const eventsWithFingers = applyFingerHeuristic(rawEvents);
    notesByTrack[trackIndex] = eventsWithFingers;
    annotatedChordsByTrack[trackIndex] = annotatedChords;
  });

  // Resolve real chords using full-band mathematical harmonic analysis in Z_12
  for (const track of tracks) {
    chordsByTrack[track.index] = resolveTrackChords(
      annotatedChordsByTrack[track.index] ?? [],
      notesByTrack[track.index] ?? [],
      tracks,
      notesByTrack,
      measures,
      track,
    );
  }

  const metadata: ScoreMetadata = {
    title: score.title || 'Untitled Score',
    artist: score.artist || 'Unknown Artist',
    album: score.album || '',
    tempo: score.tempo > 0 ? score.tempo : 120,
    measureCount: measures.length,
    durationMs: totalDurationMs,
  };

  return {
    data: {
      metadata,
      tracks,
      notesByTrack,
      chordsByTrack,
      measures,
      measureStartMs,
    },
    scoreNoteById,
  };
}

/**
 * UI-agnostic bridge around alphaTab.
 * Converts internal alphaTab score models into flat normalized `NoteEvent[]`,
 * `ChordEvent[]`, and `TrackInfo[]` and streams position ticks directly via callback.
 */
export class AlphaTabBridge {
  private readonly api: AlphaTabApi;
  private readonly callbacks: AlphaTabBridgeCallbacks;
  private readonly lookAheadMs: number;

  private loadedData: LoadedScoreData | null = null;
  private pendingScoreForMidi: model.Score | null = null;
  private isInternalMidiReload = false;
  private notesOverrideByTrack: Record<number, NoteEvent[] | null> = {};
  private scoreNoteById = new Map<string, model.Note>();
  private mutatedScoreNotes = new Map<model.Note, { fret: number; octave: number }>();
  private pendingMidiReloadUnsub: (() => void) | null = null;
  private currentTransposeSemitones = 0;
  private selectedTrackIndex = 0;
  private lastPositionMs = 0;
  private lastPositionEndMs = 0;
  private lastPositionEndTick = 0;
  private lastEmittedMeasure = -1;
  private lastEmittedChordKey = '';
  private lastTick = 0;
  private isPlaying = false;
  private loopRangeTicks: { startTick: number; endTick: number } | null = null;
  private isDisposed = false;

  constructor(options: AlphaTabBridgeOptions) {
    this.callbacks = options.callbacks ?? {};
    this.lookAheadMs = options.lookAheadMs ?? DEFAULT_LOOKAHEAD_MS;

    const settings = new Settings();
    settings.core.useWorkers = true;
    settings.core.fontDirectory = '/font/';
    settings.player.enablePlayer = true;
    settings.player.enableCursor = false;
    settings.player.enableUserInteraction = false;
    settings.player.scrollMode = ScrollMode.Off;
    settings.player.soundFont = options.soundFontUrl ?? DEFAULT_SOUNDFONT_URL;

    this.api = new AlphaTabApi(options.container, settings);
    this.bindEvents();
  }

  private finalizeLoadedScore(score: model.Score, tickCache: AlphaTabTickCache | null): void {
    const { data: normalized, scoreNoteById } = normalizeScore(score, tickCache);
    this.loadedData = normalized;
    this.pendingScoreForMidi = null;
    this.scoreNoteById = scoreNoteById;
    this.mutatedScoreNotes.clear();
    this.notesOverrideByTrack = {};
    this.currentTransposeSemitones = 0;
    this.selectedTrackIndex = 0;
    this.lastEmittedMeasure = -1;
    this.lastEmittedChordKey = '';
    this.lastTick = 0;
    this.loopRangeTicks = null;

    this.api.isLooping = false;
    this.api.playbackRange = null;
    this.api.playbackSpeed = 1.0;

    this.callbacks.onScoreLoaded?.(normalized);
    this.emitPositionSnapshot(0, 0, normalized.metadata.durationMs, 0);
  }

  private bindEvents(): void {
    this.api.scoreLoaded.on((score) => {
      if (this.isDisposed) return;
      // Wait for midiLoaded so api.tickCache has the exact unrolled repeats, endings, and tempo timings.
      this.pendingScoreForMidi = score;
    });

    this.api.midiLoaded.on(() => {
      if (this.isDisposed) return;
      if (this.pendingScoreForMidi && !this.isInternalMidiReload) {
        const score = this.pendingScoreForMidi;
        this.pendingScoreForMidi = null;
        this.finalizeLoadedScore(score, this.api.tickCache);
      }
    });

    this.api.soundFontLoad.on((event) => {
      if (this.isDisposed) return;
      const percent =
        event.total > 0 ? Math.min(100, Math.round((event.loaded / event.total) * 100)) : 0;
      this.callbacks.onSoundFontProgress?.(percent, false);
    });

    this.api.soundFontLoaded.on(() => {
      if (this.isDisposed) return;
      this.callbacks.onSoundFontProgress?.(100, true);
    });

    this.api.playerReady.on(() => {
      if (this.isDisposed) return;
      this.callbacks.onPlayerReady?.();
    });

    this.api.playerStateChanged.on((event) => {
      if (this.isDisposed) return;
      this.isPlaying = event.state === synth.PlayerState.Playing;
      this.callbacks.onPlaybackStateChange?.(this.isPlaying);
    });

    this.api.playerPositionChanged.on((event) => {
      if (this.isDisposed) return;

      // Detect loop wrap-around for Speed Trainer
      if (
        this.isPlaying &&
        this.loopRangeTicks &&
        !event.isSeek &&
        this.lastTick > this.loopRangeTicks.startTick + 240 &&
        event.currentTick < this.lastTick - 240
      ) {
        this.callbacks.onLoopCompleted?.();
      }
      this.lastTick = event.currentTick;

      // Always convert MIDI tick -> 100%-speed song ms via tickCache so 2D tab & 3D fretboard
      // stay 100% locked to audio at ANY playback speed (25%..150%).
      const tickCache = this.api.tickCache;
      const songCurrentMs =
        tickCache && tickCache.masterBars.length > 0
          ? tickCache.tickToTime(event.currentTick)
          : event.currentTime * this.api.playbackSpeed;
      const songEndMs = this.loadedData?.metadata.durationMs ?? event.endTime;

      this.emitPositionSnapshot(songCurrentMs, event.currentTick, songEndMs, event.endTick);
    });

    this.api.error.on((error) => {
      if (this.isDisposed) return;
      const normalizedError = error instanceof Error ? error : new Error(String(error));
      // Ignore offscreen sheet music font errors because Fretz renders its own 2D Canvas tab + 3D fretboard.
      if (/music font/i.test(normalizedError.message)) {
        return;
      }
      this.callbacks.onError?.(normalizedError);
    });
  }

  private emitPositionSnapshot(
    currentMs: number,
    currentTick: number,
    endMs: number,
    endTick: number,
  ): void {
    const data = this.loadedData;
    if (!data) {
      return;
    }

    this.lastPositionMs = currentMs;
    this.lastPositionEndMs = endMs;
    this.lastPositionEndTick = endTick;

    const currentMeasure = findMeasureAtMs(currentMs, data.measureStartMs);
    if (currentMeasure !== this.lastEmittedMeasure) {
      this.lastEmittedMeasure = currentMeasure;
      this.callbacks.onMeasureChange?.(currentMeasure);
    }

    const trackChords = data.chordsByTrack[this.selectedTrackIndex] ?? [];
    const currentChord = findChordAtMs(trackChords, currentMs);
    const chordKey = currentChord ? `${currentChord.measureIndex}:${currentChord.name}` : '';
    if (chordKey !== this.lastEmittedChordKey) {
      this.lastEmittedChordKey = chordKey;
      this.callbacks.onChordChange?.(currentChord);
    }

    const { beatIndex, beatsPerMeasure } = computeBeatInMeasure(
      currentMs,
      data.measures[currentMeasure],
    );

    const trackNotes =
      this.notesOverrideByTrack[this.selectedTrackIndex] ??
      data.notesByTrack[this.selectedTrackIndex] ??
      [];
    const { activeNotes, upcomingNotes } = queryNoteWindow(trackNotes, currentMs, this.lookAheadMs);

    this.callbacks.onPositionTick?.({
      currentMs,
      currentTick,
      endMs,
      endTick,
      currentMeasure,
      currentBeatInMeasure: beatIndex,
      beatsPerMeasure,
      activeNotes,
      upcomingNotes,
    });
  }

  public loadBuffer(buffer: ArrayBuffer | Uint8Array): void {
    const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.api.load(data);
  }

  public async loadFile(file: File): Promise<void> {
    const buffer = await file.arrayBuffer();
    this.loadBuffer(buffer);
  }

  public selectTrack(trackIndex: number): void {
    this.selectedTrackIndex = trackIndex;
    this.lastEmittedMeasure = -1;
    this.lastEmittedChordKey = '';

    const scoreTrack = this.api.score?.tracks[trackIndex];
    if (scoreTrack) {
      this.api.renderTracks([scoreTrack]);
    }
  }

  private unlockMobileAudio(): void {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        // Ignore unsupported audioSession overrides
      }
    }

    // Resume alphaTab's internal Web Audio output context if suspended on iOS Safari/Chrome
    try {
      const internalPlayer = (
        this.api as unknown as {
          player?: {
            output?: {
              _context?: AudioContext;
              context?: AudioContext;
            };
          };
        }
      ).player;
      const ctx = internalPlayer?.output?._context ?? internalPlayer?.output?.context;
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore if internal player shape changes
    }
  }

  public play(): void {
    this.unlockMobileAudio();
    this.api.play();
  }

  public pause(): void {
    this.api.pause();
  }

  public playPause(): void {
    this.unlockMobileAudio();
    this.api.playPause();
  }

  public stop(): void {
    this.api.stop();
  }

  public seekToMs(timeMs: number): void {
    this.api.timePosition = Math.max(0, timeMs);
  }

  public seekToMeasure(measureIndex: number): void {
    const measure = this.loadedData?.measures[measureIndex];
    if (measure) {
      this.api.tickPosition = measure.startTick;
    }
  }

  public setPlaybackSpeed(speed: number): void {
    const clamped = Math.max(0.25, Math.min(1.5, speed));
    this.api.playbackSpeed = clamped;
  }

  public setMetronome(enabled: boolean): void {
    this.api.metronomeVolume = enabled ? 1 : 0;
  }

  public setMasterVolume(volume: number): void {
    this.api.masterVolume = Math.max(0, Math.min(1, volume));
  }

  public setCountIn(enabled: boolean): void {
    this.api.countInVolume = enabled ? 1 : 0;
  }

  public setTranspose(semitones: number): void {
    const clamped = Math.max(-12, Math.min(12, Math.round(semitones)));
    this.currentTransposeSemitones = clamped;
    const tracks = this.api.score?.tracks;
    if (tracks && tracks.length > 0) {
      this.api.changeTrackTranspositionPitch(tracks, clamped);
    }
  }

  private applyPitchDeltaToAlphaNote(note: model.Note, pitchDelta: number): void {
    let cursor: model.Note | null = note;
    const visited = new Set<model.Note>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      if (!this.mutatedScoreNotes.has(cursor)) {
        this.mutatedScoreNotes.set(cursor, { fret: cursor.fret, octave: cursor.octave });
      }
      if (cursor.isStringed) {
        cursor.fret += pitchDelta;
      } else if (cursor.isPiano) {
        cursor.octave += Math.round(pitchDelta / 12);
      }
      cursor = cursor.tieDestination;
    }
  }

  private reloadMidiPreservingState(): void {
    if (this.isDisposed || !this.api.score) return;

    if (this.pendingMidiReloadUnsub) {
      this.pendingMidiReloadUnsub();
      this.pendingMidiReloadUnsub = null;
    }

    const savedTick = this.lastTick;
    const wasPlaying = this.isPlaying;

    let unsubscribe: (() => void) | null = null;
    let handled = false;

    const handler = () => {
      // Ignore any synchronous replay fired during `.on(handler)` before loadMidiForScore() runs
      if (!this.isInternalMidiReload || handled) return;
      handled = true;
      this.isInternalMidiReload = false;

      if (unsubscribe) {
        unsubscribe();
        if (this.pendingMidiReloadUnsub === unsubscribe) {
          this.pendingMidiReloadUnsub = null;
        }
      }
      if (this.isDisposed) return;

      if (this.currentTransposeSemitones !== 0 && this.api.score?.tracks?.length) {
        this.api.changeTrackTranspositionPitch(
          this.api.score.tracks,
          this.currentTransposeSemitones,
        );
      }
      if (savedTick > 0) {
        this.api.tickPosition = savedTick;
      }
      if (wasPlaying) {
        this.api.play();
      }
    };

    this.isInternalMidiReload = false;
    unsubscribe = this.api.midiLoaded.on(handler);
    this.pendingMidiReloadUnsub = unsubscribe;
    this.isInternalMidiReload = true;
    this.api.loadMidiForScore();
  }

  public setTrackNotesOverride(
    trackIndex: number,
    notes: NoteEvent[] | null,
    baseTransposeSemitones = 0,
  ): void {
    this.notesOverrideByTrack[trackIndex] = notes;

    // 1. Restore any previously octave-shifted alphaTab notes back to their original score pitch
    let needsMidiReload = this.mutatedScoreNotes.size > 0;
    for (const [alphaNote, orig] of this.mutatedScoreNotes.entries()) {
      alphaNote.fret = orig.fret;
      alphaNote.octave = orig.octave;
    }
    this.mutatedScoreNotes.clear();

    // 2. Apply any EXTRA per-note pitch shifts beyond `baseTransposeSemitones` (e.g. +12 st octave
    //    fallback when a note is out of range of the target tuning) so audio matches the fretboard.
    if (notes && this.loadedData) {
      const originalNotes = this.loadedData.notesByTrack[trackIndex] ?? [];
      const originalPitchById = new Map<string, number>();
      for (const orig of originalNotes) {
        originalPitchById.set(orig.id, orig.midiPitch);
      }

      const shiftedAlphaNotes = new Set<model.Note>();
      for (const remapped of notes) {
        const origPitch = originalPitchById.get(remapped.id);
        if (origPitch === undefined) continue;
        const expectedPitch = origPitch + baseTransposeSemitones;
        const extraDelta = remapped.midiPitch - expectedPitch;
        if (extraDelta === 0) continue;

        const alphaNote = this.scoreNoteById.get(remapped.id);
        if (alphaNote && !shiftedAlphaNotes.has(alphaNote)) {
          shiftedAlphaNotes.add(alphaNote);
          this.applyPitchDeltaToAlphaNote(alphaNote, extraDelta);
          needsMidiReload = true;
        }
      }
    }

    if (needsMidiReload) {
      this.reloadMidiPreservingState();
    }

    if (trackIndex === this.selectedTrackIndex && this.loadedData) {
      this.emitPositionSnapshot(
        this.lastPositionMs,
        this.lastTick,
        this.lastPositionEndMs || this.loadedData.metadata.durationMs,
        this.lastPositionEndTick,
      );
    }
  }

  public setLoopMeasures(startMeasure: number | null, endMeasure: number | null): void {
    const data = this.loadedData;
    if (!data || startMeasure === null || endMeasure === null) {
      this.loopRangeTicks = null;
      this.api.isLooping = false;
      this.api.playbackRange = null;
      return;
    }

    const from = Math.max(0, Math.min(startMeasure, endMeasure));
    const to = Math.min(data.measures.length - 1, Math.max(startMeasure, endMeasure));
    const startInfo = data.measures[from];
    const endInfo = data.measures[to];
    if (!startInfo || !endInfo) return;

    const range = new synth.PlaybackRange();
    range.startTick = startInfo.startTick;
    range.endTick = endInfo.endTick;

    this.loopRangeTicks = { startTick: range.startTick, endTick: range.endTick };
    this.api.playbackRange = range;
    this.api.isLooping = true;
  }

  public setTrackMute(trackIndex: number, isMuted: boolean): void {
    const track = this.api.score?.tracks[trackIndex];
    if (track) {
      this.api.changeTrackMute([track], isMuted);
    }
  }

  public setTrackSolo(trackIndex: number, isSolo: boolean): void {
    const track = this.api.score?.tracks[trackIndex];
    if (track) {
      this.api.changeTrackSolo([track], isSolo);
    }
  }

  public setTrackVolume(trackIndex: number, volume: number): void {
    const track = this.api.score?.tracks[trackIndex];
    if (track) {
      this.api.changeTrackVolume([track], Math.max(0, Math.min(1, volume)));
    }
  }

  public loadSoundFontUrl(url: string, append = false): void {
    if (this.isDisposed) return;
    if (!append) {
      this.callbacks.onSoundFontProgress?.(0, false);
    }
    this.api.loadSoundFont(url, append);
  }

  public async loadSoundFontFile(file: File, append = false): Promise<void> {
    if (this.isDisposed) return;
    if (!append) {
      this.callbacks.onSoundFontProgress?.(0, false);
    }
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    this.api.loadSoundFont(data, append);
  }

  public resetSoundFonts(): void {
    if (this.isDisposed) return;
    this.api.resetSoundFonts();
  }

  /**
   * Renders the selected measure range offline using alphaTab's official `exportAudio()` worker,
   * returning interleaved stereo Float32 PCM ready for hardware AAC WebCodecs encoding.
   * Respects the current track mute/solo/volume mix and transpose pitch.
   */
  public async exportAudioRangePcm(
    startMeasure: number,
    endMeasure: number,
    tracksMix: ReadonlyArray<{ index: number; volume: number; isMuted: boolean; isSolo: boolean }>,
    options?: {
      sampleRate?: number;
      onProgress?: (fraction: number) => void;
      isCancelled?: () => boolean;
    },
  ): Promise<{ samples: Float32Array; sampleRate: number; durationMs: number }> {
    const data = this.loadedData;
    if (this.isDisposed || !data || data.measures.length === 0) {
      throw new Error('No score is loaded for offline audio export.');
    }

    const sampleRate = options?.sampleRate ?? 48000;
    const from = Math.max(0, Math.min(startMeasure, endMeasure));
    const to = Math.min(data.measures.length - 1, Math.max(startMeasure, endMeasure));
    const startInfo = data.measures[from]!;
    const endInfo = data.measures[to]!;
    const expectedMs = Math.max(100, endInfo.endMs - startInfo.startMs);

    const range = new synth.PlaybackRange();
    range.startTick = startInfo.startTick;
    range.endTick = endInfo.endTick;

    const anySolo = tracksMix.some((t) => t.isSolo);
    const trackVolume = new Map<number, number>();
    const trackTranspositionPitches = new Map<number, number>();
    for (const track of tracksMix) {
      const effectiveVol = anySolo
        ? track.isSolo
          ? Math.max(0, Math.min(3, track.volume))
          : 0
        : track.isMuted
          ? 0
          : Math.max(0, Math.min(3, track.volume));
      trackVolume.set(track.index, effectiveVol);
      if (this.currentTransposeSemitones !== 0) {
        trackTranspositionPitches.set(track.index, this.currentTransposeSemitones);
      }
    }

    const exporter = await this.api.exportAudio({
      sampleRate,
      masterVolume: 1.0,
      metronomeVolume: 0,
      playbackRange: range,
      trackVolume,
      trackTranspositionPitches,
    });

    const chunks: Float32Array[] = [];
    let totalSamples = 0;

    try {
      while (!options?.isCancelled?.()) {
        const chunk = await exporter.render(2000);
        if (!chunk || chunk.samples.length === 0) break;
        const copy = new Float32Array(chunk.samples);
        chunks.push(copy);
        totalSamples += copy.length;
        if (options?.onProgress) {
          const frac = Math.min(
            1,
            Math.max(0, (chunk.currentTime - startInfo.startMs) / expectedMs),
          );
          options.onProgress(frac);
        }
        if (chunk.currentTick >= range.endTick && chunk.currentTime >= endInfo.endMs - 20) {
          break;
        }
      }
    } finally {
      try {
        exporter.destroy();
      } catch {
        // Ignore double-destroy
      }
    }

    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const frameCount = Math.floor(totalSamples / 2);
    return {
      samples: merged,
      sampleRate,
      durationMs: (frameCount / sampleRate) * 1000,
    };
  }

  public getLoadedScore(): LoadedScoreData | null {
    return this.loadedData;
  }

  /**
   * Taps into alphaTab's official public `IWebAudioSynthOutput` (`context` & `destination`)
   * to capture a sample-accurate stereo MediaStream (respecting mute/solo/volume) for
   * Video Export Studio while keeping live monitor playback uninterrupted.
   * Calling `release()` restores the original destination cleanly.
   */
  public captureAudioStream(): { stream: MediaStream; release: () => void } | null {
    if (this.isDisposed) return null;
    try {
      const output = this.api.player?.output as
        | {
            context?: AudioContext | null;
            destination?: AudioNode | null;
          }
        | undefined;
      const ctx = output?.context;
      if (!output || !ctx || typeof ctx.createMediaStreamDestination !== 'function') {
        return null;
      }

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const previousDest = output.destination ?? null;
      const tapGain = ctx.createGain();
      tapGain.gain.value = 1;

      const mediaDest = ctx.createMediaStreamDestination();
      tapGain.connect(previousDest ?? ctx.destination);
      tapGain.connect(mediaDest);
      output.destination = tapGain;

      let released = false;
      return {
        stream: mediaDest.stream,
        release: () => {
          if (released) return;
          released = true;
          try {
            output.destination = previousDest;
          } catch {
            // Player output may already be destroyed
          }
          try {
            tapGain.disconnect();
          } catch {
            // Ignore disconnect errors
          }
          for (const track of mediaDest.stream.getTracks()) {
            track.stop();
          }
        },
      };
    } catch {
      return null;
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    if (this.pendingMidiReloadUnsub) {
      this.pendingMidiReloadUnsub();
      this.pendingMidiReloadUnsub = null;
    }
    this.scoreNoteById.clear();
    this.mutatedScoreNotes.clear();
    this.notesOverrideByTrack = {};
    this.loadedData = null;
    this.pendingScoreForMidi = null;
    this.api.destroy();
  }
}
