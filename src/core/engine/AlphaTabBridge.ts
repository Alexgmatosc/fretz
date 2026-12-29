import { AlphaTabApi, ScrollMode, Settings, model, synth } from '@coderline/alphatab';
import { findChordAtMs } from '../music/ChordResolver';
import type { IScoreEngine, ScoreEngineCallbacks } from './contracts';
import { computeBeatInMeasure, findMeasureAtMs, queryNoteWindow } from './PlaybackClock';
import { normalizeScore, resolveChordsForTrack, type AlphaTabTickCache } from './ScoreNormalizer';
import { DEFAULT_SOUNDFONT } from './soundFonts';
import type { ChordEvent, LoadedScoreData, NoteEvent } from './types';

const DEFAULT_LOOKAHEAD_MS = 450;
const DEFAULT_SOUNDFONT_URL = DEFAULT_SOUNDFONT.url;

export type AlphaTabBridgeCallbacks = ScoreEngineCallbacks;

export interface AlphaTabBridgeOptions {
  /** Hidden or visible mount element required by alphaTab's Web API wrapper. */
  container: HTMLElement;
  soundFontUrl?: string;
  lookAheadMs?: number;
  callbacks?: AlphaTabBridgeCallbacks;
}

/**
 * UI-agnostic bridge around alphaTab implementing `IScoreEngine`.
 * Delegates pure score normalization to `ScoreNormalizer.ts` and streams position
 * ticks directly via callback without React state updates per tick.
 */
export class AlphaTabBridge implements IScoreEngine {
  private readonly api: AlphaTabApi;
  private readonly callbacks: AlphaTabBridgeCallbacks;
  private readonly lookAheadMs: number;

  private loadedData: LoadedScoreData | null = null;
  private annotatedChordsByTrack: Record<number, ChordEvent[]> = {};
  private resolvedChordTracks = new Set<number>();
  private idleChordTimer: number | null = null;
  private pendingScoreForMidi: model.Score | null = null;
  private isInternalMidiReload = false;
  private notesOverrideByTrack: Record<number, NoteEvent[] | null> = {};
  private scoreNoteById = new Map<string, model.Note>();
  private mutatedScoreNotes = new Map<
    model.Note,
    { fret: number; string: number; octave: number; playbackVelocity: number | null }
  >();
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

  private cancelIdleChordResolution(): void {
    if (this.idleChordTimer !== null) {
      const g = globalThis as typeof globalThis & {
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof g.cancelIdleCallback === 'function') {
        g.cancelIdleCallback(this.idleChordTimer);
      } else {
        globalThis.clearTimeout(this.idleChordTimer);
      }
      this.idleChordTimer = null;
    }
  }

  private ensureTrackChordsResolved(trackIndex: number): ChordEvent[] {
    const data = this.loadedData;
    if (!data) return [];
    if (!this.resolvedChordTracks.has(trackIndex)) {
      resolveChordsForTrack(data, this.annotatedChordsByTrack, trackIndex);
      this.resolvedChordTracks.add(trackIndex);
    }
    return data.chordsByTrack[trackIndex] ?? [];
  }

  private scheduleBackgroundChordResolution(): void {
    this.cancelIdleChordResolution();
    const data = this.loadedData;
    if (!data || this.isDisposed) return;

    const pendingTracks = data.tracks
      .map((t) => t.index)
      .filter((idx) => !this.resolvedChordTracks.has(idx));
    if (pendingTracks.length === 0) return;

    const runNext = () => {
      this.idleChordTimer = null;
      if (this.isDisposed || this.loadedData !== data) return;
      const nextIdx = pendingTracks.shift();
      if (nextIdx !== undefined && !this.resolvedChordTracks.has(nextIdx)) {
        resolveChordsForTrack(data, this.annotatedChordsByTrack, nextIdx);
        this.resolvedChordTracks.add(nextIdx);
      }
      if (pendingTracks.length > 0) {
        schedule();
      }
    };

    const schedule = () => {
      const g = globalThis as typeof globalThis & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof g.requestIdleCallback === 'function') {
        this.idleChordTimer = g.requestIdleCallback(runNext, { timeout: 1500 });
      } else {
        this.idleChordTimer = Number(globalThis.setTimeout(runNext, 120));
      }
    };

    schedule();
  }

  private finalizeLoadedScore(score: model.Score, tickCache: AlphaTabTickCache | null): void {
    this.cancelIdleChordResolution();
    const {
      data: normalized,
      scoreNoteById,
      annotatedChordsByTrack,
    } = normalizeScore(score, tickCache, { resolveInitialTrackIndex: 0 });
    this.loadedData = normalized;
    this.annotatedChordsByTrack = annotatedChordsByTrack;
    this.resolvedChordTracks = new Set(
      normalized.tracks.length > 0 ? [normalized.tracks[0]!.index] : [],
    );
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
    this.scheduleBackgroundChordResolution();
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

    const trackChords = this.ensureTrackChordsResolved(this.selectedTrackIndex);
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
    this.ensureTrackChordsResolved(trackIndex);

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

  private snapshotAlphaNote(note: model.Note): void {
    if (!this.mutatedScoreNotes.has(note)) {
      this.mutatedScoreNotes.set(note, {
        fret: note.fret,
        string: note.string,
        octave: note.octave,
        playbackVelocity: note.playbackVelocity,
      });
    }
  }

  private applyPitchDeltaToAlphaNote(note: model.Note, pitchDelta: number): void {
    let cursor: model.Note | null = note;
    const visited = new Set<model.Note>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      this.snapshotAlphaNote(cursor);
      if (cursor.isStringed) {
        const nextFret = cursor.fret + pitchDelta;
        if (nextFret >= 0) {
          cursor.fret = nextFret;
        } else {
          // Guard against negative frets when re-voicing shifts a note down an octave:
          // move to the closest lower-pitched string that yields fret >= 0 for the exact target pitch.
          const tuning = cursor.beat?.voice?.bar?.staff?.tuning;
          let reassigned = false;
          if (tuning && tuning.length > 0 && cursor.string > 0) {
            const currentOpenIdx = Math.max(
              0,
              Math.min(tuning.length - 1, tuning.length - cursor.string),
            );
            const targetPitch = tuning[currentOpenIdx]! + cursor.fret + pitchDelta;
            for (let i = currentOpenIdx + 1; i < tuning.length; i++) {
              const candidateFret = targetPitch - tuning[i]!;
              if (candidateFret >= 0) {
                cursor.string = tuning.length - i;
                cursor.fret = candidateFret;
                reassigned = true;
                break;
              }
            }
          }
          if (!reassigned) {
            cursor.fret = 0;
          }
        }
      } else if (cursor.isPiano) {
        cursor.octave += Math.round(pitchDelta / 12);
      }
      cursor = cursor.tieDestination;
    }
  }

  private silenceAlphaNote(note: model.Note): void {
    let cursor: model.Note | null = note;
    const visited = new Set<model.Note>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      this.snapshotAlphaNote(cursor);
      cursor.playbackVelocity = 0;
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

    // 1. Restore any previously mutated alphaTab notes (pitch & velocity) back to original score state
    let needsMidiReload = this.mutatedScoreNotes.size > 0;
    for (const [alphaNote, orig] of this.mutatedScoreNotes.entries()) {
      alphaNote.fret = orig.fret;
      alphaNote.string = orig.string;
      alphaNote.octave = orig.octave;
      alphaNote.playbackVelocity = orig.playbackVelocity;
    }
    this.mutatedScoreNotes.clear();

    // 2. Sync alphaTab MIDI audio 1:1 with the remapped fretboard:
    //    - Apply extra per-note pitch shifts beyond `baseTransposeSemitones` (e.g. ±12 st octave
    //      shifts or natural chord inversions chosen by TuningRemapper).
    //    - Silence any redundant octave-duplicate notes that `findNaturalChordVoicing()` omitted
    //      so you never hear phantom notes that aren't shown on the remapped tab.
    if (notes && this.loadedData) {
      const originalNotes = this.loadedData.notesByTrack[trackIndex] ?? [];
      const originalPitchById = new Map<string, number>();
      for (const orig of originalNotes) {
        originalPitchById.set(orig.id, orig.midiPitch);
      }

      const remappedIds = new Set<string>();
      const shiftedAlphaNotes = new Set<model.Note>();
      for (const remapped of notes) {
        remappedIds.add(remapped.id);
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

      for (const orig of originalNotes) {
        if (orig.isMuted || remappedIds.has(orig.id)) continue;
        const alphaNote = this.scoreNoteById.get(orig.id);
        if (alphaNote) {
          this.silenceAlphaNote(alphaNote);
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
    this.cancelIdleChordResolution();
    if (this.pendingMidiReloadUnsub) {
      this.pendingMidiReloadUnsub();
      this.pendingMidiReloadUnsub = null;
    }
    this.scoreNoteById.clear();
    this.mutatedScoreNotes.clear();
    this.notesOverrideByTrack = {};
    this.annotatedChordsByTrack = {};
    this.resolvedChordTracks.clear();
    this.loadedData = null;
    this.pendingScoreForMidi = null;
    this.api.destroy();
  }
}
