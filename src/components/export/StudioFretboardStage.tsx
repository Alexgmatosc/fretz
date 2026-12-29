import { Suspense, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  ExportAnimState,
  ExportAspectRatio,
  ExportBackgroundPresetId,
} from '../../core/export/VideoExportEngine';
import {
  createGradientPaletteScratch,
  sampleDifficultyGradient,
} from '../../core/music/DifficultyAnalyzer';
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

    // Optical framing offset for 9:16 safe-zone composition:
    // Shifts the guitar slightly down & left of raw screen center so the neck sits cleanly
    // in the open middle window between the top 2D tab (12.5–27%), the right IG/TikTok
    // 5-icon column (21% wide from 49.5% Y), and the bottom title + caption area (20.5%).
    const opticalOffsetX = isVertical ? 0.42 * baseScale : 0;
    const opticalOffsetZ = isVertical ? -0.32 * baseScale : 0;

    camera.position.set(
      worldFocus.x + opticalOffsetX + -0.35 * baseScale,
      9.4 * baseScale,
      worldFocus.z + opticalOffsetZ + 4.4 * baseScale,
    );
    lookAtVec.current.set(worldFocus.x + opticalOffsetX, 0, worldFocus.z + opticalOffsetZ);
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
  uniform float uAspect;
  uniform float uOpaque;
  uniform vec3 uBaseStart;
  uniform vec3 uBaseEnd;
  uniform vec3 uOrbA;
  uniform vec3 uOrbB;
  uniform vec3 uOrbC;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float softBlob(vec2 uv, vec2 center, float radius, float aspect) {
    vec2 d = (uv - center) * vec2(aspect, 1.0);
    float dist = length(d) / max(0.1, radius);
    float f = 1.0 - smoothstep(0.0, 1.0, dist);
    return f * f * (3.0 - 2.0 * f);
  }

  void main() {
    float t = uTime;

    // 1. Subtle liquid domain warp for layered atmospheric depth
    vec2 warpSlow = vec2(
      sin(vUv.y * 2.4 + t * 0.42) * 0.08 + cos(vUv.x * 1.9 - t * 0.31) * 0.05,
      cos(vUv.x * 2.3 + t * 0.37) * 0.08 + sin(vUv.y * 2.1 + t * 0.29) * 0.05
    );
    vec2 warpNear = vec2(
      sin(vUv.y * 3.8 - t * 0.68 + warpSlow.x * 4.0) * 0.045,
      cos(vUv.x * 3.5 + t * 0.59 + warpSlow.y * 4.0) * 0.045
    );

    vec2 uvDeep = vUv + warpSlow;
    vec2 uvMid = vUv + warpSlow * 0.65 + warpNear;

    // Harmonize tonal layers so depth feels lush and close-toned
    vec3 toneDeep = mix(uBaseStart, uBaseEnd, 0.45);
    vec3 toneA = mix(uBaseEnd, uOrbA, 0.50 + uIntensity * 0.20);
    vec3 toneB = mix(uBaseStart, uOrbB, 0.46 + uIntensity * 0.18);
    vec3 toneC = mix(uBaseEnd, uOrbC, 0.42 + uIntensity * 0.16);
    vec3 toneMist = mix(toneA, toneB, 0.5) * 1.12;

    // 2. Deep drifting base gradient
    float ang = 2.1 + sin(t * 0.32) * 0.55;
    vec2 dir = vec2(cos(ang), sin(ang));
    float gradT = clamp(dot(uvDeep - 0.5, dir) + 0.5, 0.0, 1.0);
    vec3 col = mix(uBaseStart, uBaseEnd, smoothstep(0.0, 1.0, gradT));

    // 3. Mid-depth drifting tonal clouds with wide organic travel
    float travel = 0.24 + uIntensity * 0.16;
    float breath = 0.10 + uIntensity * 0.09;

    vec2 cA = vec2(0.28 + sin(t * 0.64) * travel, 0.68 + cos(t * 0.49 + 0.6) * travel * 0.85);
    vec2 cB = vec2(0.74 + cos(t * 0.53 + 1.8) * travel, 0.34 + sin(t * 0.71 + 0.9) * travel * 0.85);
    vec2 cC = vec2(0.50 + sin(t * 0.78 + 3.4) * travel * 1.05, 0.52 + cos(t * 0.61 + 2.3) * travel * 0.9);
    vec2 cD = vec2(0.45 + cos(t * 0.41 + 4.7) * travel * 1.1, 0.46 + sin(t * 0.46 + 1.4) * travel * 0.9);

    float rA = 0.78 + sin(t * 0.95) * breath;
    float rB = 0.82 + cos(t * 1.12 + 1.1) * breath;
    float rC = 0.72 + sin(t * 1.28 + 2.4) * breath;
    float rD = 0.88 + cos(t * 0.73 + 3.1) * breath;

    float wA = softBlob(uvMid, cA, rA, uAspect) * (0.60 + uIntensity * 0.20);
    float wB = softBlob(uvMid, cB, rB, uAspect) * (0.54 + uIntensity * 0.18);
    float wC = softBlob(uvDeep, cC, rC, uAspect) * (0.46 + uIntensity * 0.16);
    float wD = softBlob(uvDeep, cD, rD, uAspect) * 0.34;

    col = mix(col, toneDeep, clamp(wD, 0.0, 0.45));
    col = mix(col, toneA, clamp(wA, 0.0, 0.72));
    col = mix(col, toneB, clamp(wB, 0.0, 0.68));
    col = mix(col, toneC, clamp(wC, 0.0, 0.60));

    // 4. Subtle foreground atmospheric current
    float ribbon = sin((uvMid.x * 2.2 - uvMid.y * 1.6) * 2.6 + t * 0.75) * 0.5 + 0.5;
    float ribbon2 = cos((uvDeep.x * 1.7 + uvDeep.y * 2.1) * 2.2 - t * 0.52) * 0.5 + 0.5;
    float depthWave = smoothstep(0.25, 0.95, ribbon * ribbon2);
    col = mix(col, toneMist, depthWave * (0.14 + uIntensity * 0.08));

    // 5. Subtle dithering grain eliminates dark H.264/MP4 banding
    float grain = (hash(vUv * 512.0 + fract(t)) - 0.5) * 0.02;

    // 6. Subtle white percussion pulse synced to kick/snare/crash hits
    float flashCenter = 1.0 - smoothstep(0.0, 1.25, length((vUv - vec2(0.5, 0.5)) * vec2(1.0, 1.1)));
    float flashAmt = uFlash * (0.045 + flashCenter * 0.065);
    col = mix(col, vec3(0.95, 0.97, 1.0), clamp(flashAmt, 0.0, 0.11));
    col = max(col + grain, vec3(0.0));

    // Opaque for dynamic color themes; translucent aura overlay when custom photo is active
    float customAlpha = clamp((wA * 0.25 + wB * 0.22 + depthWave * 0.12 + flashAmt), 0.0, 0.34);
    float alpha = mix(customAlpha, 1.0, uOpaque);
    gl_FragColor = vec4(col, alpha);
  }
`;

interface StudioThemePalette {
  baseStart: [number, number, number];
  baseEnd: [number, number, number];
  orbA: [number, number, number];
  orbB: [number, number, number];
  orbC: [number, number, number];
}

const STATIC_DYNAMIC_THEMES: Record<
  Exclude<ExportBackgroundPresetId, 'dynamic' | 'custom'>,
  StudioThemePalette
> = {
  midnight: {
    baseStart: [9, 14, 28],
    baseEnd: [16, 29, 54],
    orbA: [56, 189, 248], // Sky cyan
    orbB: [37, 99, 235], // Royal cobalt
    orbC: [99, 102, 241], // Soft indigo
  },
  crimson: {
    baseStart: [30, 10, 24],
    baseEnd: [64, 15, 38],
    orbA: [244, 63, 94], // Rose crimson
    orbB: [190, 24, 93], // Deep magenta
    orbC: [251, 113, 133], // Warm coral-rose
  },
  amber: {
    baseStart: [28, 18, 11],
    baseEnd: [56, 34, 18],
    orbA: [245, 158, 11], // Warm amber
    orbB: [217, 119, 6], // Burnt honey
    orbC: [234, 88, 12], // Deep ember
  },
  pitch: {
    baseStart: [7, 8, 11],
    baseEnd: [16, 19, 26],
    orbA: [71, 85, 105], // Cool slate
    orbB: [51, 65, 85], // Deep steel
    orbC: [100, 116, 139], // Mist silver
  },
};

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
 * inside the Video Export Studio. Renders multi-layer liquid depth gradients for all
 * dynamic color themes (Dynamic #19, Midnight, Crimson, Amber, Pitch) so both the
 * live preview and offline MP4 export stay 100% WYSIWYG.
 */
function StudioAtmosphereShader({
  bgPreset,
  isVertical,
}: {
  bgPreset: ExportBackgroundPresetId;
  isVertical: boolean;
}) {
  const { camera } = useThree();
  const meshRef = useRef<THREE.Mesh | null>(null);
  const matRef = useRef<THREE.ShaderMaterial | null>(null);
  const currentIntensity = useRef(0);
  const phaseRef = useRef(0);
  const paletteScratch = useRef(createGradientPaletteScratch());
  const lookDir = useRef(new THREE.Vector3());

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 0.25 },
      uFlash: { value: 0 },
      uAspect: { value: isVertical ? 9 / 16 : 16 / 9 },
      uOpaque: { value: bgPreset === 'custom' ? 0 : 1 },
      uBaseStart: { value: new THREE.Color('#090e1c') },
      uBaseEnd: { value: new THREE.Color('#101d36') },
      uOrbA: { value: new THREE.Color('#38bdf8') },
      uOrbB: { value: new THREE.Color('#2563eb') },
      uOrbC: { value: new THREE.Color('#6366f1') },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    const mat = matRef.current;
    if (!mesh || !mat) return;

    camera.getWorldDirection(lookDir.current);
    mesh.position.copy(camera.position).addScaledVector(lookDir.current, 42);
    mesh.quaternion.copy(camera.quaternion);

    const safeDelta = Math.min(0.08, delta);
    const diffs = playbackRef.measureDifficulty;
    const target =
      diffs.length > 0
        ? (diffs[Math.max(0, Math.min(diffs.length - 1, playbackRef.currentMeasure))] ?? 0)
        : 0;
    const rate = target > currentIntensity.current ? 3.2 : 1.4;
    const alpha = 1 - Math.exp(-safeDelta * rate);
    currentIntensity.current = THREE.MathUtils.lerp(currentIntensity.current, target, alpha);

    // Accumulate smooth phase (or deterministic export time during offline MP4 render)
    const motionSpeed = 0.72 + currentIntensity.current * 2.2;
    phaseRef.current += safeDelta * motionSpeed;
    const t =
      playbackRef.exportElapsedSec !== null
        ? playbackRef.exportElapsedSec * (0.9 + currentIntensity.current * 1.4)
        : phaseRef.current;

    mat.uniforms.uTime!.value = t;
    mat.uniforms.uIntensity!.value = currentIntensity.current;
    mat.uniforms.uAspect!.value = isVertical ? 9 / 16 : 16 / 9;
    mat.uniforms.uOpaque!.value = bgPreset === 'custom' ? 0 : 1;

    const flash =
      playbackRef.isPlaying || playbackRef.exportTimeMs !== null
        ? evaluatePercussionFlash(playbackRef.percussionHits, getInterpolatedCurrentMs())
        : 0;
    mat.uniforms.uFlash!.value = flash;

    if (bgPreset === 'dynamic' || bgPreset === 'custom') {
      const p = sampleDifficultyGradient(currentIntensity.current, paletteScratch.current);
      (mat.uniforms.uBaseStart!.value as THREE.Color).setRGB(
        p.baseStart.r / 255,
        p.baseStart.g / 255,
        p.baseStart.b / 255,
      );
      (mat.uniforms.uBaseEnd!.value as THREE.Color).setRGB(
        p.baseEnd.r / 255,
        p.baseEnd.g / 255,
        p.baseEnd.b / 255,
      );
      (mat.uniforms.uOrbA!.value as THREE.Color).setRGB(
        p.orbA.r / 255,
        p.orbA.g / 255,
        p.orbA.b / 255,
      );
      (mat.uniforms.uOrbB!.value as THREE.Color).setRGB(
        p.orbB.r / 255,
        p.orbB.g / 255,
        p.orbB.b / 255,
      );
      (mat.uniforms.uOrbC!.value as THREE.Color).setRGB(
        p.orbC.r / 255,
        p.orbC.g / 255,
        p.orbC.b / 255,
      );
    } else {
      const theme = STATIC_DYNAMIC_THEMES[bgPreset];
      const boost = 1 + currentIntensity.current * 0.28;
      (mat.uniforms.uBaseStart!.value as THREE.Color).setRGB(
        theme.baseStart[0] / 255,
        theme.baseStart[1] / 255,
        theme.baseStart[2] / 255,
      );
      (mat.uniforms.uBaseEnd!.value as THREE.Color).setRGB(
        Math.min(1, (theme.baseEnd[0] * boost) / 255),
        Math.min(1, (theme.baseEnd[1] * boost) / 255),
        Math.min(1, (theme.baseEnd[2] * boost) / 255),
      );
      (mat.uniforms.uOrbA!.value as THREE.Color).setRGB(
        theme.orbA[0] / 255,
        theme.orbA[1] / 255,
        theme.orbA[2] / 255,
      );
      (mat.uniforms.uOrbB!.value as THREE.Color).setRGB(
        theme.orbB[0] / 255,
        theme.orbB[1] / 255,
        theme.orbB[2] / 255,
      );
      (mat.uniforms.uOrbC!.value as THREE.Color).setRGB(
        theme.orbC[0] / 255,
        theme.orbC[1] / 255,
        theme.orbC[2] / 255,
      );
    }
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
  bgPreset: ExportBackgroundPresetId;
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
  bgPreset,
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
        <StudioAtmosphereShader bgPreset={bgPreset} isVertical={isVertical} />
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
            capoFret={capoFret}
          />
        </group>
      </Canvas>
    </WebGLErrorBoundary>
  );
}
