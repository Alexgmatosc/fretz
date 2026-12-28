import { useMemo, useRef } from 'react';
import { Text } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { NoteEvent } from '../../core/engine/types';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import {
  evaluateNoteZDisplacement,
  getFretCenterX,
  getFretWireX,
  getStringZ,
} from './fretboardGeometry';

const MAX_ACTIVE_POOL = 12;
const MAX_GHOST_POOL = 16;

interface TroikaTextHandle {
  text: string;
  color: string;
  sync?: () => void;
}

function getNoteColorHex(note: NoteEvent): string {
  if (note.isMuted) return '#f43f5e'; // Dead note (X)
  if (note.isHarmonic) return '#67e8f9'; // Crystalline Harmonic (◇)
  if (note.isPalmMute) return '#818cf8'; // Palm Mute (cool muted indigo)
  if (note.fret === 0) return '#e5e7eb'; // Open string
  return '#f59e0b'; // Warm golden-amber
}

function formatBendStep(quarterTones: number): string {
  if (quarterTones <= 0) return 'B';
  if (quarterTones <= 2) return '½';
  if (quarterTones === 3) return '¾';
  if (quarterTones === 4) return 'full';
  if (quarterTones === 6) return '1½';
  return `${(quarterTones / 4).toFixed(1)}`;
}

function getTechniqueBadge(note: NoteEvent): { text: string; color: string } {
  if (note.isBend) return { text: formatBendStep(note.bendQuarterTones), color: '#fde047' };
  if (note.isHammerOn) return { text: 'H', color: '#7dd3fc' };
  if (note.isPullOff) return { text: 'P', color: '#7dd3fc' };
  if (note.isSlide) return { text: 'S', color: '#fb923c' };
  if (note.isVibrato) return { text: '~', color: '#34d399' };
  if (note.isHarmonic) return { text: '◇', color: '#67e8f9' };
  if (note.isPalmMute) return { text: 'PM', color: '#a5b4fc' };
  return { text: '', color: '#fef08a' };
}

interface NoteMarkersProps {
  stringCount: number;
}

/**
 * Lesley-style 3D fretboard note markers at 60/120 FPS:
 * - Active discs physically ride sideways with bent & vibrato strings!
 * - Translucent golden bend-stretch ribbon linking resting string to bent finger position.
 * - Double concentric golden ripple rings radiating on impact.
 * - Crisp upcoming look-ahead dark circles with white borders + contracting golden countdown ring.
 * - 3D Slide beams, Hammer-On/Pull-Off connectors, and technique badges.
 */
export function NoteMarkers({ stringCount }: NoteMarkersProps) {
  const count = Math.max(4, Math.min(8, stringCount));

  const activeGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const activeStandardBodyRefs = useRef<Array<THREE.Group | null>>([]);
  const activeHarmonicBodyRefs = useRef<Array<THREE.Group | null>>([]);
  const activeHarmonicCrystalRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeHarmonicRippleRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeHarmonicRippleMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeDiscMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const activeBorderMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeRipple1MeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeRipple1MatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeRipple2MeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeRipple2MatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeTextRefs = useRef<Array<TroikaTextHandle | null>>([]);
  const activeTechTextRefs = useRef<Array<TroikaTextHandle | null>>([]);
  const activeLastLabels = useRef<string[]>(Array.from({ length: MAX_ACTIVE_POOL }, () => ''));
  const activeLastTechs = useRef<string[]>(Array.from({ length: MAX_ACTIVE_POOL }, () => ''));

  // Pooled 3D technique connector beams (Slide / H-P)
  const connectorMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const connectorMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  // Pooled 3D Bend lateral stretch ribbon (resting string -> bent finger!)
  const bendStretchMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const bendStretchMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  // Look-ahead ghost target pool (crisp white-ringed dark discs + contracting gold ring)
  const ghostGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const ghostRingMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const ghostRingMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const ghostTextRefs = useRef<Array<TroikaTextHandle | null>>([]);
  const ghostLastLabels = useRef<string[]>(Array.from({ length: MAX_GHOST_POOL }, () => ''));

  const activeIndices = useMemo(() => Array.from({ length: MAX_ACTIVE_POOL }, (_, i) => i), []);
  const ghostIndices = useMemo(() => Array.from({ length: MAX_GHOST_POOL }, (_, i) => i), []);

  useFrame((state) => {
    const { activeNotes, upcomingNotes, lookAheadMs } = playbackRef;
    const currentMs = getInterpolatedCurrentMs();
    const elapsed = state.clock.elapsedTime;
    const windowMs = Math.max(200, lookAheadMs || 450);

    // 1. Active notes + real lateral bend displacement + double ripples + stretch ribbon
    for (let i = 0; i < MAX_ACTIVE_POOL; i++) {
      const group = activeGroupRefs.current[i];
      const connector = connectorMeshRefs.current[i];
      const connectorMat = connectorMatRefs.current[i];
      const bendStretch = bendStretchMeshRefs.current[i];
      const bendStretchMat = bendStretchMatRefs.current[i];
      if (!group) continue;

      const note = activeNotes[i];
      // Open ringing strings (fret 0, not muted) omit the fretboard focus marker so it
      // doesn't look like you're pressing a fret; DynamicStrings highlights & vibrates them in red.
      if (!note || (note.fret === 0 && !note.isMuted)) {
        group.visible = false;
        if (connector) connector.visible = false;
        if (bendStretch) bendStretch.visible = false;
        continue;
      }

      group.visible = true;
      const isHarm = note.isHarmonic;
      // Harmonics are touched directly over the metal fret wire!
      const x = isHarm && note.fret > 0 ? getFretWireX(note.fret) : getFretCenterX(note.fret);
      const baseZ = getStringZ(note.stringIndex, count, x);
      const dispZ = evaluateNoteZDisplacement(note, currentMs, count, elapsed);
      const displacedZ = baseZ + dispZ;

      group.position.set(x, isHarm ? 0.135 : 0.115, displacedZ);

      const pulse = 1 + Math.sin(elapsed * 11 + i) * 0.035;
      group.scale.set(pulse, 1, pulse);

      const stdBody = activeStandardBodyRefs.current[i];
      const harmBody = activeHarmonicBodyRefs.current[i];
      if (stdBody) stdBody.visible = !isHarm;
      if (harmBody) harmBody.visible = isHarm;

      if (isHarm) {
        const crystal = activeHarmonicCrystalRefs.current[i];
        if (crystal) {
          crystal.rotation.y = elapsed * 2.6 + i;
          crystal.position.y = 0.18 + Math.sin(elapsed * 6 + i) * 0.03;
        }
        const hRipple = activeHarmonicRippleRefs.current[i];
        const hRippleMat = activeHarmonicRippleMatRefs.current[i];
        if (hRipple && hRippleMat) {
          const hPhase = (elapsed * 1.6 + i * 0.3) % 1;
          const hScale = 1.0 + hPhase * 1.65;
          hRipple.scale.set(hScale, hScale, 1);
          hRippleMat.opacity = Math.max(0.05, 0.85 * (1 - hPhase));
        }
      }

      const colorHex = getNoteColorHex(note);

      const discMat = activeDiscMatRefs.current[i];
      if (discMat) {
        discMat.color.set(colorHex);
        discMat.emissive.set(colorHex);
      }

      const borderMat = activeBorderMatRefs.current[i];
      if (borderMat) {
        borderMat.color.set(note.isVibrato ? '#34d399' : '#fef3c7');
      }

      // Double concentric expanding golden ripples (Lesley signature impact!)
      const r1Mesh = activeRipple1MeshRefs.current[i];
      const r1Mat = activeRipple1MatRefs.current[i];
      if (r1Mesh && r1Mat) {
        const phase1 = (elapsed * 1.9 + i * 0.21) % 1;
        const scale1 = 1.0 + phase1 * 1.35;
        r1Mesh.scale.set(scale1, scale1, 1);
        r1Mat.color.set(colorHex);
        r1Mat.opacity = Math.max(0.04, 0.78 * (1 - phase1));
      }

      const r2Mesh = activeRipple2MeshRefs.current[i];
      const r2Mat = activeRipple2MatRefs.current[i];
      if (r2Mesh && r2Mat) {
        const phase2 = (elapsed * 1.9 + i * 0.21 + 0.5) % 1;
        const scale2 = 1.0 + phase2 * 1.35;
        r2Mesh.scale.set(scale2, scale2, 1);
        r2Mat.color.set(colorHex);
        r2Mat.opacity = Math.max(0.04, 0.55 * (1 - phase2));
      }

      const label = note.isMuted ? 'X' : note.isGhost ? `(${note.fret})` : String(note.fret);
      if (activeLastLabels.current[i] !== label) {
        activeLastLabels.current[i] = label;
        const textObj = activeTextRefs.current[i];
        if (textObj) {
          textObj.text = label;
          textObj.sync?.();
        }
      }

      const badge = getTechniqueBadge(note);
      if (activeLastTechs.current[i] !== badge.text) {
        activeLastTechs.current[i] = badge.text;
        const techObj = activeTechTextRefs.current[i];
        if (techObj) {
          techObj.text = badge.text;
          techObj.color = badge.color;
          techObj.sync?.();
        }
      }

      // 3D Slide or Hammer-On / Pull-Off glowing trail ("estela") between exact frets
      if (connector && connectorMat) {
        const targetFret = note.isSlide
          ? note.slideTargetFret
          : note.isHammerOn || note.isPullOff
            ? note.hammerPullTargetFret
            : null;

        if (targetFret !== null && targetFret !== note.fret) {
          const targetX = getFretCenterX(targetFret);
          const midX = (x + targetX) * 0.5;
          const span = Math.max(0.25, Math.abs(targetX - x));
          connector.visible = true;
          connector.position.set(midX, note.isSlide ? 0.095 : 0.125, baseZ);
          connector.scale.set(span, 1, note.isSlide ? 2.2 : 1.5);
          connectorMat.color.set(note.isSlide ? '#fb923c' : '#7dd3fc');
          connectorMat.opacity = note.isSlide ? 0.44 : 0.68;
        } else {
          connector.visible = false;
        }
      }

      // 3D Bend lateral stretch ribbon connecting resting string -> bent finger position!
      if (bendStretch && bendStretchMat) {
        if (note.isBend && Math.abs(dispZ) > 0.02) {
          bendStretch.visible = true;
          const midZ = (baseZ + displacedZ) * 0.5;
          bendStretch.position.set(x, 0.098, midZ);
          bendStretch.scale.set(1, 1, Math.abs(dispZ));
          bendStretchMat.opacity = 0.42;
        } else {
          bendStretch.visible = false;
        }
      }
    }

    // 2. Look-ahead upcoming target circles (crisp Lesley dark circles with white ring + gold countdown)
    for (let i = 0; i < MAX_GHOST_POOL; i++) {
      const group = ghostGroupRefs.current[i];
      if (!group) continue;

      const note = upcomingNotes[i];
      if (!note || (note.fret === 0 && !note.isMuted)) {
        group.visible = false;
        continue;
      }

      const timeUntilMs = Math.max(0, note.startMs - currentMs);
      const progress = Math.max(0, Math.min(1, 1 - timeUntilMs / windowMs));

      group.visible = true;
      const x =
        note.isHarmonic && note.fret > 0 ? getFretWireX(note.fret) : getFretCenterX(note.fret);
      const z = getStringZ(note.stringIndex, count, x);
      group.position.set(x, 0.1, z);

      const ringMesh = ghostRingMeshRefs.current[i];
      const ringMat = ghostRingMatRefs.current[i];
      if (ringMesh && ringMat) {
        const scale = 2.1 - progress * 1.1;
        ringMesh.scale.set(scale, scale, 1);
        ringMat.color.set(
          note.isMuted
            ? '#f43f5e'
            : note.isHarmonic
              ? '#67e8f9'
              : note.isPalmMute
                ? '#818cf8'
                : '#fbbf24',
        );
        ringMat.opacity = 0.12 + progress * 0.78;
      }

      const label = note.isMuted ? 'X' : String(note.fret);
      if (ghostLastLabels.current[i] !== label) {
        ghostLastLabels.current[i] = label;
        const textObj = ghostTextRefs.current[i];
        if (textObj) {
          textObj.text = label;
          textObj.sync?.();
        }
      }
    }
  });

  return (
    <group>
      {/* Active notes pool */}
      {activeIndices.map((i) => (
        <group
          key={`active-${i}`}
          ref={(el) => {
            activeGroupRefs.current[i] = el;
          }}
          visible={false}
        >
          {/* Standard circular note body (hidden for harmonics) */}
          <group
            ref={(el) => {
              activeStandardBodyRefs.current[i] = el;
            }}
          >
            {/* High-contrast dark outer collar so notes pop sharply on light maple fretboards */}
            <mesh position={[0, -0.008, 0]} rotation={[-Math.PI * 0.5, 0, 0]}>
              <circleGeometry args={[0.255, 28]} />
              <meshBasicMaterial
                color="#090a0e"
                transparent
                opacity={0.94}
                side={THREE.DoubleSide}
              />
            </mesh>

            <mesh>
              <cylinderGeometry args={[0.21, 0.21, 0.045, 28]} />
              <meshStandardMaterial
                ref={(el) => {
                  activeDiscMatRefs.current[i] = el;
                }}
                color="#f59e0b"
                emissive="#f59e0b"
                emissiveIntensity={1.1}
                roughness={0.18}
                metalness={0.08}
              />
            </mesh>

            <mesh position={[0, 0.025, 0]} rotation={[-Math.PI * 0.5, 0, 0]}>
              <ringGeometry args={[0.195, 0.228, 28]} />
              <meshBasicMaterial
                ref={(el) => {
                  activeBorderMatRefs.current[i] = el;
                }}
                color="#ffffff"
                transparent
                opacity={0.98}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Concentric golden ripple 1 */}
            <mesh
              ref={(el) => {
                activeRipple1MeshRefs.current[i] = el;
              }}
              position={[0, 0.005, 0]}
              rotation={[-Math.PI * 0.5, 0, 0]}
            >
              <ringGeometry args={[0.205, 0.245, 32]} />
              <meshBasicMaterial
                ref={(el) => {
                  activeRipple1MatRefs.current[i] = el;
                }}
                color="#f59e0b"
                transparent
                opacity={0.75}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>

            {/* Concentric golden ripple 2 (phase-offset) */}
            <mesh
              ref={(el) => {
                activeRipple2MeshRefs.current[i] = el;
              }}
              position={[0, 0.004, 0]}
              rotation={[-Math.PI * 0.5, 0, 0]}
            >
              <ringGeometry args={[0.205, 0.235, 32]} />
              <meshBasicMaterial
                ref={(el) => {
                  activeRipple2MatRefs.current[i] = el;
                }}
                color="#f59e0b"
                transparent
                opacity={0.5}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
          </group>

          {/* Crystalline Diamond body exclusively for Harmonics (◇ over the fret wire!) */}
          <group
            ref={(el) => {
              activeHarmonicBodyRefs.current[i] = el;
            }}
            visible={false}
          >
            {/* Dark diamond backing for crisp contrast on any wood */}
            <mesh position={[0, -0.005, 0]} rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}>
              <circleGeometry args={[0.31, 4]} />
              <meshBasicMaterial
                color="#06131c"
                transparent
                opacity={0.92}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Glowing crystalline ice-cyan diamond core */}
            <mesh position={[0, 0.008, 0]} rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}>
              <circleGeometry args={[0.25, 4]} />
              <meshBasicMaterial
                color="#67e8f9"
                transparent
                opacity={0.82}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Bright white crystalline diamond frame */}
            <mesh position={[0, 0.018, 0]} rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}>
              <ringGeometry args={[0.22, 0.275, 4]} />
              <meshBasicMaterial color="#ecfeff" side={THREE.DoubleSide} />
            </mesh>

            {/* Expanding crystalline diamond chime ripple */}
            <mesh
              ref={(el) => {
                activeHarmonicRippleRefs.current[i] = el;
              }}
              position={[0, 0.01, 0]}
              rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}
            >
              <ringGeometry args={[0.24, 0.285, 4]} />
              <meshBasicMaterial
                ref={(el) => {
                  activeHarmonicRippleMatRefs.current[i] = el;
                }}
                color="#67e8f9"
                transparent
                opacity={0.85}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>

            {/* Floating rotating crystalline octahedron glint */}
            <mesh
              ref={(el) => {
                activeHarmonicCrystalRefs.current[i] = el;
              }}
              position={[0, 0.18, 0]}
            >
              <octahedronGeometry args={[0.095, 0]} />
              <meshBasicMaterial color="#ecfeff" transparent opacity={0.9} />
            </mesh>
          </group>

          <Text
            ref={(el) => {
              activeTextRefs.current[i] = el as unknown as TroikaTextHandle | null;
            }}
            position={[0, 0.028, 0]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            fontSize={0.2}
            fontWeight={800}
            color="#0a0a0c"
            anchorX="center"
            anchorY="middle"
          >
            0
          </Text>

          {/* Crisp technique badge with dark outline for high contrast on maple */}
          <Text
            ref={(el) => {
              activeTechTextRefs.current[i] = el as unknown as TroikaTextHandle | null;
            }}
            position={[0.3, 0.15, -0.22]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            fontSize={0.18}
            fontWeight={800}
            color="#fef08a"
            outlineWidth={0.032}
            outlineColor="#090a0e"
            anchorX="center"
            anchorY="middle"
          >
            {''}
          </Text>
        </group>
      ))}

      {/* Pooled 3D Slide / Hammer-On / Pull-Off connector ribbons */}
      {activeIndices.map((i) => (
        <mesh
          key={`conn-${i}`}
          ref={(el) => {
            connectorMeshRefs.current[i] = el;
          }}
          visible={false}
        >
          <boxGeometry args={[1, 0.022, 0.14]} />
          <meshBasicMaterial
            ref={(el) => {
              connectorMatRefs.current[i] = el;
            }}
            color="#fbbf24"
            transparent
            opacity={0.4}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Pooled 3D Bend lateral stretch ribbon (shows string pull across fretboard) */}
      {activeIndices.map((i) => (
        <mesh
          key={`bend-stretch-${i}`}
          ref={(el) => {
            bendStretchMeshRefs.current[i] = el;
          }}
          visible={false}
        >
          <boxGeometry args={[0.24, 0.015, 1]} />
          <meshBasicMaterial
            ref={(el) => {
              bendStretchMatRefs.current[i] = el;
            }}
            color="#fde047"
            transparent
            opacity={0.42}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Look-ahead upcoming circles (Lesley dark disc + crisp white ring + gold countdown ring) */}
      {ghostIndices.map((i) => (
        <group
          key={`ghost-${i}`}
          ref={(el) => {
            ghostGroupRefs.current[i] = el;
          }}
          visible={false}
        >
          {/* Dark high-contrast upcoming disc */}
          <mesh rotation={[-Math.PI * 0.5, 0, 0]}>
            <circleGeometry args={[0.205, 24]} />
            <meshBasicMaterial color="#090a0e" transparent opacity={0.94} side={THREE.DoubleSide} />
          </mesh>

          {/* Crisp white outline ring */}
          <mesh position={[0, 0.004, 0]} rotation={[-Math.PI * 0.5, 0, 0]}>
            <ringGeometry args={[0.185, 0.214, 28]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.96} side={THREE.DoubleSide} />
          </mesh>

          {/* Contracting golden look-ahead ring */}
          <mesh
            ref={(el) => {
              ghostRingMeshRefs.current[i] = el;
            }}
            position={[0, 0.008, 0]}
            rotation={[-Math.PI * 0.5, 0, 0]}
          >
            <ringGeometry args={[0.175, 0.215, 28]} />
            <meshBasicMaterial
              ref={(el) => {
                ghostRingMatRefs.current[i] = el;
              }}
              color="#fbbf24"
              transparent
              opacity={0.6}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>

          <Text
            ref={(el) => {
              ghostTextRefs.current[i] = el as unknown as TroikaTextHandle | null;
            }}
            position={[0, 0.014, 0]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            fontSize={0.175}
            fontWeight={700}
            color="#f8fafc"
            anchorX="center"
            anchorY="middle"
          >
            0
          </Text>
        </group>
      ))}
    </group>
  );
}
