import { useEffect, useMemo, useRef } from 'react';
import { Text } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getStringLabels } from '../../core/music/TuningHelper';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { TOTAL_FRETS, getFretCenterX, getNeckWidth, getStringZ } from './fretboardGeometry';

const LANDMARK_FRETS = new Set([1, 3, 5, 7, 9, 12, 15, 17, 19, 21]);

const LIQUID_PILL_VERT = /* glsl */ `
  varying vec2 vRailPos;
  uniform vec2 uPlaneSize;
  uniform float uPlaneCenterX;

  void main() {
    // PlaneGeometry is in XY before -PI/2 X rotation:
    // position.x -> rail X, position.y -> -rail Z
    vRailPos = vec2(position.x + uPlaneCenterX, position.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LIQUID_PILL_FRAG = /* glsl */ `
  varying vec2 vRailPos;

  uniform float uLeftX;
  uniform float uRightX;
  uniform float uLeftRadius;
  uniform float uRightRadius;
  uniform float uOpacity;
  uniform float uTime;
  uniform vec3 uColor;

  // Analytical tapered horizontal capsule SDF (teardrop / pulled liquid drop)
  float sdTaperedCapsule(vec2 p, float lx, float rx, float rLeft, float rRight, out float outT) {
    float span = max(0.0001, rx - lx);
    float t = clamp((p.x - lx) / span, 0.0, 1.0);
    outT = t;

    // Smoothly taper radius from trailing tail to leading head
    float localR = mix(rLeft, rRight, t);
    // Gentle organic waist pinch strictly inside [0, 1] when stretched
    float stretchFactor = clamp(span * 0.045, 0.0, 0.16);
    float waist = 1.0 - stretchFactor * (4.0 * t * (1.0 - t));
    float cx = mix(lx, rx, t);

    return length(vec2(p.x - cx, p.y)) - localR * waist;
  }

  void main() {
    if (uOpacity <= 0.002) discard;

    float t;
    float d = sdTaperedCapsule(vRailPos, uLeftX, uRightX, uLeftRadius, uRightRadius, t);

    // GLSL requires edge0 < edge1 in smoothstep
    float coreMask = 1.0 - smoothstep(-0.032, 0.032, d);

    // Weight luminance slightly toward the fuller leading head when pulled like a droplet
    float rMax = max(0.001, max(uLeftRadius, uRightRadius));
    float headWeight = mix(uLeftRadius / rMax, uRightRadius / rMax, t);
    float dropletBody = mix(0.62, 1.0, headWeight);

    // Subtle liquid sheen gliding softly across the interior
    float flow = 0.92 + 0.08 * sin(vRailPos.x * 2.6 - uTime * 2.8);

    // Crisp, delicate liquid-glass rim right along the contour (d == 0)
    float rim = exp(-abs(d) * 32.0) * 0.36 * dropletBody;

    // Soft atmospheric outer halo strictly clamped to 0 well before the plane edges
    float haloFalloff = 1.0 - smoothstep(0.22, 0.58, max(d, 0.0));
    float halo = exp(-max(d, 0.0) * 6.2) * 0.22 * haloFalloff * dropletBody;

    float alpha = (coreMask * 0.56 * flow * dropletBody + rim + halo) * uOpacity;
    if (alpha <= 0.002) discard;

    vec3 rimTint = mix(uColor, vec3(1.0, 0.98, 0.92), 0.52);
    vec3 finalColor = mix(uColor, rimTint, clamp(rim * 1.4, 0.0, 0.6));

    gl_FragColor = vec4(finalColor, clamp(alpha, 0.0, 0.78));
  }
`;

interface TroikaTextLike {
  color: string;
}

interface FretNumbersProps {
  stringCount: number;
  tuning: number[];
  uprightRotation?: number;
  isVerticalView?: boolean;
  capoFret?: number;
}

/**
 * Renders fret numbers outside the neck with a single-pass SDF liquid-motion focus capsule:
 * - Zero seams or alpha double-blending: rendered mathematically via an analytical capsule SDF.
 * - Independent leading/trailing spring physics give subtle liquid stretch & settle when
 *   moving across the neck.
 * - Groups chord frets [minFret..maxFret] seamlessly into one organic pill.
 * - Slims and glides smoothly along the neck during slide / hammer-on / pull-off techniques.
 */
export function FretNumbers({
  stringCount,
  tuning,
  uprightRotation = 0,
  isVerticalView = false,
  capoFret = 0,
}: FretNumbersProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const neckWidth = useMemo(() => getNeckWidth(count), [count]);
  const stringLabels = useMemo(() => getStringLabels(tuning, count), [tuning, count]);

  const capoFretRef = useRef(capoFret);
  useEffect(() => {
    capoFretRef.current = capoFret;
  }, [capoFret]);

  const railZ = useMemo(() => {
    const sideOffset = neckWidth * 0.5 + (isVerticalView ? 0.68 : 0.54);
    return isVerticalView ? -sideOffset : sideOffset;
  }, [neckWidth, isVerticalView]);

  const baseRadius = isVerticalView ? 0.36 : 0.27;

  // Single quad covering the entire fret rail with generous padding so the soft halo never clips
  const railBounds = useMemo(() => {
    const minX = -0.9;
    const maxX = getFretCenterX(TOTAL_FRETS) + 1.4;
    const width = maxX - minX;
    const height = baseRadius * 5.2;
    const centerX = (minX + maxX) * 0.5;
    return { width, height, centerX };
  }, [baseRadius]);

  const fretGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const fretTextRefs = useRef<Array<TroikaTextLike | null>>([]);
  const activeFretsRef = useRef<Set<number>>(new Set());
  const frets = useMemo(() => Array.from({ length: TOTAL_FRETS }, (_, i) => i + 1), []);

  const liquidMeshRef = useRef<THREE.Mesh | null>(null);
  const shaderMatRef = useRef<THREE.ShaderMaterial | null>(null);

  const shaderMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: LIQUID_PILL_VERT,
        fragmentShader: LIQUID_PILL_FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uPlaneSize: { value: new THREE.Vector2(railBounds.width, railBounds.height) },
          uPlaneCenterX: { value: railBounds.centerX },
          uLeftX: { value: getFretCenterX(5) },
          uRightX: { value: getFretCenterX(5) },
          uLeftRadius: { value: baseRadius },
          uRightRadius: { value: baseRadius },
          uOpacity: { value: 0 },
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#f43f5e') },
        },
      }),
    [railBounds.width, railBounds.height, railBounds.centerX, baseRadius],
  );

  useEffect(() => {
    shaderMatRef.current = shaderMat;
    return () => {
      shaderMatRef.current = null;
      shaderMat.dispose();
    };
  }, [shaderMat]);

  // Independent leading/trailing spring state for true pulled-droplet liquid motion
  const pillStateRef = useRef({
    initialized: false,
    leftX: getFretCenterX(5),
    rightX: getFretCenterX(5),
    leftVel: 0,
    rightVel: 0,
    leftRadius: baseRadius,
    rightRadius: baseRadius,
    opacity: 0,
    color: new THREE.Color('#f43f5e'),
  });
  const targetColorScratch = useRef(new THREE.Color('#f43f5e'));
  const prevExportSecRef = useRef<number | null>(null);

  useFrame((r3fState, delta) => {
    const exportSec = playbackRef.exportElapsedSec;
    let dt = Math.min(delta, 0.05);
    if (exportSec !== null) {
      if (prevExportSecRef.current !== null && exportSec >= prevExportSecRef.current) {
        dt = Math.min(0.05, Math.max(0.001, exportSec - prevExportSecRef.current));
      } else {
        dt = 1 / 60;
      }
      prevExportSecRef.current = exportSec;
    } else {
      prevExportSecRef.current = null;
    }
    const theme = playbackRef.colorTheme;
    const elapsed = exportSec ?? r3fState.clock.elapsedTime;
    const openFret = capoFretRef.current;
    const currentMs = getInterpolatedCurrentMs();
    const activeFrets = activeFretsRef.current;
    activeFrets.clear();

    let minFret = Infinity;
    let maxFret = -Infinity;
    let hasSlide = false;
    let hasLegato = false;
    let slideGlideX: number | null = null;
    let legatoGlideX: number | null = null;

    const notes = playbackRef.activeNotes;
    for (let i = 0; i < notes.length; i++) {
      const note = notes[i]!;
      if (note.isMuted || note.fret <= openFret) continue;
      activeFrets.add(note.fret);
      if (note.fret < minFret) minFret = note.fret;
      if (note.fret > maxFret) maxFret = note.fret;

      if (note.isSlide && note.slideTargetFret !== null && note.slideTargetFret > openFret) {
        hasSlide = true;
        const dur = Math.max(80, note.durationMs);
        const rawT = Math.max(0, Math.min(1, (currentMs - note.startMs) / dur));
        const easeT = rawT * rawT * (3 - 2 * rawT);
        const x0 = getFretCenterX(note.fret);
        const x1 = getFretCenterX(note.slideTargetFret);
        slideGlideX = x0 + (x1 - x0) * easeT;
      } else if (
        (note.isHammerOn || note.isPullOff) &&
        note.hammerPullTargetFret !== null &&
        note.hammerPullTargetFret > openFret
      ) {
        hasLegato = true;
        const dur = Math.max(70, note.durationMs);
        const rawT = Math.max(0, Math.min(1, (currentMs - note.startMs) / dur));
        const glidePhase = Math.max(0, Math.min(1, (rawT - 0.3) / 0.7));
        const easeT = glidePhase * glidePhase * (3 - 2 * glidePhase);
        const x0 = getFretCenterX(note.fret);
        const x1 = getFretCenterX(note.hammerPullTargetFret);
        legatoGlideX = x0 + (x1 - x0) * easeT;
      }
    }

    const hasActiveFret = minFret !== Infinity;
    const isTechniqueGlide = hasSlide || hasLegato;
    const isSingleFretGlide = isTechniqueGlide && minFret === maxFret;
    const state = pillStateRef.current;

    const sizeLerp = 1 - Math.exp(-dt * 11);
    const fadeLerp = 1 - Math.exp(-dt * (hasActiveFret ? 14 : 6.5));

    if (hasActiveFret) {
      let targetLeftX: number;
      let targetRightX: number;

      if (isSingleFretGlide && (slideGlideX !== null || legatoGlideX !== null)) {
        const glideCenter = slideGlideX ?? legatoGlideX!;
        const halfTrail = hasSlide ? 0.16 : 0.1;
        targetLeftX = glideCenter - halfTrail;
        targetRightX = glideCenter + halfTrail;
      } else {
        targetLeftX = getFretCenterX(minFret);
        targetRightX = getFretCenterX(maxFret);
      }

      if (!state.initialized) {
        state.leftX = targetLeftX;
        state.rightX = targetRightX;
        state.leftVel = 0;
        state.rightVel = 0;
        state.initialized = true;
      } else {
        // Liquid motion: leading edge snaps faster, trailing edge stretches gently behind!
        const currCenter = (state.leftX + state.rightX) * 0.5;
        const targetCenter = (targetLeftX + targetRightX) * 0.5;
        const movingRight = targetCenter > currCenter + 0.05;
        const movingLeft = targetCenter < currCenter - 0.05;

        // Critically-damped liquid springs (zeta >= 1.0): silky pulled-droplet stretch
        // with zero nervous jitter/oscillation during fast legato (H/P) runs!
        const leadStiff = isTechniqueGlide ? 220 : 190;
        const trailStiff = isTechniqueGlide ? 115 : 95;
        const leadDamp = isTechniqueGlide ? 30 : 28;
        const trailDamp = isTechniqueGlide ? 22 : 20;

        const leftStiff = movingLeft ? leadStiff : movingRight ? trailStiff : 165;
        const leftDamp = movingLeft ? leadDamp : movingRight ? trailDamp : 26;
        const rightStiff = movingRight ? leadStiff : movingLeft ? trailStiff : 165;
        const rightDamp = movingRight ? leadDamp : movingLeft ? trailDamp : 26;

        const leftAccel = (targetLeftX - state.leftX) * leftStiff - state.leftVel * leftDamp;
        const rightAccel = (targetRightX - state.rightX) * rightStiff - state.rightVel * rightDamp;

        state.leftVel += leftAccel * dt;
        state.rightVel += rightAccel * dt;
        state.leftX += state.leftVel * dt;
        state.rightX += state.rightVel * dt;
      }

      // Slimmer, sleeker liquid drop during slide/legato; organic rounded pill on chords
      const isGroupedChord = maxFret > minFret;
      const baseTargetR = isTechniqueGlide
        ? baseRadius * 0.68
        : isGroupedChord
          ? baseRadius * 0.94
          : baseRadius * 0.9;

      // Teardrop pull physics: whichever end is trailing behind shrinks into a tapered tail
      // proportional to travel speed & elastic stretch, then swells back as it catches up!
      const avgVel = (state.leftVel + state.rightVel) * 0.5;
      const stretchExcess = Math.max(
        0,
        Math.abs(state.rightX - state.leftX) - Math.abs(targetRightX - targetLeftX),
      );
      const pullAmount = Math.min(0.62, Math.abs(avgVel) * 0.045 + stretchExcess * 0.35);

      let targetLeftR = baseTargetR;
      let targetRightR = baseTargetR;
      if (avgVel > 0.25) {
        // Pulled toward the right -> left end is the tapered tail, right end is the full head
        targetLeftR = baseTargetR * (1 - pullAmount);
        targetRightR = baseTargetR * (1 + pullAmount * 0.08);
      } else if (avgVel < -0.25) {
        // Pulled toward the left -> right end is the tapered tail, left end is the full head
        targetRightR = baseTargetR * (1 - pullAmount);
        targetLeftR = baseTargetR * (1 + pullAmount * 0.08);
      }

      const radiusLerp = 1 - Math.exp(-dt * 16);
      state.leftRadius = THREE.MathUtils.lerp(state.leftRadius, targetLeftR, radiusLerp);
      state.rightRadius = THREE.MathUtils.lerp(state.rightRadius, targetRightR, radiusLerp);

      const targetOpacity = isTechniqueGlide ? 0.42 : isGroupedChord ? 0.36 : 0.4;
      state.opacity = THREE.MathUtils.lerp(state.opacity, targetOpacity, fadeLerp);

      targetColorScratch.current.set(
        hasSlide ? theme.slide : hasLegato ? theme.legato : theme.fretted,
      );
      state.color.lerp(targetColorScratch.current, sizeLerp);
    } else {
      // Gentle decay & settle when idle or on open strings
      state.leftVel *= Math.exp(-dt * 10);
      state.rightVel *= Math.exp(-dt * 10);
      state.leftX += state.leftVel * dt;
      state.rightX += state.rightVel * dt;
      state.opacity = THREE.MathUtils.lerp(state.opacity, 0, fadeLerp);
      state.leftRadius = THREE.MathUtils.lerp(state.leftRadius, baseRadius * 0.8, sizeLerp);
      state.rightRadius = THREE.MathUtils.lerp(state.rightRadius, baseRadius * 0.8, sizeLerp);
    }

    const swapped = state.leftX > state.rightX;
    const lx = swapped ? state.rightX : state.leftX;
    const rx = swapped ? state.leftX : state.rightX;
    const lr = swapped ? state.rightRadius : state.leftRadius;
    const rr = swapped ? state.leftRadius : state.rightRadius;

    const mesh = liquidMeshRef.current;
    const mat = shaderMatRef.current;
    if (mesh && mat) {
      const visible = state.opacity > 0.003;
      mesh.visible = visible;
      if (visible) {
        mat.uniforms.uLeftX!.value = lx;
        mat.uniforms.uRightX!.value = rx;
        mat.uniforms.uLeftRadius!.value = lr;
        mat.uniforms.uRightRadius!.value = rr;
        mat.uniforms.uOpacity!.value = state.opacity;
        mat.uniforms.uTime!.value = elapsed;
        (mat.uniforms.uColor!.value as THREE.Color).copy(state.color);
      }
    }

    // Subtle per-fret typography micro-interactions synced to the liquid capsule
    const textLerp = 1 - Math.exp(-dt * 14);
    const activeTextColor = hasSlide ? theme.slideText : hasLegato ? theme.legatoText : '#ffffff';

    for (let f = 1; f <= TOTAL_FRETS; f++) {
      const isDirectActive = activeFrets.has(f);
      const isInsideGroup = hasActiveFret && f >= minFret && f <= maxFret;
      const group = fretGroupRefs.current[f];
      const text = fretTextRefs.current[f];

      if (group) {
        let targetScale = 1.0;
        if (isDirectActive) {
          targetScale = isTechniqueGlide ? 1.2 : 1.28;
        } else if (isInsideGroup) {
          targetScale = 1.08;
        } else if (state.opacity > 0.04) {
          // Subtle liquid proximity swell as the droplet glides past neighboring frets
          const fx = getFretCenterX(f);
          const distToCapsule = fx < lx ? lx - fx : fx > rx ? fx - rx : 0;
          if (distToCapsule < 0.85) {
            const t = 1 - distToCapsule / 0.85;
            targetScale = 1.0 + t * t * 0.12;
          }
        }
        const nextScale = THREE.MathUtils.lerp(group.scale.x, targetScale, textLerp);
        group.scale.setScalar(nextScale);
      }

      if (text) {
        text.color = isDirectActive
          ? activeTextColor
          : isInsideGroup
            ? '#e4e4e7'
            : LANDMARK_FRETS.has(f)
              ? '#d4d4d8'
              : '#71717a';
      }
    }
  });

  return (
    <group>
      {/* Single-pass seamless SDF liquid-motion focus capsule */}
      <mesh
        ref={liquidMeshRef}
        position={[railBounds.centerX, 0.02, railZ]}
        rotation={[-Math.PI * 0.5, 0, 0]}
        material={shaderMat}
        visible={false}
      >
        <planeGeometry args={[railBounds.width, railBounds.height]} />
      </mesh>

      {/* Fret numbers: upper-right (-Z) side on mobile/vertical (like notedropguitar),
          left/low-E (+Z) side on landscape desktop */}
      {frets.map((fret) => {
        const x = getFretCenterX(fret);
        const isLandmark = LANDMARK_FRETS.has(fret);
        const baseFontSize = isVerticalView ? (isLandmark ? 0.4 : 0.32) : isLandmark ? 0.28 : 0.21;

        return (
          <group
            key={fret}
            ref={(el) => {
              fretGroupRefs.current[fret] = el;
            }}
            position={[x, 0.03, railZ]}
          >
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
