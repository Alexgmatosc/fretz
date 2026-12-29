import { model, type AlphaTabApi } from '@coderline/alphatab';
import { resolveTrackChords } from '../music/ChordResolver';
import { applyFingerHeuristic } from '../music/FingerHeuristic';
import { getNormalizedTuning, midiToNoteName } from '../music/TuningHelper';
import { buildTempoSegments, ticksToMs, type TempoChangePoint } from './PlaybackClock';
import type {
  ChordEvent,
  LoadedScoreData,
  MeasureInfo,
  NoteEvent,
  ScoreMetadata,
  TrackInfo,
} from './types';

export type AlphaTabTickCache = NonNullable<AlphaTabApi['tickCache']>;

export function mapAlphaTabFinger(finger: model.Fingers): 0 | 1 | 2 | 3 | 4 {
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

export function resolveInstrumentLabel(track: model.Track): string {
  const program = track.playbackInfo?.program ?? 0;
  if (track.isPercussion) return 'Percussion';
  if (program >= 24 && program <= 31) return 'Guitar';
  if (program >= 32 && program <= 39) return 'Bass';
  if (program >= 0 && program <= 7) return 'Piano';
  if (program >= 40 && program <= 55) return 'Strings';
  if (program >= 80 && program <= 95) return 'Synth';
  return `MIDI #${program}`;
}

export function resolvePlaybackBar(bar: model.Bar): model.Bar {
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

/**
 * Resolves mathematical chords for a single track on demand (deferred from initial load).
 */
export function resolveChordsForTrack(
  data: LoadedScoreData,
  annotatedChordsByTrack: Record<number, ChordEvent[]>,
  trackIndex: number,
): ChordEvent[] {
  const track = data.tracks.find((t) => t.index === trackIndex);
  if (!track) return [];
  const resolved = resolveTrackChords(
    annotatedChordsByTrack[trackIndex] ?? [],
    data.notesByTrack[trackIndex] ?? [],
    data.tracks,
    data.notesByTrack,
    data.measures,
    track,
  );
  data.chordsByTrack[trackIndex] = resolved;
  return resolved;
}

/**
 * Pure score normalizer (DOM-free): unrolls repeats, alternate endings, simile marks (`%`/`%%`),
 * tied note durations, and techniques into flat Fretz `LoadedScoreData`.
 * Chord resolution is deferred so loading multi-track `.gp*` files does not block the main thread;
 * only `initialTrackIndex` (when specified) is resolved synchronously.
 */
export function normalizeScore(
  score: model.Score,
  tickCache: AlphaTabTickCache | null,
  options?: { resolveInitialTrackIndex?: number | null },
): {
  data: LoadedScoreData;
  scoreNoteById: Map<string, model.Note>;
  annotatedChordsByTrack: Record<number, ChordEvent[]>;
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
    const midiProgram = track.playbackInfo?.program ?? 0;

    tracks.push({
      index: trackIndex,
      name: track.name || `Track ${trackIndex + 1}`,
      instrument: resolveInstrumentLabel(track),
      stringCount,
      tuning,
      volume: Math.max(0, Math.min(1, rawVolume / 16)),
      isMuted: Boolean(track.playbackInfo?.isMute),
      isSolo: Boolean(track.playbackInfo?.isSolo),
      midiProgram,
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
                ? [...beat.chord.strings]
                    .reverse()
                    .map((val) => (typeof val === 'number' && val >= 0 ? val : 'x'))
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
                velocity: Math.max(0.05, Math.min(1, (note.playbackVelocity || 95) / 127)),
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

  const metadata: ScoreMetadata = {
    title: score.title || 'Untitled Score',
    artist: score.artist || 'Unknown Artist',
    album: score.album || '',
    tempo: score.tempo > 0 ? score.tempo : 120,
    measureCount: measures.length,
    durationMs: totalDurationMs,
  };

  const data: LoadedScoreData = {
    metadata,
    tracks,
    notesByTrack,
    chordsByTrack,
    measures,
    measureStartMs,
  };

  // Resolve chords synchronously ONLY for the active/initial track so loading multi-track
  // Guitar Pro files never blocks the main thread; remaining tracks resolve lazily on idle or switch.
  const initialTrackIndex = options?.resolveInitialTrackIndex ?? 0;
  if (initialTrackIndex !== null && tracks.some((t) => t.index === initialTrackIndex)) {
    resolveChordsForTrack(data, annotatedChordsByTrack, initialTrackIndex);
  }

  return {
    data,
    scoreNoteById,
    annotatedChordsByTrack,
  };
}
