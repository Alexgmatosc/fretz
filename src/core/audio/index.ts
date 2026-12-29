export { AudioEngineManager } from './AudioEngineManager';
export {
  DSP_PROFILES,
  computeLowPass,
  computePeakingEq,
  detectDspProfile,
  getDspProfileConfig,
  getDspProfileMeta,
} from './DspProfileSelector';
export { FallbackSynth } from './FallbackSynth';
export {
  HybridWasmAudioEngine,
  detectAudioCapabilities,
  DSP_WORKLET_URL,
  SAMPLE_MANIFEST_URL,
  WASM_KERNEL_URL,
} from './HybridWasmAudioEngine';
export {
  UPOLS_BLOCK_LEN,
  UPOLS_FFT_SIZE,
  UPOLS_IR_LENGTH,
  UPOLS_NUM_PARTITIONS,
  buildTwiddleTables,
  generateImpulseResponse,
  getCachedIrPartitions,
  radix2Fft,
} from './ImpulseResponseBank';
export {
  DEFAULT_SAMPLE_MANIFEST,
  MultiLayerSampleBank,
  buildSampleKey,
  classifyFretZone,
  classifyVelocityLayer,
  midiToFrequency,
  synthesizeDryPluckSample,
} from './MultiLayerSampleBank';
export {
  EcoIrAmpChain,
  NAM_ASSET_BASE_URL,
  NamStudioAmpChain,
  PROFILE_AMP_RIGS,
  type IRealAmpChain,
  type ProfileAmpRig,
} from './RealAmpChain';
export {
  RealGuitarAudioEngine,
  renderGuitarTrackOfflinePcm,
  type RealAmpBackend,
} from './RealGuitarAudioEngine';
export {
  GEOFFS_DI_MANIFEST_URL,
  RealGuitarDiSampler,
  dbToLinear,
  selectBestDiSample,
  type DiArticulation,
  type DiSampleEntry,
  type DiSampleManifest,
  type DiVelocityLayer,
  type SelectedDiSample,
} from './RealGuitarDiSampler';
export type {
  AudioCapabilities,
  AudioEngineMode,
  AudioEngineSnapshot,
  AudioEngineStatus,
  AudioEngineTelemetry,
  BiquadCoeffs,
  DspProfileConfig,
  DspProfileId,
  DspProfileOverride,
  FretZone,
  IAudioEngine,
  ImpulseResponseId,
  MultibandBassParams,
  SampleInstrumentFamily,
  SamplePackManifest,
  VelocityLayer,
  WaveshaperParams,
} from './types';
