import { Suspense, useEffect, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { ExportAnimState, ExportAspectRatio } from '../../core/export/VideoExportEngine';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { DynamicStrings } from '../fretboard3d/DynamicStrings';
import { FretNumbers } from '../fretboard3d/FretNumbers';
import { GlbGuitarModel } from '../fretboard3d/GlbGuitarModel';
import { InstrumentBody } from '../fretboard3d/InstrumentBody';
import { LeapingCometOrbs } from '../fretboard3d/LeapingCometOrbs';
import { NeckMesh } from '../fretboard3d/NeckMesh';
import { NoteMarkers } from '../fretboard3d/NoteMarkers';
import { WebGLErrorBoundary } from '../fretboard3d/WebGLErrorBoundary';
import { getFretCenterX } from '../fretboard3d/fretboardGeometry';
import { INSTRUMENT_PRESETS, type InstrumentModelId } from '../fretboard3d/instrumentPresets';

const STUDIO_LANDSCAPE_Y = -0.34;
const STUDIO_PORTRAIT_Y = -0.94;

function localXToWorld(localX: number, diagonalY: number): { x: number; z: number } {
  return {
    x: localX * Math.cos(diagonalY),
    z: -localX * Math.sin(diagonalY),
  };
}

function StudioSmartCamera({
  diagonalY,
  isVertical,
  cameraZoom,
  exportAnimRef,
  orbGroupRef,
}: {
  diagonalY: number;
  isVertical: boolean;
  cameraZoom: number;
  exportAnimRef: MutableRefObject<ExportAnimState>;
  orbGroupRef: MutableRefObject<THREE.Group | null>;
}) {
  const { camera } = useThree();
  const currentFocusX = useRef(getFretCenterX(5));
  const currentSpanZoom = useRef(1.0);
  const lookAtVec = useRef(new THREE.Vector3());

  useFrame((_, delta) => {
    const safeDelta = Math.min(0.08, delta);
    const anim = exportAnimRef.current;
    const isIntroOrOutro = anim.phase === 'intro' || anim.phase === 'outro';

    // Hide leaping comet orbs cleanly during intro/outro so the guitar rests untouched
    if (orbGroupRef.current) {
      orbGroupRef.current.visible = !isIntroOrOutro;
    }

    let desiredLocalX = currentFocusX.current;
    let desiredZoom = 1.0;

    if (!isIntroOrOutro) {
      const { trackNotes, activeNotes } = playbackRef;
      const currentMs = getInterpolatedCurrentMs();

      let minX = Infinity;
      let maxX = -Infinity;
      let count = 0;

      // Open strings (fret 0) span the full neck and are always visible,
      // so exclude them from camera framing & zoom calculations.
      const includeFret = (fret: number) => {
        if (fret <= 0) return;
        const x = getFretCenterX(Math.min(22, fret));
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        count += 1;
      };

      for (let i = 0; i < activeNotes.length; i++) {
        includeFret(activeNotes[i]!.fret);
      }

      const n = trackNotes.length;
      if (n > 0) {
        const windowStart = currentMs - 320;
        const windowEnd = currentMs + 1450;
        let low = 0;
        let high = n;
        while (low < high) {
          const mid = (low + high) >> 1;
          if ((trackNotes[mid]?.startMs ?? 0) < windowStart) low = mid + 1;
          else high = mid;
        }
        for (let i = low; i < n; i++) {
          const note = trackNotes[i]!;
          if (note.startMs > windowEnd) break;
          includeFret(note.fret);
        }
      }

      if (count > 0) {
        const clampedMin = Math.max(getFretCenterX(0), minX);
        const clampedMax = Math.min(getFretCenterX(20), maxX);
        const midX = (clampedMin + clampedMax) * 0.5;
        const spanX = Math.max(0, clampedMax - clampedMin);
        desiredLocalX = Math.max(getFretCenterX(2), Math.min(getFretCenterX(17), midX));
        desiredZoom = spanX > 4.2 ? Math.min(2.15, 1.0 + (spanX - 4.2) * 0.16) : 1.0;
      }
    }

    const zoomRate = desiredZoom > currentSpanZoom.current ? 4.5 : 1.3;
    currentSpanZoom.current = THREE.MathUtils.lerp(
      currentSpanZoom.current,
      desiredZoom,
      1 - Math.exp(-safeDelta * zoomRate),
    );
    currentFocusX.current = THREE.MathUtils.lerp(
      currentFocusX.current,
      desiredLocalX,
      1 - Math.exp(-safeDelta * 2.2),
    );

    // Smooth dedicated intro zoom-in (wide -> playing) and outro zoom-out (playing -> wide)
    let animMultiplier = 1.0;
    if (anim.phase === 'intro') {
      const t = Math.max(0, Math.min(1, anim.progress));
      const easeOut = 1 - Math.pow(1 - t, 3);
      animMultiplier = THREE.MathUtils.lerp(1.58, 1.0, easeOut);
    } else if (anim.phase === 'outro') {
      const t = Math.max(0, Math.min(1, anim.progress));
      const easeInOut = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      animMultiplier = THREE.MathUtils.lerp(1.0, 1.66, easeInOut);
    }

    const worldFocus = localXToWorld(currentFocusX.current, diagonalY);
    const baseScale =
      (((isVertical ? 1.18 : 0.96) * currentSpanZoom.current) / Math.max(0.55, cameraZoom)) *
      animMultiplier;

    camera.position.set(
      worldFocus.x + -0.35 * baseScale,
      9.4 * baseScale,
      worldFocus.z + 4.4 * baseScale,
    );
    lookAtVec.current.set(worldFocus.x, 0, worldFocus.z);
    camera.lookAt(lookAtVec.current);
  });

  return null;
}

interface StudioFretboardStageProps {
  aspectRatio: ExportAspectRatio;
  stringCount: number;
  tuning: number[];
  instrumentModel: InstrumentModelId;
  cameraZoom: number;
  exportAnimRef: MutableRefObject<ExportAnimState>;
  onCanvasReady: (canvas: HTMLCanvasElement | null) => void;
}

/**
 * Dedicated high-quality 3D stage mounted exclusively inside the desktop Video Export Studio.
 * Uses ACES Filmic tone mapping, soft studio shadows, multi-point rim/key lighting, and retina DPR
 * without affecting the lightweight practice mode renderer.
 */
export function StudioFretboardStage({
  aspectRatio,
  stringCount,
  tuning,
  instrumentModel,
  cameraZoom,
  exportAnimRef,
  onCanvasReady,
}: StudioFretboardStageProps) {
  const orbGroupRef = useRef<THREE.Group | null>(null);
  const isVertical = aspectRatio === '9:16';
  const diagonalY = isVertical ? STUDIO_PORTRAIT_Y : STUDIO_LANDSCAPE_Y;
  const effectiveModelId: InstrumentModelId =
    instrumentModel === 'strat-red-glb' && stringCount !== 6 ? 'ltd-te200' : instrumentModel;
  const preset = INSTRUMENT_PRESETS[effectiveModelId];
  const useGlbModel = Boolean(preset.isGlbModel && stringCount === 6);

  useEffect(() => {
    return () => {
      onCanvasReady(null);
    };
  }, [onCanvasReady]);

  const initialWorld = localXToWorld(getFretCenterX(5), diagonalY);

  return (
    <WebGLErrorBoundary onRetry={() => {}}>
      <Canvas
        frameloop="always"
        shadows
        dpr={[1.5, 2]}
        gl={{
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.16,
        }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          onCanvasReady(gl.domElement);
        }}
        camera={{
          position: [initialWorld.x - 0.35, 9.4, initialWorld.z + 4.4],
          fov: 38,
          near: 0.1,
          far: 160,
        }}
      >
        {/* Studio-exclusive 4-point cinematic lighting + soft shadow key */}
        <ambientLight intensity={0.85} />
        <hemisphereLight args={['#e2e8f0', '#0f172a', 0.65]} />
        <directionalLight
          position={[9, 26, 12]}
          intensity={2.15}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-bias={-0.0004}
        />
        <pointLight position={[-6, 11, -7]} intensity={1.35} color="#38bdf8" distance={45} />
        <pointLight position={[22, 10, 9]} intensity={1.4} color="#fde68a" distance={45} />
        <spotLight
          position={[8, 18, -10]}
          angle={0.48}
          penumbra={0.8}
          intensity={1.5}
          color="#f8fafc"
        />

        <StudioSmartCamera
          diagonalY={diagonalY}
          isVertical={isVertical}
          cameraZoom={cameraZoom}
          exportAnimRef={exportAnimRef}
          orbGroupRef={orbGroupRef}
        />

        <group rotation={[0, diagonalY, 0]}>
          {useGlbModel ? (
            <Suspense fallback={<NeckMesh stringCount={stringCount} preset={preset} />}>
              <GlbGuitarModel />
            </Suspense>
          ) : (
            <>
              <InstrumentBody stringCount={stringCount} preset={preset} />
              <NeckMesh stringCount={stringCount} preset={preset} />
            </>
          )}
          <DynamicStrings stringCount={stringCount} preset={preset} />
          <NoteMarkers stringCount={stringCount} />
          <group ref={orbGroupRef}>
            <LeapingCometOrbs stringCount={stringCount} />
          </group>
          <FretNumbers
            stringCount={stringCount}
            tuning={tuning}
            uprightRotation={-diagonalY}
            isVerticalView={isVertical}
          />
        </group>
      </Canvas>
    </WebGLErrorBoundary>
  );
}
