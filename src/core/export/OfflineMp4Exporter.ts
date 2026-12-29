import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { MeasureInfo, NoteEvent } from '../engine/types';
import { sampleDifficultyBgColor } from '../music/DifficultyAnalyzer';
import {
  buildExportFileName,
  drawFastCachedStudioFrame,
  type CachedExportLayers,
  type ExportAnimState,
  type ExportAspectRatio,
} from './VideoExportEngine';

export type OfflineExportPhase = 'audio' | 'encoding' | 'finalizing';

export interface OfflineExportProgress {
  phase: OfflineExportPhase;
  percent: number;
  currentFrame: number;
  totalFrames: number;
  renderFps?: number;
  webglMs?: number;
  blitMs?: number;
  encodeMs?: number;
}

export interface OfflineMp4Params {
  width: number;
  height: number;
  fps: 30 | 60 | 90;
  aspectRatio: ExportAspectRatio;
  title: string;
  startMs: number;
  endMs: number;
  introMs: number;
  outroMs: number;
  dynamicBgEnabled: boolean;
  trackNotes: NoteEvent[];
  measures: MeasureInfo[];
  measureDifficulty: number[];
  lookAheadMs: number;
  webglCanvas: HTMLCanvasElement;
  tabCanvas: HTMLCanvasElement | null;
  layers: CachedExportLayers;
  audioPcm: { samples: Float32Array; sampleRate: number; durationMs: number } | null;
  exportAnimRef: { current: ExportAnimState };
  onBeforeSceneFrame: (
    songTimeMs: number,
    activeNotes: NoteEvent[],
    upcomingNotes: NoteEvent[],
    measureIndex: number,
    isPlayingPhase: boolean,
    elapsedSec: number,
  ) => void;
  renderSceneSync: (deltaSec: number) => void;
  renderTabSync: (songTimeMs: number) => void;
  onProgress: (progress: OfflineExportProgress) => void;
  isCancelled: () => boolean;
}

export function isWebCodecsMp4Supported(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioData !== 'undefined'
  );
}

const H264_CANDIDATES = [
  'avc1.640033', // High Profile L5.1 (hardware VideoToolbox/NVENC 1080x1920@60-90)
  'avc1.4d0032', // Main Profile L5.0 (widely hardware-accelerated)
  'avc1.64002a', // High Profile L4.2
  'avc1.4d002a', // Main Profile L4.2
  'avc1.640034', // High Profile L5.2
  'avc1.42002a', // Baseline Profile L4.2
  'avc1.42001f', // Baseline Profile L3.1
] as const;

async function pickH264EncoderConfig(
  width: number,
  height: number,
  fps: number,
): Promise<VideoEncoderConfig | null> {
  const bitrate = fps >= 90 ? 18_000_000 : fps >= 60 ? 14_000_000 : 9_000_000;

  // Probe hardware-accelerated configs across ALL codecs FIRST before falling back to software
  for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
    for (const codec of H264_CANDIDATES) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration,
        latencyMode: 'realtime',
        avc: { format: 'avc' },
      };
      try {
        const res = await VideoEncoder.isConfigSupported(config);
        if (res.supported) {
          return res.config ?? config;
        }
      } catch {
        // Try next candidate
      }
    }
  }
  return null;
}

async function pickAacEncoderConfig(sampleRate: number): Promise<AudioEncoderConfig | null> {
  const config: AudioEncoderConfig = {
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: 2,
    bitrate: 192_000,
  };
  try {
    const res = await AudioEncoder.isConfigSupported(config);
    return res.supported ? (res.config ?? config) : null;
  } catch {
    return null;
  }
}

/**
 * Exact O(log N) binary-search snapshot of active and look-ahead notes at `songMs`.
 */
export function sliceNotesAtTime(
  notes: NoteEvent[],
  songMs: number,
  lookAheadMs: number,
): { activeNotes: NoteEvent[]; upcomingNotes: NoteEvent[] } {
  const activeNotes: NoteEvent[] = [];
  const upcomingNotes: NoteEvent[] = [];
  const n = notes.length;
  if (n === 0) return { activeNotes, upcomingNotes };

  // Scan from slightly before songMs to catch sustained/long notes
  const scanStartMs = songMs - 8000;
  let low = 0;
  let high = n;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((notes[mid]?.startMs ?? 0) < scanStartMs) low = mid + 1;
    else high = mid;
  }

  for (let i = low; i < n; i++) {
    const note = notes[i]!;
    if (note.startMs > songMs + lookAheadMs) break;
    const endMs = note.startMs + Math.max(40, note.durationMs);
    if (note.startMs <= songMs && songMs <= endMs) {
      activeNotes.push(note);
    } else if (note.startMs > songMs && note.startMs <= songMs + lookAheadMs) {
      upcomingNotes.push(note);
    }
  }

  return { activeNotes, upcomingNotes };
}

function findMeasureIndexAtMs(measures: MeasureInfo[], songMs: number): number {
  const n = measures.length;
  if (n === 0) return 0;
  let low = 0;
  let high = n - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((measures[mid]?.startMs ?? 0) <= songMs) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * Encodes interleaved stereo Float32 PCM (plus silent intro/outro padding) to AAC-LC via WebCodecs.
 */
async function encodePaddedStereoAudio(
  audioEncoder: AudioEncoder,
  samples: Float32Array,
  sampleRate: number,
  introMs: number,
  outroMs: number,
  isCancelled: () => boolean,
): Promise<void> {
  const introFrames = Math.round((introMs / 1000) * sampleRate);
  const bodyFrames = Math.floor(samples.length / 2);
  const outroFrames = Math.round((outroMs / 1000) * sampleRate);
  const totalFrames = introFrames + bodyFrames + outroFrames;
  const chunkFrames = 1024;

  let cursor = 0;
  while (cursor < totalFrames && !isCancelled()) {
    const count = Math.min(chunkFrames, totalFrames - cursor);
    const planar = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      const globalFrame = cursor + i;
      if (globalFrame >= introFrames && globalFrame < introFrames + bodyFrames) {
        const srcIdx = (globalFrame - introFrames) * 2;
        planar[i] = samples[srcIdx] ?? 0; // Left channel
        planar[count + i] = samples[srcIdx + 1] ?? 0; // Right channel
      }
    }

    const timestampUs = Math.round((cursor / sampleRate) * 1_000_000);
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: count,
      numberOfChannels: 2,
      timestamp: timestampUs,
      data: planar,
    });

    audioEncoder.encode(audioData);
    audioData.close();

    while (audioEncoder.encodeQueueSize > 16 && !isCancelled()) {
      await new Promise((r) => setTimeout(r, 0));
    }

    cursor += count;
  }
}

/**
 * Deterministic offline frame-by-frame MP4 exporter (H.264 / avc1 + AAC-LC).
 * - Does NOT require real-time playback.
 * - Produces zero dropped frames at 30, 60, or 90 FPS.
 * - Uses hardware GPU encoding (`VideoEncoder`) and fast-start MP4 (`mp4-muxer`) ready for Reels/TikTok/Shorts.
 */
export async function renderOfflineMp4Video(
  params: OfflineMp4Params,
): Promise<{ blob: Blob; fileName: string; hasAudio: boolean }> {
  const { width, height, fps, startMs, endMs, introMs, outroMs } = params;
  const sampleRate = params.audioPcm?.sampleRate ?? 48000;

  const videoConfig = await pickH264EncoderConfig(width, height, fps);
  if (!videoConfig) {
    throw new Error(
      'Your browser does not support hardware/software H.264 MP4 WebCodecs encoding.',
    );
  }

  const audioConfig =
    params.audioPcm && params.audioPcm.samples.length > 0
      ? await pickAacEncoderConfig(sampleRate)
      : null;
  const hasAudio = Boolean(audioConfig && params.audioPcm);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    fastStart: 'in-memory',
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(hasAudio
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: 2,
            sampleRate,
          },
        }
      : {}),
  });

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoConfig);

  let audioEncoder: AudioEncoder | null = null;
  if (hasAudio && audioConfig && params.audioPcm) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure(audioConfig);
  }

  const compositor = document.createElement('canvas');
  compositor.width = width;
  compositor.height = height;
  // Opaque 2D context skips 2M+ per-frame alpha channel composites at 1080x1920
  const ctx = compositor.getContext('2d', { alpha: false });
  if (!ctx) {
    videoEncoder.close();
    audioEncoder?.close();
    throw new Error('Unable to initialize 2D compositor canvas.');
  }

  const bodyMs = Math.max(200, endMs - startMs);
  const totalMs = introMs + bodyMs + outroMs;
  const totalFrames = Math.max(1, Math.ceil((totalMs / 1000) * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const deltaSec = 1 / fps;
  const keyFrameInterval = fps * 2;
  const dynRgb = { r: 0, g: 0, b: 0 };
  const dynTint = { r: 0, g: 0, b: 0, alpha: 0.42 };
  let lastYieldPerf = performance.now();
  const encodeStartPerf = lastYieldPerf;
  let sumWebglMs = 0;
  let sumBlitMs = 0;
  let sumEncodeMs = 0;
  let sampledFrames = 0;

  try {
    // 1. Encode offline stereo AAC audio first (exact sample-accurate sync!)
    if (audioEncoder && params.audioPcm) {
      await encodePaddedStereoAudio(
        audioEncoder,
        params.audioPcm.samples,
        sampleRate,
        introMs,
        outroMs,
        params.isCancelled,
      );
      await audioEncoder.flush();
      if (encodeError) throw encodeError;
    }

    // 2. Step deterministically frame-by-frame (zero real-time playback, zero dropped frames!)
    for (let k = 0; k < totalFrames; k++) {
      if (params.isCancelled()) {
        throw new Error('Export cancelled.');
      }
      if (encodeError) throw encodeError;

      const tMs = (k / fps) * 1000;
      const elapsedSec = k / fps;
      let songTimeMs: number;
      let overlayOpacity: number;
      let isPlayingPhase: boolean;
      let activeNotes: NoteEvent[];
      let upcomingNotes: NoteEvent[];

      if (tMs < introMs) {
        const p = Math.max(0, Math.min(1, tMs / Math.max(1, introMs)));
        params.exportAnimRef.current = { phase: 'intro', progress: p };
        overlayOpacity = p * p * (3 - 2 * p);
        songTimeMs = startMs;
        isPlayingPhase = false;
        activeNotes = [];
        upcomingNotes = [];
      } else if (tMs < introMs + bodyMs) {
        params.exportAnimRef.current = { phase: 'playing', progress: 1 };
        overlayOpacity = 1;
        songTimeMs = startMs + (tMs - introMs);
        isPlayingPhase = true;
        const sliced = sliceNotesAtTime(params.trackNotes, songTimeMs, params.lookAheadMs);
        activeNotes = sliced.activeNotes;
        upcomingNotes = sliced.upcomingNotes;
      } else {
        const p = Math.max(0, Math.min(1, (tMs - (introMs + bodyMs)) / Math.max(1, outroMs)));
        params.exportAnimRef.current = { phase: 'outro', progress: p };
        const inv = 1 - p;
        overlayOpacity = inv * inv * (3 - 2 * inv);
        songTimeMs = endMs;
        isPlayingPhase = false;
        activeNotes = [];
        upcomingNotes = [];
      }

      const measureIndex = findMeasureIndexAtMs(params.measures, songTimeMs);

      params.onBeforeSceneFrame(
        songTimeMs,
        activeNotes,
        upcomingNotes,
        measureIndex,
        isPlayingPhase,
        elapsedSec,
      );

      // Render exact 2D tab frame & 3D WebGL frame synchronously
      const t0 = performance.now();
      if (params.tabCanvas) {
        params.renderTabSync(songTimeMs);
      }
      params.renderSceneSync(deltaSec);
      const t1 = performance.now();

      let dynamicBgTint: typeof dynTint | null = null;
      if (params.dynamicBgEnabled) {
        const intensity =
          params.measureDifficulty.length > 0
            ? (params.measureDifficulty[
                Math.max(0, Math.min(params.measureDifficulty.length - 1, measureIndex))
              ] ?? 0)
            : 0;
        const rgb = sampleDifficultyBgColor(intensity, dynRgb);
        dynTint.r = Math.round(rgb.r);
        dynTint.g = Math.round(rgb.g);
        dynTint.b = Math.round(rgb.b);
        dynTint.alpha = 0.4 + intensity * 0.25;
        dynamicBgTint = dynTint;
      }

      drawFastCachedStudioFrame(
        ctx,
        width,
        height,
        params.webglCanvas,
        params.tabCanvas,
        params.layers,
        overlayOpacity,
        dynamicBgTint,
      );
      const t2 = performance.now();

      const frame = new VideoFrame(compositor, {
        timestamp: k * frameDurationUs,
        duration: frameDurationUs,
      });
      videoEncoder.encode(frame, { keyFrame: k % keyFrameInterval === 0 });
      frame.close();
      const t3 = performance.now();

      sumWebglMs += t1 - t0;
      sumBlitMs += t2 - t1;
      sumEncodeMs += t3 - t2;
      sampledFrames += 1;

      while (videoEncoder.encodeQueueSize > 24 && !params.isCancelled()) {
        await new Promise((r) => setTimeout(r, 0));
      }

      // Yield only every ~180ms so the GPU encoder stays saturated with minimal UI overhead
      const nowPerf = performance.now();
      if (nowPerf - lastYieldPerf >= 180 || k === totalFrames - 1) {
        lastYieldPerf = nowPerf;
        const elapsedSecAll = Math.max(0.01, (nowPerf - encodeStartPerf) / 1000);
        params.onProgress({
          phase: 'encoding',
          percent: Math.round(((k + 1) / totalFrames) * 100),
          currentFrame: k + 1,
          totalFrames,
          renderFps: Math.round((k + 1) / elapsedSecAll),
          webglMs: Math.round((sumWebglMs / Math.max(1, sampledFrames)) * 10) / 10,
          blitMs: Math.round((sumBlitMs / Math.max(1, sampledFrames)) * 10) / 10,
          encodeMs: Math.round((sumEncodeMs / Math.max(1, sampledFrames)) * 10) / 10,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    params.onProgress({
      phase: 'finalizing',
      percent: 99,
      currentFrame: totalFrames,
      totalFrames,
    });

    await videoEncoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    return {
      blob,
      fileName: buildExportFileName(params.title, params.aspectRatio, 'video/mp4'),
      hasAudio,
    };
  } finally {
    params.exportAnimRef.current = { phase: 'idle', progress: 0 };
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore close errors
    }
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Ignore close errors
    }
  }
}
