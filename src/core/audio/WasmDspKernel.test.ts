import { describe, expect, it } from 'vitest';
import wasmDataUrl from '../../../public/audio/fretz-dsp.wasm?inline';
import {
  UPOLS_BLOCK_LEN,
  UPOLS_FFT_SIZE,
  UPOLS_NUM_PARTITIONS,
  buildTwiddleTables,
  radix2Fft,
} from './ImpulseResponseBank';

interface DspWasmExports {
  memory: WebAssembly.Memory;
  mix_circular_voice: (
    samplePtr: number,
    sampleLen: number,
    readPos: number,
    pitchRatio: number,
    gain: number,
    outPtr: number,
    blockLen: number,
  ) => number;
  process_biquad: (
    bufPtr: number,
    blockLen: number,
    b0: number,
    b1: number,
    b2: number,
    a1: number,
    a2: number,
    statePtr: number,
  ) => void;
  process_waveshaper: (
    bufPtr: number,
    blockLen: number,
    drive: number,
    asymmetry: number,
    mix: number,
    outputGain: number,
    dcStatePtr: number,
  ) => void;
  process_multiband_bass: (
    bufPtr: number,
    blockLen: number,
    xoverCoeff: number,
    lowThresh: number,
    lowRatio: number,
    highThresh: number,
    highRatio: number,
    lowMakeup: number,
    highMakeup: number,
    statePtr: number,
  ) => void;
  fft_radix2: (
    realPtr: number,
    imagPtr: number,
    cosPtr: number,
    sinPtr: number,
    n: number,
    inverse: number,
  ) => void;
  convolve_fft_partition: (
    inPtr: number,
    fdlRealPtr: number,
    fdlImagPtr: number,
    irRealPtr: number,
    irImagPtr: number,
    overlapPtr: number,
    workRealPtr: number,
    workImagPtr: number,
    accRealPtr: number,
    accImagPtr: number,
    cosPtr: number,
    sinPtr: number,
    outPtr: number,
    blockLen: number,
    fftSize: number,
    numPartitions: number,
    fdlSlot: number,
    wetMix: number,
  ) => void;
}

function decodeDataUrlBytes(url: string): Uint8Array<ArrayBuffer> {
  const base64 = url.slice(url.indexOf(',') + 1);
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function loadDspWasm(): Promise<{ wasm: DspWasmExports; f32: Float32Array }> {
  const bytes = decodeDataUrlBytes(wasmDataUrl);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const wasm = instance.exports as unknown as DspWasmExports;
  const f32 = new Float32Array(wasm.memory.buffer);
  return { wasm, f32 };
}

describe('WASM DSP Kernel (public/audio/fretz-dsp.wasm)', () => {
  it('mix_circular_voice linearly interpolates and accumulates polyphonic voices', async () => {
    const { wasm, f32 } = await loadDspWasm();
    const samplePtr = 0;
    const outPtr = 1024;
    f32.set([0, 1, 0, -1, 0, 1], samplePtr >> 2);
    f32.fill(0, outPtr >> 2, (outPtr >> 2) + 4);

    // pitchRatio = 0.5 samples [0, 0.5, 1.0, 0.5] * gain 0.5
    const nextPos = wasm.mix_circular_voice(samplePtr, 6, 0, 0.5, 0.5, outPtr, 4);
    expect(nextPos).toBeCloseTo(2.0, 5);
    expect(f32[outPtr >> 2]).toBeCloseTo(0.0, 5);
    expect(f32[(outPtr >> 2) + 1]).toBeCloseTo(0.25, 5);
    expect(f32[(outPtr >> 2) + 2]).toBeCloseTo(0.5, 5);
    expect(f32[(outPtr >> 2) + 3]).toBeCloseTo(0.25, 5);

    // Past sample length returns -1.0
    expect(wasm.mix_circular_voice(samplePtr, 6, 4.9, 1.0, 0.5, outPtr, 4)).toBe(-1);
  });

  it('process_biquad passes unit impulse accurately through Direct Form II Transposed', async () => {
    const { wasm, f32 } = await loadDspWasm();
    const bufPtr = 0;
    const statePtr = 256;
    f32.set([1, 0, 0, 0], bufPtr >> 2);
    f32.set([0, 0], statePtr >> 2);

    // FIR test: b0=0.5, b1=0.25, b2=0.125, a1=0, a2=0
    wasm.process_biquad(bufPtr, 4, 0.5, 0.25, 0.125, 0, 0, statePtr);
    expect(f32[0]).toBeCloseTo(0.5, 5);
    expect(f32[1]).toBeCloseTo(0.25, 5);
    expect(f32[2]).toBeCloseTo(0.125, 5);
    expect(f32[3]).toBeCloseTo(0, 5);
  });

  it('process_waveshaper applies asymmetric soft-clip saturation and blocks DC offset', async () => {
    const { wasm, f32 } = await loadDspWasm();
    const bufPtr = 0;
    const dcPtr = 4096;
    const blockLen = 256;
    for (let i = 0; i < blockLen; i++) {
      f32[i] = Math.sin((2 * Math.PI * i) / 32) * 0.8;
    }

    wasm.process_waveshaper(bufPtr, blockLen, 9.0, 0.18, 1.0, 1.0, dcPtr);

    let peak = 0;
    let sum = 0;
    for (let i = 0; i < blockLen; i++) {
      const v = f32[i]!;
      expect(Number.isFinite(v)).toBe(true);
      peak = Math.max(peak, Math.abs(v));
      sum += v;
    }
    // Soft-clipping keeps output bounded and removes asymmetry DC
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThan(1.3);
    expect(Math.abs(sum / blockLen)).toBeLessThan(0.08);
  });

  it('process_multiband_bass attenuates loud peaks with independent low/high compression', async () => {
    const { wasm, f32 } = await loadDspWasm();
    const bufPtr = 0;
    const statePtr = 8192;
    const blockLen = 512;
    for (let i = 0; i < blockLen; i++) {
      // Loud 90 Hz bass tone (peak 0.9)
      f32[i] = 0.9 * Math.sin((2 * Math.PI * 90 * i) / 48000);
    }

    wasm.process_multiband_bass(bufPtr, blockLen, 0.025, 0.2, 4.0, 0.2, 3.0, 1.0, 1.0, statePtr);

    let maxTail = 0;
    for (let i = 256; i < blockLen; i++) {
      maxTail = Math.max(maxTail, Math.abs(f32[i]!));
    }
    // Compression should noticeably reduce the 0.9 amplitude peak
    expect(maxTail).toBeLessThan(0.75);
    expect(maxTail).toBeGreaterThan(0.15);
  });

  it('fft_radix2 round-trips forward + inverse FFT to < 1e-4 max error', async () => {
    const { wasm, f32 } = await loadDspWasm();
    const n = UPOLS_FFT_SIZE;
    const realPtr = 0;
    const imagPtr = 2048;
    const cosPtr = 4096;
    const sinPtr = 6144;

    const tw = buildTwiddleTables(n);
    f32.set(tw.cos, cosPtr >> 2);
    f32.set(tw.sin, sinPtr >> 2);

    const original = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      original[i] =
        Math.sin((2 * Math.PI * 7 * i) / n) + 0.35 * Math.cos((2 * Math.PI * 23 * i) / n);
      f32[(realPtr >> 2) + i] = original[i]!;
      f32[(imagPtr >> 2) + i] = 0;
    }

    wasm.fft_radix2(realPtr, imagPtr, cosPtr, sinPtr, n, 0);
    wasm.fft_radix2(realPtr, imagPtr, cosPtr, sinPtr, n, 1);

    let maxErr = 0;
    for (let i = 0; i < n; i++) {
      maxErr = Math.max(maxErr, Math.abs(f32[(realPtr >> 2) + i]! - original[i]!));
    }
    expect(maxErr).toBeLessThan(1e-4);
  });

  it('convolve_fft_partition reproduces exact delayed impulse across UPOLS partition boundaries', async () => {
    const { wasm, f32 } = await loadDspWasm();
    const blockLen = UPOLS_BLOCK_LEN;
    const fftSize = UPOLS_FFT_SIZE;
    const numPartitions = UPOLS_NUM_PARTITIONS;

    const MEM = {
      IN: 0,
      OUT: 512,
      OVERLAP: 1024,
      WORK_R: 1536,
      WORK_I: 2560,
      ACC_R: 3584,
      ACC_I: 4608,
      COS: 5632,
      SIN: 6144,
      FDL_R: 6656,
      FDL_I: 14848,
      IR_R: 23040,
      IR_I: 31232,
    };

    const tw = buildTwiddleTables(fftSize);
    f32.set(tw.cos, MEM.COS >> 2);
    f32.set(tw.sin, MEM.SIN >> 2);

    // Delayed impulse IR at sample 200 (falls in partition 1, offset 72!)
    const delaySample = 200;
    const ir = new Float32Array(blockLen * numPartitions);
    ir[delaySample] = 1.0;

    for (let p = 0; p < numPartitions; p++) {
      const wr = new Float32Array(fftSize);
      const wi = new Float32Array(fftSize);
      for (let i = 0; i < blockLen; i++) {
        wr[i] = ir[p * blockLen + i]!;
      }
      radix2Fft(wr, wi, tw, false);
      f32.set(wr, (MEM.IR_R >> 2) + p * fftSize);
      f32.set(wi, (MEM.IR_I >> 2) + p * fftSize);
    }

    // Feed unit impulse at t = 0 and collect 4 consecutive blocks (512 samples)
    const collected = new Float32Array(blockLen * 4);
    for (let b = 0; b < 4; b++) {
      f32.fill(0, MEM.IN >> 2, (MEM.IN >> 2) + blockLen);
      if (b === 0) f32[MEM.IN >> 2] = 1.0;

      wasm.convolve_fft_partition(
        MEM.IN,
        MEM.FDL_R,
        MEM.FDL_I,
        MEM.IR_R,
        MEM.IR_I,
        MEM.OVERLAP,
        MEM.WORK_R,
        MEM.WORK_I,
        MEM.ACC_R,
        MEM.ACC_I,
        MEM.COS,
        MEM.SIN,
        MEM.OUT,
        blockLen,
        fftSize,
        numPartitions,
        b % numPartitions,
        1.0, // 100% wet
      );

      for (let i = 0; i < blockLen; i++) {
        collected[b * blockLen + i] = f32[(MEM.OUT >> 2) + i]!;
      }
    }

    expect(collected[delaySample]).toBeCloseTo(1.0, 4);
    let maxLeak = 0;
    for (let i = 0; i < collected.length; i++) {
      if (i === delaySample) continue;
      maxLeak = Math.max(maxLeak, Math.abs(collected[i]!));
    }
    expect(maxLeak).toBeLessThan(1e-4);
  });
});
