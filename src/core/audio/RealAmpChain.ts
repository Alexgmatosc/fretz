import {
  Chain,
  IrNode,
  NamEngine,
  fetchIr,
  fetchModel,
  type NamNode,
} from 'neural-amp-modeler-wasm';
import type { DspProfileId } from './types';

export interface ProfileAmpRig {
  namModelUrl: string | null;
  namModelName: string;
  irUrl: string;
  irName: string;
  irMix: number;
  inputGain: number;
  outputGain: number;
  slimSize?: number;
  /** Post-cabinet studio tone shaping (calibrated via A/B benchmark against real guitar stems) */
  warmthBoostDb: number;
  highShelfFreqHz: number;
  highShelfGainDb: number;
  compThresholdDb: number;
  compRatio: number;
  /** Lightweight Eco-mode preamp parameters when NAM WASM is not used */
  ecoDrive: number;
  ecoLowpassHz: number;
  ecoUseCompressor: boolean;
}

export const NAM_ASSET_BASE_URL = '/audio/nam/';

export const PROFILE_AMP_RIGS: Record<DspProfileId, ProfileAmpRig> = {
  'clean-guitar': {
    namModelUrl: '/audio/nam/models/deluxe-a2.nam',
    namModelName: 'Fender Deluxe Reverb (NAM)',
    irUrl: '/audio/irs/eminence.wav',
    irName: 'Eminence Governor 1x12',
    irMix: 1.0,
    inputGain: 1.05,
    outputGain: 1.35,
    slimSize: 0.45,
    warmthBoostDb: 1.5,
    highShelfFreqHz: 3200,
    highShelfGainDb: -1.5,
    compThresholdDb: -18,
    compRatio: 2.4,
    ecoDrive: 1.15,
    ecoLowpassHz: 5600,
    ecoUseCompressor: true,
  },
  'acoustic-guitar': {
    namModelUrl: null,
    namModelName: 'Clean Acoustic Preamp',
    irUrl: '/audio/irs/eminence.wav',
    irName: 'Warm Body / Mic IR',
    irMix: 0.42,
    inputGain: 1.0,
    outputGain: 1.35,
    warmthBoostDb: 2.0,
    highShelfFreqHz: 3200,
    highShelfGainDb: -2.0,
    compThresholdDb: -16,
    compRatio: 2.2,
    ecoDrive: 1.0,
    ecoLowpassHz: 7500,
    ecoUseCompressor: false,
  },
  bass: {
    namModelUrl: '/audio/nam/models/ampeg.nam',
    namModelName: 'Ampeg V-2 (NAM)',
    irUrl: '/audio/irs/ampeg.wav',
    irName: 'Ampeg 8x10 Cab',
    irMix: 1.0,
    inputGain: 0.95,
    outputGain: 1.25,
    warmthBoostDb: 2.5,
    highShelfFreqHz: 2400,
    highShelfGainDb: -3.5,
    compThresholdDb: -20,
    compRatio: 4.0,
    ecoDrive: 1.15,
    ecoLowpassHz: 3200,
    ecoUseCompressor: true,
  },
  'distorted-guitar': {
    namModelUrl: '/audio/nam/models/5153.nam',
    namModelName: 'EVH 5153 High-Gain (NAM)',
    irUrl: '/audio/irs/mesa.wav',
    irName: 'Mesa 4x12 OS V30',
    irMix: 1.0,
    inputGain: 1.15,
    outputGain: 1.15,
    warmthBoostDb: 1.2,
    highShelfFreqHz: 3600,
    highShelfGainDb: -2.5,
    compThresholdDb: -14,
    compRatio: 2.0,
    ecoDrive: 4.5,
    ecoLowpassHz: 4600,
    ecoUseCompressor: false,
  },
  'distorted-bass': {
    namModelUrl: '/audio/nam/models/ampeg.nam',
    namModelName: 'Ampeg V-2 Driven (NAM)',
    irUrl: '/audio/irs/ampeg.wav',
    irName: 'Ampeg 8x10 Cab',
    irMix: 1.0,
    inputGain: 1.45,
    outputGain: 1.15,
    warmthBoostDb: 2.0,
    highShelfFreqHz: 2800,
    highShelfGainDb: -3.0,
    compThresholdDb: -20,
    compRatio: 4.2,
    ecoDrive: 2.6,
    ecoLowpassHz: 3600,
    ecoUseCompressor: true,
  },
};

export interface IRealAmpChain {
  readonly input: AudioNode;
  readonly output: AudioNode;
  readonly backendName: 'nam-studio' | 'eco-ir';
  init(): Promise<void>;
  setProfile(profileId: DspProfileId): Promise<void>;
  setOutputGain(gain: number): void;
  dispose(): Promise<void>;
}

const modelJsonCache = new Map<string, string>();

async function loadCachedModelJson(url: string): Promise<string> {
  const cached = modelJsonCache.get(url);
  if (cached) return cached;
  const json = await fetchModel(url);
  modelJsonCache.set(url, json);
  return json;
}

/**
 * Studio Desktop Amp Chain powered by `neural-amp-modeler-wasm` (MIT, TONE3000):
 * Real `.nam` Neural Amp Modeler WASM SIMD128 -> Real `.wav` Cabinet `IrNode`.
 */
export class NamStudioAmpChain implements IRealAmpChain {
  public readonly backendName = 'nam-studio' as const;
  private readonly ctx: AudioContext;
  private chain: Chain | null = null;
  private ampNode: NamNode | null = null;
  private cabNode: IrNode | null = null;
  private warmthEq: BiquadFilterNode;
  private highShelfEq: BiquadFilterNode;
  private studioComp: DynamicsCompressorNode;
  private masterGain: GainNode;
  private irCache = new Map<string, AudioBuffer>();
  private currentProfile: DspProfileId | null = null;
  private disposed = false;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.warmthEq = ctx.createBiquadFilter();
    this.warmthEq.type = 'peaking';
    this.warmthEq.frequency.value = 340;
    this.warmthEq.Q.value = 0.8;
    this.warmthEq.gain.value = 2.5;

    this.highShelfEq = ctx.createBiquadFilter();
    this.highShelfEq.type = 'highshelf';
    this.highShelfEq.frequency.value = 1400;
    this.highShelfEq.gain.value = -5.0;

    this.studioComp = ctx.createDynamicsCompressor();
    this.studioComp.threshold.value = -18;
    this.studioComp.ratio.value = 2.8;
    this.studioComp.attack.value = 0.008;
    this.studioComp.release.value = 0.14;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.9;

    this.warmthEq.connect(this.highShelfEq);
    this.highShelfEq.connect(this.studioComp);
    this.studioComp.connect(this.masterGain);
  }

  public get input(): AudioNode {
    if (!this.chain) throw new Error('NamStudioAmpChain not initialized');
    return this.chain.input;
  }

  public get output(): AudioNode {
    return this.masterGain;
  }

  public async init(): Promise<void> {
    if (this.chain || this.disposed) return;

    const engine = await NamEngine.attach(this.ctx, { assetBaseUrl: NAM_ASSET_BASE_URL });
    if (this.disposed) return;

    const amp = await engine.createNode();
    if (this.disposed) {
      await amp.dispose();
      return;
    }

    const cab = new IrNode(this.ctx);
    const chain = new Chain(this.ctx, [amp, cab]);
    chain.output.connect(this.warmthEq);

    this.ampNode = amp;
    this.cabNode = cab;
    this.chain = chain;
  }

  public async setProfile(profileId: DspProfileId): Promise<void> {
    if (this.disposed || !this.ampNode || !this.cabNode || !this.chain) return;
    if (this.currentProfile === profileId) return;
    this.currentProfile = profileId;

    const rig = PROFILE_AMP_RIGS[profileId];

    // Load IR & NAM model in parallel
    const irPromise = (async () => {
      let buf = this.irCache.get(rig.irUrl);
      if (!buf) {
        buf = await fetchIr(this.ctx, rig.irUrl);
        this.irCache.set(rig.irUrl, buf);
      }
      return buf;
    })();

    const modelPromise = rig.namModelUrl
      ? loadCachedModelJson(rig.namModelUrl)
      : Promise.resolve(null);

    const [irBuf, modelJson] = await Promise.all([irPromise, modelPromise]);
    if (this.disposed || this.currentProfile !== profileId) return;

    this.cabNode.load(irBuf, { mix: rig.irMix, normalize: true });
    this.warmthEq.gain.setTargetAtTime(rig.warmthBoostDb, this.ctx.currentTime, 0.015);
    this.highShelfEq.frequency.setTargetAtTime(rig.highShelfFreqHz, this.ctx.currentTime, 0.015);
    this.highShelfEq.gain.setTargetAtTime(rig.highShelfGainDb, this.ctx.currentTime, 0.015);
    this.studioComp.threshold.setTargetAtTime(rig.compThresholdDb, this.ctx.currentTime, 0.015);
    this.studioComp.ratio.setTargetAtTime(rig.compRatio, this.ctx.currentTime, 0.015);
    if (modelJson) {
      await this.ampNode.loadModel(
        modelJson,
        rig.slimSize ? { slimSize: rig.slimSize } : undefined,
      );
      this.ampNode.inputGain.setTargetAtTime(rig.inputGain, this.ctx.currentTime, 0.015);
      this.ampNode.outputGain.setTargetAtTime(rig.outputGain, this.ctx.currentTime, 0.015);
    } else {
      await this.ampNode.unloadModel();
      this.ampNode.inputGain.setTargetAtTime(rig.inputGain, this.ctx.currentTime, 0.015);
      this.ampNode.outputGain.setTargetAtTime(rig.outputGain, this.ctx.currentTime, 0.015);
    }
  }

  public setOutputGain(gain: number): void {
    const clamped = Math.max(0, Math.min(1.5, gain));
    this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.015);
  }

  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.irCache.clear();
    try {
      this.chain?.dispose();
    } catch {
      // Ignore
    }
    try {
      await this.ampNode?.dispose();
    } catch {
      // Ignore
    }
    for (const node of [this.warmthEq, this.highShelfEq, this.studioComp, this.masterGain]) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.chain = null;
    this.ampNode = null;
    this.cabNode = null;
  }
}

function createAsymmetricTubeCurve(drive: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = Math.max(1, drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Smooth asymmetric tube saturation (adds warm even + odd harmonics)
    const biased = x * k + (k > 1.5 ? 0.08 : 0.02);
    curve[i] = Math.tanh(biased) - Math.tanh(k > 1.5 ? 0.08 : 0.02);
  }
  return curve;
}

/**
 * Lightweight Mobile / Eco Amp Chain:
 * Native WebAudio dual-filter preamp + smooth tube WaveShaper + DynamicsCompressor
 * -> Real recorded `.wav` Cabinet IR in `ConvolverNode`.
 * Works on both real-time `AudioContext` and `OfflineAudioContext` (for Video Export Studio!).
 */
export class EcoIrAmpChain implements IRealAmpChain {
  public readonly backendName = 'eco-ir' as const;
  private readonly ctx: BaseAudioContext;
  private readonly inputGain: GainNode;
  private readonly preFilter: BiquadFilterNode;
  private readonly shaper: WaveShaperNode;
  private readonly postFilter: BiquadFilterNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly convolver: ConvolverNode;
  private readonly wetGain: GainNode;
  private readonly dryGain: GainNode;
  private readonly masterGain: GainNode;
  private readonly irCache = new Map<string, AudioBuffer>();
  private currentProfile: DspProfileId | null = null;
  private disposed = false;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.inputGain = ctx.createGain();
    this.preFilter = ctx.createBiquadFilter();
    this.preFilter.type = 'peaking';
    this.preFilter.frequency.value = 950;
    this.preFilter.Q.value = 0.85;
    this.preFilter.gain.value = 2.0;

    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '2x';
    this.shaper.curve = createAsymmetricTubeCurve(1.2);

    this.postFilter = ctx.createBiquadFilter();
    this.postFilter.type = 'lowpass';
    this.postFilter.frequency.value = 5500;
    this.postFilter.Q.value = 0.72;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.12;

    this.convolver = ctx.createConvolver();
    this.convolver.normalize = true;
    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 1.0;
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0.0;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.85;

    // Wire: input -> preFilter -> shaper -> postFilter -> compressor -> (convolver/wet + dry) -> master
    this.inputGain.connect(this.preFilter);
    this.preFilter.connect(this.shaper);
    this.shaper.connect(this.postFilter);
    this.postFilter.connect(this.compressor);
    this.compressor.connect(this.convolver);
    this.convolver.connect(this.wetGain);
    this.wetGain.connect(this.masterGain);
    this.compressor.connect(this.dryGain);
    this.dryGain.connect(this.masterGain);
  }

  public get input(): AudioNode {
    return this.inputGain;
  }

  public get output(): AudioNode {
    return this.masterGain;
  }

  public async init(): Promise<void> {
    // Native WebAudio nodes are synchronously ready
  }

  public async setProfile(profileId: DspProfileId): Promise<void> {
    if (this.disposed || this.currentProfile === profileId) return;
    this.currentProfile = profileId;

    const rig = PROFILE_AMP_RIGS[profileId];
    this.inputGain.gain.value = rig.inputGain;
    this.shaper.curve = createAsymmetricTubeCurve(rig.ecoDrive);
    this.postFilter.frequency.value = rig.ecoLowpassHz;
    this.compressor.ratio.value = rig.ecoUseCompressor ? 4.5 : 1.6;
    this.compressor.threshold.value = rig.ecoUseCompressor ? -20 : -12;
    this.wetGain.gain.value = rig.irMix * rig.outputGain;
    this.dryGain.gain.value = (1 - rig.irMix) * rig.outputGain;

    let irBuf = this.irCache.get(rig.irUrl);
    if (!irBuf) {
      try {
        const res = await fetch(rig.irUrl);
        if (res.ok) {
          const arr = await res.arrayBuffer();
          irBuf = await this.ctx.decodeAudioData(arr);
          this.irCache.set(rig.irUrl, irBuf);
        }
      } catch {
        // Keep dry fallback if IR fetch fails
      }
    }
    if (irBuf && !this.disposed && this.currentProfile === profileId) {
      this.convolver.buffer = irBuf;
    }
  }

  public setOutputGain(gain: number): void {
    const clamped = Math.max(0, Math.min(1.5, gain));
    this.masterGain.gain.value = clamped;
  }

  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.irCache.clear();
    for (const node of [
      this.inputGain,
      this.preFilter,
      this.shaper,
      this.postFilter,
      this.compressor,
      this.convolver,
      this.wetGain,
      this.dryGain,
      this.masterGain,
    ]) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
  }
}
