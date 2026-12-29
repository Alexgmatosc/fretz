/**
 * Fretz Hybrid WASM AudioWorkletProcessor
 *
 * Runs inside the dedicated Web Audio rendering thread:
 * - Zero dynamic allocations inside `process()`
 * - Polyphonic voice mixing via WASM `mix_circular_voice`
 * - Per-string monophonic choke for realistic guitar/bass articulation
 * - Dynamic DSP profile chain: pre-EQ biquad -> optional wave-shaper -> optional multiband bass comp
 *   -> zero-latency Uniform Partitioned FFT IR convolution (UPOLS) -> post-EQ biquad -> safety soft-limiter
 * - Posts lightweight telemetry (~500 ms interval) and fatal error events for transparent fallback
 */

const BLOCK_LEN = 128;
const FFT_SIZE = 256;
const HALF_FFT = FFT_SIZE >> 1;
const NUM_PARTITIONS = 8;
const SLOT_BYTES = FFT_SIZE * 4;

// Non-overlapping WASM linear memory layout (total initial memory = 16 pages = 1,048,576 bytes)
const MEM = {
  MIX_BUF: 0, // 512 B
  CONV_OUT_BUF: 512, // 512 B
  OVERLAP_BUF: 1024, // 512 B
  WORK_REAL: 1536, // 1024 B
  WORK_IMAG: 2560, // 1024 B
  ACC_REAL: 3584, // 1024 B
  ACC_IMAG: 4608, // 1024 B
  TWIDDLE_COS: 5632, // 512 B
  TWIDDLE_SIN: 6144, // 512 B
  FDL_REAL: 6656, // 8192 B (8 * 256 * 4)
  FDL_IMAG: 14848, // 8192 B
  IR_REAL: 23040, // 8192 B
  IR_IMAG: 31232, // 8192 B
  PRE_EQ_STATE: 39424, // 8 B
  POST_EQ_STATE: 39432, // 8 B
  DC_STATE: 39440, // 8 B
  MB_STATE: 39448, // 12 B
  SAMPLE_POOL_BASE: 65536, // 64 KB aligned start
};

const MAX_SAMPLE_SLOTS = 12;
const MAX_SAMPLE_FLOATS = 19200; // 76,800 B per slot -> 921,600 B total (< 1 MB)
const MAX_VOICES = 12;
const TELEMETRY_INTERVAL_QUANTA = 188; // ~500 ms @ 48 kHz

function flatBiquad() {
  return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
}

class FretzDspWorkletProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();

    this.wasm = null;
    this.memory = null;
    this.f32 = null;
    this.ready = false;
    this.failed = false;

    this.masterGain = 0.72;
    this.fdlSlot = 0;
    this.quantaCount = 0;
    this.lruClock = 0;
    this.activePartitions = NUM_PARTITIONS;
    this.prevHaasSample = 0;

    // Active DSP profile parameters
    this.profile = {
      id: 'clean-guitar',
      preEq: flatBiquad(),
      postEq: flatBiquad(),
      waveshaper: { enabled: false, drive: 1, asymmetry: 0, mix: 0, outputGain: 1 },
      multiband: {
        enabled: false,
        xoverCoeff: 0.025,
        lowThresh: 0.3,
        lowRatio: 3,
        highThresh: 0.25,
        highRatio: 2.5,
        lowMakeup: 1,
        highMakeup: 1,
      },
      irWetMix: 0.35,
      outputTrim: 0.85,
    };

    // LRU dry-sample slot pool mapped inside WASM linear memory
    this.slots = new Array(MAX_SAMPLE_SLOTS);
    for (let i = 0; i < MAX_SAMPLE_SLOTS; i++) {
      this.slots[i] = {
        key: null,
        ptr: MEM.SAMPLE_POOL_BASE + i * MAX_SAMPLE_FLOATS * 4,
        len: 0,
        lastUsed: 0,
      };
    }
    this.slotByKey = new Map();

    // Fixed pre-allocated polyphonic voice pool (zero GC during process)
    this.voices = new Array(MAX_VOICES);
    for (let i = 0; i < MAX_VOICES; i++) {
      this.voices[i] = {
        active: false,
        slotIndex: -1,
        readPos: 0,
        pitchRatio: 1,
        gain: 0,
        ageSamples: 0,
        maxSamples: 0,
        releasing: false,
        releaseEnv: 1,
        releaseStep: 0.004,
        stringIndex: -1,
        noteId: '',
      };
    }

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };

    const wasmBytes = options && options.processorOptions && options.processorOptions.wasmBytes;
    if (wasmBytes) {
      this.initWasm(wasmBytes);
    } else {
      this.reportError('Missing WASM module bytes in AudioWorklet processorOptions.');
    }
  }

  initWasm(wasmBytes) {
    try {
      const module = new WebAssembly.Module(wasmBytes);
      const instance = new WebAssembly.Instance(module, {});
      this.wasm = instance.exports;
      this.memory = this.wasm.memory;
      this.f32 = new Float32Array(this.memory.buffer);
      this.f32.fill(0, 0, MEM.SAMPLE_POOL_BASE >> 2);

      // Precompute forward DFT twiddle table: e^(-j * 2pi * k / FFT_SIZE)
      const cosOffset = MEM.TWIDDLE_COS >> 2;
      const sinOffset = MEM.TWIDDLE_SIN >> 2;
      for (let k = 0; k < HALF_FFT; k++) {
        const angle = (2 * Math.PI * k) / FFT_SIZE;
        this.f32[cosOffset + k] = Math.cos(angle);
        this.f32[sinOffset + k] = -Math.sin(angle);
      }

      // Default unit impulse IR in partition 0 so audio passes cleanly before profile IR arrives
      this.f32[MEM.IR_REAL >> 2] = 1;
      for (let k = 0; k < FFT_SIZE; k++) {
        this.f32[(MEM.IR_REAL >> 2) + k] = 1;
      }

      this.ready = true;
      this.port.postMessage({
        type: 'ready',
        wasmHeapBytes: this.memory.buffer.byteLength,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.reportError(`WASM init failed inside AudioWorklet: ${message}`);
    }
  }

  reportError(message) {
    this.failed = true;
    this.ready = false;
    this.port.postMessage({ type: 'error', message });
  }

  handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (this.failed || !this.ready) return;

    switch (msg.type) {
      case 'loadSample':
        this.loadSample(msg.key, msg.samples);
        break;
      case 'noteOn':
        this.triggerNoteOn(msg);
        break;
      case 'allNotesOff':
        this.releaseAllVoices(true);
        break;
      case 'setProfile':
        this.applyProfile(msg.profile);
        break;
      case 'setIrPartitions':
        this.applyIrPartitions(msg.real, msg.imag, msg.numPartitions);
        break;
      case 'setMasterGain':
        if (typeof msg.gain === 'number' && Number.isFinite(msg.gain)) {
          this.masterGain = Math.max(0, Math.min(1.5, msg.gain));
        }
        break;
      default:
        break;
    }
  }

  loadSample(key, samples) {
    if (!key || !samples || samples.length < 2) return;
    this.lruClock += 1;

    let slotIdx = this.slotByKey.get(key);
    if (slotIdx === undefined) {
      // Find unused slot or evict least-recently-used slot (skipping actively playing ones if possible)
      let bestIdx = 0;
      let bestScore = Infinity;
      for (let i = 0; i < MAX_SAMPLE_SLOTS; i++) {
        const slot = this.slots[i];
        if (slot.key === null) {
          bestIdx = i;
          break;
        }
        const isPlaying = this.isSlotInUse(i);
        const score = slot.lastUsed + (isPlaying ? 1e9 : 0);
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      const oldKey = this.slots[bestIdx].key;
      if (oldKey !== null) {
        this.slotByKey.delete(oldKey);
        for (let v = 0; v < MAX_VOICES; v++) {
          if (this.voices[v].slotIndex === bestIdx) {
            this.voices[v].active = false;
          }
        }
      }
      slotIdx = bestIdx;
      this.slotByKey.set(key, slotIdx);
    }

    const slot = this.slots[slotIdx];
    const copyLen = Math.min(samples.length, MAX_SAMPLE_FLOATS);
    const dstOffset = slot.ptr >> 2;
    this.f32.set(samples.subarray(0, copyLen), dstOffset);
    slot.key = key;
    slot.len = copyLen;
    slot.lastUsed = this.lruClock;
  }

  isSlotInUse(slotIdx) {
    for (let i = 0; i < MAX_VOICES; i++) {
      const v = this.voices[i];
      if (v.active && v.slotIndex === slotIdx) return true;
    }
    return false;
  }

  triggerNoteOn(msg) {
    const slotIdx = this.slotByKey.get(msg.sampleKey);
    if (slotIdx === undefined) return;
    const slot = this.slots[slotIdx];
    if (slot.len < 2) return;
    this.lruClock += 1;
    slot.lastUsed = this.lruClock;

    // Gentle per-string choke so re-picking the same string replaces the previous ringing note
    const stringIndex = typeof msg.stringIndex === 'number' ? msg.stringIndex : -1;
    if (stringIndex >= 0) {
      for (let i = 0; i < MAX_VOICES; i++) {
        const v = this.voices[i];
        if (v.active && !v.releasing && v.stringIndex === stringIndex) {
          v.releasing = true;
          v.releaseStep = 0.008; // ~2.6 ms choke
        }
      }
    }

    // Choose inactive voice, otherwise steal oldest releasing or oldest active voice
    let targetIdx = 0;
    let oldestScore = -1;
    for (let i = 0; i < MAX_VOICES; i++) {
      const v = this.voices[i];
      if (!v.active) {
        targetIdx = i;
        break;
      }
      const score = v.ageSamples + (v.releasing ? 1e7 : 0);
      if (score > oldestScore) {
        oldestScore = score;
        targetIdx = i;
      }
    }

    const voice = this.voices[targetIdx];
    voice.active = true;
    voice.slotIndex = slotIdx;
    voice.readPos = 0;
    voice.pitchRatio = Math.max(0.125, Math.min(8, msg.pitchRatio || 1));
    voice.gain = Math.max(0, Math.min(2, msg.gain ?? 0.8));
    voice.ageSamples = 0;
    voice.maxSamples = Math.max(256, msg.durationSamples || Math.floor(sampleRate * 1.4));
    voice.releasing = false;
    voice.releaseEnv = 1;
    voice.releaseStep = msg.isPalmMute ? 0.006 : 0.0018;
    voice.stringIndex = stringIndex;
    voice.noteId = msg.noteId || '';
  }

  releaseAllVoices(immediate) {
    for (let i = 0; i < MAX_VOICES; i++) {
      const v = this.voices[i];
      if (!v.active) continue;
      if (immediate) {
        v.active = false;
      } else {
        v.releasing = true;
        v.releaseStep = 0.006;
      }
    }
    if (immediate && this.f32) {
      // Clear filter & convolution ring states to avoid tail bleed on stop/seek
      this.f32.fill(0, MEM.OVERLAP_BUF >> 2, (MEM.OVERLAP_BUF >> 2) + BLOCK_LEN);
      this.f32.fill(0, MEM.FDL_REAL >> 2, (MEM.FDL_IMAG >> 2) + NUM_PARTITIONS * FFT_SIZE);
      this.f32.fill(0, MEM.PRE_EQ_STATE >> 2, (MEM.MB_STATE >> 2) + 3);
      this.prevHaasSample = 0;
    }
  }

  applyProfile(profile) {
    if (!profile) return;
    this.profile = {
      id: profile.id || 'clean-guitar',
      preEq: profile.preEq || flatBiquad(),
      postEq: profile.postEq || flatBiquad(),
      waveshaper: profile.waveshaper || {
        enabled: false,
        drive: 1,
        asymmetry: 0,
        mix: 0,
        outputGain: 1,
      },
      multiband: profile.multiband || {
        enabled: false,
        xoverCoeff: 0.025,
        lowThresh: 0.3,
        lowRatio: 3,
        highThresh: 0.25,
        highRatio: 2.5,
        lowMakeup: 1,
        highMakeup: 1,
      },
      irWetMix: typeof profile.irWetMix === 'number' ? profile.irWetMix : 0.35,
      outputTrim: typeof profile.outputTrim === 'number' ? profile.outputTrim : 0.85,
    };
    // Reset filter states cleanly when switching profiles
    this.f32.fill(0, MEM.PRE_EQ_STATE >> 2, (MEM.MB_STATE >> 2) + 3);
  }

  applyIrPartitions(real, imag, numPartitions) {
    if (!real || !imag) return;
    const count = Math.max(1, Math.min(NUM_PARTITIONS, numPartitions || NUM_PARTITIONS));
    const maxFloats = count * FFT_SIZE;
    this.f32.fill(0, MEM.IR_REAL >> 2, (MEM.IR_REAL >> 2) + NUM_PARTITIONS * FFT_SIZE);
    this.f32.fill(0, MEM.IR_IMAG >> 2, (MEM.IR_IMAG >> 2) + NUM_PARTITIONS * FFT_SIZE);
    this.f32.set(real.subarray(0, maxFloats), MEM.IR_REAL >> 2);
    this.f32.set(imag.subarray(0, maxFloats), MEM.IR_IMAG >> 2);
    this.activePartitions = count;
  }

  process(inputs, outputs) {
    if (this.failed || !this.ready || !this.wasm) {
      return true;
    }

    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const blockLen = outL.length;

    const input = inputs && inputs[0];
    const hasInput = Boolean(input && input.length > 0 && input[0] && input[0].length > 0);

    try {
      const f32 = this.f32;
      const mixBase = MEM.MIX_BUF >> 2;
      let activeVoiceCount = 0;

      if (hasInput) {
        // Insert DSP FX mode: process live stereo audio from alphaTab SoundFont
        // (preserves 100% of real guitar/bass sustain, slides, bends, vibrato, H/P, harmonics!)
        const inL = input[0];
        const inR = input[1] || inL;
        for (let i = 0; i < blockLen; i++) {
          f32[mixBase + i] = 0.5 * ((inL[i] || 0) + (inR[i] || 0));
        }
        activeVoiceCount = 1;
      } else {
        f32.fill(0, mixBase, mixBase + blockLen);

        // Standalone sampler mode (mix active polyphonic voices in WASM linear memory)
        for (let i = 0; i < MAX_VOICES; i++) {
          const v = this.voices[i];
          if (!v.active) continue;
          const slot = this.slots[v.slotIndex];
          if (!slot || slot.len < 2) {
            v.active = false;
            continue;
          }

          if (v.releasing) {
            v.releaseEnv -= v.releaseStep * blockLen;
            if (v.releaseEnv <= 0.001) {
              v.active = false;
              continue;
            }
          } else if (v.ageSamples >= v.maxSamples) {
            v.releasing = true;
          }

          const effectiveGain = v.gain * (v.releasing ? Math.max(0, v.releaseEnv) : 1);
          const nextPos = this.wasm.mix_circular_voice(
            slot.ptr,
            slot.len,
            v.readPos,
            v.pitchRatio,
            effectiveGain,
            MEM.MIX_BUF,
            blockLen,
          );

          v.ageSamples += blockLen;
          if (nextPos < 0) {
            v.active = false;
          } else {
            v.readPos = nextPos;
            activeVoiceCount += 1;
          }
        }
      }

      // 2. Pre-EQ biquad filter in WASM
      const pre = this.profile.preEq;
      this.wasm.process_biquad(
        MEM.MIX_BUF,
        blockLen,
        pre.b0,
        pre.b1,
        pre.b2,
        pre.a1,
        pre.a2,
        MEM.PRE_EQ_STATE,
      );

      // 3. Asymmetric tube/diode wave-shaper distortion in WASM
      const ws = this.profile.waveshaper;
      if (ws.enabled) {
        this.wasm.process_waveshaper(
          MEM.MIX_BUF,
          blockLen,
          ws.drive,
          ws.asymmetry,
          ws.mix,
          ws.outputGain,
          MEM.DC_STATE,
        );
      }

      // 4. 2-band multiband bass compressor in WASM
      const mb = this.profile.multiband;
      if (mb.enabled) {
        this.wasm.process_multiband_bass(
          MEM.MIX_BUF,
          blockLen,
          mb.xoverCoeff,
          mb.lowThresh,
          mb.lowRatio,
          mb.highThresh,
          mb.highRatio,
          mb.lowMakeup,
          mb.highMakeup,
          MEM.MB_STATE,
        );
      }

      // 5. Zero-latency Uniform Partitioned FFT IR convolution (UPOLS) in WASM
      let finalBufOffset = mixBase;
      if (blockLen === BLOCK_LEN && this.profile.irWetMix > 0.001) {
        this.wasm.convolve_fft_partition(
          MEM.MIX_BUF,
          MEM.FDL_REAL,
          MEM.FDL_IMAG,
          MEM.IR_REAL,
          MEM.IR_IMAG,
          MEM.OVERLAP_BUF,
          MEM.WORK_REAL,
          MEM.WORK_IMAG,
          MEM.ACC_REAL,
          MEM.ACC_IMAG,
          MEM.TWIDDLE_COS,
          MEM.TWIDDLE_SIN,
          MEM.CONV_OUT_BUF,
          BLOCK_LEN,
          FFT_SIZE,
          this.activePartitions,
          this.fdlSlot,
          this.profile.irWetMix,
        );
        this.fdlSlot = (this.fdlSlot + 1) % this.activePartitions;
        finalBufOffset = MEM.CONV_OUT_BUF >> 2;
      }

      // 6. Post-EQ cabinet polish biquad in WASM
      const post = this.profile.postEq;
      this.wasm.process_biquad(
        finalBufOffset << 2,
        blockLen,
        post.b0,
        post.b1,
        post.b2,
        post.a1,
        post.a2,
        MEM.POST_EQ_STATE,
      );

      // 7. Output gain + subtle stereo width + safety soft-limiter
      const totalGain = this.masterGain * this.profile.outputTrim;
      let prevSample = this.prevHaasSample;
      for (let i = 0; i < blockLen; i++) {
        let s = f32[finalBufOffset + i] * totalGain;
        // Safety clamp against spikes / NaN
        if (!Number.isFinite(s)) s = 0;
        if (s > 0.98) s = 0.98 + (s - 0.98) / (1 + Math.abs(s - 0.98) * 8);
        else if (s < -0.98) s = -0.98 + (s + 0.98) / (1 + Math.abs(s + 0.98) * 8);

        if (hasInput) {
          // Preserve original stereo image from alphaTab while applying audible WASM DSP cab/EQ/comp
          const inL = input[0][i] || 0;
          const inR = (input[1] ? input[1][i] : inL) || 0;
          const wet = 0.78;
          const dry = 1 - wet;
          outL[i] = inL * dry + s * wet;
          if (outR !== outL) {
            outR[i] = inR * dry + (s * 0.92 + prevSample * 0.08) * wet;
          }
        } else {
          outL[i] = s;
          if (outR !== outL) {
            // Very subtle stereo imaging (~10% 1-sample cross-blend) so cab feels spacious
            outR[i] = s * 0.9 + prevSample * 0.1;
          }
        }
        prevSample = s;
      }
      this.prevHaasSample = prevSample;

      // 8. Periodic lightweight telemetry
      this.quantaCount += 1;
      if (this.quantaCount >= TELEMETRY_INTERVAL_QUANTA) {
        this.quantaCount = 0;
        this.port.postMessage({
          type: 'telemetry',
          activeVoices: activeVoiceCount,
          cachedSlots: this.slotByKey.size,
          wasmHeapBytes: this.memory.buffer.byteLength,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.reportError(`Runtime WASM DSP error: ${message}`);
    }

    return true;
  }
}

registerProcessor('fretz-dsp-processor', FretzDspWorkletProcessor);
