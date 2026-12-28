import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { NoteEvent } from '../../core/engine/types';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import { evaluateNoteZDisplacement, getFretCenterX, getStringZ } from './fretboardGeometry';

const MAX_ORBS = 4; // Up to 4 simultaneous leaping orbs (handles chords & double-stops!)
const TRAIL_SEGMENTS = 14; // Smooth luminous tapered comet tail per orb
const CHORD_GROUP_MS = 28; // Notes within 28ms belong to the same rhythmic attack
const MAX_LEAP_WINDOW_MS = 380; // Launch arc cleanly ~380ms before the next beat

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

function sampleParabolicArc(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  t: number,
  arcHeight: number,
  out: THREE.Vector3,
): void {
  // Smooth cubic ease for natural magnetic flight
  const clamped = Math.max(0, Math.min(1, t));
  const ease = clamped < 0.5 ? 2 * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
  const x = ax + (bx - ax) * ease;
  const z = az + (bz - az) * ease;
  const y = 0.14 + Math.sin(clamped * Math.PI) * arcHeight;
  out.set(x, y, z);
}

interface LeapingCometOrbsProps {
  stringCount: number;
}

/**
 * The signature Lesley-style glowing white-gold comet orb(s) with luminous tapered tails
 * that physically leap in graceful 3D parabolic arcs from each note to the next,
 * guiding the player's eye across strings and frets at a locked 60/120 FPS!
 */
export function LeapingCometOrbs({ stringCount }: LeapingCometOrbsProps) {
  const count = Math.max(4, Math.min(8, stringCount));

  const orbHeadRefs = useRef<Array<THREE.Group | null>>([]);
  const trailRefs = useRef<Array<Array<THREE.Mesh | null>>>(
    Array.from({ length: MAX_ORBS }, () => Array.from({ length: TRAIL_SEGMENTS }, () => null)),
  );
  const trailMatRefs = useRef<Array<Array<THREE.MeshBasicMaterial | null>>>(
    Array.from({ length: MAX_ORBS }, () => Array.from({ length: TRAIL_SEGMENTS }, () => null)),
  );

  const orbIndices = useMemo(() => Array.from({ length: MAX_ORBS }, (_, i) => i), []);
  const trailIndices = useMemo(() => Array.from({ length: TRAIL_SEGMENTS }, (_, i) => i), []);
  const scratchPos = useRef(new THREE.Vector3());

  useFrame((state) => {
    const { trackNotes } = playbackRef;
    const currentMs = getInterpolatedCurrentMs();
    const elapsed = state.clock.elapsedTime;

    if (trackNotes.length === 0) {
      for (let o = 0; o < MAX_ORBS; o++) {
        const head = orbHeadRefs.current[o];
        if (head) head.visible = false;
        for (let s = 0; s < TRAIL_SEGMENTS; s++) {
          const seg = trailRefs.current[o]?.[s];
          if (seg) seg.visible = false;
        }
      }
      return;
    }

    const { prevBeat, nextBeat } = findSurroundingBeats(trackNotes, currentMs);

    // Determine how many simultaneous orbs to animate
    const orbCount = Math.min(
      MAX_ORBS,
      Math.max(prevBeat?.notes.length ?? 0, nextBeat?.notes.length ?? 0),
    );

    for (let o = 0; o < MAX_ORBS; o++) {
      const head = orbHeadRefs.current[o];
      const trailRow = trailRefs.current[o];
      const matRow = trailMatRefs.current[o];
      if (!head || !trailRow || !matRow) continue;

      if (o >= orbCount || (!prevBeat && !nextBeat)) {
        head.visible = false;
        for (let s = 0; s < TRAIL_SEGMENTS; s++) {
          if (trailRow[s]) trailRow[s]!.visible = false;
        }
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

      // Case 1: Only nextBeat exists (before song's very first note)
      if (!fromNote && toNote) {
        const timeUntil = toNote.startMs - currentMs;
        if (timeUntil > 900) {
          head.visible = false;
          for (let s = 0; s < TRAIL_SEGMENTS; s++) {
            if (trailRow[s]) trailRow[s]!.visible = false;
          }
          continue;
        }
        const tx = getFretCenterX(toNote.fret);
        const tz = getStringZ(toNote.stringIndex, count, tx);
        const dropProgress = Math.max(0, Math.min(1, 1 - timeUntil / 550));
        head.visible = true;
        head.position.set(tx, 0.14 + (1 - dropProgress) * 1.4, tz);
        for (let s = 0; s < TRAIL_SEGMENTS; s++) {
          if (trailRow[s]) trailRow[s]!.visible = false;
        }
        continue;
      }

      if (!fromNote) {
        head.visible = false;
        continue;
      }

      const fromX = getFretCenterX(fromNote.fret);
      const fromDispZ = evaluateNoteZDisplacement(fromNote, currentMs, count, elapsed);
      const fromZ = getStringZ(fromNote.stringIndex, count, fromX) + fromDispZ;

      // Case 2: No upcoming note left, or long hold before next note launches
      const gapMs = toNote ? Math.max(1, toNote.startMs - fromNote.startMs) : Infinity;
      const leapDurationMs = Math.min(MAX_LEAP_WINDOW_MS, gapMs * 0.82);
      const leapStartMs = toNote ? toNote.startMs - leapDurationMs : Infinity;

      if (!toNote || currentMs < leapStartMs) {
        // Rest warmly right on top of the active note (riding sideways with bends!)
        const activeAgeMs = currentMs - fromNote.startMs;
        if (activeAgeMs > Math.max(1800, fromNote.durationMs + 500)) {
          head.visible = false;
          for (let s = 0; s < TRAIL_SEGMENTS; s++) {
            if (trailRow[s]) trailRow[s]!.visible = false;
          }
          continue;
        }

        head.visible = true;
        head.position.set(fromX, 0.155, fromZ);
        const pulse = 1 + Math.sin(elapsed * 16) * 0.08;
        head.scale.setScalar(pulse);
        for (let s = 0; s < TRAIL_SEGMENTS; s++) {
          if (trailRow[s]) trailRow[s]!.visible = false;
        }
        continue;
      }

      // Case 3: Active parabolic leap from `fromNote` -> `toNote`!
      const toX = getFretCenterX(toNote.fret);
      const toZ = getStringZ(toNote.stringIndex, count, toX);
      const leapT = Math.max(
        0,
        Math.min(1, (currentMs - leapStartMs) / Math.max(1, leapDurationMs)),
      );

      const dist = Math.hypot(toX - fromX, toZ - fromZ);
      // Graceful arc height proportional to fret/string jump distance
      const arcHeight = Math.min(1.65, 0.38 + dist * 0.24);

      sampleParabolicArc(fromX, fromZ, toX, toZ, leapT, arcHeight, scratchPos.current);
      head.visible = true;
      head.position.copy(scratchPos.current);
      head.scale.setScalar(1.05);

      // Update tapered luminous comet tail trailing behind the leaping orb
      for (let s = 0; s < TRAIL_SEGMENTS; s++) {
        const seg = trailRow[s];
        const mat = matRow[s];
        if (!seg || !mat) continue;

        const trailFrac = (s + 1) / (TRAIL_SEGMENTS + 1);
        const sampleT = leapT - trailFrac * 0.42;
        if (sampleT < 0) {
          seg.visible = false;
          continue;
        }

        sampleParabolicArc(fromX, fromZ, toX, toZ, sampleT, arcHeight, scratchPos.current);
        seg.visible = true;
        seg.position.copy(scratchPos.current);
        const taper = Math.max(0.18, 1 - trailFrac * 0.85);
        seg.scale.setScalar(taper);
        mat.opacity = Math.max(0.04, (1 - trailFrac) * 0.72);
      }
    }
  });

  return (
    <group>
      {orbIndices.map((o) => (
        <group key={`orb-${o}`}>
          {/* Bright white-gold glowing comet head */}
          <group
            ref={(el) => {
              orbHeadRefs.current[o] = el;
            }}
            visible={false}
          >
            <mesh>
              <sphereGeometry args={[0.105, 16, 16]} />
              <meshBasicMaterial color="#ffffff" />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.175, 16, 16]} />
              <meshBasicMaterial color="#fde68a" transparent opacity={0.48} depthWrite={false} />
            </mesh>
          </group>

          {/* Tapered glowing comet tail segments */}
          {trailIndices.map((s) => (
            <mesh
              key={`trail-${o}-${s}`}
              ref={(el) => {
                if (trailRefs.current[o]) {
                  trailRefs.current[o]![s] = el;
                }
              }}
              visible={false}
            >
              <sphereGeometry args={[0.095, 8, 8]} />
              <meshBasicMaterial
                ref={(el) => {
                  if (trailMatRefs.current[o]) {
                    trailMatRefs.current[o]![s] = el;
                  }
                }}
                color="#fef08a"
                transparent
                opacity={0.5}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
