import type { IAudioSynthEngine } from '../engine/contracts';
import type { NoteEvent } from '../engine/types';

function midiToFrequency(midiPitch: number): number {
  return 440 * Math.pow(2, (midiPitch - 69) / 12);
}

/**
 * Lightweight zero-dependency Web Audio plucked-string synthesizer.
 * Used as an automatic/selectable fallback on mobile browsers (especially iOS Safari/WebKit)
 * if alphaTab's SoundFont bank fails to load, is blocked, or stays silent.
 */
export class FallbackSynth implements IAudioSynthEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private mutedNoiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private lastPlayedIds = new Set<string>();
  private transposeSemitones = 0;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.lastPlayedIds.clear();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {
          // Ignore suspend errors
        });
      }
    } else {
      this.unlock();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setTranspose(semitones: number): void {
    this.transposeSemitones = Math.max(-12, Math.min(12, Math.round(semitones)));
  }

  /**
   * Must be called directly inside a user tap/click handler on iOS Safari/Chrome
   * so WebKit unlocks the AudioContext and sets the playback audio session.
   */
  public unlock(): void {
    if (typeof window === 'undefined') return;

    // On iOS 17+, request 'playback' session so audio works even if silent switch is on.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        // Ignore unsupported audioSession overrides
      }
    }

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.28;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore resume rejection outside user gesture
      });
    }

    // Play a 1-sample silent buffer to fully prime older iOS WebKit audio pipelines
    try {
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.onended = () => {
        src.disconnect();
        src.buffer = null;
      };
      src.start(0);
    } catch {
      // Ignore
    }
  }

  /**
   * Triggers newly attacked notes from `activeNotes`.
   * Safe to call on every playback position tick (deduplicates by `note.id`).
   */
  public syncActiveNotes(activeNotes: NoteEvent[], isPlaying: boolean): void {
    if (!this.enabled || !isPlaying || !this.ctx || !this.compressor) {
      if (!isPlaying) {
        this.lastPlayedIds.clear();
      }
      return;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const currentIds = new Set<string>();
    const now = this.ctx.currentTime;

    for (let i = 0; i < activeNotes.length; i++) {
      const note = activeNotes[i]!;
      currentIds.add(note.id);
      if (this.lastPlayedIds.has(note.id)) continue;

      if (note.isMuted) {
        this.triggerMutedPluck(now);
      } else {
        const pitch = note.midiPitch + this.transposeSemitones;
        const durationSec = Math.max(0.08, Math.min(2.6, note.durationMs / 1000));
        this.triggerPluckedNote(now, pitch, durationSec, note.isPalmMute, note.isHarmonic);
      }
    }

    this.lastPlayedIds = currentIds;
  }

  private getMutedNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.mutedNoiseBuffer || this.mutedNoiseBuffer.sampleRate !== ctx.sampleRate) {
      const bufferSize = Math.floor(ctx.sampleRate * 0.045);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
      }
      this.mutedNoiseBuffer = buffer;
    }
    return this.mutedNoiseBuffer;
  }

  private triggerMutedPluck(startTime: number): void {
    const ctx = this.ctx;
    const out = this.compressor;
    if (!ctx || !out) return;

    const src = ctx.createBufferSource();
    src.buffer = this.getMutedNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 800;
    filter.Q.value = 2.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.35, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.05);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
      src.buffer = null;
    };
    src.start(startTime);
  }

  private triggerPluckedNote(
    startTime: number,
    midiPitch: number,
    durationSec: number,
    isPalmMute: boolean,
    isHarmonic: boolean,
  ): void {
    const ctx = this.ctx;
    const out = this.compressor;
    if (!ctx || !out) return;

    const freq = midiToFrequency(midiPitch);
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = isHarmonic ? 'sine' : 'triangle';
    osc2.type = isHarmonic ? 'triangle' : 'sawtooth';
    osc1.frequency.setValueAtTime(freq, startTime);
    osc2.frequency.setValueAtTime(isHarmonic ? freq * 2 : freq, startTime);
    osc2.detune.value = isHarmonic ? 0 : 4;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const peakCutoff = isPalmMute ? Math.min(900, freq * 2.5) : Math.min(4800, freq * 6.5);
    const restCutoff = isPalmMute ? Math.min(350, freq * 1.4) : Math.min(1200, freq * 2.2);
    filter.frequency.setValueAtTime(peakCutoff, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(120, restCutoff),
      startTime + (isPalmMute ? 0.09 : Math.min(0.45, durationSec * 0.65)),
    );
    filter.Q.value = 1.6;

    const osc2Mix = ctx.createGain();
    osc2Mix.gain.value = isHarmonic ? 0.25 : 0.22;

    const amp = ctx.createGain();
    const decayTime = isPalmMute ? Math.min(0.16, durationSec) : durationSec;
    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.linearRampToValueAtTime(0.55, startTime + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0008, startTime + decayTime + 0.08);

    osc1.connect(filter);
    osc2.connect(osc2Mix);
    osc2Mix.connect(filter);
    filter.connect(amp);
    amp.connect(out);

    osc1.onended = () => {
      osc1.disconnect();
      osc2.disconnect();
      osc2Mix.disconnect();
      filter.disconnect();
      amp.disconnect();
    };

    osc1.start(startTime);
    osc2.start(startTime);
    const stopAt = startTime + decayTime + 0.1;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
  }

  public dispose(): void {
    this.enabled = false;
    this.lastPlayedIds.clear();
    this.mutedNoiseBuffer = null;
    if (this.compressor) {
      this.compressor.disconnect();
      this.compressor = null;
    }
    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
