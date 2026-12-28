import { useEffect } from 'react';
import { useGLTF } from '@react-three/drei';

const STRAT_RED_GLB_URL = '/models/strat-red.glb';

/**
 * Exact mathematically derived alignment constants from the GLB vertex buffers:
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

/**
 * Lazy-loaded Meshopt-compressed 3D Red Stratocaster model.
 * - Loaded strictly on demand when `instrumentModel === 'strat-red-glb'` (no eager preload).
 * - Uses the cached GLTF scene directly without cloning geometry/materials on every mount
 *   so repeatedly toggling between Red Strat 3D, LTD TE-200, and P-Bass accumulates zero GPU leaks.
 */
export function GlbGuitarModel() {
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
