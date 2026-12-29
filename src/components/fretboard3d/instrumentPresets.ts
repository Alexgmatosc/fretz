import * as THREE from 'three';

export type InstrumentModelId =
  'strat-red-glb' | 'acoustic-guitar-glb' | 'ltd-te200' | 'jazz-bass-glb' | 'fender-pbass';
export type CameraPresetId = 'focus' | 'pov' | 'instrument' | 'topdown';

export interface InstrumentPreset {
  id: InstrumentModelId;
  label: string;
  shortLabel: string;
  isGlbModel?: boolean;
  /** Fixed string count supported by a 3D GLB model (e.g., 6 for Strat, 4 for Jazz Bass). */
  glbStringCount?: number;
  bodyStyle: 'tele-hh' | 'pbass';
  sunburstCenter: string;
  sunburstMid: string;
  sunburstEdge: string;
  pickguardColor: string;
  pickguardBevelColor: string;
  fretboardBase: string;
  fretboardGrain: string;
  neckBackColor: string;
  headstockColor: string;
  headstockSunburst: boolean;
  headstockStyle: 'ltd-inline' | 'pbass-inline';
  tunerColor: string;
  tunerButtonColor: string;
  inlayOffsetZ: number;
  inlayColor: string;
  nutColor: string;
  woundStringColor: string;
  plainStringColor: string;
  fretWireColor: string;
  backdropColor: string;
  ambientTint: string;
  isBassModel: boolean;
}

export const INSTRUMENT_PRESETS: Record<InstrumentModelId, InstrumentPreset> = {
  'strat-red-glb': {
    id: 'strat-red-glb',
    label: 'Red Stratocaster (3D GLB)',
    shortLabel: 'Red Strat 3D',
    isGlbModel: true,
    glbStringCount: 6,
    bodyStyle: 'tele-hh',
    sunburstCenter: '#dc2626',
    sunburstMid: '#991b1b',
    sunburstEdge: '#450a0a',
    pickguardColor: '#f8fafc',
    pickguardBevelColor: '#e2e8f0',
    fretboardBase: '#4b2d1e',
    fretboardGrain: '#2b160d',
    neckBackColor: '#d8b077',
    headstockColor: '#d8b077',
    headstockSunburst: false,
    headstockStyle: 'ltd-inline',
    tunerColor: '#e2e8f0',
    tunerButtonColor: '#f1f5f9',
    inlayOffsetZ: 0,
    inlayColor: '#f1f5f9',
    nutColor: '#f8fafc',
    woundStringColor: '#cbd5e1',
    plainStringColor: '#f1f5f9',
    fretWireColor: '#e2e8f0',
    backdropColor: '#0e1015',
    ambientTint: '#ef4444',
    isBassModel: false,
  },
  'acoustic-guitar-glb': {
    id: 'acoustic-guitar-glb',
    label: 'Acoustic Dreadnought Spruce (3D GLB)',
    shortLabel: 'Acoustic 3D',
    isGlbModel: true,
    glbStringCount: 6,
    bodyStyle: 'tele-hh',
    sunburstCenter: '#d9a462',
    sunburstMid: '#7c3f1c',
    sunburstEdge: '#2b1308',
    pickguardColor: '#3b150c',
    pickguardBevelColor: '#e2e8f0',
    fretboardBase: '#2d180e',
    fretboardGrain: '#1a0c06',
    neckBackColor: '#6b341a',
    headstockColor: '#5c2a16',
    headstockSunburst: false,
    headstockStyle: 'ltd-inline',
    tunerColor: '#e5c98b',
    tunerButtonColor: '#f3e3b8',
    inlayOffsetZ: 0,
    inlayColor: '#f5efe0',
    nutColor: '#f5efe0',
    woundStringColor: '#d9a462',
    plainStringColor: '#f3e3c2',
    fretWireColor: '#e5e7eb',
    backdropColor: '#120e0b',
    ambientTint: '#f59e0b',
    isBassModel: false,
  },
  'ltd-te200': {
    id: 'ltd-te200',
    label: 'ESP LTD TE-200 Tobacco Sunburst',
    shortLabel: 'LTD TE-200',
    bodyStyle: 'tele-hh',
    sunburstCenter: '#f59e0b',
    sunburstMid: '#9a2a0f',
    sunburstEdge: '#120a07',
    pickguardColor: '#111216',
    pickguardBevelColor: '#e2e8f0',
    fretboardBase: '#4b2d1e',
    fretboardGrain: '#2b160d',
    neckBackColor: '#cfa370',
    headstockColor: '#1a0e09',
    headstockSunburst: true,
    headstockStyle: 'ltd-inline',
    tunerColor: '#27272a',
    tunerButtonColor: '#18181b',
    inlayOffsetZ: 0.22,
    inlayColor: '#e2e8f0',
    nutColor: '#18181b',
    woundStringColor: '#cbd5e1',
    plainStringColor: '#f1f5f9',
    fretWireColor: '#e2e8f0',
    backdropColor: '#0b0f19',
    ambientTint: '#f59e0b',
    isBassModel: false,
  },
  'jazz-bass-glb': {
    id: 'jazz-bass-glb',
    label: 'Jazz Bass Sunburst (3D GLB)',
    shortLabel: 'Jazz Bass 3D',
    isGlbModel: true,
    glbStringCount: 4,
    bodyStyle: 'pbass',
    sunburstCenter: '#f09c1e',
    sunburstMid: '#8f1d14',
    sunburstEdge: '#0d0908',
    pickguardColor: '#5c1c14',
    pickguardBevelColor: '#f1f5f9',
    fretboardBase: '#3b2316',
    fretboardGrain: '#22120a',
    neckBackColor: '#e0b77c',
    headstockColor: '#e3bb80',
    headstockSunburst: false,
    headstockStyle: 'pbass-inline',
    tunerColor: '#e2e8f0',
    tunerButtonColor: '#f1f5f9',
    inlayOffsetZ: 0,
    inlayColor: '#f8fafc',
    nutColor: '#f5efe0',
    woundStringColor: '#cbd5e1',
    plainStringColor: '#e2e8f0',
    fretWireColor: '#e5e7eb',
    backdropColor: '#09111d',
    ambientTint: '#38bdf8',
    isBassModel: true,
  },
  'fender-pbass': {
    id: 'fender-pbass',
    label: 'Fender Precision Bass Sunburst',
    shortLabel: 'Fender P-Bass',
    bodyStyle: 'pbass',
    sunburstCenter: '#f09c1e',
    sunburstMid: '#8f1d14',
    sunburstEdge: '#0d0908',
    pickguardColor: '#0f1014',
    pickguardBevelColor: '#f1f5f9',
    fretboardBase: '#4d2e1f',
    fretboardGrain: '#2e180e',
    neckBackColor: '#e0b77c',
    headstockColor: '#e3bb80',
    headstockSunburst: false,
    headstockStyle: 'pbass-inline',
    tunerColor: '#e2e8f0',
    tunerButtonColor: '#f1f5f9',
    inlayOffsetZ: 0,
    inlayColor: '#f8fafc',
    nutColor: '#f8f2e7',
    woundStringColor: '#cbd5e1',
    plainStringColor: '#e2e8f0',
    fretWireColor: '#e5e7eb',
    backdropColor: '#09111d',
    ambientTint: '#38bdf8',
    isBassModel: true,
  },
};

export const INSTRUMENT_PRESET_LIST: InstrumentPreset[] = Object.values(INSTRUMENT_PRESETS);

/**
 * Resolves the effective instrument model for the active track string count.
 * Fixed-string GLB models (6-str Strat, 4-str Jazz Bass) fall back cleanly to
 * their parametric counterpart when the track uses a different string count.
 */
export function resolveEffectiveInstrumentModel(
  modelId: InstrumentModelId,
  stringCount: number,
): InstrumentModelId {
  const preset = INSTRUMENT_PRESETS[modelId];
  if (preset.isGlbModel && preset.glbStringCount && preset.glbStringCount !== stringCount) {
    return preset.isBassModel ? 'fender-pbass' : 'ltd-te200';
  }
  return modelId;
}

/**
 * Generates a realistic horizontal roasted-jatoba / rosewood fretboard CanvasTexture.
 */
export function createWoodGrainTexture(baseHex: string, grainHex: string): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, width, height);

    for (let i = 0; i < 180; i++) {
      const y = (i / 180) * height;
      const thickness = 0.8 + ((i * 37) % 10) * 0.22;
      const alpha = 0.08 + ((i * 53) % 10) * 0.025;
      ctx.strokeStyle = grainHex;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(0, y);
      const waveAmp = 1.4 + ((i * 19) % 5);
      const phase = (i * 0.7) % (Math.PI * 2);
      for (let x = 32; x <= width; x += 32) {
        ctx.lineTo(x, y + Math.sin((x / width) * Math.PI * 2 + phase) * waveAmp);
      }
      ctx.stroke();
    }

    ctx.globalAlpha = 0.1;
    ctx.fillStyle = grainHex;
    for (let i = 0; i < 480; i++) {
      const x = (i * 97) % width;
      const y = (i * 61) % height;
      const len = 4 + ((i * 13) % 16);
      ctx.fillRect(x, y, len, 1);
    }
    ctx.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Generates a bright, authentic 3-tone Tobacco Sunburst CanvasTexture
 * with a wide golden-amber center, warm mahogany-red mid band, and crisp dark outer rim.
 */
export function createSunburstBodyTexture(
  centerHex: string,
  midHex: string,
  edgeHex: string,
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = edgeHex;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(size * 0.54, size * 0.5);
    ctx.scale(1.12, 0.94);
    const grad = ctx.createRadialGradient(0, 0, size * 0.08, 0, 0, size * 0.49);
    grad.addColorStop(0.0, '#fbbf24');
    grad.addColorStop(0.54, centerHex);
    grad.addColorStop(0.76, midHex);
    grad.addColorStop(0.92, edgeHex);
    grad.addColorStop(1.0, edgeHex);
    ctx.fillStyle = grad;
    ctx.fillRect(-size, -size, size * 2, size * 2);
    ctx.restore();

    // Subtle ash/alder wood grain under gloss lacquer
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = '#5c2108';
    for (let i = 0; i < 160; i++) {
      const y = (i / 160) * size;
      ctx.lineWidth = 1.0 + (i % 3) * 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 32; x <= size; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.025 + i * 0.4) * 2.4);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
