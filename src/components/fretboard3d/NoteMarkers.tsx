import { useEffect, useMemo, useRef } from 'react';
import { Text } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { NoteEvent } from '../../core/engine/types';
import type { ColorTheme } from '../../core/visual/colorThemes';
import { getInterpolatedCurrentMs, playbackRef } from '../../store/playbackRef';
import {
  evaluateNoteZDisplacement,
  getFretCenterX,
  getFretWireX,
  getStringZ,
} from './fretboardGeometry';

const MAX_ACTIVE_POOL = 12;
const MAX_GHOST_POOL = 16;

// Clean, legible circular fingertip markers with refined proportions & shared geometries
const ACTIVE_COLLAR_GEO = new THREE.CircleGeometry(0.26, 32);
const ACTIVE_DISC_GEO = new THREE.CylinderGeometry(0.22, 0.22, 0.044, 32);
const ACTIVE_BORDER_GEO = new THREE.RingGeometry(0.205, 0.236, 32);
const ACTIVE_RIPPLE1_GEO = new THREE.RingGeometry(0.215, 0.248, 36);
const ACTIVE_RIPPLE2_GEO = new THREE.RingGeometry(0.215, 0.238, 36);

const HARM_BACK_GEO = new THREE.CircleGeometry(0.31, 4);
const HARM_CORE_GEO = new THREE.CircleGeometry(0.25, 4);
const HARM_FRAME_GEO = new THREE.RingGeometry(0.22, 0.275, 4);
const HARM_RIPPLE_GEO = new THREE.RingGeometry(0.24, 0.285, 4);
const HARM_CRYSTAL_GEO = new THREE.OctahedronGeometry(0.095, 0);

const CONNECTOR_GEO = new THREE.BoxGeometry(1, 0.022, 0.14);
const BEND_STRETCH_GEO = new THREE.BoxGeometry(0.24, 0.015, 1);

const GHOST_DISC_GEO = new THREE.CircleGeometry(0.205, 28);
const GHOST_OUTLINE_GEO = new THREE.RingGeometry(0.186, 0.212, 32);
const GHOST_RING_GEO = new THREE.RingGeometry(0.184, 0.218, 32);

// Shared immutable materials
const MAT_ACTIVE_COLLAR = new THREE.MeshBasicMaterial({
  color: '#090a0e',
  transparent: true,
  opacity: 0.94,
  side: THREE.DoubleSide,
});
const MAT_ACTIVE_DISC_INST = new THREE.MeshBasicMaterial({
  color: '#ffffff',
  toneMapped: false,
});
const MAT_ACTIVE_BORDER_INST = new THREE.MeshBasicMaterial({
  color: '#ffffff',
  transparent: true,
  opacity: 0.98,
  side: THREE.DoubleSide,
});

const MAT_HARM_BACK = new THREE.MeshBasicMaterial({
  color: '#06131c',
  transparent: true,
  opacity: 0.92,
  side: THREE.DoubleSide,
});
const MAT_HARM_CORE = new THREE.MeshBasicMaterial({
  color: '#67e8f9',
  transparent: true,
  opacity: 0.82,
  side: THREE.DoubleSide,
});
const MAT_HARM_FRAME = new THREE.MeshBasicMaterial({
  color: '#ecfeff',
  side: THREE.DoubleSide,
});
const MAT_HARM_CRYSTAL = new THREE.MeshBasicMaterial({
  color: '#ecfeff',
  transparent: true,
  opacity: 0.9,
});
const MAT_BEND_STRETCH = new THREE.MeshBasicMaterial({
  color: '#fde047',
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
});
const MAT_GHOST_DISC = new THREE.MeshBasicMaterial({
  color: '#090a0e',
  transparent: true,
  opacity: 0.94,
  side: THREE.DoubleSide,
});
const MAT_GHOST_OUTLINE = new THREE.MeshBasicMaterial({
  color: '#ffffff',
  transparent: true,
  opacity: 0.96,
  side: THREE.DoubleSide,
});

const FLAT_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI * 0.5, 0, 0));
const IDENTITY_QUAT = new THREE.Quaternion();
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

const COLOR_WHITE = new THREE.Color('#ffffff');

interface TroikaTextHandle {
  text: string;
  color: string;
  sync?: () => void;
}

function getNoteColorHex(note: NoteEvent, theme: ColorTheme): string {
  if (note.isMuted) return theme.muted;
  if (note.isHarmonic) return theme.harmonic;
  if (note.isBend) return theme.bend;
  if (note.isPalmMute) return theme.palmMute;
  if (note.fret === 0) return theme.openString;
  return theme.fretted;
}

function formatBendStep(quarterTones: number): string {
  if (quarterTones <= 0) return 'B';
  if (quarterTones <= 2) return '½';
  if (quarterTones === 3) return '¾';
  if (quarterTones === 4) return 'full';
  if (quarterTones === 6) return '1½';
  return `${(quarterTones / 4).toFixed(1)}`;
}

function getTechniqueBadge(note: NoteEvent, theme: ColorTheme): { text: string; color: string } {
  if (note.isBend) return { text: formatBendStep(note.bendQuarterTones), color: theme.bend };
  if (note.isHammerOn) return { text: 'H', color: theme.legato };
  if (note.isPullOff) return { text: 'P', color: theme.legato };
  if (note.isSlide) return { text: 'S', color: theme.slide };
  if (note.isVibrato) return { text: '~', color: theme.vibrato };
  if (note.isHarmonic) return { text: '◇', color: theme.harmonic };
  if (note.isPalmMute) return { text: 'PM', color: theme.palmMute };
  return { text: '', color: theme.frettedBorder };
}

interface NoteMarkersProps {
  stringCount: number;
  capoFret?: number;
}

/**
 * Lesley-style 3D fretboard note markers at 60/120 FPS:
 * - Active collars, discs, borders and ghost discs/outlines are batched into 5 `InstancedMesh`
 *   draw calls (down from 68 individual meshes), with shared module-level geometries.
 * - Per-slot `lastColorHex` caching eliminates redundant `mat.color.set(...)` calls every frame.
 * - Active discs physically ride sideways with bent & vibrato strings!
 */
export function NoteMarkers({ stringCount, capoFret = 0 }: NoteMarkersProps) {
  const count = Math.max(4, Math.min(8, stringCount));
  const capoFretRef = useRef(capoFret);
  useEffect(() => {
    capoFretRef.current = capoFret;
  }, [capoFret]);

  // Batched InstancedMesh refs (68 meshes -> 5 draw calls!)
  const activeCollarInstRef = useRef<THREE.InstancedMesh | null>(null);
  const activeDiscInstRef = useRef<THREE.InstancedMesh | null>(null);
  const activeBorderInstRef = useRef<THREE.InstancedMesh | null>(null);
  const ghostDiscInstRef = useRef<THREE.InstancedMesh | null>(null);
  const ghostOutlineInstRef = useRef<THREE.InstancedMesh | null>(null);

  const activeStdFlags = useRef<Uint8Array>(new Uint8Array(MAX_ACTIVE_POOL));
  const ghostVisibleFlags = useRef<Uint8Array>(new Uint8Array(MAX_GHOST_POOL));

  const activeGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const activeStandardBodyRefs = useRef<Array<THREE.Group | null>>([]);
  const activeHarmonicBodyRefs = useRef<Array<THREE.Group | null>>([]);
  const activeHarmonicCrystalRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeHarmonicRippleRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeHarmonicRippleMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeRipple1MeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeRipple1MatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeRipple2MeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const activeRipple2MatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const activeTextRefs = useRef<Array<TroikaTextHandle | null>>([]);
  const activeTechTextRefs = useRef<Array<TroikaTextHandle | null>>([]);

  // Cached per-slot labels & colors (prevents redundant Troika syncs & THREE.Color parses)
  const activeLastLabels = useRef<string[]>(Array.from({ length: MAX_ACTIVE_POOL }, () => ''));
  const activeLastTechs = useRef<string[]>(Array.from({ length: MAX_ACTIVE_POOL }, () => ''));
  const activeLastColorHex = useRef<string[]>(Array.from({ length: MAX_ACTIVE_POOL }, () => ''));
  const activeLastBorderHex = useRef<string[]>(Array.from({ length: MAX_ACTIVE_POOL }, () => ''));
  const connectorLastColorHex = useRef<string[]>(Array.from({ length: MAX_ACTIVE_POOL }, () => ''));

  // Pooled 3D technique connector beams (Slide / H-P)
  const connectorMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const connectorMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  // Pooled 3D Bend lateral stretch ribbon (resting string -> bent finger!)
  const bendStretchMeshRefs = useRef<Array<THREE.Mesh | null>>([]);

  // Look-ahead ghost target pool
  const ghostGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const ghostRingMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const ghostRingMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const ghostTextRefs = useRef<Array<TroikaTextHandle | null>>([]);
  const ghostLastLabels = useRef<string[]>(Array.from({ length: MAX_GHOST_POOL }, () => ''));
  const ghostLastColorHex = useRef<string[]>(Array.from({ length: MAX_GHOST_POOL }, () => ''));

  const activeIndices = useMemo(() => Array.from({ length: MAX_ACTIVE_POOL }, (_, i) => i), []);
  const ghostIndices = useMemo(() => Array.from({ length: MAX_GHOST_POOL }, (_, i) => i), []);

  // Pre-allocated scratch math objects (0 per-frame heap allocations)
  const scratchPos = useRef(new THREE.Vector3());
  const scratchScale = useRef(new THREE.Vector3());
  const scratchMat4 = useRef(new THREE.Matrix4());
  const scratchColor = useRef(new THREE.Color());

  // Initialize all instanced slots as hidden (zero-scale) once on mount
  useEffect(() => {
    const activeInsts = [
      activeCollarInstRef.current,
      activeDiscInstRef.current,
      activeBorderInstRef.current,
    ];
    for (const inst of activeInsts) {
      if (!inst) continue;
      for (let i = 0; i < MAX_ACTIVE_POOL; i++) {
        inst.setMatrixAt(i, ZERO_MATRIX);
        if (inst !== activeCollarInstRef.current) {
          inst.setColorAt(i, COLOR_WHITE);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }

    const ghostInsts = [ghostDiscInstRef.current, ghostOutlineInstRef.current];
    for (const inst of ghostInsts) {
      if (!inst) continue;
      for (let i = 0; i < MAX_GHOST_POOL; i++) {
        inst.setMatrixAt(i, ZERO_MATRIX);
      }
      inst.instanceMatrix.needsUpdate = true;
    }

    activeStdFlags.current.fill(0);
    ghostVisibleFlags.current.fill(0);
  }, []);

  useFrame((state) => {
    const { activeNotes, upcomingNotes, lookAheadMs, colorTheme: theme } = playbackRef;
    const currentMs = getInterpolatedCurrentMs();
    const elapsed = playbackRef.exportElapsedSec ?? state.clock.elapsedTime;
    const windowMs = Math.max(200, lookAheadMs || 450);

    const collarInst = activeCollarInstRef.current;
    const discInst = activeDiscInstRef.current;
    const borderInst = activeBorderInstRef.current;
    const ghostDiscInst = ghostDiscInstRef.current;
    const ghostOutlineInst = ghostOutlineInstRef.current;

    let activeMatDirty = false;
    let discColorDirty = false;
    let borderColorDirty = false;
    let ghostMatDirty = false;

    const pos = scratchPos.current;
    const scl = scratchScale.current;
    const mat4 = scratchMat4.current;
    const col = scratchColor.current;

    // 1. Active notes + real lateral bend displacement + double ripples + stretch ribbon
    for (let i = 0; i < MAX_ACTIVE_POOL; i++) {
      const group = activeGroupRefs.current[i];
      const connector = connectorMeshRefs.current[i];
      const connectorMat = connectorMatRefs.current[i];
      const bendStretch = bendStretchMeshRefs.current[i];
      if (!group) continue;

      const note = activeNotes[i];
      const openFret = capoFretRef.current;
      // Open ringing strings (fret === capoFret, not muted) omit the fretboard focus marker
      // so no disc gets occluded under CapoBar3D; DynamicStrings highlights & vibrates them in red.
      if (!note || (note.fret === openFret && !note.isMuted)) {
        group.visible = false;
        if (connector) connector.visible = false;
        if (bendStretch) bendStretch.visible = false;
        if (activeStdFlags.current[i] === 1) {
          activeStdFlags.current[i] = 0;
          collarInst?.setMatrixAt(i, ZERO_MATRIX);
          discInst?.setMatrixAt(i, ZERO_MATRIX);
          borderInst?.setMatrixAt(i, ZERO_MATRIX);
          activeMatDirty = true;
        }
        continue;
      }

      group.visible = true;
      const isHarm = note.isHarmonic;
      const x = isHarm && note.fret > 0 ? getFretWireX(note.fret) : getFretCenterX(note.fret);
      const baseZ = getStringZ(note.stringIndex, count, x);
      const dispZ = evaluateNoteZDisplacement(note, currentMs, count, elapsed);
      const displacedZ = baseZ + dispZ;
      const baseY = isHarm ? 0.135 : 0.115;

      group.position.set(x, baseY, displacedZ);

      // Tactile attack pop (elastic overshoot 1.22 -> 1.0 in first 120ms) + gentle sustain breathe
      const ageMs = Math.max(0, currentMs - note.startMs);
      const attackPop =
        ageMs < 130
          ? 1 + Math.sin((ageMs / 130) * Math.PI) * 0.22 * (1 - ageMs / 130)
          : 1 + Math.sin(elapsed * 8 + i) * 0.022;
      group.scale.set(attackPop, 1, attackPop);

      const stdBody = activeStandardBodyRefs.current[i];
      const harmBody = activeHarmonicBodyRefs.current[i];
      if (stdBody) stdBody.visible = !isHarm;
      if (harmBody) harmBody.visible = isHarm;

      const colorHex = getNoteColorHex(note, theme);
      const colorChanged = activeLastColorHex.current[i] !== colorHex;

      if (isHarm) {
        if (activeStdFlags.current[i] === 1) {
          activeStdFlags.current[i] = 0;
          collarInst?.setMatrixAt(i, ZERO_MATRIX);
          discInst?.setMatrixAt(i, ZERO_MATRIX);
          borderInst?.setMatrixAt(i, ZERO_MATRIX);
          activeMatDirty = true;
        }

        const crystal = activeHarmonicCrystalRefs.current[i];
        if (crystal) {
          crystal.rotation.y = elapsed * 2.6 + i;
          crystal.position.y = 0.18 + Math.sin(elapsed * 6 + i) * 0.03;
        }
        const hRipple = activeHarmonicRippleRefs.current[i];
        const hRippleMat = activeHarmonicRippleMatRefs.current[i];
        if (hRipple && hRippleMat) {
          const hPhase = (elapsed * 1.6 + i * 0.3) % 1;
          const hScale = 1.0 + hPhase * 1.65;
          hRipple.scale.set(hScale, hScale, 1);
          hRippleMat.opacity = Math.max(0.05, 0.85 * (1 - hPhase));
        }
      } else {
        // Update batched InstancedMeshes for active collar, disc, and border
        activeStdFlags.current[i] = 1;
        activeMatDirty = true;

        if (collarInst) {
          pos.set(x, baseY - 0.008, displacedZ);
          scl.set(attackPop, attackPop, 1);
          mat4.compose(pos, FLAT_QUAT, scl);
          collarInst.setMatrixAt(i, mat4);
        }
        if (discInst) {
          pos.set(x, baseY, displacedZ);
          scl.set(attackPop, 1, attackPop);
          mat4.compose(pos, IDENTITY_QUAT, scl);
          discInst.setMatrixAt(i, mat4);
          if (colorChanged) {
            col.set(colorHex);
            discInst.setColorAt(i, col);
            discColorDirty = true;
          }
        }
        if (borderInst) {
          pos.set(x, baseY + 0.026, displacedZ);
          scl.set(attackPop, attackPop, 1);
          mat4.compose(pos, FLAT_QUAT, scl);
          borderInst.setMatrixAt(i, mat4);
          const borderHex = note.isVibrato ? theme.vibrato : theme.frettedBorder;
          if (activeLastBorderHex.current[i] !== borderHex) {
            activeLastBorderHex.current[i] = borderHex;
            col.set(borderHex);
            borderInst.setColorAt(i, col);
            borderColorDirty = true;
          }
        }
      }

      // Attack-synced easeOutExpo circular impact ripples (crisp shockwave on pluck, then calm)
      const r1Mesh = activeRipple1MeshRefs.current[i];
      const r1Mat = activeRipple1MatRefs.current[i];
      if (r1Mesh && r1Mat) {
        const t1 = Math.min(1, ageMs / 460);
        const expo1 = t1 >= 1 ? 1 : 1 - Math.pow(2, -8 * t1);
        const scale1 = 1.0 + expo1 * 1.45;
        r1Mesh.scale.set(scale1, scale1, 1);
        if (colorChanged) r1Mat.color.set(colorHex);
        r1Mat.opacity = Math.max(0, 0.8 * (1 - t1) * (1 - t1));
      }

      const r2Mesh = activeRipple2MeshRefs.current[i];
      const r2Mat = activeRipple2MatRefs.current[i];
      if (r2Mesh && r2Mat) {
        const t2 = Math.max(0, Math.min(1, (ageMs - 75) / 520));
        const expo2 = t2 >= 1 ? 1 : 1 - Math.pow(2, -7 * t2);
        const scale2 = 1.0 + expo2 * 1.65;
        r2Mesh.scale.set(scale2, scale2, 1);
        if (colorChanged) r2Mat.color.set(colorHex);
        r2Mat.opacity = ageMs < 75 ? 0 : Math.max(0, 0.52 * (1 - t2) * (1 - t2));
      }

      if (colorChanged) {
        activeLastColorHex.current[i] = colorHex;
      }

      const label = note.isMuted ? 'X' : note.isGhost ? `(${note.fret})` : String(note.fret);
      const textColor =
        note.isBend && !note.isMuted && !note.isHarmonic
          ? theme.bendText
          : note.isMuted || note.isHarmonic || note.isPalmMute
            ? '#ffffff'
            : theme.frettedText;
      const labelKey = `${label}|${textColor}`;
      if (activeLastLabels.current[i] !== labelKey) {
        activeLastLabels.current[i] = labelKey;
        const textObj = activeTextRefs.current[i];
        if (textObj) {
          textObj.text = label;
          textObj.color = textColor;
          textObj.sync?.();
        }
      }

      const badge = getTechniqueBadge(note, theme);
      if (activeLastTechs.current[i] !== badge.text) {
        activeLastTechs.current[i] = badge.text;
        const techObj = activeTechTextRefs.current[i];
        if (techObj) {
          techObj.text = badge.text;
          techObj.color = badge.color;
          techObj.sync?.();
        }
      }

      // 3D Slide or Hammer-On / Pull-Off glowing trail ("estela") between exact frets
      if (connector && connectorMat) {
        const targetFret = note.isSlide
          ? note.slideTargetFret
          : note.isHammerOn || note.isPullOff
            ? note.hammerPullTargetFret
            : null;

        if (targetFret !== null && targetFret !== note.fret) {
          const targetX = getFretCenterX(targetFret);
          const midX = (x + targetX) * 0.5;
          const span = Math.max(0.25, Math.abs(targetX - x));
          const connHex = note.isSlide ? theme.slide : theme.legato;
          connector.visible = true;
          connector.position.set(midX, note.isSlide ? 0.095 : 0.125, baseZ);
          connector.scale.set(span, 1, note.isSlide ? 2.2 : 1.5);
          if (connectorLastColorHex.current[i] !== connHex) {
            connectorLastColorHex.current[i] = connHex;
            connectorMat.color.set(connHex);
          }
          connectorMat.opacity = note.isSlide ? 0.44 : 0.68;
        } else {
          connector.visible = false;
        }
      }

      // 3D Bend lateral stretch ribbon connecting resting string -> bent finger position!
      if (bendStretch) {
        if (note.isBend && Math.abs(dispZ) > 0.02) {
          bendStretch.visible = true;
          const midZ = (baseZ + displacedZ) * 0.5;
          bendStretch.position.set(x, 0.098, midZ);
          bendStretch.scale.set(1, 1, Math.abs(dispZ));
        } else {
          bendStretch.visible = false;
        }
      }
    }

    // 2. Look-ahead upcoming target circles (batched InstancedMesh discs + white outlines + contracting countdown rings)
    for (let i = 0; i < MAX_GHOST_POOL; i++) {
      const group = ghostGroupRefs.current[i];
      if (!group) continue;

      const note = upcomingNotes[i];
      const openFret = capoFretRef.current;
      if (!note || (note.fret === openFret && !note.isMuted)) {
        group.visible = false;
        if (ghostVisibleFlags.current[i] === 1) {
          ghostVisibleFlags.current[i] = 0;
          ghostDiscInst?.setMatrixAt(i, ZERO_MATRIX);
          ghostOutlineInst?.setMatrixAt(i, ZERO_MATRIX);
          ghostMatDirty = true;
        }
        continue;
      }

      const timeUntilMs = Math.max(0, note.startMs - currentMs);
      const progress = Math.max(0, Math.min(1, 1 - timeUntilMs / windowMs));

      group.visible = true;
      const x =
        note.isHarmonic && note.fret > 0 ? getFretWireX(note.fret) : getFretCenterX(note.fret);
      const z = getStringZ(note.stringIndex, count, x);
      group.position.set(x, 0.1, z);

      ghostVisibleFlags.current[i] = 1;
      ghostMatDirty = true;

      if (ghostDiscInst) {
        pos.set(x, 0.1, z);
        mat4.compose(pos, FLAT_QUAT, UNIT_SCALE);
        ghostDiscInst.setMatrixAt(i, mat4);
      }
      if (ghostOutlineInst) {
        pos.set(x, 0.104, z);
        mat4.compose(pos, FLAT_QUAT, UNIT_SCALE);
        ghostOutlineInst.setMatrixAt(i, mat4);
      }

      const ringMesh = ghostRingMeshRefs.current[i];
      const ringMat = ghostRingMatRefs.current[i];
      if (ringMesh && ringMat) {
        // Smooth easeOut circular countdown ring locking cleanly onto the target fret
        const easeProg = 1 - Math.pow(1 - progress, 2.2);
        const scale = 2.05 - easeProg * 1.05;
        ringMesh.scale.set(scale, scale, 1);
        const ghostHex = note.isMuted
          ? theme.muted
          : note.isHarmonic
            ? theme.harmonic
            : note.isPalmMute
              ? theme.palmMute
              : theme.ghost;
        if (ghostLastColorHex.current[i] !== ghostHex) {
          ghostLastColorHex.current[i] = ghostHex;
          ringMat.color.set(ghostHex);
        }
        ringMat.opacity = 0.14 + easeProg * 0.78;
      }

      const label = note.isMuted ? 'X' : String(note.fret);
      if (ghostLastLabels.current[i] !== label) {
        ghostLastLabels.current[i] = label;
        const textObj = ghostTextRefs.current[i];
        if (textObj) {
          textObj.text = label;
          textObj.sync?.();
        }
      }
    }

    if (activeMatDirty) {
      if (collarInst) collarInst.instanceMatrix.needsUpdate = true;
      if (discInst) discInst.instanceMatrix.needsUpdate = true;
      if (borderInst) borderInst.instanceMatrix.needsUpdate = true;
    }
    if (discColorDirty && discInst?.instanceColor) {
      discInst.instanceColor.needsUpdate = true;
    }
    if (borderColorDirty && borderInst?.instanceColor) {
      borderInst.instanceColor.needsUpdate = true;
    }
    if (ghostMatDirty) {
      if (ghostDiscInst) ghostDiscInst.instanceMatrix.needsUpdate = true;
      if (ghostOutlineInst) ghostOutlineInst.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Batched active collars, discs & borders (36 draw calls -> 3!) */}
      <instancedMesh
        ref={activeCollarInstRef}
        args={[ACTIVE_COLLAR_GEO, MAT_ACTIVE_COLLAR, MAX_ACTIVE_POOL]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={activeDiscInstRef}
        args={[ACTIVE_DISC_GEO, MAT_ACTIVE_DISC_INST, MAX_ACTIVE_POOL]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={activeBorderInstRef}
        args={[ACTIVE_BORDER_GEO, MAT_ACTIVE_BORDER_INST, MAX_ACTIVE_POOL]}
        frustumCulled={false}
      />

      {/* Batched look-ahead ghost discs & white outlines (32 draw calls -> 2!) */}
      <instancedMesh
        ref={ghostDiscInstRef}
        args={[GHOST_DISC_GEO, MAT_GHOST_DISC, MAX_GHOST_POOL]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={ghostOutlineInstRef}
        args={[GHOST_OUTLINE_GEO, MAT_GHOST_OUTLINE, MAX_GHOST_POOL]}
        frustumCulled={false}
      />

      {/* Active notes pool (ripples, harmonic diamond bodies, and fret/technique Text) */}
      {activeIndices.map((i) => (
        <group
          key={`active-${i}`}
          ref={(el) => {
            activeGroupRefs.current[i] = el;
          }}
          visible={false}
        >
          {/* Standard note expanding ripples */}
          <group
            ref={(el) => {
              activeStandardBodyRefs.current[i] = el;
            }}
          >
            <mesh
              ref={(el) => {
                activeRipple1MeshRefs.current[i] = el;
              }}
              geometry={ACTIVE_RIPPLE1_GEO}
              position={[0, 0.005, 0]}
              rotation={[-Math.PI * 0.5, 0, 0]}
            >
              <meshBasicMaterial
                ref={(el) => {
                  activeRipple1MatRefs.current[i] = el;
                }}
                color="#f59e0b"
                transparent
                opacity={0.75}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>

            <mesh
              ref={(el) => {
                activeRipple2MeshRefs.current[i] = el;
              }}
              geometry={ACTIVE_RIPPLE2_GEO}
              position={[0, 0.004, 0]}
              rotation={[-Math.PI * 0.5, 0, 0]}
            >
              <meshBasicMaterial
                ref={(el) => {
                  activeRipple2MatRefs.current[i] = el;
                }}
                color="#f59e0b"
                transparent
                opacity={0.5}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
          </group>

          {/* Crystalline Diamond body exclusively for Harmonics (◇ over the fret wire!) */}
          <group
            ref={(el) => {
              activeHarmonicBodyRefs.current[i] = el;
            }}
            visible={false}
          >
            <mesh
              geometry={HARM_BACK_GEO}
              material={MAT_HARM_BACK}
              position={[0, -0.005, 0]}
              rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}
            />
            <mesh
              geometry={HARM_CORE_GEO}
              material={MAT_HARM_CORE}
              position={[0, 0.008, 0]}
              rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}
            />
            <mesh
              geometry={HARM_FRAME_GEO}
              material={MAT_HARM_FRAME}
              position={[0, 0.018, 0]}
              rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}
            />
            <mesh
              ref={(el) => {
                activeHarmonicRippleRefs.current[i] = el;
              }}
              geometry={HARM_RIPPLE_GEO}
              position={[0, 0.01, 0]}
              rotation={[-Math.PI * 0.5, 0, Math.PI * 0.25]}
            >
              <meshBasicMaterial
                ref={(el) => {
                  activeHarmonicRippleMatRefs.current[i] = el;
                }}
                color="#67e8f9"
                transparent
                opacity={0.85}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            <mesh
              ref={(el) => {
                activeHarmonicCrystalRefs.current[i] = el;
              }}
              geometry={HARM_CRYSTAL_GEO}
              material={MAT_HARM_CRYSTAL}
              position={[0, 0.18, 0]}
            />
          </group>

          <Text
            ref={(el) => {
              activeTextRefs.current[i] = el as unknown as TroikaTextHandle | null;
            }}
            position={[0, 0.028, 0]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            fontSize={0.21}
            fontWeight={800}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
          >
            0
          </Text>

          <Text
            ref={(el) => {
              activeTechTextRefs.current[i] = el as unknown as TroikaTextHandle | null;
            }}
            position={[0.3, 0.15, -0.22]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            fontSize={0.18}
            fontWeight={800}
            color="#fef08a"
            outlineWidth={0.032}
            outlineColor="#090a0e"
            anchorX="center"
            anchorY="middle"
          >
            {''}
          </Text>
        </group>
      ))}

      {/* Pooled 3D Slide / Hammer-On / Pull-Off connector ribbons */}
      {activeIndices.map((i) => (
        <mesh
          key={`conn-${i}`}
          ref={(el) => {
            connectorMeshRefs.current[i] = el;
          }}
          geometry={CONNECTOR_GEO}
          visible={false}
        >
          <meshBasicMaterial
            ref={(el) => {
              connectorMatRefs.current[i] = el;
            }}
            color="#fbbf24"
            transparent
            opacity={0.4}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Pooled 3D Bend lateral stretch ribbon */}
      {activeIndices.map((i) => (
        <mesh
          key={`bend-stretch-${i}`}
          ref={(el) => {
            bendStretchMeshRefs.current[i] = el;
          }}
          geometry={BEND_STRETCH_GEO}
          material={MAT_BEND_STRETCH}
          visible={false}
        />
      ))}

      {/* Look-ahead contracting countdown rings + fret labels */}
      {ghostIndices.map((i) => (
        <group
          key={`ghost-${i}`}
          ref={(el) => {
            ghostGroupRefs.current[i] = el;
          }}
          visible={false}
        >
          <mesh
            ref={(el) => {
              ghostRingMeshRefs.current[i] = el;
            }}
            geometry={GHOST_RING_GEO}
            position={[0, 0.008, 0]}
            rotation={[-Math.PI * 0.5, 0, 0]}
          >
            <meshBasicMaterial
              ref={(el) => {
                ghostRingMatRefs.current[i] = el;
              }}
              color="#fbbf24"
              transparent
              opacity={0.6}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>

          <Text
            ref={(el) => {
              ghostTextRefs.current[i] = el as unknown as TroikaTextHandle | null;
            }}
            position={[0, 0.014, 0]}
            rotation={[-Math.PI * 0.5, 0, 0]}
            fontSize={0.175}
            fontWeight={700}
            color="#f8fafc"
            anchorX="center"
            anchorY="middle"
          >
            0
          </Text>
        </group>
      ))}
    </group>
  );
}
