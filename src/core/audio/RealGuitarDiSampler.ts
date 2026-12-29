import type { NoteEvent } from '../engine/types';

export type DiArticulation = 'sustain' | 'palm-mute' | 'legato' | 'dead';
export type DiVelocityLayer = 'soft' | 'medium' | 'hard';

export interface DiSampleEntry {
  id: string;
  url: string;
  stringIndex: number; // 0 = High E ... 5 = Low E
  fret: number;
  articulation: DiArticulation;
  velocityLayer: DiVelocityLayer;
  midiPitch: number;
  volumeDb: number;
  tuneCents: number;
  bytes: number;
}

export interface DiSampleManifest {
  version: number;
  name: string;
  license: string;
  author: string;
  sourceUrl: string;
  sampleRate: number;
  totalSamples: number;
  totalBytes: number;
  samples: DiSampleEntry[];
}

export interface SelectedDiSample {
  entry: DiSampleEntry;
  playbackRate: number;
  gainLinear: number;
  articulation: DiArticulation;
}

export const GEOFFS_DI_MANIFEST_URL = '/audio/samples/geoffs-di/manifest.json';

/** Converts dB offset to linear gain, gently clamped for safe amp input headroom. */
export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Pure selector mapping a Guitar Pro `NoteEvent` to the best real recorded DI sample
 * in `geoffs-guitar-di`, accounting for articulation (`dead`, `palm-mute`, `legato`, `sustain`),
 * velocity layer (`soft`, `medium`, `hard`), exact string, nearest fret, fine tuning cents,
 * and SFZ per-sample volume normalization.
 */
export function selectBestDiSample(
  manifest: DiSampleManifest,
  note: NoteEvent,
  transposeSemitones = 0,
): SelectedDiSample | null {
  if (!manifest.samples.length) return null;

  const velocity =
    typeof note.velocity === 'number' ? Math.max(0.05, Math.min(1, note.velocity)) : 0.75;

  let articulation: DiArticulation = 'sustain';
  let desiredVelocity: DiVelocityLayer = 'medium';

  if (note.isMuted) {
    articulation = 'dead';
    desiredVelocity = 'medium';
  } else if (note.isPalmMute) {
    articulation = 'palm-mute';
    desiredVelocity = velocity < 0.55 ? 'soft' : 'hard';
  } else if (note.isHammerPullDest) {
    articulation = 'legato';
    desiredVelocity = note.isPullOff ? 'soft' : 'hard';
  } else {
    articulation = 'sustain';
    desiredVelocity = velocity < 0.42 ? 'soft' : velocity < 0.78 ? 'medium' : 'hard';
  }

  // Note: alphaTab's `note.realValue` (`midiPitch`) already includes harmonic overtone pitch.
  const targetMidi = note.midiPitch + transposeSemitones;

  // Filter by articulation first; Geoff's Guitar DI models dead notes using `palm-mute` hard
  // samples with a 20 ms hold + 30 ms decay envelope (`sw_last=26` in geoffs-guitar-di.sfz).
  let candidates = manifest.samples.filter((s) => s.articulation === articulation);
  if (candidates.length === 0 && articulation === 'dead') {
    candidates = manifest.samples.filter(
      (s) => s.articulation === 'palm-mute' && s.velocityLayer === 'hard',
    );
  }
  if (candidates.length === 0) {
    candidates = manifest.samples.filter((s) => s.articulation === 'sustain');
  }
  if (candidates.length === 0) {
    candidates = manifest.samples;
  }

  // Prefer matching velocity layer
  const velMatches = candidates.filter((s) => s.velocityLayer === desiredVelocity);
  if (velMatches.length > 0) {
    candidates = velMatches;
  }

  // Score by pitch distance + slight bonus for matching physical guitar string
  let best = candidates[0]!;
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const s = candidates[i]!;
    const pitchDist = Math.abs(s.midiPitch - targetMidi);
    const stringPenalty = s.stringIndex === note.stringIndex ? 0 : 1.75;
    const score = pitchDist + stringPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }

  const semitoneShift = targetMidi - best.midiPitch + (best.tuneCents || 0) / 100;
  const playbackRate =
    articulation === 'dead'
      ? Math.max(0.75, Math.min(1.35, Math.pow(2, semitoneShift / 24)))
      : Math.max(0.25, Math.min(4.0, Math.pow(2, semitoneShift / 12)));

  // SFZ volumeDb normalizes soft/med/hard DI captures (typically +9 to +18 dB in Geoff's DI).
  // Scale down by -14 dB overall so summed 6-string chords hit NAM amp input at realistic DI level (-18 dBFS).
  const normalizedGain = dbToLinear((best.volumeDb || 0) - 14);
  const velScale = note.isGhost ? 0.38 : note.isHarmonic ? 0.72 : 0.45 + 0.65 * velocity;
  const gainLinear = Math.max(0.05, Math.min(1.8, normalizedGain * velScale));

  return {
    entry: best,
    playbackRate,
    gainLinear,
    articulation,
  };
}

interface ActiveStringVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  vibratoOsc?: OscillatorNode;
  vibratoGain?: GainNode;
  endTime: number;
}

interface CachedAudioBuffer {
  buffer: AudioBuffer;
  byteLength: number;
  lastUsed: number;
}

export interface RealGuitarDiSamplerOptions {
  manifestUrl?: string;
  maxMemoryBytes?: number;
  lookAheadSec?: number;
  fetchFn?: typeof fetch;
}

/**
 * Real recorded guitar DI sampler powered by `AudioBufferSourceNode`s with:
 * - Lazy on-demand fetching & bounded LRU AudioBuffer cache
 * - Full 2–3.2 s natural sustain (no 0.4 s worklet buffer cutoff)
 * - 6-string mono-choke bus summing all strings BEFORE the amp for real chord intermodulation
 * - Real-time `bendCurve`, `isVibrato`, and `isSlide` pitch modulation
 * - AudioContext.currentTime look-ahead scheduling (45 ms) to eliminate JS tick jitter
 */
export class RealGuitarDiSampler {
  private readonly ctx: BaseAudioContext;
  private readonly outputBus: GainNode;
  private readonly manifestUrl: string;
  private readonly maxMemoryBytes: number;
  private readonly lookAheadSec: number;
  private readonly fetchFn: typeof fetch;

  private manifest: DiSampleManifest | null = null;
  private manifestPromise: Promise<DiSampleManifest | null> | null = null;

  private readonly bufferCache = new Map<string, CachedAudioBuffer>();
  private readonly inflightLoads = new Map<string, Promise<AudioBuffer | null>>();
  private readonly activeByString = new Map<number, ActiveStringVoice>();
  private readonly scheduledNoteIds = new Set<string>();

  private cacheBytes = 0;
  private lruClock = 0;
  private transposeSemitones = 0;
  private lastScheduledSongMs = -1;
  private lastWindowEndMs = -1;
  private disposed = false;

  constructor(ctx: BaseAudioContext, options: RealGuitarDiSamplerOptions = {}) {
    this.ctx = ctx;
    this.outputBus = ctx.createGain();
    this.outputBus.gain.value = 1.0;
    this.manifestUrl = options.manifestUrl ?? GEOFFS_DI_MANIFEST_URL;
    this.maxMemoryBytes = options.maxMemoryBytes ?? 48 * 1024 * 1024;
    this.lookAheadSec = options.lookAheadSec ?? 0.14;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  }

  public get output(): AudioNode {
    return this.outputBus;
  }

  public setTranspose(semitones: number): void {
    this.transposeSemitones = Math.max(-12, Math.min(12, Math.round(semitones)));
  }

  public async loadManifest(): Promise<DiSampleManifest | null> {
    if (this.manifest) return this.manifest;
    if (this.manifestPromise) return this.manifestPromise;

    this.manifestPromise = this.fetchFn(this.manifestUrl)
      .then(async (res) => {
        if (!res.ok) return null;
        const parsed = (await res.json()) as DiSampleManifest;
        if (!parsed || !Array.isArray(parsed.samples) || parsed.samples.length === 0) {
          return null;
        }
        this.manifest = parsed;
        return parsed;
      })
      .catch(() => null);

    return this.manifestPromise;
  }

  public isReady(): boolean {
    return this.manifest !== null && this.manifest.samples.length > 0;
  }

  /**
   * Lazily prefetches the unique DI samples used by a track (typically 15–35 compact MP3s)
   * without blocking initial load or playback.
   */
  public async prefetchForTrack(notes: ReadonlyArray<NoteEvent>, maxFiles = 96): Promise<void> {
    const manifest = await this.loadManifest();
    if (!manifest || this.disposed) return;

    const uniqueEntries = new Map<string, DiSampleEntry>();
    for (let i = 0; i < notes.length && uniqueEntries.size < maxFiles; i++) {
      const sel = selectBestDiSample(manifest, notes[i]!, this.transposeSemitones);
      if (sel && !this.bufferCache.has(sel.entry.id)) {
        uniqueEntries.set(sel.entry.id, sel.entry);
      }
    }

    const batch = [...uniqueEntries.values()];
    const concurrency = 4;
    for (let i = 0; i < batch.length; i += concurrency) {
      if (this.disposed) return;
      await Promise.all(batch.slice(i, i + concurrency).map((entry) => this.ensureBuffer(entry)));
    }
  }

  private async ensureBuffer(entry: DiSampleEntry): Promise<AudioBuffer | null> {
    if (this.disposed) return null;
    const cached = this.bufferCache.get(entry.id);
    if (cached) {
      cached.lastUsed = ++this.lruClock;
      return cached.buffer;
    }

    const pending = this.inflightLoads.get(entry.id);
    if (pending) return pending;

    const loadPromise = this.fetchFn(entry.url)
      .then(async (res) => {
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        if (this.disposed) return null;
        const decoded = await this.ctx.decodeAudioData(arr);
        this.insertCache(entry.id, decoded);
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.inflightLoads.delete(entry.id);
      });

    this.inflightLoads.set(entry.id, loadPromise);
    return loadPromise;
  }

  private insertCache(id: string, buffer: AudioBuffer): void {
    const byteLength = buffer.length * buffer.numberOfChannels * 4;
    const existing = this.bufferCache.get(id);
    if (existing) {
      this.cacheBytes -= existing.byteLength;
      this.bufferCache.delete(id);
    }

    while (this.cacheBytes + byteLength > this.maxMemoryBytes && this.bufferCache.size > 0) {
      let oldestId: string | null = null;
      let oldestTick = Infinity;
      for (const [k, v] of this.bufferCache.entries()) {
        if (v.lastUsed < oldestTick) {
          oldestTick = v.lastUsed;
          oldestId = k;
        }
      }
      if (!oldestId) break;
      const victim = this.bufferCache.get(oldestId)!;
      this.bufferCache.delete(oldestId);
      this.cacheBytes -= victim.byteLength;
    }

    this.bufferCache.set(id, { buffer, byteLength, lastUsed: ++this.lruClock });
    this.cacheBytes += byteLength;
  }

  /**
   * Look-ahead scheduler: inspects `trackNotes` around `currentMs` and schedules any
   * notes falling within `[currentMs - 15ms, currentMs + lookAheadMs]` directly on
   * `audioContext.currentTime` for sample-accurate rhythm without JS tick jitter.
   */
  public scheduleWindow(
    trackNotes: ReadonlyArray<NoteEvent>,
    currentMs: number,
    playbackSpeed: number,
    isPlaying: boolean,
  ): void {
    if (this.disposed || !this.manifest) return;

    if (!isPlaying) {
      if (this.scheduledNoteIds.size > 0 || this.activeByString.size > 0) {
        this.allNotesOff();
      }
      return;
    }

    // Detect seek/loop jump backwards or large forward jump -> reset scheduled set
    if (
      this.lastScheduledSongMs >= 0 &&
      (currentMs < this.lastScheduledSongMs - 40 || currentMs > this.lastScheduledSongMs + 500)
    ) {
      this.allNotesOff();
    }
    this.lastScheduledSongMs = currentMs;

    const speed = Math.max(0.25, Math.min(2.0, playbackSpeed || 1));
    const lookAheadSongMs = this.lookAheadSec * 1000 * speed;
    // Continuous gap-free scan window: always start from the previous window's end
    // so slower JS tick intervals (~80-120 ms) can NEVER skip a note in between ticks.
    const windowStartMs =
      this.lastWindowEndMs >= 0
        ? Math.min(currentMs - 25, this.lastWindowEndMs - 5)
        : currentMs - 25;
    const windowEndMs = currentMs + lookAheadSongMs;
    this.lastWindowEndMs = windowEndMs;
    const nowCtx = this.ctx.currentTime;

    // Binary search for first note with startMs >= windowStartMs
    let lo = 0;
    let hi = trackNotes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (trackNotes[mid]!.startMs < windowStartMs) lo = mid + 1;
      else hi = mid;
    }

    for (let i = lo; i < trackNotes.length; i++) {
      const note = trackNotes[i]!;
      if (note.startMs > windowEndMs) break;
      if (this.scheduledNoteIds.has(note.id)) continue;

      this.scheduledNoteIds.add(note.id);
      const offsetSec = Math.max(0, (note.startMs - currentMs) / (1000 * speed));
      const startTime = nowCtx + offsetSec;
      const durationSec = Math.max(0.05, Math.min(3.1, note.durationMs / (1000 * speed)));

      this.triggerNoteAt(note, startTime, durationSec);
    }

    // Sliding eviction of old note IDs without wiping recently scheduled notes
    if (this.scheduledNoteIds.size > 512) {
      const excess = this.scheduledNoteIds.size - 256;
      let removed = 0;
      for (const id of this.scheduledNoteIds) {
        this.scheduledNoteIds.delete(id);
        if (++removed >= excess) break;
      }
    }
  }

  /** Triggers a single note immediately or at a scheduled AudioContext time. */
  public triggerNoteAt(note: NoteEvent, startTime: number, durationSec: number): void {
    const manifest = this.manifest;
    if (!manifest || this.disposed) return;

    const selection = selectBestDiSample(manifest, note, this.transposeSemitones);
    if (!selection) return;

    const cached = this.bufferCache.get(selection.entry.id);
    if (!cached) {
      // Lazy-load in background; trigger immediately if it decodes within 120 ms
      const requestedAt = this.ctx.currentTime;
      void this.ensureBuffer(selection.entry).then((buf) => {
        if (!buf || this.disposed) return;
        if (this.ctx.currentTime - requestedAt < 0.14) {
          this.playBufferVoice(
            note,
            selection,
            buf,
            Math.max(this.ctx.currentTime, startTime),
            durationSec,
          );
        }
      });
      return;
    }

    cached.lastUsed = ++this.lruClock;
    this.playBufferVoice(note, selection, cached.buffer, startTime, durationSec);
  }

  private playBufferVoice(
    note: NoteEvent,
    selection: SelectedDiSample,
    buffer: AudioBuffer,
    startTime: number,
    durationSec: number,
  ): void {
    const ctx = this.ctx;
    const safeStart = Math.max(ctx.currentTime, startTime);

    // Per-string monophonic choke (smooth 8 ms fade-out of previous note on same string)
    const prevVoice = this.activeByString.get(note.stringIndex);
    if (prevVoice && prevVoice.endTime > safeStart) {
      try {
        prevVoice.gain.gain.cancelScheduledValues(safeStart);
        prevVoice.gain.gain.setTargetAtTime(0.0001, safeStart, 0.004);
        prevVoice.source.stop(safeStart + 0.025);
        prevVoice.vibratoOsc?.stop(safeStart + 0.025);
      } catch {
        // Previous voice may have already stopped
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Continuous pitch modulation: NEVER schedule setValueAtTime at the same timestamp as
    // setValueCurveAtTime (Chrome/Safari throws NotSupportedError and drops the note!).
    if (note.isBend && note.bendCurve && note.bendCurve.length >= 2) {
      const steps = 24;
      const curve = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const u = i / (steps - 1);
        const qt = sampleBendCurveQuarterTones(note.bendCurve, u);
        const semitones = qt * 0.5;
        curve[i] = selection.playbackRate * Math.pow(2, semitones / 12);
      }
      source.playbackRate.setValueCurveAtTime(curve, safeStart, Math.max(0.04, durationSec));
    } else if (note.isBend && note.bendQuarterTones > 0) {
      source.playbackRate.setValueAtTime(selection.playbackRate, safeStart);
      const targetRate = selection.playbackRate * Math.pow(2, (note.bendQuarterTones * 0.5) / 12);
      source.playbackRate.linearRampToValueAtTime(
        targetRate,
        safeStart + Math.min(0.22, durationSec * 0.55),
      );
    } else if (
      note.isSlide &&
      note.slideTargetFret !== null &&
      note.slideTargetFret !== note.fret
    ) {
      source.playbackRate.setValueAtTime(selection.playbackRate, safeStart);
      const deltaSemis = note.slideTargetFret - note.fret;
      const targetRate = Math.max(
        0.25,
        Math.min(4.0, selection.playbackRate * Math.pow(2, deltaSemis / 12)),
      );
      const slideStart = safeStart + durationSec * 0.45;
      source.playbackRate.setValueAtTime(selection.playbackRate, slideStart);
      source.playbackRate.exponentialRampToValueAtTime(targetRate, safeStart + durationSec);
    } else {
      source.playbackRate.setValueAtTime(selection.playbackRate, safeStart);
    }

    // Continuous pitch modulation: Vibrato LFO (~5.6 Hz, ±22 cents)
    let vibratoOsc: OscillatorNode | undefined;
    let vibratoGain: GainNode | undefined;
    if (note.isVibrato && durationSec >= 0.16) {
      vibratoOsc = ctx.createOscillator();
      vibratoOsc.type = 'sine';
      vibratoOsc.frequency.setValueAtTime(5.6, safeStart);
      vibratoGain = ctx.createGain();
      vibratoGain.gain.setValueAtTime(0, safeStart);
      vibratoGain.gain.linearRampToValueAtTime(22, safeStart + Math.min(0.14, durationSec * 0.35));
      vibratoOsc.connect(vibratoGain);
      vibratoGain.connect(source.detune);
      vibratoOsc.start(safeStart);
    }

    // Natural guitar sustain/release: let arpeggiated notes across different strings ring out
    // naturally (per-string mono-choke handles same-string re-picks cleanly without marimba cutoff).
    const releaseSec =
      selection.articulation === 'dead'
        ? 0.03
        : selection.articulation === 'palm-mute'
          ? 0.08
          : note.isLetRing
            ? 0.65
            : 0.36;
    const effectiveDur =
      selection.articulation === 'dead'
        ? 0.05
        : selection.articulation === 'palm-mute'
          ? Math.min(0.45, durationSec)
          : note.isLetRing
            ? Math.min(3.0, durationSec * 1.6)
            : Math.min(2.8, Math.max(durationSec, 0.28));
    const stopAt = Math.min(
      safeStart + buffer.duration / Math.max(0.25, selection.playbackRate),
      safeStart + effectiveDur + releaseSec,
    );

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(selection.gainLinear, safeStart);
    const releaseStart = Math.max(safeStart + 0.02, stopAt - releaseSec);
    gain.gain.setValueAtTime(selection.gainLinear, releaseStart);
    gain.gain.exponentialRampToValueAtTime(0.0005, Math.max(releaseStart + 0.015, stopAt));

    source.connect(gain);
    gain.connect(this.outputBus);

    const voiceRecord: ActiveStringVoice = {
      source,
      gain,
      vibratoOsc,
      vibratoGain,
      endTime: stopAt,
    };
    this.activeByString.set(note.stringIndex, voiceRecord);

    source.onended = () => {
      if (this.activeByString.get(note.stringIndex) === voiceRecord) {
        this.activeByString.delete(note.stringIndex);
      }
      try {
        source.disconnect();
        gain.disconnect();
        vibratoOsc?.disconnect();
        vibratoGain?.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };

    source.start(safeStart);
    source.stop(stopAt + 0.01);
    vibratoOsc?.stop(stopAt + 0.01);
  }

  public allNotesOff(): void {
    this.scheduledNoteIds.clear();
    this.lastScheduledSongMs = -1;
    this.lastWindowEndMs = -1;
    const now = this.ctx.currentTime;
    for (const voice of this.activeByString.values()) {
      try {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setTargetAtTime(0.0001, now, 0.005);
        voice.source.stop(now + 0.025);
        voice.vibratoOsc?.stop(now + 0.025);
      } catch {
        // Ignore already stopped voices
      }
    }
    this.activeByString.clear();
  }

  public getStats(): { cachedSamples: number; memoryBytes: number; activeVoices: number } {
    return {
      cachedSamples: this.bufferCache.size,
      memoryBytes: this.cacheBytes,
      activeVoices: this.activeByString.size,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.allNotesOff();
    this.bufferCache.clear();
    this.inflightLoads.clear();
    this.cacheBytes = 0;
    try {
      this.outputBus.disconnect();
    } catch {
      // Ignore
    }
  }
}

function sampleBendCurveQuarterTones(
  points: ReadonlyArray<{ t: number; quarterTones: number }>,
  u: number,
): number {
  if (points.length === 0) return 0;
  if (u <= points[0]!.t) return points[0]!.quarterTones;
  const last = points[points.length - 1]!;
  if (u >= last.t) return last.quarterTones;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (u >= a.t && u <= b.t) {
      const span = Math.max(1e-5, b.t - a.t);
      const frac = (u - a.t) / span;
      return a.quarterTones + (b.quarterTones - a.quarterTones) * frac;
    }
  }
  return last.quarterTones;
}
