import type { ExternalAudioSyncState, IExternalAudioSync } from './contracts';

export const ACCEPTED_AUDIO_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac'] as const;

export function isSupportedAudioFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ACCEPTED_AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export type AudioSyncState = ExternalAudioSyncState;

const DRIFT_CORRECTION_THRESHOLD_SEC = 0.085;

/**
 * UI-agnostic engine for synchronizing a local original song recording (.mp3/.wav)
 * against alphaTab's playback clock with configurable millisecond offset and
 * pitch-preserving speed scaling.
 */
export class AudioSyncEngine implements IExternalAudioSync {
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private fileName: string | null = null;
  private durationSec = 0;
  private enabled = false;
  private offsetMs = 0;
  private volume = 1.0;
  private playbackRate = 1.0;

  public loadFile(file: File): Promise<AudioSyncState> {
    this.unload();

    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = url;
      audio.volume = this.volume;
      audio.playbackRate = this.playbackRate;
      audio.preservesPitch = true;

      const onLoaded = () => {
        audio.removeEventListener('loadedmetadata', onLoaded);
        audio.removeEventListener('error', onError);
        this.audio = audio;
        this.objectUrl = url;
        this.fileName = file.name;
        this.durationSec = Number.isFinite(audio.duration) ? audio.duration : 0;
        this.enabled = true;
        resolve(this.getState());
      };

      const onError = () => {
        audio.removeEventListener('loadedmetadata', onLoaded);
        audio.removeEventListener('error', onError);
        URL.revokeObjectURL(url);
        reject(new Error(`Unable to decode audio file "${file.name}".`));
      };

      audio.addEventListener('loadedmetadata', onLoaded);
      audio.addEventListener('error', onError);
    });
  }

  public unload(): void {
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
      this.audio = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.fileName = null;
    this.durationSec = 0;
    this.enabled = false;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled && Boolean(this.audio);
    if (!this.enabled && this.audio) {
      this.audio.pause();
    }
  }

  public setOffsetMs(offsetMs: number): void {
    this.offsetMs = Math.max(-15000, Math.min(15000, Math.round(offsetMs)));
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.audio) {
      this.audio.volume = this.volume;
    }
  }

  public setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.25, Math.min(1.5, rate));
    if (this.audio) {
      this.audio.playbackRate = this.playbackRate;
      this.audio.preservesPitch = true;
    }
  }

  /**
   * Aligns the external audio element to the current song timestamp (in ms).
   * Positive `offsetMs` shifts the audio earlier (starts further into the MP3).
   */
  public syncToSongMs(songMs: number, isPlaying: boolean, forceSeek = false): void {
    const audio = this.audio;
    if (!audio || !this.enabled) return;

    const targetSec = (songMs + this.offsetMs) / 1000;

    if (!isPlaying) {
      if (!audio.paused) audio.pause();
      if (forceSeek && targetSec >= 0 && targetSec <= this.durationSec) {
        audio.currentTime = targetSec;
      }
      return;
    }

    if (targetSec < 0 || (this.durationSec > 0 && targetSec >= this.durationSec)) {
      if (!audio.paused) audio.pause();
      return;
    }

    const drift = Math.abs(audio.currentTime - targetSec);
    if (forceSeek || drift > DRIFT_CORRECTION_THRESHOLD_SEC) {
      audio.currentTime = targetSec;
    }

    if (audio.paused) {
      void audio.play().catch(() => {
        // Autoplay policy may block until next user gesture
      });
    }
  }

  public pause(): void {
    this.audio?.pause();
  }

  public stop(): void {
    if (this.audio) {
      this.audio.pause();
      this.audio.currentTime = 0;
    }
  }

  public getState(): AudioSyncState {
    return {
      fileName: this.fileName,
      durationSec: this.durationSec,
      enabled: this.enabled,
      offsetMs: this.offsetMs,
      volume: this.volume,
    };
  }

  public dispose(): void {
    this.unload();
  }
}
