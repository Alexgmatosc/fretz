import { Suspense, type MutableRefObject } from 'react';
import type * as THREE from 'three';
import { CapoBar3D } from '../../components/fretboard3d/CapoBar3D';
import { DynamicStrings } from '../../components/fretboard3d/DynamicStrings';
import { FretNumbers } from '../../components/fretboard3d/FretNumbers';
import { GlbGuitarModel } from '../../components/fretboard3d/GlbGuitarModel';
import { InstrumentBody } from '../../components/fretboard3d/InstrumentBody';
import { LeapingCometOrbs } from '../../components/fretboard3d/LeapingCometOrbs';
import { NeckMesh } from '../../components/fretboard3d/NeckMesh';
import { NoteMarkers } from '../../components/fretboard3d/NoteMarkers';
import {
  INSTRUMENT_PRESETS,
  resolveEffectiveInstrumentModel,
  type InstrumentModelId,
} from '../../components/fretboard3d/instrumentPresets';

export interface FretboardRigProps {
  stringCount: number;
  tuning: number[];
  instrumentModel: InstrumentModelId;
  diagonalY: number;
  isVerticalView: boolean;
  capoFret: number;
  /** Optional ref attached to the physical guitar body/neck group (used by Studio material polish). */
  guitarGroupRef?: MutableRefObject<THREE.Group | null>;
  /** Optional ref attached to the comet orbs group (used by Studio intro/outro hiding). */
  orbGroupRef?: MutableRefObject<THREE.Group | null>;
}

/**
 * Shared 3D instrument rig consumed by both live `FretboardScene` (Player/Trainer)
 * and `StudioFretboardStage` (Video Export Studio) with zero duplicated scene graphs.
 */
export function FretboardRig({
  stringCount,
  tuning,
  instrumentModel,
  diagonalY,
  isVerticalView,
  capoFret,
  guitarGroupRef,
  orbGroupRef,
}: FretboardRigProps) {
  const effectiveModelId: InstrumentModelId = resolveEffectiveInstrumentModel(
    instrumentModel,
    stringCount,
  );
  const preset = INSTRUMENT_PRESETS[effectiveModelId];
  const useGlbModel = Boolean(
    preset.isGlbModel && (!preset.glbStringCount || preset.glbStringCount === stringCount),
  );

  const instrumentGeometry = useGlbModel ? (
    <Suspense fallback={<NeckMesh stringCount={stringCount} preset={preset} />}>
      <GlbGuitarModel modelId={effectiveModelId} />
    </Suspense>
  ) : (
    <>
      <InstrumentBody stringCount={stringCount} preset={preset} />
      <NeckMesh stringCount={stringCount} preset={preset} />
    </>
  );

  return (
    <group rotation={[0, diagonalY, 0]}>
      {guitarGroupRef ? (
        <group ref={guitarGroupRef}>{instrumentGeometry}</group>
      ) : (
        instrumentGeometry
      )}
      <DynamicStrings stringCount={stringCount} preset={preset} capoFret={capoFret} />
      {capoFret > 0 && <CapoBar3D capoFret={capoFret} stringCount={stringCount} />}
      <NoteMarkers stringCount={stringCount} capoFret={capoFret} />
      {orbGroupRef ? (
        <group ref={orbGroupRef}>
          <LeapingCometOrbs stringCount={stringCount} capoFret={capoFret} />
        </group>
      ) : (
        <LeapingCometOrbs stringCount={stringCount} capoFret={capoFret} />
      )}
      <FretNumbers
        stringCount={stringCount}
        tuning={tuning}
        uprightRotation={-diagonalY}
        isVerticalView={isVerticalView}
        capoFret={capoFret}
      />
    </group>
  );
}
