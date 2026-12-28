import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getStringRadius } from '../../core/music/TuningHelper';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import {
  evaluateNoteZDisplacement,
  getBridgeX,
  getFretCenterX,
  getFretWireX,
  getStringZ,
} from './fretboardGeometry';
import type { InstrumentPreset } from './instrumentPresets';

interface DynamicStringsProps {
  stringCount: number;
  preset: InstrumentPreset;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const STRING_Y = 0.082;

/**
 * Positions a unit-height (length = 1) vertical cylinder mesh so it spans cleanly
 * from point A `(ax, ay, az)` to point B `(bx, by, bz)`.
 */
function alignCylinderBetween(
  mesh: THREE.Mesh,
  a: THREE.Vector3,
  b: THREE.Vector3,
  dirScratch: THREE.Vector3,
  midScratch: THREE.Vector3,
  quatScratch: THREE.Quaternion,
): void {
  dirScratch.subVectors(b, a);
  const len = dirScratch.length();
  if (len < 0.001) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  midScratch.addVectors(a, b).multiplyScalar(0.5);
  mesh.position.copy(midScratch);
  dirScratch.divideScalar(len);
  quatScratch.setFromUnitVectors(UP_AXIS, dirScratch);
  mesh.quaternion.copy(quatScratch);
  mesh.scale.set(1, len, 1);
}

/**
 * Physical 2-segment 3D strings updated at 60/120 FPS inside `useFrame`:
 * - When idle: straight metallic string from nut to bridge.
 * - When plucked/fretted: the speaking segment (fret -> bridge) illuminates warm gold
 *   and subtly vibrates, just like the viral Lesley guitar videos!
 * - When bent: the string PHYSICALLY stretches laterally in a V-shape from
 *   Nut -> Bent Finger Position -> Bridge Saddle!
 */
export function DynamicStrings({ stringCount, preset }: DynamicStringsProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const bridgeX = useMemo(() => getBridgeX(), []);

  const stringSpecs = useMemo(
    () =>
      Array.from({ length: count }, (_, idx) => {
        const isWound = preset.isBassModel || idx >= count - 3;
        return {
          index: idx,
          nutZ: getStringZ(idx, count, 0),
          bridgeZ: getStringZ(idx, count, bridgeX),
          radius: getStringRadius(idx, count, preset.isBassModel),
          baseColor: isWound ? preset.woundStringColor : preset.plainStringColor,
        };
      }),
    [bridgeX, count, preset.isBassModel, preset.plainStringColor, preset.woundStringColor],
  );

  // Two cylinder meshes per string: upper (nut -> fret) and lower/speaking (fret -> bridge)
  const upperMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const lowerMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const lowerMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const glowMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const glowMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  // Reusable scratch objects to guarantee zero per-frame allocations
  const scratchA = useRef(new THREE.Vector3());
  const scratchMid = useRef(new THREE.Vector3());
  const scratchB = useRef(new THREE.Vector3());
  const scratchDir = useRef(new THREE.Vector3());
  const scratchPos = useRef(new THREE.Vector3());
  const scratchQuat = useRef(new THREE.Quaternion());

  useFrame((state) => {
    const { activeNotes } = playbackRef;
    const currentMs = getInterpolatedCurrentMs();
    const elapsed = state.clock.elapsedTime;

    // Map active note per string (if multiple, take the highest fret)
    const activeByString = new Map<number, (typeof activeNotes)[number]>();
    for (let i = 0; i < activeNotes.length; i++) {
      const n = activeNotes[i]!;
      const existing = activeByString.get(n.stringIndex);
      if (!existing || n.fret >= existing.fret) {
        activeByString.set(n.stringIndex, n);
      }
    }

    for (let s = 0; s < count; s++) {
      const spec = stringSpecs[s]!;
      const upperMesh = upperMeshRefs.current[s];
      const lowerMesh = lowerMeshRefs.current[s];
      const lowerMat = lowerMatRefs.current[s];
      const glowMesh = glowMeshRefs.current[s];
      const glowMat = glowMatRefs.current[s];
      if (!upperMesh || !lowerMesh || !lowerMat) continue;

      const activeNote = activeByString.get(s);

      if (!activeNote) {
        // Resting straight tapered metallic string (nut slot -> bridge saddle)
        scratchA.current.set(0, STRING_Y, spec.nutZ);
        scratchB.current.set(bridgeX, STRING_Y, spec.bridgeZ);
        upperMesh.visible = false;
        alignCylinderBetween(
          lowerMesh,
          scratchA.current,
          scratchB.current,
          scratchDir.current,
          scratchPos.current,
          scratchQuat.current,
        );
        lowerMat.color.set(spec.baseColor);
        lowerMat.emissive.set('#000000');
        lowerMat.emissiveIntensity = 0;
        if (glowMesh) glowMesh.visible = false;
        continue;
      }

      // Compute active fretted point (harmonics sit directly over the fret wire!)
      const fretX =
        activeNote.fret > 0
          ? activeNote.isHarmonic
            ? getFretWireX(activeNote.fret)
            : getFretCenterX(activeNote.fret)
          : 0;
      const restingFretZ = getStringZ(s, count, fretX);
      const dispZ = evaluateNoteZDisplacement(activeNote, currentMs, count, elapsed);
      const displacedZ = restingFretZ + dispZ;

      const timeSincePluck = Math.max(0, (currentMs - activeNote.startMs) / 1000);
      const decayRate = activeNote.isPalmMute ? 12.0 : 4.5;
      const vibDecay = Math.exp(-timeSincePluck * decayRate);
      const pluckRippleY = Math.sin(elapsed * 95 + s) * 0.008 * vibDecay;

      // Segment 1: Nut -> Bent Fret (keeps normal metallic finish, deflects physically!)
      if (fretX > 0.1) {
        scratchA.current.set(0, STRING_Y, spec.nutZ);
        scratchMid.current.set(fretX, STRING_Y, displacedZ);
        alignCylinderBetween(
          upperMesh,
          scratchA.current,
          scratchMid.current,
          scratchDir.current,
          scratchPos.current,
          scratchQuat.current,
        );
      } else {
        upperMesh.visible = false;
      }

      // Segment 2: Bent Fret -> Bridge Saddle (glows rich high-contrast amber-orange!)
      scratchMid.current.set(fretX, STRING_Y + pluckRippleY, displacedZ);
      scratchB.current.set(bridgeX, STRING_Y, spec.bridgeZ);
      alignCylinderBetween(
        lowerMesh,
        scratchMid.current,
        scratchB.current,
        scratchDir.current,
        scratchPos.current,
        scratchQuat.current,
      );

      const glowColor = activeNote.isMuted
        ? '#f43f5e'
        : activeNote.isHarmonic
          ? '#67e8f9'
          : activeNote.isPalmMute
            ? '#818cf8'
            : activeNote.isBend
              ? '#f97316'
              : '#f59e0b';

      lowerMat.color.set('#fff7ed');
      lowerMat.emissive.set(glowColor);
      lowerMat.emissiveIntensity = 1.9;

      if (glowMesh && glowMat) {
        alignCylinderBetween(
          glowMesh,
          scratchMid.current,
          scratchB.current,
          scratchDir.current,
          scratchPos.current,
          scratchQuat.current,
        );
        glowMat.color.set(glowColor);
        glowMat.opacity = 0.36 + vibDecay * 0.3;
      }
    }
  });

  return (
    <group>
      {stringSpecs.map((str) => (
        <group key={str.index}>
          {/* Upper segment: Nut -> Active Fret */}
          <mesh
            ref={(el) => {
              upperMeshRefs.current[str.index] = el;
            }}
            visible={false}
          >
            <cylinderGeometry args={[str.radius, str.radius, 1, 10]} />
            <meshStandardMaterial color={str.baseColor} roughness={0.24} metalness={0.88} />
          </mesh>

          {/* Lower / Speaking segment: Active Fret -> Bridge */}
          <mesh
            ref={(el) => {
              lowerMeshRefs.current[str.index] = el;
            }}
          >
            <cylinderGeometry args={[str.radius * 1.05, str.radius * 1.05, 1, 10]} />
            <meshStandardMaterial
              ref={(el) => {
                lowerMatRefs.current[str.index] = el;
              }}
              color={str.baseColor}
              roughness={0.22}
              metalness={0.85}
            />
          </mesh>

          {/* Luminous outer string halo while plucked */}
          <mesh
            ref={(el) => {
              glowMeshRefs.current[str.index] = el;
            }}
            visible={false}
          >
            <cylinderGeometry args={[str.radius * 3.4, str.radius * 3.4, 1, 10]} />
            <meshBasicMaterial
              ref={(el) => {
                glowMatRefs.current[str.index] = el;
              }}
              color="#fbbf24"
              transparent
              opacity={0.35}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
