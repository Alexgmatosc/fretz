import { useEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import type { InstrumentModelId } from './instrumentPresets';

const STRAT_RED_GLB_URL = '/models/strat-red.glb';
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

function StratRedGlb() {
  const { scene } = useGLTF(STRAT_RED_GLB_URL, false, true);

  useEffect(() => {
    scene.traverse((obj) => {
      // Hide static GLB strings so DynamicStrings provides real-time glow & physical bending
      const name = obj.name.toLowerCase();
      if (name.includes('strings_1_3') || name.includes('srtrings_4_6')) {
        obj.visible = false;
      }
    });
  }, [scene]);

  return (
    <group rotation={[0, 0, NECK_SLOPE_RAD]}>
      <primitive
        object={scene}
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

/**
 * Lazy-loaded Meshopt-compressed 3D 4-string Jazz Bass model.
 * Vertices are pre-aligned directly to Fretz's coordinate space during STL→GLB conversion:
 * - Nut at X = 0, Bridge at X = +21.5, Fretboard surface at Y = 0, Neck center at Z = 0
 * - Static STL strings stripped so DynamicStrings renders cleanly on all 4 strings.
 */
function JazzBassGlb() {
  const { scene } = useGLTF(JAZZ_BASS_GLB_URL, false, true);
  return <primitive object={scene} />;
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
  return <StratRedGlb />;
}
