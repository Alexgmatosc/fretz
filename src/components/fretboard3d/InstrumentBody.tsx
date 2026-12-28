import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { getBridgeX, getNeckLength, getNeckWidth } from './fretboardGeometry';
import { createSunburstBodyTexture, type InstrumentPreset } from './instrumentPresets';

interface InstrumentBodyProps {
  stringCount: number;
  preset: InstrumentPreset;
}

/**
 * Maps UVs to [0..1] across the top face bounding box so the 3-tone Tobacco Sunburst
 * follows the exact contour of each instrument silhouette.
 */
function normalizeTopUVs(geom: THREE.BufferGeometry): void {
  geom.computeBoundingBox();
  const box = geom.boundingBox;
  if (!box) return;

  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  if (!pos || !uv) return;

  const spanX = Math.max(0.001, box.max.x - box.min.x);
  const spanZ = Math.max(0.001, box.max.z - box.min.z);

  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - box.min.x) / spanX;
    const v = (pos.getZ(i) - box.min.z) / spanZ;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

/**
 * ESP LTD TE-200 (Telecaster HH) single-cutaway silhouette.
 * +Y -> +Z (low-E rounded upper shoulder, NO horn)
 * -Y -> -Z (high-e classic Telecaster single cutaway horn)
 */
function createTeleBodyShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.0, 0.78);
  // Iconic rounded Telecaster upper shoulder (+Y)
  s.bezierCurveTo(0.15, 2.75, 2.0, 3.15, 3.25, 2.65);
  // Subtle Tele waist
  s.bezierCurveTo(4.2, 2.25, 5.1, 2.35, 6.2, 3.05);
  // Wide rounded lower bout with classic slightly-flattened Tele butt
  s.bezierCurveTo(7.95, 4.05, 10.2, 3.55, 10.6, 1.55);
  s.bezierCurveTo(10.82, 0.45, 10.82, -0.45, 10.6, -1.55);
  // Lower treble bout (-Y)
  s.bezierCurveTo(10.2, -3.55, 7.95, -4.05, 6.1, -3.05);
  // Lower waist
  s.bezierCurveTo(5.0, -2.4, 4.0, -2.25, 3.0, -2.75);
  // Classic Telecaster single cutaway horn (-Y)
  s.bezierCurveTo(1.7, -3.35, 0.55, -2.95, 0.85, -2.15);
  s.bezierCurveTo(1.08, -1.52, 0.62, -0.88, 0.0, -0.78);
  s.closePath();
  return s;
}

/**
 * Iconic 3-ply black Telecaster pickguard matching the ESP LTD TE-200.
 */
function createTelePickguardShape(): THREE.Shape {
  const p = new THREE.Shape();
  p.moveTo(0.18, 0.8);
  p.bezierCurveTo(0.65, 2.02, 1.9, 2.32, 3.05, 1.92);
  p.bezierCurveTo(3.75, 1.68, 4.3, 1.45, 4.55, 0.98);
  p.lineTo(4.55, -1.12);
  p.bezierCurveTo(4.3, -1.82, 3.4, -2.18, 2.48, -2.42);
  p.bezierCurveTo(1.55, -2.65, 0.95, -2.38, 1.15, -1.85);
  p.bezierCurveTo(1.3, -1.42, 0.72, -0.86, 0.18, -0.8);
  p.closePath();
  return p;
}

/**
 * Iconic Fender Precision Bass double-cutaway silhouette.
 * +Y -> +Z (long rounded Precision Bass upper horn)
 * -Y -> -Z (shorter rounded lower cutaway horn)
 */
function createPBassBodyShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.0, 0.72);
  // Long signature Fender Precision upper horn (+Y)
  s.bezierCurveTo(0.45, 0.92, 0.55, 1.85, -1.95, 2.85);
  s.bezierCurveTo(-2.75, 3.18, -1.5, 3.92, 1.05, 3.15);
  // Upper waist
  s.bezierCurveTo(2.7, 2.6, 3.85, 2.2, 5.25, 3.0);
  // Wide rounded bass lower bout
  s.bezierCurveTo(7.4, 4.15, 10.35, 3.75, 11.05, 1.45);
  s.bezierCurveTo(11.4, 0.2, 11.2, -1.15, 10.45, -2.15);
  s.bezierCurveTo(9.1, -3.85, 6.45, -3.75, 4.65, -2.55);
  // Lower waist -> shorter Precision lower horn (-Y)
  s.bezierCurveTo(3.45, -1.85, 2.45, -2.2, 1.35, -2.75);
  s.bezierCurveTo(0.15, -3.3, -0.55, -2.55, 0.05, -2.15);
  s.bezierCurveTo(0.75, -1.65, 0.45, -0.88, 0.0, -0.72);
  s.closePath();
  return s;
}

/**
 * Sweeping 3-ply black Fender Precision Bass pickguard.
 */
function createPBassPickguardShape(): THREE.Shape {
  const p = new THREE.Shape();
  p.moveTo(0.08, 0.76);
  p.bezierCurveTo(0.4, 1.35, -0.15, 2.15, 1.05, 2.3);
  p.bezierCurveTo(2.5, 2.45, 4.0, 2.0, 5.05, 1.2);
  p.bezierCurveTo(5.85, 0.58, 6.1, -0.5, 7.25, -1.32);
  // Sweeping lower control wing
  p.bezierCurveTo(8.4, -2.15, 7.5, -3.05, 5.7, -2.68);
  p.bezierCurveTo(4.1, -2.35, 2.75, -1.98, 1.38, -2.32);
  p.bezierCurveTo(0.55, -2.52, 0.28, -2.02, 0.62, -1.65);
  p.bezierCurveTo(0.95, -1.28, 0.5, -0.86, 0.08, -0.76);
  p.closePath();
  return p;
}

function BlackOpenHumbucker({
  x,
  width,
  withRing = false,
}: {
  x: number;
  width: number;
  withRing?: boolean;
}) {
  return (
    <group position={[x, 0.065, 0]}>
      {withRing && (
        <mesh position={[0, -0.015, 0]}>
          <boxGeometry args={[1.05, 0.06, width + 0.42]} />
          <meshStandardMaterial color="#0b0c0e" roughness={0.38} />
        </mesh>
      )}
      <mesh position={[-0.2, 0.025, 0]}>
        <boxGeometry args={[0.35, 0.09, width + 0.16]} />
        <meshStandardMaterial color="#16171c" roughness={0.35} />
      </mesh>
      <mesh position={[0.2, 0.025, 0]}>
        <boxGeometry args={[0.35, 0.09, width + 0.16]} />
        <meshStandardMaterial color="#16171c" roughness={0.35} />
      </mesh>
      {[-0.42, -0.25, -0.08, 0.08, 0.25, 0.42].map((zOff, i) => (
        <group key={i}>
          <mesh position={[-0.2, 0.075, zOff * width]}>
            <cylinderGeometry args={[0.036, 0.036, 0.02, 10]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.18} metalness={0.95} />
          </mesh>
          <mesh position={[0.2, 0.075, zOff * width]}>
            <cylinderGeometry args={[0.036, 0.036, 0.02, 10]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.18} metalness={0.95} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function SplitCoilPBassPickup({ x, width }: { x: number; width: number }) {
  const halfW = width * 0.62;
  return (
    <group position={[x, 0.07, 0]}>
      {/* Low E-A coil (+Z side, closer to neck) */}
      <mesh position={[-0.26, 0.03, width * 0.26]}>
        <boxGeometry args={[0.48, 0.1, halfW]} />
        <meshStandardMaterial color="#14151a" roughness={0.36} />
      </mesh>
      {/* High D-G coil (-Z side, closer to bridge) */}
      <mesh position={[0.28, 0.03, -width * 0.26]}>
        <boxGeometry args={[0.48, 0.1, halfW]} />
        <meshStandardMaterial color="#14151a" roughness={0.36} />
      </mesh>
      {[0.12, 0.21, 0.31, 0.4].map((zOff, i) => (
        <mesh key={`ea-${i}`} position={[-0.26, 0.086, zOff * width]}>
          <cylinderGeometry args={[0.04, 0.04, 0.02, 10]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.16} metalness={0.95} />
        </mesh>
      ))}
      {[-0.12, -0.21, -0.31, -0.4].map((zOff, i) => (
        <mesh key={`dg-${i}`} position={[0.28, 0.086, zOff * width]}>
          <cylinderGeometry args={[0.04, 0.04, 0.02, 10]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.16} metalness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

export function InstrumentBody({ stringCount, preset }: InstrumentBodyProps) {
  const neckEnd = getNeckLength();
  const bridgeX = getBridgeX();
  const neckWidth = getNeckWidth(stringCount);
  const bodyStartX = neckEnd - 1.45;

  const { bodyGeometry, pickguardGeometry, pickguardBevelGeometry } = useMemo(() => {
    const isTele = preset.bodyStyle === 'tele-hh';
    const bodyShape = isTele ? createTeleBodyShape() : createPBassBodyShape();
    const pgShape = isTele ? createTelePickguardShape() : createPBassPickguardShape();

    const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 0.72,
      bevelEnabled: true,
      bevelThickness: 0.16,
      bevelSize: 0.16,
      bevelSegments: 5,
    });
    bodyGeom.rotateX(Math.PI * 0.5);
    bodyGeom.computeVertexNormals();
    normalizeTopUVs(bodyGeom);

    const pgGeom = new THREE.ExtrudeGeometry(pgShape, {
      depth: 0.032,
      bevelEnabled: false,
    });
    pgGeom.rotateX(Math.PI * 0.5);

    const pgBevelGeom = new THREE.ExtrudeGeometry(pgShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.055,
      bevelSegments: 2,
    });
    pgBevelGeom.rotateX(Math.PI * 0.5);

    return {
      bodyGeometry: bodyGeom,
      pickguardGeometry: pgGeom,
      pickguardBevelGeometry: pgBevelGeom,
    };
  }, [preset.bodyStyle]);

  const bodyTexture = useMemo(
    () => createSunburstBodyTexture(preset.sunburstCenter, preset.sunburstMid, preset.sunburstEdge),
    [preset.sunburstCenter, preset.sunburstMid, preset.sunburstEdge],
  );

  useEffect(() => {
    return () => {
      bodyGeometry.dispose();
      pickguardGeometry.dispose();
      pickguardBevelGeometry.dispose();
      bodyTexture.dispose();
    };
  }, [bodyGeometry, pickguardGeometry, pickguardBevelGeometry, bodyTexture]);

  return (
    <group>
      {/* Sculpted 3-Tone Tobacco Sunburst Body */}
      <mesh geometry={bodyGeometry} position={[bodyStartX, -0.09, 0]} castShadow receiveShadow>
        <meshStandardMaterial map={bodyTexture} roughness={0.22} metalness={0.08} />
      </mesh>

      {/* 3-Ply Pickguard: bright white bevel ply underneath + gloss black top ply */}
      <mesh geometry={pickguardBevelGeometry} position={[bodyStartX, 0.054, 0]}>
        <meshStandardMaterial color={preset.pickguardBevelColor} roughness={0.35} />
      </mesh>
      <mesh geometry={pickguardGeometry} position={[bodyStartX, 0.075, 0]} receiveShadow>
        <meshStandardMaterial color={preset.pickguardColor} roughness={0.28} metalness={0.08} />
      </mesh>

      {preset.bodyStyle === 'tele-hh' ? (
        <group>
          {/* ESP LTD TE-200 Dual Black Open-Coil Humbuckers */}
          <BlackOpenHumbucker x={neckEnd + 0.72} width={neckWidth} />
          <BlackOpenHumbucker x={bridgeX - 1.3} width={neckWidth} withRing />

          {/* Black Hardtail Fixed Bridge + 6 individual saddles */}
          <mesh position={[bridgeX + 0.15, 0.065, 0]} castShadow>
            <boxGeometry args={[1.05, 0.08, neckWidth + 0.48]} />
            <meshStandardMaterial color="#18191d" roughness={0.26} metalness={0.8} />
          </mesh>
          {Array.from({ length: Math.min(8, stringCount) }, (_, i) => {
            const t = stringCount > 1 ? i / (stringCount - 1) : 0.5;
            const z = -(neckWidth - 0.24) * 0.5 + t * (neckWidth - 0.24);
            return (
              <mesh key={i} position={[bridgeX + 0.02, 0.12, z]}>
                <boxGeometry args={[0.28, 0.065, 0.15]} />
                <meshStandardMaterial color="#3f3f46" roughness={0.25} metalness={0.85} />
              </mesh>
            );
          })}

          {/* Black Telecaster Pill Control Plate (-Z treble side) */}
          <mesh position={[bridgeX - 0.45, 0.065, -2.25]}>
            <boxGeometry args={[3.75, 0.05, 0.72]} />
            <meshStandardMaterial color="#16171b" roughness={0.24} metalness={0.82} />
          </mesh>
          {/* 3-Way Blade Switch */}
          <mesh position={[bridgeX - 1.85, 0.15, -2.25]} rotation={[0, 0, 0.25]}>
            <boxGeometry args={[0.1, 0.24, 0.2]} />
            <meshStandardMaterial color="#09090b" roughness={0.35} />
          </mesh>
          {/* 2 Black Knurled Tele Dome Knobs */}
          {[bridgeX - 0.75, bridgeX + 0.65].map((kx, i) => (
            <mesh key={i} position={[kx, 0.15, -2.25]} castShadow>
              <cylinderGeometry args={[0.24, 0.25, 0.24, 20]} />
              <meshStandardMaterial color="#27272a" roughness={0.28} metalness={0.8} />
            </mesh>
          ))}
        </group>
      ) : (
        <group>
          {/* Fender Precision Bass Staggered Split-Coil Pickup */}
          <SplitCoilPBassPickup x={neckEnd + 2.45} width={neckWidth} />

          {/* Vintage 4-Saddle Chrome Bass Bridge */}
          <mesh position={[bridgeX + 0.18, 0.065, 0]} castShadow>
            <boxGeometry args={[1.15, 0.09, neckWidth + 0.62]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.14} metalness={0.95} />
          </mesh>
          {Array.from({ length: Math.min(8, stringCount) }, (_, i) => {
            const t = stringCount > 1 ? i / (stringCount - 1) : 0.5;
            const z = -(neckWidth - 0.22) * 0.5 + t * (neckWidth - 0.22);
            return (
              <mesh key={i} position={[bridgeX + 0.02, 0.135, z]} rotation={[Math.PI * 0.5, 0, 0]}>
                <cylinderGeometry args={[0.085, 0.085, 0.24, 12]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.18} metalness={0.92} />
              </mesh>
            );
          })}

          {/* 2 Chrome Flat-Top Knurled Knobs + Output Jack on Lower Pickguard Wing */}
          {[
            [bodyStartX + 4.9, -2.05],
            [bodyStartX + 5.95, -2.25],
          ].map(([kx, kz], i) => (
            <mesh key={i} position={[kx, 0.16, kz]} castShadow>
              <cylinderGeometry args={[0.24, 0.25, 0.24, 20]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.15} metalness={0.95} />
            </mesh>
          ))}
          {/* Chrome Output Jack */}
          <mesh position={[bodyStartX + 6.95, 0.1, -1.95]}>
            <cylinderGeometry args={[0.16, 0.18, 0.055, 12]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.15} metalness={0.95} />
          </mesh>
          <mesh position={[bodyStartX + 6.95, 0.13, -1.95]}>
            <cylinderGeometry args={[0.075, 0.075, 0.02, 12]} />
            <meshStandardMaterial color="#09090b" roughness={0.8} />
          </mesh>
        </group>
      )}
    </group>
  );
}
