import { describe, expect, it } from 'vitest';
import type { MeasureInfo, NoteEvent } from '../engine/types';
import { sliceNotesAtTime } from './OfflineMp4Exporter';
import {
  buildExportFileName,
  EXPORT_DIMENSIONS,
  pickSupportedMimeType,
  resolveExportRange,
} from './VideoExportEngine';

function makeMeasures(count: number, barMs = 2000): MeasureInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i,
    startTick: i * 3840,
    endTick: (i + 1) * 3840,
    startMs: i * barMs,
    endMs: (i + 1) * barMs,
    numerator: 4,
    denominator: 4,
  }));
}

describe('VideoExportEngine', () => {
  it('resolves full, loop, and custom measure ranges safely', () => {
    const measures = makeMeasures(12, 2000);

    const full = resolveExportRange(measures, 'full', 2, 5, 3, 6);
    expect(full).toEqual({
      startMeasure: 0,
      endMeasure: 11,
      startMs: 0,
      endMs: 24000,
      durationMs: 24000,
    });

    const loop = resolveExportRange(measures, 'loop', 0, 11, 3, 6);
    expect(loop).toEqual({
      startMeasure: 3,
      endMeasure: 6,
      startMs: 6000,
      endMs: 14000,
      durationMs: 8000,
    });

    // Swapped and out-of-bounds custom bars clamp cleanly
    const custom = resolveExportRange(measures, 'custom', 20, 4, null, null);
    expect(custom).toEqual({
      startMeasure: 4,
      endMeasure: 11,
      startMs: 8000,
      endMs: 24000,
      durationMs: 16000,
    });

    expect(resolveExportRange([], 'full', 0, 0, null, null)).toBeNull();
  });

  it('provides exact 9:16 and 16:9 HD dimensions and selects best supported codec', () => {
    expect(EXPORT_DIMENSIONS['9:16']).toEqual({ width: 1080, height: 1920 });
    expect(EXPORT_DIMENSIONS['16:9']).toEqual({ width: 1920, height: 1080 });

    const vp9 = pickSupportedMimeType((m) => m === 'video/webm;codecs=vp9,opus');
    expect(vp9).toBe('video/webm;codecs=vp9,opus');

    const mp4 = pickSupportedMimeType((m) => m === 'video/mp4');
    expect(mp4).toBe('video/mp4');
  });

  it('builds sanitized export filenames with ratio and extension', () => {
    expect(
      buildExportFileName('Querer Querernos (Estudio)!', '9:16', 'video/webm;codecs=vp9,opus'),
    ).toBe('querer-querernos-estudio-9x16.webm');
    expect(buildExportFileName('', '16:9', 'video/mp4')).toBe('fretz-clip-16x9.mp4');
  });

  it('slices exact active and upcoming notes deterministically for offline MP4 frames', () => {
    const mk = (id: string, startMs: number, durationMs: number): NoteEvent => ({
      id,
      trackIndex: 0,
      measureIndex: 0,
      stringIndex: 5,
      fret: 5,
      midiPitch: 45,
      noteName: 'A2',
      startMs,
      durationMs,
      finger: 1,
      isMuted: false,
      isSlide: false,
      slideTargetFret: null,
      isBend: false,
      bendQuarterTones: 0,
      bendCurve: [],
      isHammerOn: false,
      isPullOff: false,
      hammerPullTargetFret: null,
      isHammerPullDest: false,
      isVibrato: false,
      isPalmMute: false,
      isHarmonic: false,
      isLetRing: false,
      isGhost: false,
    });

    const notes = [
      mk('past', 0, 200),
      mk('active', 400, 400),
      mk('soon', 750, 200),
      mk('far', 2000, 200),
    ];
    const snap = sliceNotesAtTime(notes, 500, 400);
    expect(snap.activeNotes.map((n) => n.id)).toEqual(['active']);
    expect(snap.upcomingNotes.map((n) => n.id)).toEqual(['soon']);
  });
});
