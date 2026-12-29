#!/usr/bin/env node
/**
 * Deterministic WebAssembly v1 binary generator for Fretz's real-time DSP kernel.
 *
 * Emits `public/audio/fretz-dsp.wasm` with zero external compiler dependencies (Rust/Emscripten),
 * exporting linear memory (16 pages initial = 1 MB, 32 pages max = 2 MB) and 6 real f32 DSP routines:
 *   1. mix_circular_voice(samplePtr, sampleLen, readPos, pitchRatio, gain, outPtr, blockLen) -> f32
 *   2. process_biquad(bufPtr, blockLen, b0, b1, b2, a1, a2, statePtr)
 *   3. process_waveshaper(bufPtr, blockLen, drive, asymmetry, mix, outputGain, dcStatePtr)
 *   4. process_multiband_bass(bufPtr, blockLen, xoverCoeff, lowThresh, lowRatio, highThresh, highRatio, lowMakeup, highMakeup, statePtr)
 *   5. fft_radix2(realPtr, imagPtr, cosPtr, sinPtr, n, inverse)
 *   6. convolve_fft_partition(inPtr, fdlRealPtr, fdlImagPtr, irRealPtr, irImagPtr, overlapPtr, workRealPtr, workImagPtr, accRealPtr, accImagPtr, cosPtr, sinPtr, outPtr, blockLen, fftSize, numPartitions, fdlSlot, wetMix)
 *
 * All pointer arguments are byte offsets into linear memory (`index * 4` for f32).
 * Twiddle table convention for `fft_radix2`:
 *   cosPtr[k] = Math.cos(2 * Math.PI * k / n)
 *   sinPtr[k] = -Math.sin(2 * Math.PI * k / n)   // Forward DFT exponent e^(-j 2pi k / n)
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(__dirname, '../public/audio/fretz-dsp.wasm');

// WASM value types
const I32 = 0x7f;
const F32 = 0x7d;
const VOID = 0x40;

// WASM opcodes
const OP = {
  block: 0x02,
  loop: 0x03,
  if: 0x04,
  else: 0x05,
  end: 0x0b,
  br: 0x0c,
  br_if: 0x0d,
  return: 0x0f,
  call: 0x10,
  local_get: 0x20,
  local_set: 0x21,
  local_tee: 0x22,
  f32_load: 0x2a,
  f32_store: 0x38,
  i32_const: 0x41,
  f32_const: 0x43,
  i32_eqz: 0x45,
  i32_eq: 0x46,
  i32_ne: 0x47,
  i32_lt_s: 0x48,
  i32_gt_s: 0x4a,
  i32_ge_s: 0x4e,
  f32_gt: 0x5e,
  f32_ge: 0x60,
  i32_add: 0x6a,
  i32_sub: 0x6b,
  i32_mul: 0x6c,
  i32_div_s: 0x6d,
  i32_shl: 0x74,
  i32_shr_s: 0x75,
  i32_shr_u: 0x76,
  i32_or: 0x72,
  f32_abs: 0x8b,
  f32_neg: 0x8c,
  f32_add: 0x92,
  f32_sub: 0x93,
  f32_mul: 0x94,
  f32_div: 0x95,
  i32_trunc_f32_s: 0xa8,
  f32_convert_i32_s: 0xb2,
};

function encodeULEB128(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return bytes;
}

function encodeSLEB128(value) {
  const bytes = [];
  let v = value | 0;
  let more = true;
  while (more) {
    let b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) {
      more = false;
    } else {
      b |= 0x80;
    }
    bytes.push(b);
  }
  return bytes;
}

function encodeF32(value) {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setFloat32(0, value, true);
  return [...new Uint8Array(buf)];
}

function encodeString(str) {
  const utf8 = [...Buffer.from(str, 'utf8')];
  return [...encodeULEB128(utf8.length), ...utf8];
}

function section(id, payload) {
  return [id, ...encodeULEB128(payload.length), ...payload];
}

function vec(items) {
  return [...encodeULEB128(items.length), ...items.flat()];
}

function emitType(params, results) {
  return [
    0x60,
    ...encodeULEB128(params.length),
    ...params,
    ...encodeULEB128(results.length),
    ...results,
  ];
}

function emitLocals(groups) {
  return [
    ...encodeULEB128(groups.length),
    ...groups.flatMap(([count, type]) => [...encodeULEB128(count), type]),
  ];
}

function emitBody(locals, code) {
  const bytes = [...emitLocals(locals), ...code, OP.end];
  return [...encodeULEB128(bytes.length), ...bytes];
}

// Convenience emitters
const lg = (i) => [OP.local_get, ...encodeULEB128(i)];
const ls = (i) => [OP.local_set, ...encodeULEB128(i)];
const lt = (i) => [OP.local_tee, ...encodeULEB128(i)];
const i32c = (v) => [OP.i32_const, ...encodeSLEB128(v)];
const f32c = (v) => [OP.f32_const, ...encodeF32(v)];
const f32load = (offset = 0) => [OP.f32_load, 2, ...encodeULEB128(offset)];
const f32store = (offset = 0) => [OP.f32_store, 2, ...encodeULEB128(offset)];
const call = (fnIdx) => [OP.call, ...encodeULEB128(fnIdx)];

function addrF32(baseLocal, idxLocal) {
  return [...lg(baseLocal), ...lg(idxLocal), ...i32c(2), OP.i32_shl, OP.i32_add];
}

// -----------------------------------------------------------------------------
// Function 0: mix_circular_voice
// Params: 0:samplePtr(i32), 1:sampleLen(i32), 2:readPos(f32), 3:pitchRatio(f32),
//         4:gain(f32), 5:outPtr(i32), 6:blockLen(i32) -> f32
// Locals: 7:i(i32), 8:idx(i32), 9:sAddr(i32), 10:oAddr(i32),
//         11:frac(f32), 12:s0(f32), 13:s1(f32), 14:maxPos(f32)
// -----------------------------------------------------------------------------
function buildMixCircularVoice() {
  const code = [
    // maxPos = f32(sampleLen - 1)
    ...lg(1),
    ...i32c(1),
    OP.i32_sub,
    OP.f32_convert_i32_s,
    ...ls(14),
    // if sampleLen < 2 || readPos >= maxPos -> return -1.0
    ...lg(1),
    ...i32c(2),
    OP.i32_lt_s,
    OP.if,
    VOID,
    ...f32c(-1.0),
    OP.return,
    OP.end,
    ...i32c(0),
    ...ls(7),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    // if i >= blockLen break
    ...lg(7),
    ...lg(6),
    OP.i32_ge_s,
    OP.br_if,
    1,
    // if readPos >= maxPos return -1.0
    ...lg(2),
    ...lg(14),
    OP.f32_ge,
    OP.if,
    VOID,
    ...f32c(-1.0),
    OP.return,
    OP.end,
    // idx = trunc(readPos)
    ...lg(2),
    OP.i32_trunc_f32_s,
    ...lt(8),
    // frac = readPos - f32(idx)
    ...lg(2),
    ...lg(8),
    OP.f32_convert_i32_s,
    OP.f32_sub,
    ...ls(11),
    // sAddr = samplePtr + (idx << 2)
    ...addrF32(0, 8),
    ...lt(9),
    f32load(0),
    ...ls(12), // s0
    ...lg(9),
    ...f32load(4),
    ...ls(13), // s1
    // oAddr = outPtr + (i << 2)
    ...addrF32(5, 7),
    ...lt(10),
    // out[i] += (s0 + (s1 - s0) * frac) * gain
    ...lg(10),
    ...f32load(0),
    ...lg(12),
    ...lg(13),
    ...lg(12),
    OP.f32_sub,
    ...lg(11),
    OP.f32_mul,
    OP.f32_add,
    ...lg(4),
    OP.f32_mul,
    OP.f32_add,
    ...f32store(0),
    // readPos += pitchRatio
    ...lg(2),
    ...lg(3),
    OP.f32_add,
    ...ls(2),
    // i++
    ...lg(7),
    ...i32c(1),
    OP.i32_add,
    ...ls(7),
    OP.br,
    0,
    OP.end,
    OP.end,
    // if readPos >= maxPos return -1.0 else return readPos
    ...lg(2),
    ...lg(14),
    OP.f32_ge,
    OP.if,
    F32,
    ...f32c(-1.0),
    OP.else,
    ...lg(2),
    OP.end,
  ].flat();
  return emitBody(
    [
      [4, I32],
      [4, F32],
    ],
    code,
  );
}

// -----------------------------------------------------------------------------
// Function 1: process_biquad (Direct Form II Transposed)
// Params: 0:bufPtr(i32), 1:blockLen(i32), 2:b0(f32), 3:b1(f32), 4:b2(f32),
//         5:a1(f32), 6:a2(f32), 7:statePtr(i32)
// Locals: 8:i(i32), 9:addr(i32), 10:z1(f32), 11:z2(f32), 12:x(f32), 13:y(f32)
// -----------------------------------------------------------------------------
function buildProcessBiquad() {
  const code = [
    ...lg(7),
    ...f32load(0),
    ...ls(10), // z1
    ...lg(7),
    ...f32load(4),
    ...ls(11), // z2
    ...i32c(0),
    ...ls(8),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(8),
    ...lg(1),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...addrF32(0, 8),
    ...lt(9),
    ...f32load(0),
    ...ls(12), // x
    // y = b0 * x + z1
    ...lg(9), // stack: addr for f32store
    ...lg(2),
    ...lg(12),
    OP.f32_mul,
    ...lg(10),
    OP.f32_add,
    ...lt(13),
    ...f32store(0),
    // z1 = b1 * x - a1 * y + z2
    ...lg(3),
    ...lg(12),
    OP.f32_mul,
    ...lg(5),
    ...lg(13),
    OP.f32_mul,
    OP.f32_sub,
    ...lg(11),
    OP.f32_add,
    ...ls(10),
    // z2 = b2 * x - a2 * y
    ...lg(4),
    ...lg(12),
    OP.f32_mul,
    ...lg(6),
    ...lg(13),
    OP.f32_mul,
    OP.f32_sub,
    ...ls(11),
    // i++
    ...lg(8),
    ...i32c(1),
    OP.i32_add,
    ...ls(8),
    OP.br,
    0,
    OP.end,
    OP.end,
    ...lg(7),
    ...lg(10),
    ...f32store(0),
    ...lg(7),
    ...lg(11),
    ...f32store(4),
  ].flat();
  return emitBody(
    [
      [2, I32],
      [4, F32],
    ],
    code,
  );
}

// -----------------------------------------------------------------------------
// Function 2: process_waveshaper (asymmetric soft-clip + DC blocker)
// Params: 0:bufPtr(i32), 1:blockLen(i32), 2:drive(f32), 3:asymmetry(f32),
//         4:mix(f32), 5:outputGain(f32), 6:dcStatePtr(i32)
// Locals: 7:i(i32), 8:addr(i32), 9:prevX(f32), 10:prevY(f32), 11:dry(f32),
//         12:x(f32), 13:shaped(f32), 14:dcY(f32), 15:dryMix(f32)
// -----------------------------------------------------------------------------
function buildProcessWaveshaper() {
  const code = [
    ...lg(6),
    ...f32load(0),
    ...ls(9), // prevX
    ...lg(6),
    ...f32load(4),
    ...ls(10), // prevY
    ...f32c(1.0),
    ...lg(4),
    OP.f32_sub,
    ...ls(15), // dryMix = 1 - mix
    ...i32c(0),
    ...ls(7),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(7),
    ...lg(1),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...addrF32(0, 7),
    ...lt(8),
    ...f32load(0),
    ...ls(11), // dry
    // x = dry * drive + asymmetry
    ...lg(11),
    ...lg(2),
    OP.f32_mul,
    ...lg(3),
    OP.f32_add,
    ...ls(12),
    // shaped = x / (1 + |x|)
    ...lg(12),
    ...f32c(1.0),
    ...lg(12),
    OP.f32_abs,
    OP.f32_add,
    OP.f32_div,
    ...ls(13),
    // dcY = shaped - prevX + 0.995 * prevY
    ...lg(13),
    ...lg(9),
    OP.f32_sub,
    ...f32c(0.995),
    ...lg(10),
    OP.f32_mul,
    OP.f32_add,
    ...ls(14),
    ...lg(13),
    ...ls(9),
    ...lg(14),
    ...ls(10),
    // buf[i] = (dry * dryMix + dcY * mix) * outputGain
    ...lg(8),
    ...lg(11),
    ...lg(15),
    OP.f32_mul,
    ...lg(14),
    ...lg(4),
    OP.f32_mul,
    OP.f32_add,
    ...lg(5),
    OP.f32_mul,
    ...f32store(0),
    // i++
    ...lg(7),
    ...i32c(1),
    OP.i32_add,
    ...ls(7),
    OP.br,
    0,
    OP.end,
    OP.end,
    ...lg(6),
    ...lg(9),
    ...f32store(0),
    ...lg(6),
    ...lg(10),
    ...f32store(4),
  ].flat();
  return emitBody(
    [
      [2, I32],
      [7, F32],
    ],
    code,
  );
}

// -----------------------------------------------------------------------------
// Function 3: process_multiband_bass (2-band crossover + per-band compressor)
// Params: 0:bufPtr(i32), 1:blockLen(i32), 2:xoverCoeff(f32), 3:lowThresh(f32),
//         4:lowRatio(f32), 5:highThresh(f32), 6:highRatio(f32),
//         7:lowMakeup(f32), 8:highMakeup(f32), 9:statePtr(i32)
// Locals: 10:i(i32), 11:addr(i32), 12:lpState(f32), 13:envLow(f32), 14:envHigh(f32),
//         15:x(f32), 16:high(f32), 17:absVal(f32), 18:gainL(f32), 19:gainH(f32)
// -----------------------------------------------------------------------------
function buildProcessMultibandBass() {
  const code = [
    ...lg(9),
    ...f32load(0),
    ...ls(12), // lpState
    ...lg(9),
    ...f32load(4),
    ...ls(13), // envLow
    ...lg(9),
    ...f32load(8),
    ...ls(14), // envHigh
    ...i32c(0),
    ...ls(10),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(10),
    ...lg(1),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...addrF32(0, 10),
    ...lt(11),
    ...f32load(0),
    ...ls(15), // x
    // lpState += xoverCoeff * (x - lpState)
    ...lg(12),
    ...lg(2),
    ...lg(15),
    ...lg(12),
    OP.f32_sub,
    OP.f32_mul,
    OP.f32_add,
    ...ls(12),
    // high = x - lpState
    ...lg(15),
    ...lg(12),
    OP.f32_sub,
    ...ls(16),
    // envLow follower (attack 0.15, release 0.002)
    ...lg(12),
    OP.f32_abs,
    ...lt(17),
    ...lg(13),
    OP.f32_gt,
    OP.if,
    VOID,
    ...lg(13),
    ...f32c(0.15),
    ...lg(17),
    ...lg(13),
    OP.f32_sub,
    OP.f32_mul,
    OP.f32_add,
    ...ls(13),
    OP.else,
    ...lg(13),
    ...f32c(0.002),
    ...lg(17),
    ...lg(13),
    OP.f32_sub,
    OP.f32_mul,
    OP.f32_add,
    ...ls(13),
    OP.end,
    // envHigh follower (attack 0.20, release 0.005)
    ...lg(16),
    OP.f32_abs,
    ...lt(17),
    ...lg(14),
    OP.f32_gt,
    OP.if,
    VOID,
    ...lg(14),
    ...f32c(0.2),
    ...lg(17),
    ...lg(14),
    OP.f32_sub,
    OP.f32_mul,
    OP.f32_add,
    ...ls(14),
    OP.else,
    ...lg(14),
    ...f32c(0.005),
    ...lg(17),
    ...lg(14),
    OP.f32_sub,
    OP.f32_mul,
    OP.f32_add,
    ...ls(14),
    OP.end,
    // gainL
    ...lg(13),
    ...lg(3),
    OP.f32_gt,
    OP.if,
    VOID,
    ...lg(3),
    ...lg(13),
    ...lg(3),
    OP.f32_sub,
    ...lg(4),
    OP.f32_div,
    OP.f32_add,
    ...lg(13),
    OP.f32_div,
    ...ls(18),
    OP.else,
    ...f32c(1.0),
    ...ls(18),
    OP.end,
    // gainH
    ...lg(14),
    ...lg(5),
    OP.f32_gt,
    OP.if,
    VOID,
    ...lg(5),
    ...lg(14),
    ...lg(5),
    OP.f32_sub,
    ...lg(6),
    OP.f32_div,
    OP.f32_add,
    ...lg(14),
    OP.f32_div,
    ...ls(19),
    OP.else,
    ...f32c(1.0),
    ...ls(19),
    OP.end,
    // buf[i] = lpState * gainL * lowMakeup + high * gainH * highMakeup
    ...lg(11),
    ...lg(12),
    ...lg(18),
    OP.f32_mul,
    ...lg(7),
    OP.f32_mul,
    ...lg(16),
    ...lg(19),
    OP.f32_mul,
    ...lg(8),
    OP.f32_mul,
    OP.f32_add,
    ...f32store(0),
    // i++
    ...lg(10),
    ...i32c(1),
    OP.i32_add,
    ...ls(10),
    OP.br,
    0,
    OP.end,
    OP.end,
    ...lg(9),
    ...lg(12),
    ...f32store(0),
    ...lg(9),
    ...lg(13),
    ...f32store(4),
    ...lg(9),
    ...lg(14),
    ...f32store(8),
  ].flat();
  return emitBody(
    [
      [2, I32],
      [8, F32],
    ],
    code,
  );
}

// -----------------------------------------------------------------------------
// Function 4: fft_radix2 (in-place iterative bit-reversal + Cooley-Tukey FFT/IFFT)
// Params: 0:realPtr(i32), 1:imagPtr(i32), 2:cosPtr(i32), 3:sinPtr(i32),
//         4:n(i32), 5:inverse(i32)
// Locals:
//   i32: 6:i, 7:j, 8:bit, 9:size, 10:half, 11:step, 12:k, 13:twIdx,
//        14:aOff, 15:bOff
//   f32: 16:c, 17:s, 18:ur, 19:ui, 20:vr, 21:vi, 22:tr, 23:ti, 24:scale
// -----------------------------------------------------------------------------
function buildFftRadix2() {
  const code = [
    // Bit-reversal permutation
    ...i32c(0),
    ...ls(7), // j = 0
    ...i32c(1),
    ...ls(6), // i = 1
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(6),
    ...lg(4),
    OP.i32_ge_s,
    OP.br_if,
    1,
    // bit = n >> 1
    ...lg(4),
    ...i32c(1),
    OP.i32_shr_u,
    ...ls(8),
    // while (j >= bit) { j -= bit; bit >>= 1; } (note: loop only when bit != 0)
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(8),
    OP.i32_eqz,
    OP.br_if,
    1,
    ...lg(7),
    ...lg(8),
    OP.i32_lt_s,
    OP.br_if,
    1,
    ...lg(7),
    ...lg(8),
    OP.i32_sub,
    ...ls(7),
    ...lg(8),
    ...i32c(1),
    OP.i32_shr_u,
    ...ls(8),
    OP.br,
    0,
    OP.end,
    OP.end,
    // j += bit
    ...lg(7),
    ...lg(8),
    OP.i32_add,
    ...ls(7),
    // if (i < j) swap real[i],real[j] and imag[i],imag[j]
    ...lg(6),
    ...lg(7),
    OP.i32_lt_s,
    OP.if,
    VOID,
    ...lg(6),
    ...i32c(2),
    OP.i32_shl,
    ...ls(14),
    ...lg(7),
    ...i32c(2),
    OP.i32_shl,
    ...ls(15),
    // swap real
    ...lg(0),
    ...lg(14),
    OP.i32_add,
    ...f32load(0),
    ...ls(18),
    ...lg(0),
    ...lg(15),
    OP.i32_add,
    ...f32load(0),
    ...ls(20),
    ...lg(0),
    ...lg(14),
    OP.i32_add,
    ...lg(20),
    ...f32store(0),
    ...lg(0),
    ...lg(15),
    OP.i32_add,
    ...lg(18),
    ...f32store(0),
    // swap imag
    ...lg(1),
    ...lg(14),
    OP.i32_add,
    ...f32load(0),
    ...ls(19),
    ...lg(1),
    ...lg(15),
    OP.i32_add,
    ...f32load(0),
    ...ls(21),
    ...lg(1),
    ...lg(14),
    OP.i32_add,
    ...lg(21),
    ...f32store(0),
    ...lg(1),
    ...lg(15),
    OP.i32_add,
    ...lg(19),
    ...f32store(0),
    OP.end,
    ...lg(6),
    ...i32c(1),
    OP.i32_add,
    ...ls(6),
    OP.br,
    0,
    OP.end,
    OP.end,

    // Butterfly stages: size = 2; while (size <= n)
    ...i32c(2),
    ...ls(9),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(9),
    ...lg(4),
    OP.i32_gt_s,
    OP.br_if,
    1,
    ...lg(9),
    ...i32c(1),
    OP.i32_shr_s,
    ...ls(10), // half = size >> 1
    ...lg(4),
    ...lg(9),
    OP.i32_div_s,
    ...ls(11), // step = n / size
    ...i32c(0),
    ...ls(6), // i = 0
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(6),
    ...lg(4),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...i32c(0),
    ...ls(12), // k = 0
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(12),
    ...lg(10),
    OP.i32_ge_s,
    OP.br_if,
    1,
    // twIdx = k * step
    ...lg(12),
    ...lg(11),
    OP.i32_mul,
    ...i32c(2),
    OP.i32_shl,
    ...ls(13),
    ...lg(2),
    ...lg(13),
    OP.i32_add,
    ...f32load(0),
    ...ls(16), // c
    ...lg(3),
    ...lg(13),
    OP.i32_add,
    ...f32load(0),
    ...ls(17), // s
    // if inverse != 0 -> s = -s
    ...lg(5),
    OP.if,
    VOID,
    ...lg(17),
    OP.f32_neg,
    ...ls(17),
    OP.end,
    // aOff = (i + k) << 2, bOff = (i + k + half) << 2
    ...lg(6),
    ...lg(12),
    OP.i32_add,
    ...i32c(2),
    OP.i32_shl,
    ...ls(14),
    ...lg(6),
    ...lg(12),
    OP.i32_add,
    ...lg(10),
    OP.i32_add,
    ...i32c(2),
    OP.i32_shl,
    ...ls(15),
    // load u and v
    ...lg(0),
    ...lg(14),
    OP.i32_add,
    ...f32load(0),
    ...ls(18), // ur
    ...lg(1),
    ...lg(14),
    OP.i32_add,
    ...f32load(0),
    ...ls(19), // ui
    ...lg(0),
    ...lg(15),
    OP.i32_add,
    ...f32load(0),
    ...ls(20), // vr
    ...lg(1),
    ...lg(15),
    OP.i32_add,
    ...f32load(0),
    ...ls(21), // vi
    // tr = vr * c - vi * s
    ...lg(20),
    ...lg(16),
    OP.f32_mul,
    ...lg(21),
    ...lg(17),
    OP.f32_mul,
    OP.f32_sub,
    ...ls(22),
    // ti = vr * s + vi * c
    ...lg(20),
    ...lg(17),
    OP.f32_mul,
    ...lg(21),
    ...lg(16),
    OP.f32_mul,
    OP.f32_add,
    ...ls(23),
    // store a = u + t, b = u - t
    ...lg(0),
    ...lg(14),
    OP.i32_add,
    ...lg(18),
    ...lg(22),
    OP.f32_add,
    ...f32store(0),
    ...lg(1),
    ...lg(14),
    OP.i32_add,
    ...lg(19),
    ...lg(23),
    OP.f32_add,
    ...f32store(0),
    ...lg(0),
    ...lg(15),
    OP.i32_add,
    ...lg(18),
    ...lg(22),
    OP.f32_sub,
    ...f32store(0),
    ...lg(1),
    ...lg(15),
    OP.i32_add,
    ...lg(19),
    ...lg(23),
    OP.f32_sub,
    ...f32store(0),
    ...lg(12),
    ...i32c(1),
    OP.i32_add,
    ...ls(12),
    OP.br,
    0,
    OP.end,
    OP.end,
    ...lg(6),
    ...lg(9),
    OP.i32_add,
    ...ls(6),
    OP.br,
    0,
    OP.end,
    OP.end,
    ...lg(9),
    ...i32c(1),
    OP.i32_shl,
    ...ls(9),
    OP.br,
    0,
    OP.end,
    OP.end,

    // if inverse != 0 scale by 1/n
    ...lg(5),
    OP.if,
    VOID,
    ...f32c(1.0),
    ...lg(4),
    OP.f32_convert_i32_s,
    OP.f32_div,
    ...ls(24),
    ...i32c(0),
    ...ls(6),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(6),
    ...lg(4),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...lg(6),
    ...i32c(2),
    OP.i32_shl,
    ...ls(14),
    ...lg(0),
    ...lg(14),
    OP.i32_add,
    ...lg(0),
    ...lg(14),
    OP.i32_add,
    ...f32load(0),
    ...lg(24),
    OP.f32_mul,
    ...f32store(0),
    ...lg(1),
    ...lg(14),
    OP.i32_add,
    ...lg(1),
    ...lg(14),
    OP.i32_add,
    ...f32load(0),
    ...lg(24),
    OP.f32_mul,
    ...f32store(0),
    ...lg(6),
    ...i32c(1),
    OP.i32_add,
    ...ls(6),
    OP.br,
    0,
    OP.end,
    OP.end,
    OP.end,
  ].flat();
  return emitBody(
    [
      [10, I32],
      [9, F32],
    ],
    code,
  );
}

// -----------------------------------------------------------------------------
// Function 5: convolve_fft_partition (Uniform Partitioned Overlap-Add / UPOLS)
// Params:
//   0:inPtr, 1:fdlRealPtr, 2:fdlImagPtr, 3:irRealPtr, 4:irImagPtr,
//   5:overlapPtr, 6:workRealPtr, 7:workImagPtr, 8:accRealPtr, 9:accImagPtr,
//   10:cosPtr, 11:sinPtr, 12:outPtr, 13:blockLen, 14:fftSize,
//   15:numPartitions, 16:fdlSlot, 17:wetMix(f32)
// Locals:
//   i32: 18:i, 19:p, 20:slot, 21:kOff, 22:fdlBase, 23:irBase, 24:slotBytes
//   f32: 25:fr, 26:fi, 27:hr, 28:hi, 29:wet, 30:dry, 31:dryMix
// -----------------------------------------------------------------------------
function buildConvolveFftPartition() {
  const code = [
    ...f32c(1.0),
    ...lg(17),
    OP.f32_sub,
    ...ls(31), // dryMix = 1 - wetMix
    ...lg(14),
    ...i32c(2),
    OP.i32_shl,
    ...ls(24), // slotBytes = fftSize * 4

    // Step A: Copy in[0..blockLen) -> workReal[0..blockLen), zero rest & workImag & acc
    ...i32c(0),
    ...ls(18),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(18),
    ...lg(14),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...lg(18),
    ...i32c(2),
    OP.i32_shl,
    ...ls(21),
    // workReal[i] = (i < blockLen) ? in[i] : 0
    ...lg(6),
    ...lg(21),
    OP.i32_add,
    ...lg(18),
    ...lg(13),
    OP.i32_lt_s,
    OP.if,
    F32,
    ...lg(0),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    OP.else,
    ...f32c(0.0),
    OP.end,
    ...f32store(0),
    // workImag[i] = 0, accReal[i] = 0, accImag[i] = 0
    ...lg(7),
    ...lg(21),
    OP.i32_add,
    ...f32c(0.0),
    ...f32store(0),
    ...lg(8),
    ...lg(21),
    OP.i32_add,
    ...f32c(0.0),
    ...f32store(0),
    ...lg(9),
    ...lg(21),
    OP.i32_add,
    ...f32c(0.0),
    ...f32store(0),
    ...lg(18),
    ...i32c(1),
    OP.i32_add,
    ...ls(18),
    OP.br,
    0,
    OP.end,
    OP.end,

    // Step B: Forward FFT on workReal / workImag (fn index 4)
    ...lg(6),
    ...lg(7),
    ...lg(10),
    ...lg(11),
    ...lg(14),
    ...i32c(0),
    ...call(4),

    // Step C: Store transformed input into FDL slot `fdlSlot`
    ...lg(16),
    ...lg(24),
    OP.i32_mul,
    ...ls(22), // fdlBase = fdlSlot * slotBytes
    ...i32c(0),
    ...ls(18),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(18),
    ...lg(14),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...lg(18),
    ...i32c(2),
    OP.i32_shl,
    ...ls(21),
    ...lg(1),
    ...lg(22),
    OP.i32_add,
    ...lg(21),
    OP.i32_add,
    ...lg(6),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...f32store(0),
    ...lg(2),
    ...lg(22),
    OP.i32_add,
    ...lg(21),
    OP.i32_add,
    ...lg(7),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...f32store(0),
    ...lg(18),
    ...i32c(1),
    OP.i32_add,
    ...ls(18),
    OP.br,
    0,
    OP.end,
    OP.end,

    // Step D & E: Accumulate complex product across partitions p = 0..numPartitions-1
    ...i32c(0),
    ...ls(19),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(19),
    ...lg(15),
    OP.i32_ge_s,
    OP.br_if,
    1,
    // slot = fdlSlot - p; if (slot < 0) slot += numPartitions
    ...lg(16),
    ...lg(19),
    OP.i32_sub,
    ...lt(20),
    ...i32c(0),
    OP.i32_lt_s,
    OP.if,
    VOID,
    ...lg(20),
    ...lg(15),
    OP.i32_add,
    ...ls(20),
    OP.end,
    ...lg(20),
    ...lg(24),
    OP.i32_mul,
    ...ls(22),
    ...lg(19),
    ...lg(24),
    OP.i32_mul,
    ...ls(23),
    ...i32c(0),
    ...ls(18),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(18),
    ...lg(14),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...lg(18),
    ...i32c(2),
    OP.i32_shl,
    ...ls(21),
    ...lg(1),
    ...lg(22),
    OP.i32_add,
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...ls(25), // fr
    ...lg(2),
    ...lg(22),
    OP.i32_add,
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...ls(26), // fi
    ...lg(3),
    ...lg(23),
    OP.i32_add,
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...ls(27), // hr
    ...lg(4),
    ...lg(23),
    OP.i32_add,
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...ls(28), // hi
    // accReal[k] += fr * hr - fi * hi
    ...lg(8),
    ...lg(21),
    OP.i32_add,
    ...lg(8),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...lg(25),
    ...lg(27),
    OP.f32_mul,
    ...lg(26),
    ...lg(28),
    OP.f32_mul,
    OP.f32_sub,
    OP.f32_add,
    ...f32store(0),
    // accImag[k] += fr * hi + fi * hr
    ...lg(9),
    ...lg(21),
    OP.i32_add,
    ...lg(9),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...lg(25),
    ...lg(28),
    OP.f32_mul,
    ...lg(26),
    ...lg(27),
    OP.f32_mul,
    OP.f32_add,
    OP.f32_add,
    ...f32store(0),
    ...lg(18),
    ...i32c(1),
    OP.i32_add,
    ...ls(18),
    OP.br,
    0,
    OP.end,
    OP.end,
    ...lg(19),
    ...i32c(1),
    OP.i32_add,
    ...ls(19),
    OP.br,
    0,
    OP.end,
    OP.end,

    // Step F: Inverse FFT on accReal / accImag
    ...lg(8),
    ...lg(9),
    ...lg(10),
    ...lg(11),
    ...lg(14),
    ...i32c(1),
    ...call(4),

    // Step G: Overlap-add & wet/dry mix
    ...i32c(0),
    ...ls(18),
    OP.block,
    VOID,
    OP.loop,
    VOID,
    ...lg(18),
    ...lg(13),
    OP.i32_ge_s,
    OP.br_if,
    1,
    ...lg(18),
    ...i32c(2),
    OP.i32_shl,
    ...ls(21),
    // wet = accReal[i] + overlap[i]
    ...lg(8),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...lg(5),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    OP.f32_add,
    ...ls(29),
    // overlap[i] = accReal[blockLen + i]
    ...lg(5),
    ...lg(21),
    OP.i32_add,
    ...lg(8),
    ...lg(13),
    ...lg(18),
    OP.i32_add,
    ...i32c(2),
    OP.i32_shl,
    OP.i32_add,
    ...f32load(0),
    ...f32store(0),
    // dry = in[i]
    ...lg(0),
    ...lg(21),
    OP.i32_add,
    ...f32load(0),
    ...ls(30),
    // out[i] = dry * dryMix + wet * wetMix
    ...lg(12),
    ...lg(21),
    OP.i32_add,
    ...lg(30),
    ...lg(31),
    OP.f32_mul,
    ...lg(29),
    ...lg(17),
    OP.f32_mul,
    OP.f32_add,
    ...f32store(0),
    ...lg(18),
    ...i32c(1),
    OP.i32_add,
    ...ls(18),
    OP.br,
    0,
    OP.end,
    OP.end,
  ].flat();
  return emitBody(
    [
      [7, I32],
      [7, F32],
    ],
    code,
  );
}

function buildModule() {
  const types = [
    // 0: mix_circular_voice
    emitType([I32, I32, F32, F32, F32, I32, I32], [F32]),
    // 1: process_biquad
    emitType([I32, I32, F32, F32, F32, F32, F32, I32], []),
    // 2: process_waveshaper
    emitType([I32, I32, F32, F32, F32, F32, I32], []),
    // 3: process_multiband_bass
    emitType([I32, I32, F32, F32, F32, F32, F32, F32, F32, I32], []),
    // 4: fft_radix2
    emitType([I32, I32, I32, I32, I32, I32], []),
    // 5: convolve_fft_partition
    emitType(
      [I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, I32, F32],
      [],
    ),
  ];

  // Function section: maps function indices 0..5 -> type indices 0..5
  const funcs = [0, 1, 2, 3, 4, 5];

  // Memory section: 1 memory, initial=16 pages (1 MB), max=32 pages (2 MB)
  const memSection = section(5, vec([[0x01, ...encodeULEB128(16), ...encodeULEB128(32)]]));

  // Export section
  const exportEntry = (name, kind, index) => [...encodeString(name), kind, ...encodeULEB128(index)];
  const exports = [
    exportEntry('memory', 0x02, 0),
    exportEntry('mix_circular_voice', 0x00, 0),
    exportEntry('process_biquad', 0x00, 1),
    exportEntry('process_waveshaper', 0x00, 2),
    exportEntry('process_multiband_bass', 0x00, 3),
    exportEntry('fft_radix2', 0x00, 4),
    exportEntry('convolve_fft_partition', 0x00, 5),
  ];

  const bodies = [
    buildMixCircularVoice(),
    buildProcessBiquad(),
    buildProcessWaveshaper(),
    buildProcessMultibandBass(),
    buildFftRadix2(),
    buildConvolveFftPartition(),
  ];

  const bytes = Uint8Array.from([
    // Magic "\0asm" + version 1
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...section(1, vec(types)),
    ...section(3, vec(funcs.map((f) => [f]))),
    ...memSection,
    ...section(7, vec(exports)),
    ...section(10, vec(bodies)),
  ]);

  return bytes;
}

const wasm = buildModule();
if (!WebAssembly.validate(wasm)) {
  throw new Error('Generated WASM module failed WebAssembly.validate()!');
}

mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, wasm);
console.log(`Built verified WASM DSP kernel: ${OUT_PATH} (${wasm.byteLength} bytes)`);
