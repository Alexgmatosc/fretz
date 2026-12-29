import { useEffect } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { createWoodGrainTexture, type InstrumentModelId } from './instrumentPresets';

const STRAT_RED_GLB_URL = '/models/strat-red.glb';
const ACOUSTIC_GUITAR_GLB_URL = '/models/acoustic-guitar.glb';
const JAZZ_BASS_GLB_URL = '/models/jazz-bass.glb';

/**
 * Exact mathematically derived alignment constants from the Stratocaster GLB vertex buffers:
 * - Raw nut X = 1.00035, fret 12 X = 0.0194 -> scale = 21.5 / (2 * (1.00035 - 0.0194)) = 10.958
 * - Raw nut Y midpoint = 0.01557, nut top Z = 0.06918
 * - Neck pitch slope along X-Z = 1.068 deg (0.01864 rad)
 * - Rotation `[Math.PI / 2, Math.PI, 0]` maps GLB (-X, +Z, +Y) -> Fretz (+X, +Y, +Z)
 */
const GLB_SCALE = 10.958;
const NUT_X_RAW = 1.00035;
const NUT_Y_MID_RAW = 0.01557;
const NUT_Z_TOP_RAW = 0.06918;
const NECK_SLOPE_RAD = -0.01864;

function hideStratStaticStringsOnce(scene: THREE.Object3D): void {
  if (scene.userData.stratStringsHidden) return;
  scene.traverse((obj) => {
    // Hide static GLB strings so DynamicStrings provides real-time glow & physical bending
    const name = obj.name.toLowerCase();
    if (name.includes('strings_1_3') || name.includes('srtrings_4_6')) {
      obj.visible = false;
    }
  });
  scene.userData.stratStringsHidden = true;
}

function StratRedGlb() {
  const { scene } = useGLTF(STRAT_RED_GLB_URL, false, true);

  useEffect(() => {
    hideStratStaticStringsOnce(scene);
  }, [scene]);

  return (
    <group rotation={[0, 0, NECK_SLOPE_RAD]}>
      <primitive
        object={scene}
        dispose={null}
        scale={GLB_SCALE}
        rotation={[Math.PI / 2, Math.PI, 0]}
        position={[
          NUT_X_RAW * GLB_SCALE,
          -NUT_Z_TOP_RAW * GLB_SCALE + 0.008,
          -NUT_Y_MID_RAW * GLB_SCALE,
        ]}
      />
    </group>
  );
}

function createSpruceTopTexture(): THREE.CanvasTexture {
  const width = 512;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Warm honey Sitka Spruce base with subtle vintage amber vignette toward the edges
    const grad = ctx.createRadialGradient(
      width * 0.45,
      height * 0.5,
      width * 0.08,
      width * 0.5,
      height * 0.5,
      width * 0.62,
    );
    grad.addColorStop(0.0, '#f3d19c');
    grad.addColorStop(0.62, '#dca661');
    grad.addColorStop(1.0, '#9a5d29');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Fine tight horizontal Sitka spruce grain lines (parallel to strings)
    for (let i = 0; i < 240; i++) {
      const y = (i / 240) * height;
      const alpha = 0.06 + ((i * 37) % 10) * 0.016;
      ctx.strokeStyle = i % 3 === 0 ? '#7c4316' : '#b87634';
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 0.7 + ((i * 19) % 4) * 0.35;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 32; x <= width; x += 32) {
        ctx.lineTo(x, y + Math.sin((x / width) * Math.PI * 2 + i * 0.3) * 0.9);
      }
      ctx.stroke();
    }

    // Subtle bookmatched center seam + cross-grain silking
    ctx.globalAlpha = 0.14;
    ctx.strokeStyle = '#6c3810';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, height * 0.5);
    ctx.lineTo(width, height * 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTortoiseTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#240905';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 95; i++) {
      const x = ((i * 73) % 240) + 8;
      const y = ((i * 137) % 240) + 8;
      const rx = 10 + ((i * 19) % 22);
      const ry = 6 + ((i * 29) % 16);
      ctx.fillStyle = i % 3 === 0 ? '#7c2810' : i % 2 === 0 ? '#a84418' : '#431108';
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, (i * 0.7) % Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface AcousticTextureSet {
  spruce: THREE.CanvasTexture;
  rosewood: THREE.CanvasTexture;
  mahogany: THREE.CanvasTexture;
  tortoise: THREE.CanvasTexture;
}

// Cached alongside the `useGLTF` scene so toggling instruments never disposes textures still bound to the cached GLTF
let cachedAcousticTextures: AcousticTextureSet | null = null;
function getAcousticTextures(): AcousticTextureSet {
  if (!cachedAcousticTextures) {
    cachedAcousticTextures = {
      spruce: createSpruceTopTexture(),
      rosewood: createWoodGrainTexture('#3a2013', '#1a0c06'),
      mahogany: createWoodGrainTexture('#5c2914', '#2e1106'),
      tortoise: createTortoiseTexture(),
    };
  }
  return cachedAcousticTextures;
}

function applyAcousticTexturesOnce(scene: THREE.Object3D): void {
  // Run once per cached GLTF scene to avoid redundant traversals & WebGL shader recompilations
  if (scene.userData.acousticPolished) return;
  const textures = getAcousticTextures();
  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (!(mat instanceof THREE.MeshStandardMaterial)) return;
    mat.side = THREE.DoubleSide;
    if (mat.name === 'Top_SitkaSpruce') {
      mat.map = textures.spruce;
      mat.color.set('#ffffff');
      mat.roughness = 0.28;
      mat.metalness = 0.02;
      mat.needsUpdate = true;
    } else if (mat.name === 'Fretboard_Rosewood') {
      mat.map = textures.rosewood;
      mat.color.set('#ffffff');
      mat.roughness = 0.52;
      mat.needsUpdate = true;
    } else if (mat.name === 'Body_Mahogany' || mat.name === 'Neck_SatinMahogany') {
      mat.map = textures.mahogany;
      mat.color.set('#ffffff');
      mat.roughness = mat.name === 'Body_Mahogany' ? 0.28 : 0.44;
      mat.needsUpdate = true;
    } else if (mat.name === 'Pickguard_Tortoise') {
      mat.map = textures.tortoise;
      mat.color.set('#ffffff');
      mat.roughness = 0.2;
      mat.needsUpdate = true;
    }
  });
  scene.userData.acousticPolished = true;
}

/**
 * Lazy-loaded Meshopt-compressed 3D 6-string Acoustic Guitar model.
 * Pre-leveled and pre-aligned to Fretz coordinates (nut X=0, bridge X=21.5, fretboard Y=0)
 * with all 20 fret wires snapped to exact 12th-root-of-2 positions and procedural wood textures.
 */
function AcousticGuitarGlb() {
  const { scene } = useGLTF(ACOUSTIC_GUITAR_GLB_URL, false, true);

  useEffect(() => {
    applyAcousticTexturesOnce(scene);
  }, [scene]);

  return (
    <group>
      <primitive object={scene} visible dispose={null} />
    </group>
  );
}

/**
 * Lazy-loaded Meshopt-compressed 3D 4-string Jazz Bass model.
 * Vertices are pre-aligned directly to Fretz's coordinate space during STL→GLB conversion:
 * - Nut at X = 0, Bridge at X = +21.5, Fretboard surface at Y = 0, Neck center at Z = 0
 * - Static STL strings stripped so DynamicStrings renders cleanly on all 4 strings.
 */
function JazzBassGlb() {
  const { scene } = useGLTF(JAZZ_BASS_GLB_URL, false, true);

  return (
    <group>
      <primitive object={scene} visible dispose={null} />
    </group>
  );
}

interface GlbGuitarModelProps {
  modelId?: InstrumentModelId;
}

/**
 * Lazy-loaded Meshopt-compressed 3D GLB instrument wrapper.
 * Only loads the requested model on demand (no eager preload, zero geometry cloning).
 */
export function GlbGuitarModel({ modelId = 'strat-red-glb' }: GlbGuitarModelProps) {
  if (modelId === 'jazz-bass-glb') {
    return <JazzBassGlb />;
  }
  if (modelId === 'acoustic-guitar-glb') {
    return <AcousticGuitarGlb />;
  }
  return <StratRedGlb />;
}
