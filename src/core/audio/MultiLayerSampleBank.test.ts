import { describe, expect, it } from 'vitest';
import {
  MultiLayerSampleBank,
  classifyFretZone,
  classifyVelocityLayer,
} from './MultiLayerSampleBank';

describe('MultiLayerSampleBank', () => {
  it('classifies fret zones and velocity layers accurately', () => {
    expect(classifyFretZone(0)).toBe('open-low');
    expect(classifyFretZone(4)).toBe('open-low');
    expect(classifyFretZone(5)).toBe('mid');
    expect(classifyFretZone(9)).toBe('mid');
    expect(classifyFretZone(12)).toBe('high');
    expect(classifyFretZone(17)).toBe('upper');

    expect(classifyVelocityLayer(0.2)).toBe('soft');
    expect(classifyVelocityLayer(0.6)).toBe('medium');
    expect(classifyVelocityLayer(0.95)).toBe('hard');
  });

  it('caches dry samples by zone x velocity layer and returns finite peak-normalized audio', () => {
    const bank = new MultiLayerSampleBank({ sampleRate: 48000, maxMemoryBytes: 4 * 1024 * 1024 });

    const a = bank.getOrCreateSample('electric-guitar', 2, 0.9);
    const b = bank.getOrCreateSample('electric-guitar', 3, 0.85);
    const c = bank.getOrCreateSample('electric-guitar', 12, 0.25);

    expect(a.key).toBe(b.key);
    expect(a.samples).toBe(b.samples); // Cache hit
    expect(c.key).not.toBe(a.key);

    let peak = 0;
    for (let i = 0; i < a.samples.length; i++) {
      expect(Number.isFinite(a.samples[i]!)).toBe(true);
      peak = Math.max(peak, Math.abs(a.samples[i]!));
    }
    expect(peak).toBeCloseTo(0.85, 2);

    const stats = bank.getStats();
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(2);
    expect(stats.entries).toBe(2);
  });

  it('enforces strict LRU memory cap when loading many layers', () => {
    // Each 48 kHz dry sample is ~0.38s * 48000 * 4 B ≈ 73 KB -> cap at 160 KB holds at most 2 entries
    const bank = new MultiLayerSampleBank({ sampleRate: 48000, maxMemoryBytes: 160 * 1024 });

    bank.getOrCreateSample('electric-guitar', 1, 0.2);
    bank.getOrCreateSample('electric-guitar', 7, 0.6);
    bank.getOrCreateSample('electric-guitar', 14, 0.9);
    bank.getOrCreateSample('electric-bass', 2, 0.8);

    const stats = bank.getStats();
    expect(stats.memoryBytes).toBeLessThanOrEqual(160 * 1024);
    expect(stats.evictions).toBeGreaterThanOrEqual(2);
    expect(stats.entries).toBeLessThanOrEqual(2);
  });
});
