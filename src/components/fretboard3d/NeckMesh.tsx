import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { getStringRadius } from '../../core/music/TuningHelper';
import {
  TOTAL_FRETS,
  getFretCenterX,
  getFretWireX,
  getNeckLength,
  getNeckWidth,
  getStringZ,
} from './fretboardGeometry';
import {
  createSunburstBodyTexture,
  createWoodGrainTexture,
  type InstrumentPreset,
} from './instrumentPresets';

const SINGLE_INLAY_FRETS = [3, 5, 7, 9, 15, 17, 19, 21];
const DOUBLE_INLAY_FRETS = [12];

interface NeckMeshProps {
  stringCount: number;
  preset: InstrumentPreset;
}

interface TunerSpec {
  postX: number;
  postZ: number;
  nutZ: number;
  radius: number;
  color: string;
}

function HeadstockString({
  start,
  end,
  radius,
  color,
}: {
  start: [number, number, number];
  end: [number, number, number];
  radius: number;
  color: string;
}) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(...start);
    const b = new THREE.Vector3(...end);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize(),
    );
    return { position: mid, quaternion: quat, length: len };
  }, [start, end]);

  return (
    <mesh position={position} quaternion={quaternion}>
      <cylinderGeometry args={[radius, radius, length, 8]} />
      <meshStandardMaterial color={color} roughness={0.25} metalness={0.85} />
    </mesh>
  );
}

/**
 * Builds sculpted 3D headstock shapes:
 * - `ltd-inline`: sleek pointed ESP LTD TE-200 headstock
 * - `pbass-inline`: iconic rounded Fender Precision Bass headstock
 */
function createHeadstockShape(
  style: InstrumentPreset['headstockStyle'],
  neckWidth: number,
): THREE.Shape {
  const half = neckWidth * 0.5;
  const s = new THREE.Shape();

  if (style === 'ltd-inline') {
    s.moveTo(0, half);
    s.lineTo(-0.45, half + 0.35);
    s.lineTo(-2.75, half + 0.05);
    s.bezierCurveTo(-3.35, -0.05, -3.55, -0.45, -3.15, -half - 0.12);
    s.bezierCurveTo(-2.3, -half - 0.28, -1.25, -half - 0.1, -0.4, -half);
    s.lineTo(0, -half);
    s.closePath();
    return s;
  }

  // Fender Precision Bass rounded bulb headstock
  s.moveTo(0, half);
  s.bezierCurveTo(-0.35, half + 0.42, -1.35, half + 0.45, -2.55, half + 0.42);
  s.bezierCurveTo(-3.55, half + 0.38, -3.95, -0.1, -3.55, -half - 0.25);
  s.bezierCurveTo(-2.95, -half - 0.55, -2.15, -half - 0.12, -1.45, -half - 0.05);
  s.bezierCurveTo(-0.85, -half, -0.4, -half - 0.18, 0, -half);
  s.closePath();
  return s;
}

export function NeckMesh({ stringCount, preset }: NeckMeshProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const neckLength = useMemo(() => getNeckLength(), []);
  const neckWidth = useMemo(() => getNeckWidth(count), [count]);

  const woodTexture = useMemo(
    () => createWoodGrainTexture(preset.fretboardBase, preset.fretboardGrain),
    [preset.fretboardBase, preset.fretboardGrain],
  );

  const headstockSunburstTexture = useMemo(
    () =>
      preset.headstockSunburst
        ? createSunburstBodyTexture(preset.sunburstCenter, preset.sunburstMid, preset.sunburstEdge)
        : null,
    [preset.headstockSunburst, preset.sunburstCenter, preset.sunburstMid, preset.sunburstEdge],
  );

  const headstockGeometry = useMemo(() => {
    const shape = createHeadstockShape(preset.headstockStyle, neckWidth);
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    geom.rotateX(Math.PI * 0.5);
    geom.computeBoundingBox();
    if (geom.boundingBox) {
      const box = geom.boundingBox;
      const pos = geom.attributes.position;
      const uv = geom.attributes.uv;
      if (pos && uv) {
        const spanX = Math.max(0.001, box.max.x - box.min.x);
        const spanZ = Math.max(0.001, box.max.z - box.min.z);
        for (let i = 0; i < pos.count; i++) {
          uv.setXY(i, (pos.getX(i) - box.min.x) / spanX, (pos.getZ(i) - box.min.z) / spanZ);
        }
        uv.needsUpdate = true;
      }
    }
    return geom;
  }, [preset.headstockStyle, neckWidth]);

  useEffect(() => {
    return () => {
      woodTexture.dispose();
      headstockSunburstTexture?.dispose();
      headstockGeometry.dispose();
    };
  }, [woodTexture, headstockSunburstTexture, headstockGeometry]);

  const fretWires = useMemo(
    () => Array.from({ length: TOTAL_FRETS }, (_, idx) => getFretWireX(idx + 1)),
    [],
  );

  const strings = useMemo(
    () =>
      Array.from({ length: count }, (_, idx) => {
        const isWound = preset.isBassModel || idx >= count - 3;
        return {
          index: idx,
          z: getStringZ(idx, count),
          radius: getStringRadius(idx, count, preset.isBassModel),
          color: isWound ? preset.woundStringColor : preset.plainStringColor,
        };
      }),
    [count, preset.isBassModel, preset.plainStringColor, preset.woundStringColor],
  );

  // Inline tuners along the low-E (+Z) edge (exact match to both LTD TE-200 & Fender P-Bass)
  const tuners: TunerSpec[] = useMemo(() => {
    const startX = preset.isBassModel ? -0.78 : -0.68;
    const endX = preset.isBassModel ? -3.05 : -2.65;
    return strings.map((s, idx) => {
      // Highest string (idx 0) travels furthest down the headstock; lowest string (count-1) is closest to nut
      const t = count > 1 ? 1 - idx / (count - 1) : 0;
      const postX = startX + t * (endX - startX);
      const postZ = neckWidth * 0.5 + (preset.isBassModel ? 0.08 : 0.04);
      return {
        postX,
        postZ,
        nutZ: s.z,
        radius: s.radius,
        color: s.color,
      };
    });
  }, [count, neckWidth, preset.isBassModel, strings]);

  return (
    <group>
      {/* Maple neck backing */}
      <mesh position={[neckLength * 0.5 - 0.05, -0.19, 0]} receiveShadow>
        <boxGeometry args={[neckLength + 0.2, 0.21, neckWidth + 0.06]} />
        <meshStandardMaterial color={preset.neckBackColor} roughness={0.5} metalness={0.04} />
      </mesh>

      {/* Roasted Jatoba / Rosewood Fretboard */}
      <mesh position={[neckLength * 0.5 - 0.05, -0.04, 0]} receiveShadow>
        <boxGeometry args={[neckLength + 0.2, 0.09, neckWidth]} />
        <meshStandardMaterial map={woodTexture} roughness={0.46} metalness={0.05} />
      </mesh>

      {/* Sculpted 3D Headstock */}
      <group position={[-0.04, -0.02, 0]} rotation={[0, 0, 0.06]}>
        <mesh geometry={headstockGeometry} castShadow receiveShadow>
          {headstockSunburstTexture ? (
            <meshStandardMaterial map={headstockSunburstTexture} roughness={0.22} metalness={0.1} />
          ) : (
            <meshStandardMaterial color={preset.headstockColor} roughness={0.35} metalness={0.05} />
          )}
        </mesh>

        {/* Truss rod cover / walnut plug */}
        <mesh position={[-0.38, 0.012, 0]}>
          <boxGeometry args={[0.42, 0.02, 0.24]} />
          <meshStandardMaterial color="#18120e" roughness={0.35} />
        </mesh>

        {/* Tuning posts, bushings, cloverleaf/black keys & headstock strings */}
        {tuners.map((tuner, idx) => {
          const pegOutZ = tuner.postZ + (preset.isBassModel ? 0.52 : 0.34);
          const pegMidZ = (pegOutZ + tuner.postZ) * 0.5;
          const pegLength = Math.abs(pegOutZ - tuner.postZ);

          return (
            <group key={idx}>
              <mesh position={[tuner.postX, 0.025, tuner.postZ]}>
                <cylinderGeometry args={[0.095, 0.11, 0.04, 6]} />
                <meshStandardMaterial color={preset.tunerColor} roughness={0.2} metalness={0.9} />
              </mesh>

              <mesh position={[tuner.postX, 0.12, tuner.postZ]} castShadow>
                <cylinderGeometry args={[0.055, 0.055, 0.2, 14]} />
                <meshStandardMaterial color={preset.tunerColor} roughness={0.2} metalness={0.92} />
              </mesh>

              <mesh position={[tuner.postX, 0.105, tuner.postZ]}>
                <cylinderGeometry args={[0.072, 0.072, 0.055, 14]} />
                <meshStandardMaterial color={tuner.color} roughness={0.35} metalness={0.8} />
              </mesh>

              <mesh position={[tuner.postX, -0.06, pegMidZ]} rotation={[Math.PI * 0.5, 0, 0]}>
                <cylinderGeometry args={[0.036, 0.036, pegLength, 10]} />
                <meshStandardMaterial color={preset.tunerColor} roughness={0.22} metalness={0.88} />
              </mesh>

              {preset.isBassModel ? (
                /* Oversized Chrome Cloverleaf P-Bass Tuning Key */
                <group position={[tuner.postX, -0.06, pegOutZ + 0.14]}>
                  <mesh scale={[1.3, 0.28, 1.15]} castShadow>
                    <sphereGeometry args={[0.21, 14, 14]} />
                    <meshStandardMaterial
                      color={preset.tunerButtonColor}
                      roughness={0.15}
                      metalness={0.95}
                    />
                  </mesh>
                  <mesh position={[0.16, 0, 0.06]} scale={[0.75, 0.28, 0.75]}>
                    <sphereGeometry args={[0.15, 12, 12]} />
                    <meshStandardMaterial
                      color={preset.tunerButtonColor}
                      roughness={0.15}
                      metalness={0.95}
                    />
                  </mesh>
                  <mesh position={[-0.16, 0, 0.06]} scale={[0.75, 0.28, 0.75]}>
                    <sphereGeometry args={[0.15, 12, 12]} />
                    <meshStandardMaterial
                      color={preset.tunerButtonColor}
                      roughness={0.15}
                      metalness={0.95}
                    />
                  </mesh>
                </group>
              ) : (
                /* Sleek Black LTD Tuning Key */
                <mesh
                  position={[tuner.postX, -0.06, pegOutZ + 0.08]}
                  scale={[0.92, 0.36, 0.62]}
                  castShadow
                >
                  <sphereGeometry args={[0.175, 14, 14]} />
                  <meshStandardMaterial
                    color={preset.tunerButtonColor}
                    roughness={0.25}
                    metalness={0.78}
                  />
                </mesh>
              )}

              <HeadstockString
                start={[0.04, 0.095, tuner.nutZ]}
                end={[tuner.postX, 0.115, tuner.postZ]}
                radius={tuner.radius}
                color={tuner.color}
              />
            </group>
          );
        })}
      </group>

      {/* Nut */}
      <mesh position={[0, 0.036, 0]} castShadow>
        <boxGeometry args={[0.12, 0.095, neckWidth + 0.02]} />
        <meshStandardMaterial color={preset.nutColor} roughness={0.32} metalness={0.05} />
      </mesh>

      {/* Metallic fret wires */}
      {fretWires.map((x, idx) => (
        <mesh key={idx} position={[x, 0.015, 0]} rotation={[Math.PI * 0.5, 0, 0]} castShadow>
          <cylinderGeometry args={[0.021, 0.021, neckWidth, 12]} />
          <meshStandardMaterial color={preset.fretWireColor} roughness={0.18} metalness={0.9} />
        </mesh>
      ))}

      {/* Dot Inlays (Offset toward low-E on LTD TE-200; centered on Fender P-Bass) */}
      {SINGLE_INLAY_FRETS.map((fret) => (
        <mesh
          key={fret}
          position={[getFretCenterX(fret), 0.006, preset.inlayOffsetZ]}
          rotation={[-Math.PI * 0.5, 0, 0]}
        >
          <circleGeometry args={[0.075, 18]} />
          <meshStandardMaterial color={preset.inlayColor} roughness={0.2} metalness={0.2} />
        </mesh>
      ))}

      {DOUBLE_INLAY_FRETS.map((fret) => {
        const x = getFretCenterX(fret);
        const offsetZ = neckWidth * 0.24;
        return (
          <group key={fret}>
            <mesh position={[x, 0.006, -offsetZ]} rotation={[-Math.PI * 0.5, 0, 0]}>
              <circleGeometry args={[0.075, 18]} />
              <meshStandardMaterial color={preset.inlayColor} roughness={0.2} metalness={0.2} />
            </mesh>
            <mesh position={[x, 0.006, offsetZ]} rotation={[-Math.PI * 0.5, 0, 0]}>
              <circleGeometry args={[0.075, 18]} />
              <meshStandardMaterial color={preset.inlayColor} roughness={0.2} metalness={0.2} />
            </mesh>
          </group>
        );
      })}

      {/* DynamicStrings renders the interactive glowing/bending strings from nut to bridge */}
    </group>
  );
}
