import { useMemo } from 'react';
import { getFretCenterX, getFretWireX, getNeckWidth } from './fretboardGeometry';

interface CapoBar3DProps {
  capoFret: number;
  stringCount: number;
}

/**
 * Sleek anodized metallic capo clamp mounted across `capoFret` in neck-local coordinates,
 * paired with a subtle translucent dimming strip over frets 1..capoFret-1 behind the capo.
 */
export function CapoBar3D({ capoFret, stringCount }: CapoBar3DProps) {
  const layout = useMemo(() => {
    const fret = Math.max(1, Math.min(9, Math.round(capoFret)));
    const neckWidth = getNeckWidth(stringCount);
    const barX = getFretCenterX(fret);
    const dimEndX = Math.max(0, getFretWireX(fret - 1));
    const dimWidth = Math.max(0, dimEndX);
    const barDepth = neckWidth + 0.34;
    return { fret, neckWidth, barX, dimWidth, barDepth };
  }, [capoFret, stringCount]);

  if (capoFret <= 0) return null;

  return (
    <group name="capo-bar-3d">
      {/* Subtle translucent mask dimming inactive frets behind the capo */}
      {layout.dimWidth > 0.05 && (
        <mesh
          position={[layout.dimWidth * 0.5, 0.145, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <planeGeometry args={[layout.dimWidth, layout.neckWidth + 0.06]} />
          <meshBasicMaterial color="#090b10" transparent opacity={0.48} depthWrite={false} />
        </mesh>
      )}

      {/* Main rubber/silicone fret cushion seated squarely over the strings */}
      <mesh position={[layout.barX, 0.21, 0]}>
        <boxGeometry args={[0.17, 0.075, layout.neckWidth + 0.08]} />
        <meshStandardMaterial color="#181b20" roughness={0.72} metalness={0.12} />
      </mesh>

      {/* Brushed aluminum capo jaw bar */}
      <mesh position={[layout.barX, 0.285, 0]}>
        <boxGeometry args={[0.21, 0.085, layout.barDepth]} />
        <meshStandardMaterial
          color="#d4d8df"
          metalness={0.85}
          roughness={0.22}
          emissive="#1e293b"
          emissiveIntensity={0.22}
        />
      </mesh>

      {/* Subtle accent trim strip so the capo reads crisply from every camera angle */}
      <mesh position={[layout.barX, 0.33, 0]}>
        <boxGeometry args={[0.07, 0.014, layout.neckWidth + 0.06]} />
        <meshStandardMaterial
          color="#38bdf8"
          emissive="#0284c7"
          emissiveIntensity={0.75}
          roughness={0.25}
          metalness={0.4}
        />
      </mesh>

      {/* End clamp caps */}
      <mesh position={[layout.barX, 0.23, layout.barDepth * 0.5]}>
        <cylinderGeometry args={[0.11, 0.11, 0.18, 12]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.28} />
      </mesh>
      <mesh position={[layout.barX, 0.23, -layout.barDepth * 0.5]}>
        <cylinderGeometry args={[0.11, 0.11, 0.18, 12]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.28} />
      </mesh>
    </group>
  );
}
