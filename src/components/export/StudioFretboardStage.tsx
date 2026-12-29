import { Suspense, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { ExportAnimState, ExportAspectRatio } from '../../core/export/VideoExportEngine';
import { sampleDifficultyBgColor } from '../../core/music/DifficultyAnalyzer';
import { evaluatePercussionFlash } from '../../core/music/PercussionAnalyzer';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';
import { CapoBar3D } from '../fretboard3d/CapoBar3D';
import { DynamicStrings } from '../fretboard3d/DynamicStrings';
import { FretNumbers } from '../fretboard3d/FretNumbers';
import { GlbGuitarModel } from '../fretboard3d/GlbGuitarModel';
import { InstrumentBody } from '../fretboard3d/InstrumentBody';
import { LeapingCometOrbs } from '../fretboard3d/LeapingCometOrbs';
import { NeckMesh } from '../fretboard3d/NeckMesh';
import { NoteMarkers } from '../fretboard3d/NoteMarkers';
import { WebGLErrorBoundary } from '../fretboard3d/WebGLErrorBoundary';
import { getFretCenterX } from '../fretboard3d/fretboardGeometry';
import {
  INSTRUMENT_PRESETS,
  resolveEffectiveInstrumentModel,
  type InstrumentModelId,
} from '../fretboard3d/instrumentPresets';

const STUDIO_LANDSCAPE_Y = -0.34;
const STUDIO_PORTRAIT_Y = -0.94;
const HERO_FOCUS_X = getFretCenterX(7);
const HERO_ZOOM_MULT = 1.85;

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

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
    const { trackNotes, activeNotes } = playbackRef;
    const currentMs = getInterpolatedCurrentMs();

    // During playing (and to pre-aim the first target during intro), compute exact fretted bounds
    if (anim.phase !== 'outro') {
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
        const windowEnd = currentMs + 1650;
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
        const clampedMin = Math.max(getFretCenterX(1), minX);
        const clampedMax = Math.min(getFretCenterX(21), maxX);
        const midX = (clampedMin + clampedMax) * 0.5;
        const spanX = Math.max(0, clampedMax - clampedMin);
        desiredLocalX = Math.max(getFretCenterX(2), Math.min(getFretCenterX(18), midX));

        // Strict framing for narrow 9:16 vertical AND 16:9 horizontal so no note ever clips!
        const comfortableSpan = isVertical ? 2.4 : 4.0;
        const spanZoom =
          spanX > comfortableSpan
            ? 1.0 + (spanX - comfortableSpan) * (isVertical ? 0.24 : 0.17)
            : 1.0;

        let maxActiveDist = 0;
        for (let i = 0; i < activeNotes.length; i++) {
          const note = activeNotes[i]!;
          if (note.fret <= 0) continue;
          const d = Math.abs(getFretCenterX(note.fret) - currentFocusX.current);
          if (d > maxActiveDist) maxActiveDist = d;
        }
        const safeHalfAt1x = isVertical ? 1.75 : 2.85;
        const containmentZoom =
          maxActiveDist > safeHalfAt1x ? (maxActiveDist / safeHalfAt1x) * 1.12 : 1.0;

        desiredZoom = Math.max(1.0, Math.min(2.85, Math.max(spanZoom, containmentZoom)));
      }
    }

    const zoomRate = desiredZoom > currentSpanZoom.current ? 6.8 : 1.4;
    currentSpanZoom.current = THREE.MathUtils.lerp(
      currentSpanZoom.current,
      desiredZoom,
      1 - Math.exp(-safeDelta * zoomRate),
    );
    currentFocusX.current = THREE.MathUtils.lerp(
      currentFocusX.current,
      desiredLocalX,
      1 - Math.exp(-safeDelta * 2.8),
    );

    // Perfectly symmetric loopable intro (hero -> playing) & outro (playing -> hero):
    // frame 0 of intro and last frame of outro share the EXACT same hero pose!
    let effectiveFocusX = currentFocusX.current;
    let animMultiplier = 1.0;
    if (anim.phase === 'intro') {
      const e = easeInOutCubic(anim.progress);
      effectiveFocusX = THREE.MathUtils.lerp(HERO_FOCUS_X, currentFocusX.current, e);
      animMultiplier = THREE.MathUtils.lerp(HERO_ZOOM_MULT, 1.0, e);
    } else if (anim.phase === 'outro') {
      const e = easeInOutCubic(anim.progress);
      effectiveFocusX = THREE.MathUtils.lerp(currentFocusX.current, HERO_FOCUS_X, e);
      animMultiplier = THREE.MathUtils.lerp(1.0, HERO_ZOOM_MULT, e);
    }

    const worldFocus = localXToWorld(effectiveFocusX, diagonalY);
    const baseScale =
      (((isVertical ? 1.24 : 0.98) * currentSpanZoom.current) / Math.max(0.55, cameraZoom)) *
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

/**
 * Enhances the studio guitar meshes with max texture anisotropy, crisp shadow casting/receiving,
 * and glossy lacquer/chrome environment reflections exclusively inside the Video Export Studio,
 * restoring original material properties cleanly on unmount so practice mode is untouched.
 */
function StudioGuitarMaterialPolish({
  guitarGroupRef,
}: {
  guitarGroupRef: MutableRefObject<THREE.Group | null>;
}) {
  const { gl } = useThree();

  useEffect(() => {
    const group = guitarGroupRef.current;
    if (!group) return;

    const maxAniso = gl.capabilities.getMaxAnisotropy();
    const savedMaterials = new Map<
      THREE.MeshStandardMaterial,
      { envMapIntensity: number; roughness: number }
    >();
    const savedTextures = new Map<THREE.Texture, number>();

    const applyPolish = () => {
      group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = false;
        obj.receiveShadow = false;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial && !savedMaterials.has(m)) {
            savedMaterials.set(m, {
              envMapIntensity: m.envMapIntensity,
              roughness: m.roughness,
            });
            m.envMapIntensity = Math.max(2.1, m.envMapIntensity * 2.0);
            m.roughness = Math.max(0.08, m.roughness * 0.82);
            m.needsUpdate = true;

            const maps = [m.map, m.normalMap, m.roughnessMap, m.metalnessMap];
            for (const tex of maps) {
              if (tex && !savedTextures.has(tex)) {
                savedTextures.set(tex, tex.anisotropy);
                tex.anisotropy = maxAniso;
                tex.needsUpdate = true;
              }
            }
          }
        }
      });
    };

    applyPolish();

    // Re-run once shortly after mount in case Suspense GLB finishes resolving
    const timer = window.setTimeout(() => {
      applyPolish();
    }, 300);

    return () => {
      window.clearTimeout(timer);
      for (const [mat, orig] of savedMaterials.entries()) {
        mat.envMapIntensity = orig.envMapIntensity;
        mat.roughness = orig.roughness;
        mat.needsUpdate = true;
      }
      for (const [tex, origAniso] of savedTextures.entries()) {
        tex.anisotropy = origAniso;
        tex.needsUpdate = true;
      }
    };
  }, [gl, guitarGroupRef]);

  return null;
}

const STUDIO_ATMOSPHERE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STUDIO_ATMOSPHERE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uFlash;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  void main() {
    // Dual studio spotlights + volumetric diagonal stage beam
    vec2 keyCenter = vec2(0.46 + sin(uTime * 0.4) * 0.09, 0.48 + cos(uTime * 0.3) * 0.06);
    float dKey = length((vUv - keyCenter) * vec2(1.15, 0.95));
    float keyGlow = smoothstep(0.95, 0.0, dKey) * (0.42 + uIntensity * 0.38);

    vec2 rimCenter = vec2(0.75 + cos(uTime * 0.33) * 0.08, 0.25 + sin(uTime * 0.27) * 0.07);
    float dRim = length((vUv - rimCenter) * vec2(1.1, 1.1));
    float rimGlow = smoothstep(0.85, 0.0, dRim) * (0.28 + uIntensity * 0.35);

    // Sweeping soft studio light shafts
    float diag = (vUv.x - 0.5) * 0.85 - (vUv.y - 0.5) * 0.6;
    float beam1 = smoothstep(0.28, 0.0, abs(diag - sin(uTime * 0.55) * 0.32));
    float beam2 = smoothstep(0.22, 0.0, abs(diag + 0.28 - cos(uTime * 0.4) * 0.22));
    float beams = (beam1 * 0.16 + beam2 * 0.11) * (0.65 + uIntensity * 0.85);

    // Subtle dithering grain eliminates dark H.264/MP4 banding on Reels/TikTok
    float grain = (hash(vUv * 512.0 + fract(uTime)) - 0.5) * 0.022;

    // Subtle white percussion pulse synced to kick/snare/crash hits
    float flashCenter = smoothstep(1.25, 0.0, length((vUv - vec2(0.5, 0.5)) * vec2(1.0, 1.1)));
    float flashAmt = uFlash * (0.04 + flashCenter * 0.06);
    vec3 col = uAccent * (keyGlow + beams) + uSecondary * rimGlow + vec3(0.95, 0.97, 1.0) * flashAmt + grain;
    float alpha = clamp(keyGlow * 0.78 + rimGlow * 0.65 + beams * 0.9 + flashAmt, 0.0, 0.84);
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Generates a procedural studio softbox PMREM environment map once on mount so the
 * red Stratocaster lacquer, chrome bridge, tuning pegs, and metallic frets catch
 * real glossy studio reflections (zero HDRI download, zero per-frame GPU cost).
 */
function StudioSoftboxEnvironment() {
  const { gl } = useThree();

  const envRT = useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#0c1018');

    const panelGeo = new THREE.PlaneGeometry(14, 6);
    const warmMat = new THREE.MeshBasicMaterial({ color: '#fff3d6', side: THREE.DoubleSide });
    const coolMat = new THREE.MeshBasicMaterial({ color: '#7dd3fc', side: THREE.DoubleSide });
    const accentMat = new THREE.MeshBasicMaterial({ color: '#f472b6', side: THREE.DoubleSide });

    // Overhead warm key softbox
    const topBox = new THREE.Mesh(panelGeo, warmMat);
    topBox.position.set(0, 12, 2);
    topBox.rotation.x = Math.PI * 0.5;
    envScene.add(topBox);

    // Left cool cyan rim strip
    const leftBox = new THREE.Mesh(panelGeo, coolMat);
    leftBox.position.set(-14, 5, -4);
    leftBox.lookAt(0, 0, 0);
    envScene.add(leftBox);

    // Right warm-magenta rim strip for dramatic guitar body highlights
    const rightBox = new THREE.Mesh(panelGeo, accentMat);
    rightBox.position.set(14, 4, 6);
    rightBox.lookAt(0, 0, 0);
    envScene.add(rightBox);

    const rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    panelGeo.dispose();
    warmMat.dispose();
    coolMat.dispose();
    accentMat.dispose();
    return rt;
  }, [gl]);

  useEffect(() => {
    return () => {
      envRT.dispose();
    };
  }, [envRT]);

  return <primitive object={envRT.texture} attach="environment" />;
}

/**
 * Custom GLSL Studio Atmosphere Shader mounted behind the 3D guitar exclusively
 * inside the Video Export Studio. Renders velvet spotlight sweeps, difficulty-reactive
 * color aura, and subtle anti-banding micro-grain so H.264/MP4 gradients stay silky smooth.
 */
function StudioAtmosphereShader() {
  const { camera } = useThree();
  const meshRef = useRef<THREE.Mesh | null>(null);
  const matRef = useRef<THREE.ShaderMaterial | null>(null);
  const currentIntensity = useRef(0);
  const rgbScratch = useRef({ r: 0, g: 0, b: 0 });
  const lookDir = useRef(new THREE.Vector3());

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 0.25 },
      uFlash: { value: 0 },
      uAccent: { value: new THREE.Color('#38bdf8') },
      uSecondary: { value: new THREE.Color('#f43f5e') },
    }),
    [],
  );

  useFrame((state, delta) => {
    const mesh = meshRef.current;
    const mat = matRef.current;
    if (!mesh || !mat) return;

    camera.getWorldDirection(lookDir.current);
    mesh.position.copy(camera.position).addScaledVector(lookDir.current, 42);
    mesh.quaternion.copy(camera.quaternion);

    const diffs = playbackRef.measureDifficulty;
    const target =
      diffs.length > 0
        ? (diffs[Math.max(0, Math.min(diffs.length - 1, playbackRef.currentMeasure))] ?? 0)
        : 0;
    const alpha = 1 - Math.exp(-Math.min(0.08, delta) * 2.5);
    currentIntensity.current = THREE.MathUtils.lerp(currentIntensity.current, target, alpha);

    const t = playbackRef.exportElapsedSec ?? state.clock.elapsedTime;
    mat.uniforms.uTime!.value = t;
    mat.uniforms.uIntensity!.value = currentIntensity.current;
    const flash =
      playbackRef.isPlaying || playbackRef.exportTimeMs !== null
        ? evaluatePercussionFlash(playbackRef.percussionHits, getInterpolatedCurrentMs())
        : 0;
    mat.uniforms.uFlash!.value = flash;
    const rgb = sampleDifficultyBgColor(currentIntensity.current, rgbScratch.current);
    (mat.uniforms.uAccent!.value as THREE.Color).setRGB(
      Math.min(1, (rgb.r + 95) / 255),
      Math.min(1, (rgb.g + 65) / 255),
      Math.min(1, (rgb.b + 120) / 255),
    );
    (mat.uniforms.uSecondary!.value as THREE.Color).setRGB(
      Math.min(1, 0.55 + currentIntensity.current * 0.45),
      Math.min(1, 0.2 + (1 - currentIntensity.current) * 0.28),
      Math.min(1, 0.45 + (1 - currentIntensity.current) * 0.35),
    );
  });

  return (
    <mesh ref={meshRef} renderOrder={-10}>
      <planeGeometry args={[90, 90]} />
      <shaderMaterial
        ref={matRef}
        depthWrite={false}
        depthTest
        transparent
        uniforms={uniforms}
        vertexShader={STUDIO_ATMOSPHERE_VERT}
        fragmentShader={STUDIO_ATMOSPHERE_FRAG}
      />
    </mesh>
  );
}

/**
 * Exposes a single-pass synchronous render trigger so the offline MP4 renderer
 * steps `useFrame` and renders WebGL ONCE per frame (zero duplicate GPU passes!).
 */
function OfflineRenderBridge({
  renderFrameRef,
}: {
  renderFrameRef: MutableRefObject<((deltaSec: number) => void) | null>;
}) {
  const { advance } = useThree();
  const virtualMsRef = useRef(0);

  useEffect(() => {
    renderFrameRef.current = (deltaSec: number) => {
      virtualMsRef.current += deltaSec * 1000;
      advance(virtualMsRef.current, false);
    };
    return () => {
      renderFrameRef.current = null;
    };
  }, [advance, renderFrameRef]);

  return null;
}

interface StudioFretboardStageProps {
  aspectRatio: ExportAspectRatio;
  stringCount: number;
  tuning: number[];
  instrumentModel: InstrumentModelId;
  cameraZoom: number;
  isExporting: boolean;
  exportAnimRef: MutableRefObject<ExportAnimState>;
  renderFrameRef: MutableRefObject<((deltaSec: number) => void) | null>;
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
  isExporting,
  exportAnimRef,
  renderFrameRef,
  onCanvasReady,
}: StudioFretboardStageProps) {
  const orbGroupRef = useRef<THREE.Group | null>(null);
  const guitarGroupRef = useRef<THREE.Group | null>(null);
  const capoFret = useAppStore((s) => s.capoFret);
  const isVertical = aspectRatio === '9:16';
  const diagonalY = isVertical ? STUDIO_PORTRAIT_Y : STUDIO_LANDSCAPE_Y;
  const effectiveModelId: InstrumentModelId = resolveEffectiveInstrumentModel(
    instrumentModel,
    stringCount,
  );
  const preset = INSTRUMENT_PRESETS[effectiveModelId];
  const useGlbModel = Boolean(
    preset.isGlbModel && (!preset.glbStringCount || preset.glbStringCount === stringCount),
  );

  useEffect(() => {
    return () => {
      onCanvasReady(null);
    };
  }, [onCanvasReady]);

  const initialWorld = localXToWorld(getFretCenterX(5), diagonalY);

  return (
    <WebGLErrorBoundary onRetry={() => {}}>
      <Canvas
        frameloop={isExporting ? 'never' : 'always'}
        dpr={2}
        gl={{
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.24,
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
        {/* Realistic multi-point studio lighting (softboxes + key + warm/cool rim, zero harsh shadows) */}
        <ambientLight intensity={0.72} />
        <hemisphereLight args={['#f1f5f9', '#111827', 0.85]} />
        <directionalLight position={[10, 24, 12]} intensity={2.05} color="#fff8eb" />
        <directionalLight position={[-12, 14, -8]} intensity={0.75} color="#bae6fd" />
        <pointLight position={[-6, 11, -7]} intensity={1.35} color="#38bdf8" distance={45} />
        <pointLight position={[22, 10, 9]} intensity={1.45} color="#fde68a" distance={45} />
        <spotLight
          position={[8, 18, -10]}
          angle={0.5}
          penumbra={0.9}
          intensity={1.4}
          color="#f8fafc"
        />

        <StudioSoftboxEnvironment />
        <StudioGuitarMaterialPolish guitarGroupRef={guitarGroupRef} />
        <StudioAtmosphereShader />
        <OfflineRenderBridge renderFrameRef={renderFrameRef} />
        <StudioSmartCamera
          diagonalY={diagonalY}
          isVertical={isVertical}
          cameraZoom={cameraZoom}
          exportAnimRef={exportAnimRef}
          orbGroupRef={orbGroupRef}
        />

        <group rotation={[0, diagonalY, 0]}>
          {/* Only physical guitar geometry receives studio material polish */}
          <group ref={guitarGroupRef}>
            {useGlbModel ? (
              <Suspense fallback={<NeckMesh stringCount={stringCount} preset={preset} />}>
                <GlbGuitarModel modelId={effectiveModelId} />
              </Suspense>
            ) : (
              <>
                <InstrumentBody stringCount={stringCount} preset={preset} />
                <NeckMesh stringCount={stringCount} preset={preset} />
              </>
            )}
          </group>
          <DynamicStrings stringCount={stringCount} preset={preset} capoFret={capoFret} />
          {capoFret > 0 && <CapoBar3D capoFret={capoFret} stringCount={stringCount} />}
          <NoteMarkers stringCount={stringCount} capoFret={capoFret} />
          <group ref={orbGroupRef}>
            <LeapingCometOrbs stringCount={stringCount} capoFret={capoFret} />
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
