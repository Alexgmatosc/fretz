import { useEffect, useMemo, useRef } from 'react';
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

const MAX_ORBS = 4; // Up to 4 simultaneous leaping orbs (handles chords & double-stops!)
const TRAIL_SEGMENTS = 14; // Smooth luminous tapered comet tail per orb
const TOTAL_TRAIL_INSTANCES = MAX_ORBS * TRAIL_SEGMENTS;
const CHORD_GROUP_MS = 28; // Notes within 28ms belong to the same rhythmic attack
const MAX_LEAP_WINDOW_MS = 380; // Launch arc cleanly ~380ms before the next beat

// Smooth spherical luminous comet heads + sleek tapered tail (zero per-slot geometry duplication)
const ORB_CORE_GEO = new THREE.SphereGeometry(0.105, 16, 16);
const ORB_HALO_GEO = new THREE.SphereGeometry(0.18, 16, 16);
const TRAIL_SEG_GEO = new THREE.SphereGeometry(0.092, 10, 10);

const ORB_CORE_MAT = new THREE.MeshBasicMaterial({ color: '#ffffff' });
const ORB_HALO_MAT = new THREE.MeshBasicMaterial({
  color: '#fb7185',
  transparent: true,
  opacity: 0.48,
  depthWrite: false,
});
const TRAIL_INSTANCED_MAT = new THREE.MeshBasicMaterial({
  color: '#ffffff',
  transparent: true,
  opacity: 0.92,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

const COLOR_LEGATO = new THREE.Color('#38bdf8');
const COLOR_SLIDE = new THREE.Color('#a855f7');
const COLOR_LEAP = new THREE.Color('#fb7185');
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

interface BeatCluster {
  startMs: number;
  notes: NoteEvent[];
}

/**
 * Finds the current (most recently started) beat cluster and the immediate next beat cluster
 * around `currentMs` using binary search on `trackNotes` (O(log N) per frame).
 */
function findSurroundingBeats(
  notes: NoteEvent[],
  currentMs: number,
): { prevBeat: BeatCluster | null; nextBeat: BeatCluster | null } {
  const n = notes.length;
  if (n === 0) return { prevBeat: null, nextBeat: null };

  // Binary search for first note with startMs > currentMs
  let low = 0;
  let high = n;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((notes[mid]?.startMs ?? 0) <= currentMs) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  // Group nextBeat starting at `low`
  let nextBeat: BeatCluster | null = null;
  if (low < n) {
    const anchorMs = notes[low]!.startMs;
    const group: NoteEvent[] = [];
    for (let i = low; i < n && group.length < MAX_ORBS; i++) {
      const candidate = notes[i]!;
      if (candidate.startMs - anchorMs <= CHORD_GROUP_MS) {
        group.push(candidate);
      } else {
        break;
      }
    }
    nextBeat = { startMs: anchorMs, notes: group };
  }

  // Group prevBeat ending at `low - 1`
  let prevBeat: BeatCluster | null = null;
  if (low > 0) {
    const anchorMs = notes[low - 1]!.startMs;
    const group: NoteEvent[] = [];
    for (let i = low - 1; i >= 0 && group.length < MAX_ORBS; i--) {
      const candidate = notes[i]!;
      if (anchorMs - candidate.startMs <= CHORD_GROUP_MS) {
        group.push(candidate);
      } else {
        break;
      }
    }
    group.reverse();
    prevBeat = { startMs: anchorMs, notes: group };
  }

  return { prevBeat, nextBeat };
}

function getNoteX(note: NoteEvent): number {
  return note.isHarmonic && note.fret > 0 ? getFretWireX(note.fret) : getFretCenterX(note.fret);
}

function sampleParabolicArc(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  t: number,
  arcHeight: number,
  baseY: number,
  out: THREE.Vector3,
): void {
  // Natural ease-in-out quadratic horizontal flight synced with a buoyant gravity arc
  // (smooth launch impulse -> hang-time apex -> clean parabolic landing, never stalls vertically)
  const clamped = Math.max(0, Math.min(1, t));
  const ease = clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
  const x = ax + (bx - ax) * ease;
  const z = az + (bz - az) * ease;
  const arcSin = Math.sin(clamped * Math.PI);
  const buoyantArc = arcSin > 0 ? Math.pow(arcSin, 0.86) : 0;
  const y = baseY + buoyantArc * arcHeight;
  out.set(x, y, z);
}

interface LeapingCometOrbsProps {
  stringCount: number;
  capoFret?: number;
}

/**
 * The signature Lesley-style glowing white-gold comet orb(s) with luminous tapered tails
 * that physically leap in graceful 3D parabolic arcs from each note to the next.
 * All 56 tail segments (4 orbs × 14 segments) render in a SINGLE InstancedMesh draw call.
 */
export function LeapingCometOrbs({ stringCount, capoFret = 0 }: LeapingCometOrbsProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const capoFretRef = useRef(capoFret);
  useEffect(() => {
    capoFretRef.current = capoFret;
  }, [capoFret]);

  const orbHeadRefs = useRef<Array<THREE.Group | null>>([]);
  const trailInstancedRef = useRef<THREE.InstancedMesh | null>(null);
  const trailActiveFlags = useRef<Uint8Array>(new Uint8Array(TOTAL_TRAIL_INSTANCES));

  const orbIndices = useMemo(() => Array.from({ length: MAX_ORBS }, (_, i) => i), []);
  const scratchPos = useRef(new THREE.Vector3());
  const scratchScale = useRef(new THREE.Vector3());
  const scratchQuat = useRef(new THREE.Quaternion());
  const scratchMat4 = useRef(new THREE.Matrix4());
  const scratchColor = useRef(new THREE.Color());
  const lastHaloThemeId = useRef('');

  // Initialize all 56 trail instances as hidden (zero-scaled) once on mount
  useEffect(() => {
    const inst = trailInstancedRef.current;
    if (!inst) return;
    for (let idx = 0; idx < TOTAL_TRAIL_INSTANCES; idx++) {
      inst.setMatrixAt(idx, ZERO_MATRIX);
      inst.setColorAt(idx, COLOR_LEAP);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    trailActiveFlags.current.fill(0);
  }, []);

  useFrame((state) => {
    const { trackNotes, colorTheme: theme } = playbackRef;
    if (lastHaloThemeId.current !== theme.id) {
      lastHaloThemeId.current = theme.id;
      ORB_HALO_MAT.color.set(theme.cometHalo);
      COLOR_LEGATO.set(theme.legato);
      COLOR_SLIDE.set(theme.slide);
      COLOR_LEAP.set(theme.cometLeap);
    }
    const currentMs = getInterpolatedCurrentMs();
    const elapsed = playbackRef.exportElapsedSec ?? state.clock.elapsedTime;
    const trailMesh = trailInstancedRef.current;
    const activeFlags = trailActiveFlags.current;
    let matrixDirty = false;
    let colorDirty = false;

    const hideTrailRange = (orbIdx: number) => {
      if (!trailMesh) return;
      const base = orbIdx * TRAIL_SEGMENTS;
      for (let s = 0; s < TRAIL_SEGMENTS; s++) {
        const idx = base + s;
        if (activeFlags[idx] === 1) {
          activeFlags[idx] = 0;
          trailMesh.setMatrixAt(idx, ZERO_MATRIX);
          matrixDirty = true;
        }
      }
    };

    if (trackNotes.length === 0) {
      for (let o = 0; o < MAX_ORBS; o++) {
        const head = orbHeadRefs.current[o];
        if (head) head.visible = false;
        hideTrailRange(o);
      }
      if (trailMesh && matrixDirty) {
        trailMesh.instanceMatrix.needsUpdate = true;
      }
      return;
    }

    const { prevBeat, nextBeat } = findSurroundingBeats(trackNotes, currentMs);

    const orbCount = Math.min(
      MAX_ORBS,
      Math.max(prevBeat?.notes.length ?? 0, nextBeat?.notes.length ?? 0),
    );

    for (let o = 0; o < MAX_ORBS; o++) {
      const head = orbHeadRefs.current[o];
      if (!head) continue;

      if (o >= orbCount || (!prevBeat && !nextBeat)) {
        head.visible = false;
        hideTrailRange(o);
        continue;
      }

      const fromNote =
        prevBeat && prevBeat.notes.length > 0
          ? prevBeat.notes[Math.min(o, prevBeat.notes.length - 1)]!
          : null;
      const toNote =
        nextBeat && nextBeat.notes.length > 0
          ? nextBeat.notes[Math.min(o, nextBeat.notes.length - 1)]!
          : null;

      const openFret = capoFretRef.current;
      const isOpenNote = (n: NoteEvent) => n.fret === openFret && !n.isMuted;

      // Case 1: Only nextBeat exists (before song's very first note)
      if (!fromNote && toNote) {
        const timeUntil = toNote.startMs - currentMs;
        if (timeUntil > 900 || isOpenNote(toNote)) {
          head.visible = false;
          hideTrailRange(o);
          continue;
        }
        const tx = getFretCenterX(toNote.fret);
        const tz = getStringZ(toNote.stringIndex, count, tx);
        const dropProgress = Math.max(0, Math.min(1, 1 - timeUntil / 550));
        head.visible = true;
        head.position.set(tx, 0.14 + (1 - dropProgress) * 1.4, tz);
        hideTrailRange(o);
        continue;
      }

      if (!fromNote) {
        head.visible = false;
        hideTrailRange(o);
        continue;
      }

      const fromX = getNoteX(fromNote);
      const fromDispZ = evaluateNoteZDisplacement(fromNote, currentMs, count, elapsed);
      const fromZ = getStringZ(fromNote.stringIndex, count, fromX) + fromDispZ;

      const isSlideTransition = Boolean(
        toNote && fromNote.isSlide && fromNote.stringIndex === toNote.stringIndex,
      );
      const isLegatoTransition = Boolean(
        toNote &&
        (fromNote.isHammerOn || fromNote.isPullOff) &&
        fromNote.stringIndex === toNote.stringIndex,
      );

      // Case 2: No upcoming note left, or long hold before next note launches
      const gapMs = toNote ? Math.max(1, toNote.startMs - fromNote.startMs) : Infinity;
      const leapDurationMs = isSlideTransition
        ? Math.min(Math.max(180, fromNote.durationMs * 0.88), gapMs * 0.94)
        : isLegatoTransition
          ? Math.min(260, gapMs * 0.78)
          : Math.min(MAX_LEAP_WINDOW_MS, gapMs * 0.82);
      const leapStartMs = toNote ? toNote.startMs - leapDurationMs : Infinity;

      if (!toNote || currentMs < leapStartMs) {
        if (isOpenNote(fromNote)) {
          head.visible = false;
          hideTrailRange(o);
          continue;
        }

        const activeAgeMs = currentMs - fromNote.startMs;
        if (activeAgeMs > Math.max(1800, fromNote.durationMs + 500)) {
          head.visible = false;
          hideTrailRange(o);
          continue;
        }

        head.visible = true;
        head.position.set(fromX, 0.155, fromZ);
        const pulse = 1 + Math.sin(elapsed * 16) * 0.08;
        head.scale.setScalar(pulse);
        hideTrailRange(o);
        continue;
      }

      if (isOpenNote(toNote)) {
        head.visible = false;
        hideTrailRange(o);
        continue;
      }

      if (isOpenNote(fromNote)) {
        const toX = getNoteX(toNote);
        const toZ = getStringZ(toNote.stringIndex, count, toX);
        const leapT = Math.max(
          0,
          Math.min(1, (currentMs - leapStartMs) / Math.max(1, leapDurationMs)),
        );
        head.visible = true;
        head.position.set(toX, 0.14 + (1 - leapT) * 0.9, toZ);
        head.scale.setScalar(0.85 + leapT * 0.2);
        hideTrailRange(o);
        continue;
      }

      // Case 3: Active parabolic leap / slide / legato transition
      const toX = getNoteX(toNote);
      const toZ = getStringZ(toNote.stringIndex, count, toX);
      const leapT = Math.max(
        0,
        Math.min(1, (currentMs - leapStartMs) / Math.max(1, leapDurationMs)),
      );

      const dist = Math.hypot(toX - fromX, toZ - fromZ);
      const arcHeight = isSlideTransition
        ? 0
        : isLegatoTransition
          ? 0.14
          : Math.min(1.55, 0.36 + dist * 0.22);
      const baseY = isSlideTransition ? 0.118 : 0.14;
      const trailSpan = isSlideTransition ? 0.65 : isLegatoTransition ? 0.78 : 0.42;
      const baseColor = isLegatoTransition
        ? COLOR_LEGATO
        : isSlideTransition
          ? COLOR_SLIDE
          : COLOR_LEAP;

      sampleParabolicArc(fromX, fromZ, toX, toZ, leapT, arcHeight, baseY, scratchPos.current);
      head.visible = true;
      head.position.copy(scratchPos.current);
      // Subtle squash & stretch principle: slight vertical stretch mid-arc, cushioned bounce at landing
      const midArcStretch = Math.sin(leapT * Math.PI);
      const baseS = isSlideTransition ? 1.12 : 1.04;
      const squashY = isSlideTransition ? 1.0 : 0.88 + midArcStretch * 0.28;
      const squashXZ = isSlideTransition ? 1.0 : 1.08 - midArcStretch * 0.12;
      head.scale.set(baseS * squashXZ, baseS * squashY, baseS * squashXZ);

      if (trailMesh) {
        const base = o * TRAIL_SEGMENTS;
        for (let s = 0; s < TRAIL_SEGMENTS; s++) {
          const idx = base + s;
          const trailFrac = (s + 1) / (TRAIL_SEGMENTS + 1);
          const sampleT = leapT - trailFrac * trailSpan;
          if (sampleT < 0) {
            if (activeFlags[idx] === 1) {
              activeFlags[idx] = 0;
              trailMesh.setMatrixAt(idx, ZERO_MATRIX);
              matrixDirty = true;
            }
            continue;
          }

          sampleParabolicArc(fromX, fromZ, toX, toZ, sampleT, arcHeight, baseY, scratchPos.current);
          const taper = Math.max(0.2, 1 - trailFrac * (isLegatoTransition ? 0.72 : 0.85));
          scratchScale.current.set(taper, taper, taper);
          scratchMat4.current.compose(
            scratchPos.current,
            scratchQuat.current,
            scratchScale.current,
          );
          trailMesh.setMatrixAt(idx, scratchMat4.current);
          activeFlags[idx] = 1;
          matrixDirty = true;

          // Additive luminance fade-out along comet tail in 1 single draw call
          const intensity = Math.max(0.06, (1 - trailFrac) * (isLegatoTransition ? 0.92 : 0.78));
          scratchColor.current.copy(baseColor).multiplyScalar(intensity);
          trailMesh.setColorAt(idx, scratchColor.current);
          colorDirty = true;
        }
      }
    }

    if (trailMesh) {
      if (matrixDirty) trailMesh.instanceMatrix.needsUpdate = true;
      if (colorDirty && trailMesh.instanceColor) trailMesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* 4 glowing white-gold comet heads using shared geometries & materials */}
      {orbIndices.map((o) => (
        <group
          key={`orb-${o}`}
          ref={(el) => {
            orbHeadRefs.current[o] = el;
          }}
          visible={false}
        >
          <mesh geometry={ORB_CORE_GEO} material={ORB_CORE_MAT} />
          <mesh geometry={ORB_HALO_GEO} material={ORB_HALO_MAT} />
        </group>
      ))}

      {/* All 56 tapered comet tail segments batched into 1 InstancedMesh draw call */}
      <instancedMesh
        ref={trailInstancedRef}
        args={[TRAIL_SEG_GEO, TRAIL_INSTANCED_MAT, TOTAL_TRAIL_INSTANCES]}
        frustumCulled={false}
      />
    </group>
  );
}
