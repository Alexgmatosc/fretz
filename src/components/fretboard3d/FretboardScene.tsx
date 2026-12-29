import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AlertTriangle, Camera, RotateCcw, Sparkles } from 'lucide-react';
import * as THREE from 'three';
import {
  createGradientPaletteScratch,
  sampleDifficultyGradient,
} from '../../core/music/DifficultyAnalyzer';
import { evaluatePercussionFlash } from '../../core/music/PercussionAnalyzer';
import { subscribeFrame, wakeFrameScheduler } from '../../store/frameScheduler';
import { saveUserPreferences } from '../../store/persistence';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';
import { CapoBar3D } from './CapoBar3D';
import { DynamicStrings } from './DynamicStrings';
import { FretNumbers } from './FretNumbers';
import { GlbGuitarModel } from './GlbGuitarModel';
import { InstrumentBody } from './InstrumentBody';
import { LeapingCometOrbs } from './LeapingCometOrbs';
import { NeckMesh } from './NeckMesh';
import { NoteMarkers } from './NoteMarkers';
import { WebGLErrorBoundary } from './WebGLErrorBoundary';
import { getFretCenterX } from './fretboardGeometry';
import {
  INSTRUMENT_PRESETS,
  INSTRUMENT_PRESET_LIST,
  resolveEffectiveInstrumentModel,
  type CameraPresetId,
  type InstrumentModelId,
} from './instrumentPresets';

const DESKTOP_GUITAR_DIAGONAL_Y = -0.34; // ~19.5° gentle diagonal for landscape
const PORTRAIT_GUITAR_DIAGONAL_Y = -0.94; // ~54° steeper diagonal for mobile/vertical screens

function localXToWorld(localX: number, diagonalY: number): { x: number; z: number } {
  return {
    x: localX * Math.cos(diagonalY),
    z: -localX * Math.sin(diagonalY),
  };
}

function getIsPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth || window.innerWidth < 768;
}

const CAMERA_PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'focus', label: 'Follow' },
  { id: 'pov', label: 'POV' },
  { id: 'instrument', label: 'Full' },
  { id: 'topdown', label: 'Top-Down' },
];

const CAMERA_OFFSETS: Record<CameraPresetId, readonly [number, number, number]> = {
  focus: [-0.35, 9.2, 4.4],
  pov: [-5.8, 3.6, 2.2],
  instrument: [-0.5, 27.0, 11.4],
  topdown: [0, 31.0, 0.8],
};

const BACKDROP_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

const BACKDROP_FRAGMENT_SHADER = /* glsl */ `
precision mediump float;
varying vec2 vUv;

uniform vec3 uBaseStart;
uniform vec3 uBaseEnd;
uniform vec3 uOrbA;
uniform vec3 uOrbB;
uniform vec3 uOrbC;
uniform float uIntensity;
uniform float uPhase;
uniform float uAspect;
uniform float uFlash;

// Triangular screen-space dither to eliminate 8-bit gradient banding
float ditherNoise(vec2 p) {
  float n = fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  return (n - 0.5) / 255.0;
}

float softBlob(vec2 uv, vec2 center, float radius, float aspect) {
  vec2 d = (uv - center) * vec2(aspect, 1.0);
  float dist = length(d) / max(0.1, radius);
  float f = 1.0 - smoothstep(0.0, 1.0, dist);
  return f * f * (3.0 - 2.0 * f);
}

void main() {
  // 1. Subtle liquid domain warp so gradients bend organically with real depth
  float t = uPhase;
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

  // Harmonize orb hues closer to the base palette for rich, tonal depth (never garish)
  vec3 toneDeep = mix(uBaseStart, uBaseEnd, 0.45);
  vec3 toneA = mix(uBaseEnd, uOrbA, 0.46 + uIntensity * 0.16);
  vec3 toneB = mix(uBaseStart, uOrbB, 0.42 + uIntensity * 0.15);
  vec3 toneC = mix(uBaseEnd, uOrbC, 0.38 + uIntensity * 0.14);
  vec3 toneMist = mix(toneA, toneB, 0.5) * 1.12;

  // 2. Deep drifting base gradient (slow rotating tonal foundation)
  float ang = 2.1 + sin(t * 0.32) * 0.55;
  vec2 dir = vec2(cos(ang), sin(ang));
  float gradT = clamp(dot(uvDeep - 0.5, dir) + 0.5, 0.0, 1.0);
  vec3 col = mix(uBaseStart, uBaseEnd, smoothstep(0.0, 1.0, gradT));

  // 3. Mid-depth drifting tonal clouds (wide, fluid orbits with parallax)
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

  float wA = softBlob(uvMid, cA, rA, uAspect) * (0.58 + uIntensity * 0.18);
  float wB = softBlob(uvMid, cB, rB, uAspect) * (0.52 + uIntensity * 0.18);
  float wC = softBlob(uvDeep, cC, rC, uAspect) * (0.44 + uIntensity * 0.16);
  float wD = softBlob(uvDeep, cD, rD, uAspect) * 0.34;

  col = mix(col, toneDeep, clamp(wD, 0.0, 0.45));
  col = mix(col, toneA, clamp(wA, 0.0, 0.68));
  col = mix(col, toneB, clamp(wB, 0.0, 0.64));
  col = mix(col, toneC, clamp(wC, 0.0, 0.58));

  // 4. Subtle foreground atmospheric depth current (creates parallax & liquid velvet feel)
  float ribbon = sin((uvMid.x * 2.2 - uvMid.y * 1.6) * 2.6 + t * 0.75) * 0.5 + 0.5;
  float ribbon2 = cos((uvDeep.x * 1.7 + uvDeep.y * 2.1) * 2.2 - t * 0.52) * 0.5 + 0.5;
  float depthWave = smoothstep(0.25, 0.95, ribbon * ribbon2);
  col = mix(col, toneMist, depthWave * (0.14 + uIntensity * 0.08));

  // 5. Soft studio vignette so strings and fret markers stay crisp & high-contrast
  vec2 vig = (vUv - 0.5) * 1.8;
  float vigAmt = smoothstep(0.45, 1.38, length(vig));
  col = mix(col, vec3(0.015, 0.018, 0.03), vigAmt * 0.52);

  // 6. Subtle white percussion pulse centered on the stage (never washes out strings)
  float centerMask = 1.0 - smoothstep(0.0, 1.35, length((vUv - vec2(0.5, 0.5)) * vec2(1.0, 1.15)));
  float flashAmt = uFlash * (0.045 + centerMask * 0.065);
  col = mix(col, vec3(0.95, 0.97, 1.0), clamp(flashAmt, 0.0, 0.11));

  col += ditherNoise(gl_FragCoord.xy);
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

const BACKDROP_QUAD_GEOMETRY = new THREE.PlaneGeometry(2, 2);

/**
 * Pure WebGL opaque aurora backdrop driven directly by a lightweight fragment shader
 * inside the existing `<Canvas>` (0 DOM repaints, 0 CSS blur, 0 alpha composition overhead).
 */
function DynamicBackdrop({ baseColor, enabled }: { baseColor: string; enabled: boolean }) {
  const { size } = useThree();
  const glowRef = useRef<THREE.PointLight | null>(null);
  const shaderMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const currentIntensity = useRef(0);
  const phaseRef = useRef(0);
  const paletteScratch = useRef(createGradientPaletteScratch());

  const uniforms = useMemo(() => {
    const p = sampleDifficultyGradient(0, createGradientPaletteScratch());
    return {
      uBaseStart: {
        value: new THREE.Color(p.baseStart.r / 255, p.baseStart.g / 255, p.baseStart.b / 255),
      },
      uBaseEnd: { value: new THREE.Color(p.baseEnd.r / 255, p.baseEnd.g / 255, p.baseEnd.b / 255) },
      uOrbA: { value: new THREE.Color(p.orbA.r / 255, p.orbA.g / 255, p.orbA.b / 255) },
      uOrbB: { value: new THREE.Color(p.orbB.r / 255, p.orbB.g / 255, p.orbB.b / 255) },
      uOrbC: { value: new THREE.Color(p.orbC.r / 255, p.orbC.g / 255, p.orbC.b / 255) },
      uIntensity: { value: 0 },
      uPhase: { value: 0 },
      uAspect: { value: 1.6 },
      uFlash: { value: 0 },
    };
  }, []);

  useEffect(() => {
    const mat = shaderMatRef.current;
    if (mat) {
      mat.uniforms.uAspect!.value = size.width / Math.max(1, size.height);
    }
  }, [size.width, size.height]);

  useEffect(() => {
    if (!enabled) {
      currentIntensity.current = 0;
      if (glowRef.current) {
        glowRef.current.intensity = 0;
      }
      return;
    }
    const p = sampleDifficultyGradient(currentIntensity.current, paletteScratch.current);
    const mat = shaderMatRef.current;
    if (mat) {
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
      mat.uniforms.uIntensity!.value = currentIntensity.current;
      mat.uniforms.uPhase!.value = phaseRef.current;
    }
    if (glowRef.current) {
      glowRef.current.color.setRGB(p.orbA.r / 255, p.orbA.g / 255, p.orbA.b / 255);
      glowRef.current.intensity = 0.35 + currentIntensity.current * 1.15;
    }
  }, [enabled]);

  useFrame((_, delta) => {
    if (!enabled || !playbackRef.dynamicBackgroundEnabled) {
      return;
    }

    const safeDelta = Math.min(0.08, delta);
    const diffs = playbackRef.measureDifficulty;
    const target =
      diffs.length > 0
        ? (diffs[Math.max(0, Math.min(diffs.length - 1, playbackRef.currentMeasure))] ?? 0)
        : 0;

    // Climb briskly into intense solos, settle back smoothly in calm verses
    const rate = target > currentIntensity.current ? 3.2 : 1.35;
    const alpha = 1 - Math.exp(-safeDelta * rate);
    currentIntensity.current = THREE.MathUtils.lerp(currentIntensity.current, target, alpha);

    // Accumulate smooth phase so motion feels alive even in calm passages and accelerates with difficulty
    const motionSpeed = 0.72 + currentIntensity.current * 2.25;
    phaseRef.current += safeDelta * motionSpeed;

    const p = sampleDifficultyGradient(currentIntensity.current, paletteScratch.current);
    const mat = shaderMatRef.current;
    if (mat) {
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
      mat.uniforms.uIntensity!.value = currentIntensity.current;
      mat.uniforms.uPhase!.value = phaseRef.current;
      const flash = playbackRef.isPlaying
        ? evaluatePercussionFlash(playbackRef.percussionHits, getInterpolatedCurrentMs())
        : 0;
      mat.uniforms.uFlash!.value = flash;
    }

    if (glowRef.current) {
      const flash = mat ? (mat.uniforms.uFlash!.value as number) : 0;
      glowRef.current.color.setRGB(p.orbA.r / 255, p.orbA.g / 255, p.orbA.b / 255);
      glowRef.current.intensity = 0.35 + currentIntensity.current * 1.15 + flash * 0.3;
    }
  });

  return (
    <>
      {!enabled && <color attach="background" args={[baseColor]} />}
      {!enabled && <fog attach="fog" args={[baseColor, 38, 85]} />}
      <mesh
        geometry={BACKDROP_QUAD_GEOMETRY}
        visible={enabled}
        frustumCulled={false}
        renderOrder={-1000}
      >
        <shaderMaterial
          ref={shaderMatRef}
          vertexShader={BACKDROP_VERTEX_SHADER}
          fragmentShader={BACKDROP_FRAGMENT_SHADER}
          uniforms={uniforms}
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <pointLight
        ref={glowRef}
        position={[12, 16, -6]}
        intensity={enabled ? 0.45 : 0}
        color="#38bdf8"
        distance={55}
      />
    </>
  );
}

/**
 * Coordinates R3F's `frameloop="demand"` rendering via Fretz's unified frameScheduler:
 * - While playing: runs at 60 FPS (or native 60/120 Hz when unthrottled) or 30 FPS Eco.
 * - While paused: only renders for ~900ms after any camera/instrument/seek interaction,
 *   then drops to 0 FPS (0% GPU usage!).
 */
function ThermalController({
  targetFps,
  cameraPreset,
  instrumentModel,
  stringCount,
  isVerticalView,
  dynamicBgEnabled,
}: {
  targetFps: 30 | 60;
  cameraPreset: CameraPresetId;
  instrumentModel: InstrumentModelId;
  stringCount: number;
  isVerticalView: boolean;
  dynamicBgEnabled: boolean;
}) {
  const { invalidate } = useThree();
  const burstUntilRef = useRef(0);

  // Trigger a short render burst whenever UI preset or track changes so lerp settles smoothly
  useEffect(() => {
    burstUntilRef.current = performance.now() + 900;
    wakeFrameScheduler(950);
    invalidate();
  }, [
    cameraPreset,
    instrumentModel,
    stringCount,
    targetFps,
    isVerticalView,
    dynamicBgEnabled,
    invalidate,
  ]);

  useEffect(() => {
    // At 60 FPS target, follow native rAF cadence (60 Hz or 120 Hz ProMotion) without software jitter;
    // at 30 FPS Eco, gate draws to ~33.3 ms for battery savings.
    const throttleMs = targetFps === 30 ? 1000 / 30 - 1.5 : 0;
    let lastDrawMs = 0;
    let lastKnownSync = playbackRef.lastUpdatedAt;

    return subscribeFrame((frame) => {
      if (frame.lastUpdatedAt !== lastKnownSync) {
        lastKnownSync = frame.lastUpdatedAt;
        burstUntilRef.current = frame.now + 450;
      }

      const needsFrame = frame.isPlaying || frame.now < burstUntilRef.current;
      if (needsFrame && (throttleMs === 0 || frame.now - lastDrawMs >= throttleMs)) {
        lastDrawMs = frame.now;
        invalidate();
      }
    }, 900);
  }, [targetFps, invalidate]);

  return null;
}

interface SmartCameraProps {
  cameraPreset: CameraPresetId;
  diagonalY: number;
  isVerticalView: boolean;
}

/**
 * Scans `trackNotes` in O(log N) for the local phrase window `[currentMs - 320, currentMs + 1450]`
 * so the camera knows ahead of time when fast/wide fret jumps are happening and smoothly zooms out
 * instead of whipping side-to-side.
 */
function measurePhraseWindowX(currentMs: number): {
  minX: number;
  maxX: number;
  count: number;
} {
  const { trackNotes, activeNotes, upcomingNotes } = playbackRef;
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

  // Always include every currently active note so marked notes never leave the frame
  for (let i = 0; i < activeNotes.length; i++) {
    includeFret(activeNotes[i]!.fret);
  }

  // Scan the phrase window around currentMs in trackNotes via binary search
  const n = trackNotes.length;
  if (n > 0) {
    const windowStart = currentMs - 320;
    const windowEnd = currentMs + 1450;

    let low = 0;
    let high = n;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((trackNotes[mid]?.startMs ?? 0) < windowStart) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    for (let i = low; i < n; i++) {
      const note = trackNotes[i]!;
      if (note.startMs > windowEnd) break;
      includeFret(note.fret);
    }
  } else {
    for (let i = 0; i < upcomingNotes.length; i++) {
      includeFret(upcomingNotes[i]!.fret);
    }
  }

  return { minX, maxX, count };
}

function SmartCamera({ cameraPreset, diagonalY, isVerticalView }: SmartCameraProps) {
  const { camera } = useThree();
  const currentFocusX = useRef(getFretCenterX(5));
  const currentZoom = useRef(1.0);
  const offsetVec = useRef(new THREE.Vector3(...CAMERA_OFFSETS[cameraPreset]));
  const targetOffset = useRef(new THREE.Vector3(...CAMERA_OFFSETS[cameraPreset]));
  const lookAtVec = useRef(new THREE.Vector3());

  useFrame((_, delta) => {
    const safeDelta = Math.min(0.08, delta);
    let desiredLocalX = 11.0;
    let desiredZoom = 1.0;
    let lateralRate = 2.4;

    if (cameraPreset === 'focus' || cameraPreset === 'pov') {
      const currentMs = getInterpolatedCurrentMs();
      const { minX, maxX, count } = measurePhraseWindowX(currentMs);

      if (count > 0) {
        const clampedMin = Math.max(getFretCenterX(0), minX);
        const clampedMax = Math.min(getFretCenterX(20), maxX);
        const phraseMidX = (clampedMin + clampedMax) * 0.5;
        const phraseSpanX = Math.max(0, clampedMax - clampedMin);

        // Zoom out cleanly whenever notes span a wide region or jump rapidly across frets,
        // keeping the exact same camera angle and minimizing horizontal camera travel.
        const comfortableCloseSpan = cameraPreset === 'pov' ? 3.2 : 4.2;
        const spanZoom =
          phraseSpanX > comfortableCloseSpan
            ? 1.0 + (phraseSpanX - comfortableCloseSpan) * 0.165
            : 1.0;

        // Also guarantee every currently active fretted note stays safely inside the current frame
        let maxActiveDist = 0;
        const { activeNotes } = playbackRef;
        for (let i = 0; i < activeNotes.length; i++) {
          const note = activeNotes[i]!;
          if (note.fret <= 0) continue;
          const ax = getFretCenterX(note.fret);
          const d = Math.abs(ax - currentFocusX.current);
          if (d > maxActiveDist) maxActiveDist = d;
        }
        const safeHalfAt1x = cameraPreset === 'pov' ? 2.1 : 2.9;
        const containmentZoom = maxActiveDist > safeHalfAt1x ? maxActiveDist / safeHalfAt1x : 1.0;

        desiredZoom = Math.max(1.0, Math.min(2.35, Math.max(spanZoom, containmentZoom)));
        desiredLocalX = Math.max(getFretCenterX(2), Math.min(getFretCenterX(17), phraseMidX));

        // Deadzone: if the entire phrase already fits inside the current frame, drift very gently
        // so fast passages look rock-steady instead of whipping left and right.
        const currentSafeHalf = safeHalfAt1x * currentZoom.current * 0.92;
        const fitsInCurrentView =
          clampedMin >= currentFocusX.current - currentSafeHalf &&
          clampedMax <= currentFocusX.current + currentSafeHalf;

        lateralRate = fitsInCurrentView ? 0.65 : 2.1;
      } else {
        // Hold current fretted position smoothly during open-string-only passages or rests
        desiredLocalX = currentFocusX.current;
        desiredZoom = 1.0;
        lateralRate = 1.2;
      }
    }

    // Asymmetric zoom damping: zoom OUT responsively to anticipate wide jumps,
    // zoom IN calmly once the passage settles into a tight position (zero pumping!).
    const zoomRate = desiredZoom > currentZoom.current ? 4.8 : 1.15;
    const zoomAlpha = 1 - Math.exp(-safeDelta * zoomRate);
    currentZoom.current = THREE.MathUtils.lerp(currentZoom.current, desiredZoom, zoomAlpha);

    const slideAlpha = 1 - Math.exp(-safeDelta * lateralRate);
    currentFocusX.current = THREE.MathUtils.lerp(currentFocusX.current, desiredLocalX, slideAlpha);
    const worldFocus = localXToWorld(currentFocusX.current, diagonalY);

    const [ox, oy, oz] = CAMERA_OFFSETS[cameraPreset];
    const verticalScale =
      isVerticalView && (cameraPreset === 'focus' || cameraPreset === 'instrument') ? 1.12 : 1.0;
    const zoomScale =
      (cameraPreset === 'focus' || cameraPreset === 'pov' ? currentZoom.current : 1.0) *
      verticalScale;
    targetOffset.current.set(ox * zoomScale, oy * zoomScale, oz * zoomScale);
    const presetAlpha = 1 - Math.exp(-safeDelta * 6.5);
    offsetVec.current.lerp(targetOffset.current, presetAlpha);

    camera.position.set(
      worldFocus.x + offsetVec.current.x,
      offsetVec.current.y,
      worldFocus.z + offsetVec.current.z,
    );
    lookAtVec.current.set(worldFocus.x, 0, worldFocus.z);
    camera.lookAt(lookAtVec.current);
  });

  return null;
}

interface FretboardSceneProps {
  stringCount: number;
  tuning: number[];
  trackName: string;
  /** Restricts the instrument switcher to Bass-only or Guitar-only models when a song is loaded. */
  instrumentFilter: 'all' | 'bass' | 'guitar';
  instrumentModel: InstrumentModelId;
  onInstrumentModelChange: (model: InstrumentModelId) => void;
  cameraPreset: CameraPresetId;
  onCameraPresetChange: (preset: CameraPresetId) => void;
  targetFps: 30 | 60;
  onTargetFpsChange: (fps: 30 | 60) => void;
  /** Hides floating HUD pill rows (used in mobile layout where controls live in a bottom sheet). */
  compactHud?: boolean;
}

export function FretboardScene({
  stringCount,
  tuning,
  trackName,
  instrumentFilter,
  instrumentModel,
  onInstrumentModelChange,
  cameraPreset,
  onCameraPresetChange,
  targetFps,
  onTargetFpsChange,
  compactHud = false,
}: FretboardSceneProps) {
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const [isPortraitViewport, setIsPortraitViewport] = useState<boolean>(getIsPortraitViewport);
  const dynamicBgEnabled = useAppStore((s) => s.dynamicBackgroundEnabled);
  const setDynamicBgEnabled = useAppStore((s) => s.setDynamicBackgroundEnabled);
  const capoFret = useAppStore((s) => s.capoFret);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleToggleDynamicBg = useCallback(() => {
    const next = !useAppStore.getState().dynamicBackgroundEnabled;
    playbackRef.dynamicBackgroundEnabled = next;
    setDynamicBgEnabled(next);
    void saveUserPreferences({ dynamicBackgroundEnabled: next });
  }, [setDynamicBgEnabled]);

  useEffect(() => {
    const handleResize = () => {
      setIsPortraitViewport(getIsPortraitViewport());
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const isVerticalView = compactHud || isPortraitViewport;
  const diagonalY = isVerticalView ? PORTRAIT_GUITAR_DIAGONAL_Y : DESKTOP_GUITAR_DIAGONAL_Y;

  const handleRetry3D = useCallback(() => {
    setContextLost(false);
    setCanvasKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (!canvas) return;
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onLost, false);
    canvas.addEventListener('webglcontextrestored', onRestored, false);
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost, false);
      canvas.removeEventListener('webglcontextrestored', onRestored, false);
    };
  }, [canvasKey]);

  const availableModels =
    instrumentFilter === 'bass'
      ? INSTRUMENT_PRESET_LIST.filter((m) => m.isBassModel)
      : instrumentFilter === 'guitar'
        ? INSTRUMENT_PRESET_LIST.filter((m) => !m.isBassModel)
        : INSTRUMENT_PRESET_LIST;

  // Fixed-string GLB models (6-str Strat, 4-str Jazz Bass) fall back to parametric neck if stringCount differs
  const effectiveModelId: InstrumentModelId = resolveEffectiveInstrumentModel(
    instrumentModel,
    stringCount,
  );
  const preset = INSTRUMENT_PRESETS[effectiveModelId];
  const useGlbModel = Boolean(
    preset.isGlbModel && (!preset.glbStringCount || preset.glbStringCount === stringCount),
  );
  const initialWorld = localXToWorld(
    cameraPreset === 'focus' || cameraPreset === 'pov' ? getFretCenterX(5) : 11.0,
    diagonalY,
  );
  const [ix, iy, iz] = CAMERA_OFFSETS[cameraPreset];

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-white/10 bg-[#141518] shadow-2xl shadow-black/50">
      {/* Top-left HUD: Track & Instrument Model Selector (opaque surfaces avoid WebGL backdrop-blur overdraw) */}
      {!compactHud && (
        <div className="absolute top-2.5 left-3 z-10 flex flex-wrap items-center gap-1.5">
          <span className="rounded-lg border border-white/10 bg-[#0d0f14]/82 px-2.5 py-1 text-[11px] font-medium text-neutral-200">
            {trackName} · {stringCount} str
          </span>

          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0d0f14]/82 p-0.5">
            {availableModels.map((item) => {
              const disabledForStrings = Boolean(
                item.isGlbModel && item.glbStringCount && item.glbStringCount !== stringCount,
              );
              const active = item.id === effectiveModelId;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabledForStrings}
                  aria-pressed={active}
                  title={
                    disabledForStrings
                      ? `${item.shortLabel} solo soporta ${item.glbStringCount} cuerdas (usando mástil paramétrico para ${stringCount} cuerdas)`
                      : item.label
                  }
                  onClick={() => onInstrumentModelChange(item.id)}
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                    active
                      ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                      : 'text-neutral-400 hover:text-neutral-100'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Top-right HUD: Dynamic BG + FPS cap + Camera Angle Presets */}
      {!compactHud && (
        <div className="absolute top-2.5 right-3 z-10 flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={dynamicBgEnabled}
            onClick={handleToggleDynamicBg}
            title="Dynamic background reactive to song difficulty"
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
              dynamicBgEnabled
                ? 'border-fuchsia-400/50 bg-[#24122a]/85 text-fuchsia-100'
                : 'border-white/10 bg-[#0d0f14]/82 text-neutral-400 hover:text-neutral-100'
            }`}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>Dynamic BG</span>
          </button>

          <div
            className="flex items-center gap-0.5 rounded-lg border border-white/10 bg-[#0d0f14]/82 p-0.5 font-mono text-[10px]"
            title="3D frame rate limit"
          >
            <button
              type="button"
              aria-pressed={targetFps === 30}
              onClick={() => onTargetFpsChange(30)}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                targetFps === 30
                  ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/50'
                  : 'text-neutral-400 hover:text-neutral-100'
              }`}
            >
              30 FPS
            </button>
            <button
              type="button"
              aria-pressed={targetFps === 60}
              onClick={() => onTargetFpsChange(60)}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                targetFps === 60
                  ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50'
                  : 'text-neutral-400 hover:text-neutral-100'
              }`}
            >
              60 FPS
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0d0f14]/82 p-0.5">
            <Camera className="mx-1.5 h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
            {CAMERA_PRESETS.map((cam) => {
              const active = cam.id === cameraPreset;
              return (
                <button
                  key={cam.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onCameraPresetChange(cam.id)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#2d8cff]/25 text-sky-200 ring-1 ring-[#2d8cff]/50'
                      : 'text-neutral-400 hover:text-neutral-100'
                  }`}
                >
                  {cam.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {contextLost ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#141518] px-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="max-w-sm space-y-1">
            <h2 className="text-sm font-semibold text-white">WebGL Context Lost</h2>
            <p className="text-xs text-neutral-400">
              3D rendering paused, but the 2D tablature and audio remain fully active.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRetry3D}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#1d2026] px-3 py-1.5 text-xs font-medium text-neutral-100 transition hover:bg-[#262a33]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry 3D View</span>
          </button>
        </div>
      ) : (
        <WebGLErrorBoundary onRetry={handleRetry3D}>
          <Canvas
            key={canvasKey}
            className="relative z-[1]"
            frameloop="demand"
            dpr={1}
            gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
            onCreated={({ gl }) => {
              glCanvasRef.current = gl.domElement;
            }}
            camera={{
              position: [initialWorld.x + ix, iy, initialWorld.z + iz],
              fov: 40,
              near: 0.1,
              far: 160,
            }}
          >
            <DynamicBackdrop baseColor={preset.backdropColor} enabled={dynamicBgEnabled} />

            <ambientLight intensity={1.15} />
            <directionalLight position={[8, 26, 12]} intensity={1.8} />
            <pointLight position={[-4, 12, -4]} intensity={0.95} color={preset.ambientTint} />
            <pointLight position={[22, 10, 10]} intensity={1.1} color="#fff7ed" />

            <ThermalController
              targetFps={targetFps}
              cameraPreset={cameraPreset}
              instrumentModel={effectiveModelId}
              stringCount={stringCount}
              isVerticalView={isVerticalView}
              dynamicBgEnabled={dynamicBgEnabled}
            />
            <SmartCamera
              cameraPreset={cameraPreset}
              diagonalY={diagonalY}
              isVerticalView={isVerticalView}
            />

            <group rotation={[0, diagonalY, 0]}>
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
              <DynamicStrings stringCount={stringCount} preset={preset} capoFret={capoFret} />
              {capoFret > 0 && <CapoBar3D capoFret={capoFret} stringCount={stringCount} />}
              <NoteMarkers stringCount={stringCount} capoFret={capoFret} />
              <LeapingCometOrbs stringCount={stringCount} capoFret={capoFret} />
              <FretNumbers
                stringCount={stringCount}
                tuning={tuning}
                uprightRotation={-diagonalY}
                isVerticalView={isVerticalView}
                capoFret={capoFret}
              />
            </group>
          </Canvas>
        </WebGLErrorBoundary>
      )}
    </div>
  );
}
