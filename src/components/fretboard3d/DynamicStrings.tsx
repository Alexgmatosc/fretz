import { useEffect, useMemo, useRef } from 'react';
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
  capoFret?: number;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const STRING_Y = 0.082;
const OPEN_STRING_RED = '#10b981';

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
export function DynamicStrings({ stringCount, preset, capoFret = 0 }: DynamicStringsProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const bridgeX = useMemo(() => getBridgeX(), []);
  const capoFretRef = useRef(capoFret);
  useEffect(() => {
    capoFretRef.current = capoFret;
  }, [capoFret]);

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

  // Two cylinder meshes per string: upper (nut/capo -> fret/mid) and lower/speaking (fret/mid -> bridge)
  // Plus a quiet behind-capo segment (nut -> capo) used only when capoFret > 0 & open string rings
  const capoRestMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const upperMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const upperMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const lowerMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const lowerMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const upperGlowMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const upperGlowMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const glowMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const glowMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  // Reusable scratch objects to guarantee zero per-frame allocations
  const scratchA = useRef(new THREE.Vector3());
  const scratchMid = useRef(new THREE.Vector3());
  const scratchB = useRef(new THREE.Vector3());
  const scratchDir = useRef(new THREE.Vector3());
  const scratchPos = useRef(new THREE.Vector3());
  const scratchQuat = useRef(new THREE.Quaternion());
  const activeByStringRef = useRef<Array<(typeof playbackRef.activeNotes)[number] | null>>(
    Array.from({ length: 8 }, () => null),
  );
  const upcomingOpenByStringRef = useRef<Array<(typeof playbackRef.upcomingNotes)[number] | null>>(
    Array.from({ length: 8 }, () => null),
  );

  useFrame((state) => {
    const { activeNotes, upcomingNotes, lookAheadMs, colorTheme: theme } = playbackRef;
    const currentMs = getInterpolatedCurrentMs();
    const elapsed = playbackRef.exportElapsedSec ?? state.clock.elapsedTime;
    const openLookAheadMs = Math.min(450, Math.max(250, lookAheadMs || 400));
    const activeCapo = capoFretRef.current;
    const capoX = activeCapo > 0 ? getFretCenterX(activeCapo) : 0;

    // Map active notes and soonest upcoming open string notes without per-frame allocations
    const activeByString = activeByStringRef.current;
    const upcomingOpenByString = upcomingOpenByStringRef.current;
    for (let s = 0; s < count; s++) {
      activeByString[s] = null;
      upcomingOpenByString[s] = null;
    }
    for (let i = 0; i < activeNotes.length; i++) {
      const n = activeNotes[i]!;
      if (n.stringIndex < 0 || n.stringIndex >= count) continue;
      const existing = activeByString[n.stringIndex];
      if (!existing || n.fret >= existing.fret) {
        activeByString[n.stringIndex] = n;
      }
    }
    for (let i = 0; i < upcomingNotes.length; i++) {
      const n = upcomingNotes[i]!;
      if (n.fret !== activeCapo || n.isMuted) continue;
      if (n.stringIndex < 0 || n.stringIndex >= count) continue;
      const deltaMs = n.startMs - currentMs;
      if (deltaMs <= 0 || deltaMs > openLookAheadMs) continue;
      const existing = upcomingOpenByString[n.stringIndex];
      if (!existing || n.startMs < existing.startMs) {
        upcomingOpenByString[n.stringIndex] = n;
      }
    }

    for (let s = 0; s < count; s++) {
      const spec = stringSpecs[s]!;
      const capoRestMesh = capoRestMeshRefs.current[s];
      const upperMesh = upperMeshRefs.current[s];
      const upperMat = upperMatRefs.current[s];
      const lowerMesh = lowerMeshRefs.current[s];
      const lowerMat = lowerMatRefs.current[s];
      const upperGlowMesh = upperGlowMeshRefs.current[s];
      const upperGlowMat = upperGlowMatRefs.current[s];
      const glowMesh = glowMeshRefs.current[s];
      const glowMat = glowMatRefs.current[s];
      if (!upperMesh || !upperMat || !lowerMesh || !lowerMat) continue;

      const activeNote = activeByString[s];

      if (!activeNote) {
        if (capoRestMesh) capoRestMesh.visible = false;
        // Open-string look-ahead: subtle growing red pre-glow before the string is struck
        const upcomingOpen = upcomingOpenByString[s];
        if (upcomingOpen) {
          const timeUntilMs = Math.max(0, upcomingOpen.startMs - currentMs);
          const progress = Math.max(0, Math.min(1, 1 - timeUntilMs / openLookAheadMs));
          const eased = progress * progress;
          const preGlowColor = upcomingOpen.isHarmonic ? theme.harmonic : theme.openString;

          if (activeCapo > 0) {
            const capoZ = getStringZ(s, count, capoX);
            scratchA.current.set(0, STRING_Y, spec.nutZ);
            scratchMid.current.set(capoX, STRING_Y, capoZ);
            scratchB.current.set(bridgeX, STRING_Y, spec.bridgeZ);
            upperMat.color.set(spec.baseColor);
            upperMat.emissive.set('#000000');
            upperMat.emissiveIntensity = 0;
            alignCylinderBetween(
              upperMesh,
              scratchA.current,
              scratchMid.current,
              scratchDir.current,
              scratchPos.current,
              scratchQuat.current,
            );
            alignCylinderBetween(
              lowerMesh,
              scratchMid.current,
              scratchB.current,
              scratchDir.current,
              scratchPos.current,
              scratchQuat.current,
            );
          } else {
            scratchA.current.set(0, STRING_Y, spec.nutZ);
            scratchMid.current.copy(scratchA.current);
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
          }
          if (upperGlowMesh) upperGlowMesh.visible = false;

          lowerMat.color.set(spec.baseColor);
          lowerMat.emissive.set(preGlowColor);
          lowerMat.emissiveIntensity = 0.18 + eased * 1.05;

          if (glowMesh && glowMat) {
            alignCylinderBetween(
              glowMesh,
              scratchMid.current,
              scratchB.current,
              scratchDir.current,
              scratchPos.current,
              scratchQuat.current,
            );
            glowMat.color.set(preGlowColor);
            glowMat.opacity = 0.06 + eased * 0.28;
          }
        } else {
          // Resting straight tapered metallic string (nut slot -> bridge saddle)
          scratchA.current.set(0, STRING_Y, spec.nutZ);
          scratchB.current.set(bridgeX, STRING_Y, spec.bridgeZ);
          upperMesh.visible = false;
          upperMat.color.set(spec.baseColor);
          upperMat.emissive.set('#000000');
          upperMat.emissiveIntensity = 0;
          alignCylinderBetween(
            lowerMesh,
            scratchA.current,
            scratchB.current,
            scratchDir.current,
            scratchPos.current,
            scratchQuat.current,
          );
          if (upperGlowMesh) upperGlowMesh.visible = false;
          lowerMat.color.set(spec.baseColor);
          lowerMat.emissive.set('#000000');
          lowerMat.emissiveIntensity = 0;
          if (glowMesh) glowMesh.visible = false;
        }
        continue;
      }

      const isOpenRinging = activeNote.fret === activeCapo && !activeNote.isMuted;
      const timeSincePluck = Math.max(0, (currentMs - activeNote.startMs) / 1000);

      if (isOpenRinging) {
        // Open string (fret 0, or fret === capoFret when capo is active):
        // Vibrate & glow red ONLY across the speaking span (capo -> bridge, or nut -> bridge).
        const startX = activeCapo > 0 ? capoX : 0;
        const startZ = activeCapo > 0 ? getStringZ(s, count, capoX) : spec.nutZ;

        if (capoRestMesh) {
          if (activeCapo > 0) {
            scratchA.current.set(0, STRING_Y, spec.nutZ);
            scratchB.current.set(startX, STRING_Y, startZ);
            alignCylinderBetween(
              capoRestMesh,
              scratchA.current,
              scratchB.current,
              scratchDir.current,
              scratchPos.current,
              scratchQuat.current,
            );
          } else {
            capoRestMesh.visible = false;
          }
        }

        const decayRate = activeNote.isPalmMute ? 10.0 : 2.8;
        const vibDecay = Math.exp(-timeSincePluck * decayRate);
        const sustainedFloor = activeNote.isPalmMute ? 0.08 : 0.28;
        const vibEnv = sustainedFloor + (1 - sustainedFloor) * vibDecay;
        const vibZ = Math.sin(elapsed * 78 + s * 1.7) * 0.042 * vibEnv;
        const vibY = Math.cos(elapsed * 64 + s * 1.1) * 0.016 * vibEnv;
        const midX = (startX + bridgeX) * 0.5;
        const midZ = (startZ + spec.bridgeZ) * 0.5 + vibZ;

        scratchA.current.set(startX, STRING_Y, startZ);
        scratchMid.current.set(midX, STRING_Y + vibY, midZ);
        scratchB.current.set(bridgeX, STRING_Y, spec.bridgeZ);

        alignCylinderBetween(
          upperMesh,
          scratchA.current,
          scratchMid.current,
          scratchDir.current,
          scratchPos.current,
          scratchQuat.current,
        );
        alignCylinderBetween(
          lowerMesh,
          scratchMid.current,
          scratchB.current,
          scratchDir.current,
          scratchPos.current,
          scratchQuat.current,
        );

        const openColor = activeNote.isHarmonic ? theme.harmonic : theme.openString;

        upperMat.color.set(theme.openStringCore);
        upperMat.emissive.set(openColor);
        upperMat.emissiveIntensity = 1.95;

        lowerMat.color.set(theme.openStringCore);
        lowerMat.emissive.set(openColor);
        lowerMat.emissiveIntensity = 1.95;

        const haloOpacity = 0.28 + vibEnv * 0.34;
        if (upperGlowMesh && upperGlowMat) {
          alignCylinderBetween(
            upperGlowMesh,
            scratchA.current,
            scratchMid.current,
            scratchDir.current,
            scratchPos.current,
            scratchQuat.current,
          );
          upperGlowMat.color.set(openColor);
          upperGlowMat.opacity = haloOpacity;
        }
        if (glowMesh && glowMat) {
          alignCylinderBetween(
            glowMesh,
            scratchMid.current,
            scratchB.current,
            scratchDir.current,
            scratchPos.current,
            scratchQuat.current,
          );
          glowMat.color.set(openColor);
          glowMat.opacity = haloOpacity;
        }
        continue;
      }

      if (capoRestMesh) capoRestMesh.visible = false;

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

      const decayRate = activeNote.isPalmMute ? 12.0 : 4.5;
      const vibDecay = Math.exp(-timeSincePluck * decayRate);
      const pluckRippleY = Math.sin(elapsed * 95 + s) * 0.008 * vibDecay;

      // Reset upper segment back to metallic when fretted
      upperMat.color.set(spec.baseColor);
      upperMat.emissive.set('#000000');
      upperMat.emissiveIntensity = 0;
      if (upperGlowMesh) upperGlowMesh.visible = false;

      // Segment 1: Nut (or Capo when capoFret > 0) -> Bent/Fretted point (normal metallic finish)
      if (activeCapo > 0 && fretX > capoX + 0.05) {
        const capoZ = getStringZ(s, count, capoX);
        if (capoRestMesh) {
          scratchA.current.set(0, STRING_Y, spec.nutZ);
          scratchB.current.set(capoX, STRING_Y, capoZ);
          alignCylinderBetween(
            capoRestMesh,
            scratchA.current,
            scratchB.current,
            scratchDir.current,
            scratchPos.current,
            scratchQuat.current,
          );
        }
        scratchA.current.set(capoX, STRING_Y, capoZ);
        scratchMid.current.set(fretX, STRING_Y, displacedZ);
        alignCylinderBetween(
          upperMesh,
          scratchA.current,
          scratchMid.current,
          scratchDir.current,
          scratchPos.current,
          scratchQuat.current,
        );
      } else if (fretX > 0.1) {
        if (capoRestMesh) capoRestMesh.visible = false;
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
        if (capoRestMesh) capoRestMesh.visible = false;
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
        ? theme.muted
        : activeNote.isHarmonic
          ? theme.harmonic
          : activeNote.isPalmMute
            ? theme.palmMute
            : activeNote.isBend
              ? theme.bend
              : activeNote.isSlide
                ? theme.slide
                : theme.fretted;

      lowerMat.color.set(theme.stringCore);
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
          {/* Quiet behind-capo segment (nut -> capo) when capo-open string vibrates */}
          <mesh
            ref={(el) => {
              capoRestMeshRefs.current[str.index] = el;
            }}
            visible={false}
          >
            <cylinderGeometry args={[str.radius, str.radius, 1, 10]} />
            <meshStandardMaterial color={str.baseColor} roughness={0.24} metalness={0.88} />
          </mesh>

          {/* Upper segment: Nut -> Active Fret (or Capo/Nut -> Midpoint when open & vibrating) */}
          <mesh
            ref={(el) => {
              upperMeshRefs.current[str.index] = el;
            }}
            visible={false}
          >
            <cylinderGeometry args={[str.radius, str.radius, 1, 10]} />
            <meshStandardMaterial
              ref={(el) => {
                upperMatRefs.current[str.index] = el;
              }}
              color={str.baseColor}
              roughness={0.24}
              metalness={0.88}
            />
          </mesh>

          {/* Upper glow halo (used when an open string vibrates red across full scale) */}
          <mesh
            ref={(el) => {
              upperGlowMeshRefs.current[str.index] = el;
            }}
            visible={false}
          >
            <cylinderGeometry args={[str.radius * 3.4, str.radius * 3.4, 1, 10]} />
            <meshBasicMaterial
              ref={(el) => {
                upperGlowMatRefs.current[str.index] = el;
              }}
              color={OPEN_STRING_RED}
              transparent
              opacity={0.35}
              depthWrite={false}
            />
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
