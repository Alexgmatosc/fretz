# Fretz 3D — Modular Architecture & Cross-Platform Migration Guide

Fretz is structured around strict one-way layer boundaries and three feature modules (**Player**, **Trainer**, and lazy-loaded **Studio**) sitting on top of a pure, UI-agnostic musical core. This enables instant module switching without reloading scores or resetting audio, keeps the initial Player bundle lean, and allows porting the core to native **Rust/C++ (WASM)**, desktop, mobile, or **VST3/AU** plugins without rewriting the 3D/2D visualizers or UI.

## Modular Layer Diagram

```mermaid
flowchart TD
  Shell["App Shell (src/App.tsx, AppHeader, MobileStudioShell)"]
  Player["Player Module (PlayerProvider, PlayerWorkspace, PlayerTransport, useScoreEngine, useMixerAndAudio)"]
  Trainer["Trainer Module (TrainerWorkspace, TrainerToolbar, TuningDrawer, ChordCard, FingerLegend, useTuningAndCapo, usePracticeSession)"]
  Studio["Studio Module — Lazy Chunk (StudioWorkspace, studioStore, StudioPreviewCanvas, StudioInspector, useStudioExporter)"]
  Shared["Shared 3D & Infrastructure (src/shared/fretboard3d/FretboardRig, useSmartFretboardCamera, store slices, playbackRef)"]
  Core["Pure Music & Engine Core (src/core/: ScoreNormalizer, PlaybackClock, ChordResolver, TuningRemapper, DifficultyAnalyzer, PercussionAnalyzer, OfflineMp4Exporter)"]
  API["Serverless Cloud API (api/songs.ts + Vercel Blob)"]

  Shell --> Player
  Shell --> Trainer
  Shell -. "React.lazy" .-> Studio
  Trainer --> Player
  Studio --> Player
  Player --> Shared
  Trainer --> Shared
  Studio --> Shared
  Shared --> Core
  Player --> Core
  Studio --> Core
  Shell --> API
```

## Module Boundaries (Enforced by Vitest)

All architectural rules are verified automatically in `src/core/architecture.test.ts`:

1. **`src/core/**` is 100% UI-agnostic:** Zero imports from `react`, `react-dom`, `@react-three/*`, `zustand`, `components/`, `hooks/`, `store/`, `modules/`, or `shared/ui/`.
2. **`src/modules/player/**` is the persistent base:** Owns `AlphaTabBridge`, `AudioSyncEngine`, `FallbackSynth`, the offscreen `alphaTabHostRef`, and IndexedDB hydration. It **cannot** import from `trainer/` or `studio/`.
3. **`src/modules/trainer/**` layers practice tools on top of Player:** Composes `PlayerWorkspace` via slots and consumes `PlayerContext`. It **cannot** import from `studio/`.
4. **`src/modules/studio/**` is lazy-loaded on demand:** Isolated with `OfflineMp4Exporter` and `mp4-muxer` in the `export-studio` Rollup/Rolldown chunk so Player startup never pays for video encoding. Entering Studio unmounts the Player/Trainer `<Canvas>` so only one WebGL context is active at any time. Studio **cannot** import from `trainer/`.
5. **Zero React `setState` per tick:** High-frequency playback timestamps and active/upcoming note slices flow exclusively through `src/store/playbackRef.ts`. Zustand slices (`playerSlice`, `trainerSlice`, `uiSlice`) only update on discrete user interactions or measure/chord boundaries.

## Explicit Engine Contracts (`src/core/engine/contracts.ts`)

- `IScoreEngine` — implemented on web by `AlphaTabBridge` (delegating pure unrolling/normalization to `ScoreNormalizer.ts`).
- `IAudioSynthEngine` — implemented on web by `FallbackSynth`; target interface for future WebAudio/WASM DSP or native audio units.
- `IExternalAudioSync` — implemented on web by `AudioSyncEngine`.

## Future Native / VST3 / AU / WASM Mapping

| TypeScript Module / Interface                                                                                   | Pure / Platform-Bound             | Native Rust / C++ / WASM Target                                        |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| `src/core/engine/types.ts` (`NoteEvent`, `ChordEvent`, `TrackInfo`, `MeasureInfo`)                              | Pure data structs                 | `#[repr(C)]` / FlatBuffers / `wasm-bindgen` shared structs             |
| `src/core/engine/PlaybackClock.ts`                                                                              | Pure math                         | Shared deterministic clock / sample-accurate DAW transport sync        |
| `src/core/engine/ScoreNormalizer.ts`                                                                            | Pure (alphaTab AST → flat arrays) | Native GP3–GP8 parser → flat `NoteEvent[]` buffer                      |
| `src/core/music/*` (`ChordResolver`, `TuningRemapper`, `DifficultyAnalyzer`, `FingerHeuristic`, `TuningHelper`) | 100% pure, zero browser APIs      | Direct port to Rust/C++ crate compiled to native + WASM                |
| `IScoreEngine` (`AlphaTabBridge.ts`)                                                                            | Browser Web API adapter           | Host transport adapter (VST3/AU `ProcessContext` or standalone engine) |
| `IAudioSynthEngine` (`FallbackSynth.ts`)                                                                        | WebAudio adapter                  | `AudioWorklet` + WASM DSP or native VST3/AU audio callback             |
| `src/core/export/OfflineMp4Exporter.ts`                                                                         | WebCodecs + `mp4-muxer`           | Native VideoToolbox / MediaFoundation / FFmpeg CLI pipeline            |
