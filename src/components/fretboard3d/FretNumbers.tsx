import { useMemo, useRef } from 'react';
import { Text } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getStringLabels } from '../../core/music/TuningHelper';
import { playbackRef } from '../../store/playbackRef';
import { TOTAL_FRETS, getFretCenterX, getNeckWidth, getStringZ } from './fretboardGeometry';

const LANDMARK_FRETS = new Set([1, 3, 5, 7, 9, 12, 15, 17, 19, 21]);

interface TroikaTextLike {
  color: string;
}

interface FretNumbersProps {
  stringCount: number;
  tuning: number[];
  uprightRotation?: number;
  isVerticalView?: boolean;
}

export function FretNumbers({
  stringCount,
  tuning,
  uprightRotation = 0,
  isVerticalView = false,
}: FretNumbersProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const neckWidth = useMemo(() => getNeckWidth(count), [count]);
  const stringLabels = useMemo(() => getStringLabels(tuning, count), [tuning, count]);

  const fretGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const fretTextRefs = useRef<Array<TroikaTextLike | null>>([]);
  const fretGlowRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeFretsRef = useRef<Set<number>>(new Set());
  const frets = useMemo(() => Array.from({ length: TOTAL_FRETS }, (_, i) => i + 1), []);

  useFrame((_, delta) => {
    const activeFrets = activeFretsRef.current;
    activeFrets.clear();
    for (const note of playbackRef.activeNotes) {
      activeFrets.add(note.fret);
    }

    const lerpFactor = 1 - Math.exp(-delta * 14);

    for (let f = 1; f <= TOTAL_FRETS; f++) {
      const isActive = activeFrets.has(f);
      const group = fretGroupRefs.current[f];
      const text = fretTextRefs.current[f];
      const glow = fretGlowRefs.current[f];

      if (group) {
        const targetScale = isActive ? 1.45 : 1.0;
        const nextScale = THREE.MathUtils.lerp(group.scale.x, targetScale, lerpFactor);
        group.scale.setScalar(nextScale);
      }

      if (text) {
        text.color = isActive ? '#fde047' : LANDMARK_FRETS.has(f) ? '#d4d4d8' : '#71717a';
      }

      if (glow) {
        glow.opacity = THREE.MathUtils.lerp(glow.opacity, isActive ? 0.32 : 0, lerpFactor);
      }
    }
  });

  return (
    <group>
      {/* Fret numbers: upper-right (-Z) side on mobile/vertical (like notedropguitar),
          left/low-E (+Z) side on landscape desktop */}
      {frets.map((fret) => {
        const x = getFretCenterX(fret);
        const sideOffset = neckWidth * 0.5 + (isVerticalView ? 0.68 : 0.54);
        const z = isVerticalView ? -sideOffset : sideOffset;
        const isLandmark = LANDMARK_FRETS.has(fret);
        const baseFontSize = isVerticalView ? (isLandmark ? 0.4 : 0.32) : isLandmark ? 0.28 : 0.21;

        return (
          <group
            key={fret}
            ref={(el) => {
              fretGroupRefs.current[fret] = el;
            }}
            position={[x, 0.03, z]}
          >
            <mesh rotation={[-Math.PI * 0.5, 0, 0]} position={[0, -0.01, 0]}>
              <circleGeometry args={[isVerticalView ? 0.42 : 0.32, 24]} />
              <meshBasicMaterial
                ref={(el) => {
                  fretGlowRefs.current[fret] = el;
                }}
                color="#f59e0b"
                transparent
                opacity={0}
                depthWrite={false}
              />
            </mesh>

            <Text
              ref={(el) => {
                fretTextRefs.current[fret] = el as unknown as TroikaTextLike | null;
              }}
              rotation={[-Math.PI * 0.5, 0, uprightRotation]}
              fontSize={baseFontSize}
              fontWeight={isLandmark ? 700 : 500}
              color={isLandmark ? '#d4d4d8' : '#71717a'}
              anchorX="center"
              anchorY="middle"
            >
              {String(fret)}
            </Text>
          </group>
        );
      })}

      {/* Open string tuning labels just above the nut */}
      {stringLabels.map((label, idx) => (
        <Text
          key={`${label}-${idx}`}
          position={[0.16, 0.14, getStringZ(idx, count, 0)]}
          rotation={[-Math.PI * 0.5, 0, uprightRotation]}
          fontSize={0.14}
          fontWeight={700}
          color="#f8fafc"
          outlineWidth={0.024}
          outlineColor="#090a0e"
          anchorX="center"
          anchorY="middle"
        >
          {label}
        </Text>
      ))}
    </group>
  );
}
