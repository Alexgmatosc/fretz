import { Suspense, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AlertTriangle, Camera, RotateCcw, Sparkles } from 'lucide-react';
import * as THREE from 'three';
import {
  createGradientPaletteScratch,
  sampleDifficultyGradient,
  type RGB,
} from '../../core/music/DifficultyAnalyzer';
import { saveUserPreferences } from '../../store/persistence';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { useAppStore } from '../../store/useAppStore';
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

function rgbCss(c: RGB, alpha?: number): string {
  return alpha === undefined
    ? `rgb(${c.r}, ${c.g}, ${c.b})`
    : `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha.toFixed(3)})`;
}

function applyDynamicBackdropStyles(
  container: HTMLDivElement | null,
  intensity: number,
  phase: number,
  palette: ReturnType<typeof createGradientPaletteScratch>,
): ReturnType<typeof createGradientPaletteScratch> {
  const p = sampleDifficultyGradient(intensity, palette);
  if (!container) return p;

  const angle = Math.round(128 + Math.sin(phase * 0.35) * 18);
  const lightLayer = container.children[0] as HTMLElement | undefined;

  if (lightLayer) {
    const travel = 12 + intensity * 16;
    const breath = 6 + intensity * 10;

    // Smoothly drifting volumetric light centers (% of viewport, zero inner box edges!)
    const ax = (24 + Math.sin(phase * 0.72) * travel).toFixed(1);
    const ay = (28 + Math.cos(phase * 0.54) * (travel * 0.85)).toFixed(1);
    const ar = (52 + Math.sin(phase * 1.1) * breath).toFixed(1);

    const bx = (76 + Math.cos(phase * 0.61 + 1.9) * travel).toFixed(1);
    const by = (72 + Math.sin(phase * 0.83 + 0.8) * (travel * 0.85)).toFixed(1);
    const br = (54 + Math.cos(phase * 1.35 + 1.1) * breath).toFixed(1);

    const cx = (52 + Math.sin(phase * 0.91 + 3.7) * (travel * 0.95)).toFixed(1);
    const cy = (46 + Math.cos(phase * 0.67 + 2.4) * (travel * 0.8)).toFixed(1);
    const cr = (48 + Math.sin(phase * 1.65 + 2.2) * breath).toFixed(1);

    const opA = 0.44 + intensity * 0.24;
    const opB = 0.38 + intensity * 0.22;
    const opC = 0.3 + intensity * 0.2;

    lightLayer.style.background = [
      `radial-gradient(${ar}% ${ar}% at ${ax}% ${ay}%, ${rgbCss(p.orbA, opA)} 0%, ${rgbCss(p.orbA, opA * 0.45)} 34%, ${rgbCss(p.orbA, opA * 0.12)} 62%, transparent 100%)`,
      `radial-gradient(${br}% ${br}% at ${bx}% ${by}%, ${rgbCss(p.orbB, opB)} 0%, ${rgbCss(p.orbB, opB * 0.42)} 36%, ${rgbCss(p.orbB, opB * 0.1)} 64%, transparent 100%)`,
      `radial-gradient(${cr}% ${cr}% at ${cx}% ${cy}%, ${rgbCss(p.orbC, opC)} 0%, ${rgbCss(p.orbC, opC * 0.38)} 35%, ${rgbCss(p.orbC, opC * 0.08)} 62%, transparent 100%)`,
      `linear-gradient(${angle}deg, ${rgbCss(p.baseStart)} 0%, ${rgbCss(p.baseEnd)} 100%)`,
    ].join(', ');
  }

  return p;
}

/**
 * Drives the animated multi-layer aurora gradient behind the transparent 3D canvas
 * plus a matching subtle rim light on the guitar, updating DOM styles directly in
 * `useFrame` (zero React re-renders, zero heavy WebGL shaders).
 */
function DynamicBackdrop({
  baseColor,
  enabled,
  backdropRef,
}: {
  baseColor: string;
  enabled: boolean;
  backdropRef: RefObject<HTMLDivElement | null>;
}) {
  const { gl } = useThree();
  const glowRef = useRef<THREE.PointLight | null>(null);
  const currentIntensity = useRef(0);
  const phaseRef = useRef(0);
  const paletteScratch = useRef(createGradientPaletteScratch());

  useEffect(() => {
    gl.setClearAlpha(enabled ? 0 : 1);
    if (enabled) {
      const p = applyDynamicBackdropStyles(
        backdropRef.current,
        currentIntensity.current,
        phaseRef.current,
        paletteScratch.current,
      );
      if (glowRef.current) {
        glowRef.current.color.setRGB(p.orbA.r / 255, p.orbA.g / 255, p.orbA.b / 255);
        glowRef.current.intensity = 0.35 + currentIntensity.current * 1.15;
      }
    } else {
      currentIntensity.current = 0;
      if (glowRef.current) {
        glowRef.current.intensity = 0;
      }
    }
  }, [enabled, gl, backdropRef]);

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

    // Accumulate smooth phase so motion speed accelerates organically with difficulty
    const motionSpeed = 0.45 + currentIntensity.current * 2.15;
    phaseRef.current += safeDelta * motionSpeed;

    const p = applyDynamicBackdropStyles(
      backdropRef.current,
      currentIntensity.current,
      phaseRef.current,
      paletteScratch.current,
    );

    if (glowRef.current) {
      glowRef.current.color.setRGB(p.orbA.r / 255, p.orbA.g / 255, p.orbA.b / 255);
      glowRef.current.intensity = 0.35 + currentIntensity.current * 1.15;
    }
  });

  return (
    <>
      {!enabled && <color attach="background" args={[baseColor]} />}
      {!enabled && <fog attach="fog" args={[baseColor, 38, 85]} />}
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
 * Throttles R3F's `frameloop="demand"` rendering so the laptop stays cool:
 * - While playing: caps at chosen FPS (30 Eco or 60 Normal).
 * - While paused: only renders for ~700ms after any camera/instrument/seek interaction,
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
    const minFrameMs = 1000 / targetFps;
    let rafId = 0;
    let lastDrawMs = 0;
    let lastKnownSync = playbackRef.lastUpdatedAt;

    const loop = (now: number) => {
      // Wake up briefly on seek or track load while paused
      if (playbackRef.lastUpdatedAt !== lastKnownSync) {
        lastKnownSync = playbackRef.lastUpdatedAt;
        burstUntilRef.current = now + 450;
      }

      const needsFrame = playbackRef.isPlaying || now < burstUntilRef.current;
      if (needsFrame && now - lastDrawMs >= minFrameMs - 1.5) {
        lastDrawMs = now;
        invalidate();
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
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
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backdropContainerRef = useRef<HTMLDivElement | null>(null);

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
      {/* Top-left HUD: Track & Instrument Model Selector */}
      {!compactHud && (
        <div className="absolute top-2.5 left-3 z-10 flex flex-wrap items-center gap-1.5">
          <span className="rounded-lg border border-white/10 bg-black/60 px-2.5 py-1 text-[11px] font-medium text-neutral-200 backdrop-blur-md">
            {trackName} · {stringCount} str
          </span>

          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/60 p-0.5 backdrop-blur-md">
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
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium backdrop-blur-md transition ${
              dynamicBgEnabled
                ? 'border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-100'
                : 'border-white/10 bg-black/60 text-neutral-400 hover:text-neutral-100'
            }`}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>Dynamic BG</span>
          </button>

          <div
            className="flex items-center gap-0.5 rounded-lg border border-white/10 bg-black/60 p-0.5 font-mono text-[10px] backdrop-blur-md"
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

          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/60 p-0.5 backdrop-blur-md">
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
          {dynamicBgEnabled && (
            <div
              ref={backdropContainerRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#071124]"
            >
              {/* Single full-bleed multi-gradient light field + heavy blur so edges never clip */}
              <div
                className="absolute -inset-[18%] scale-110 blur-[72px] will-change-[background]"
                style={{
                  background: [
                    'radial-gradient(52% 52% at 24% 28%, rgba(14, 165, 233, 0.44) 0%, rgba(14, 165, 233, 0.2) 34%, rgba(14, 165, 233, 0.05) 62%, transparent 100%)',
                    'radial-gradient(54% 54% at 76% 72%, rgba(20, 184, 166, 0.38) 0%, rgba(20, 184, 166, 0.16) 36%, rgba(20, 184, 166, 0.04) 64%, transparent 100%)',
                    'radial-gradient(48% 48% at 52% 46%, rgba(79, 70, 229, 0.3) 0%, rgba(79, 70, 229, 0.11) 35%, rgba(79, 70, 229, 0.02) 62%, transparent 100%)',
                    'linear-gradient(128deg, rgb(7, 17, 36) 0%, rgb(12, 32, 54) 100%)',
                  ].join(', '),
                }}
              />
              {/* Soft studio vignette to keep strings and fret markers high-contrast */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'radial-gradient(ellipse at center, transparent 42%, rgba(5, 6, 10, 0.58) 100%)',
                }}
              />
            </div>
          )}

          <Canvas
            key={canvasKey}
            className="relative z-[1]"
            frameloop="demand"
            dpr={1}
            gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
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
            <DynamicBackdrop
              baseColor={preset.backdropColor}
              enabled={dynamicBgEnabled}
              backdropRef={backdropContainerRef}
            />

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
              <DynamicStrings stringCount={stringCount} preset={preset} />
              <NoteMarkers stringCount={stringCount} />
              <LeapingCometOrbs stringCount={stringCount} />
              <FretNumbers
                stringCount={stringCount}
                tuning={tuning}
                uprightRotation={-diagonalY}
                isVerticalView={isVerticalView}
              />
            </group>
          </Canvas>
        </WebGLErrorBoundary>
      )}
    </div>
  );
}
