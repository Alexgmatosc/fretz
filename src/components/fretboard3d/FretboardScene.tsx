import { Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Camera } from 'lucide-react';
import * as THREE from 'three';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { DynamicStrings } from './DynamicStrings';
import { FretNumbers } from './FretNumbers';
import { GlbGuitarModel } from './GlbGuitarModel';
import { InstrumentBody } from './InstrumentBody';
import { LeapingCometOrbs } from './LeapingCometOrbs';
import { NeckMesh } from './NeckMesh';
import { NoteMarkers } from './NoteMarkers';
import { getFretCenterX } from './fretboardGeometry';
import {
  INSTRUMENT_PRESETS,
  INSTRUMENT_PRESET_LIST,
  type CameraPresetId,
  type InstrumentModelId,
} from './instrumentPresets';

const GUITAR_DIAGONAL_Y = -0.34;
const COS_Y = Math.cos(GUITAR_DIAGONAL_Y);
const SIN_Y = Math.sin(GUITAR_DIAGONAL_Y);

function localXToWorld(localX: number): { x: number; z: number } {
  return {
    x: localX * COS_Y,
    z: -localX * SIN_Y,
  };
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
}: {
  targetFps: 30 | 60;
  cameraPreset: CameraPresetId;
  instrumentModel: InstrumentModelId;
  stringCount: number;
}) {
  const { invalidate } = useThree();
  const burstUntilRef = useRef(0);

  // Trigger a short render burst whenever UI preset or track changes so lerp settles smoothly
  useEffect(() => {
    burstUntilRef.current = performance.now() + 900;
    invalidate();
  }, [cameraPreset, instrumentModel, stringCount, targetFps, invalidate]);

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

  const includeFret = (fret: number) => {
    const x = getFretCenterX(Math.max(0, Math.min(22, fret)));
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

function SmartCamera({ cameraPreset }: SmartCameraProps) {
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

        // Also guarantee every currently active note stays safely inside the current frame
        let maxActiveDist = 0;
        const { activeNotes } = playbackRef;
        for (let i = 0; i < activeNotes.length; i++) {
          const ax = getFretCenterX(activeNotes[i]!.fret);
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
        desiredLocalX = getFretCenterX(5);
        desiredZoom = 1.0;
        lateralRate = 1.8;
      }
    }

    // Asymmetric zoom damping: zoom OUT responsively to anticipate wide jumps,
    // zoom IN calmly once the passage settles into a tight position (zero pumping!).
    const zoomRate = desiredZoom > currentZoom.current ? 4.8 : 1.15;
    const zoomAlpha = 1 - Math.exp(-safeDelta * zoomRate);
    currentZoom.current = THREE.MathUtils.lerp(currentZoom.current, desiredZoom, zoomAlpha);

    const slideAlpha = 1 - Math.exp(-safeDelta * lateralRate);
    currentFocusX.current = THREE.MathUtils.lerp(currentFocusX.current, desiredLocalX, slideAlpha);
    const worldFocus = localXToWorld(currentFocusX.current);

    const [ox, oy, oz] = CAMERA_OFFSETS[cameraPreset];
    const zoomScale =
      cameraPreset === 'focus' || cameraPreset === 'pov' ? currentZoom.current : 1.0;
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
  const availableModels =
    instrumentFilter === 'bass'
      ? INSTRUMENT_PRESET_LIST.filter((m) => m.isBassModel)
      : instrumentFilter === 'guitar'
        ? INSTRUMENT_PRESET_LIST.filter((m) => !m.isBassModel)
        : INSTRUMENT_PRESET_LIST;

  const preset = INSTRUMENT_PRESETS[instrumentModel];
  const initialWorld = localXToWorld(
    cameraPreset === 'focus' || cameraPreset === 'pov' ? getFretCenterX(5) : 11.0,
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
              const active = item.id === instrumentModel;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onInstrumentModelChange(item.id)}
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition ${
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

      {/* Top-right HUD: FPS cap + Camera Angle Presets */}
      {!compactHud && (
        <div className="absolute top-2.5 right-3 z-10 flex items-center gap-1.5">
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

      <Canvas
        frameloop="demand"
        dpr={1}
        gl={{ antialias: true, powerPreference: 'low-power' }}
        camera={{
          position: [initialWorld.x + ix, iy, initialWorld.z + iz],
          fov: 40,
          near: 0.1,
          far: 160,
        }}
      >
        <color attach="background" args={[preset.backdropColor]} />
        <fog attach="fog" args={[preset.backdropColor, 38, 85]} />

        <ambientLight intensity={1.15} />
        <directionalLight position={[8, 26, 12]} intensity={1.8} />
        <pointLight position={[-4, 12, -4]} intensity={0.95} color={preset.ambientTint} />
        <pointLight position={[22, 10, 10]} intensity={1.1} color="#fff7ed" />

        <ThermalController
          targetFps={targetFps}
          cameraPreset={cameraPreset}
          instrumentModel={instrumentModel}
          stringCount={stringCount}
        />
        <SmartCamera cameraPreset={cameraPreset} />

        <group rotation={[0, GUITAR_DIAGONAL_Y, 0]}>
          {preset.isGlbModel ? (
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
          <LeapingCometOrbs stringCount={stringCount} />
          <FretNumbers
            stringCount={stringCount}
            tuning={tuning}
            uprightRotation={-GUITAR_DIAGONAL_Y}
          />
        </group>
      </Canvas>
    </div>
  );
}
