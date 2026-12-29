# Fretz 3D — Modular Architecture & Cross-Platform Migration Guide

Fretz is structured around strict one-way layer boundaries so the musical theory, score normalization, playback clock, and audio synthesis layers can be ported cleanly to a native **Rust/C++ (WASM)** core, standalone desktop app, mobile wrapper, or **VST3/AU** plugin without rewriting the 3D/2D visualizers or UI.

## Layer Diagram

```mermaid
flowchart TD
  UI["UI Shells (Desktop App.tsx / MobileStudioShell.tsx / Export Studio)"]
  Hooks["Orchestration Hooks (useFretzStudio, useStudioKeyboardShortcuts, useIsMobile)"]
  Store["State Split: Zustand (discrete UI) + playbackRef (60/120 FPS mutable)"]
  Render["Renderers (Three.js FretboardScene / StudioFretboardStage / Canvas 2D Tab)"]
  Contracts["Core Contracts (src/core/engine/contracts.ts + types.ts)"]
  CoreMusic["Pure Music Core (ScoreNormalizer, PlaybackClock, ChordResolver, TuningRemapper, FingerHeuristic, DifficultyAnalyzer)"]
  CoreAudio["Audio Engines (AlphaTabBridge, FallbackSynth, AudioSyncEngine)"]
  API["Serverless Edge Proxies (api/drive-songs.ts, api/drive-file.ts)"]

  UI --> Hooks
  UI --> Render
  Hooks --> Store
  Hooks --> Contracts
  Render --> Store
  Contracts --> CoreMusic
  Contracts --> CoreAudio
  UI --> API
```

## Core Rules (Enforced by Vitest)

1. **`src/core/` is 100% UI-agnostic:** Zero imports from `react`, `react-dom`, `@react-three/*`, `zustand`, `src/components/`, `src/hooks/`, or `src/store/` (verified automatically by `src/core/architecture.test.ts`).
2. **Zero React `setState` per tick:** High-frequency playback timestamps and active/upcoming note slices flow exclusively through `src/store/playbackRef.ts`. Zustand (`useAppStore.ts`) only updates on discrete user interactions or measure/chord boundaries.
3. **Explicit Engine Contracts (`src/core/engine/contracts.ts`):**
   - `IScoreEngine` — implemented on web by `AlphaTabBridge` (delegating pure unrolling/normalization to `ScoreNormalizer.ts`).
   - `IAudioSynthEngine` — implemented on web by `FallbackSynth`; target interface for the future hybrid WebAudio/WASM + IR engine (#15) and native audio units.
   - `IExternalAudioSync` — implemented on web by `AudioSyncEngine`.

## Future Native / VST3 / AU / WASM Mapping

| TypeScript Module / Interface                                                                                   | Pure / Platform-Bound             | Native Rust / C++ / WASM Target                                        |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| `src/core/engine/types.ts` (`NoteEvent`, `ChordEvent`, `TrackInfo`, `MeasureInfo`)                              | Pure data structs                 | `#[repr(C)]` / FlatBuffers / `wasm-bindgen` shared structs             |
| `src/core/engine/PlaybackClock.ts`                                                                              | Pure math                         | Shared deterministic clock / sample-accurate DAW transport sync        |
| `src/core/engine/ScoreNormalizer.ts`                                                                            | Pure (alphaTab AST → flat arrays) | Native GP3–GP8 parser → flat `NoteEvent[]` buffer                      |
| `src/core/music/*` (`ChordResolver`, `TuningRemapper`, `DifficultyAnalyzer`, `FingerHeuristic`, `TuningHelper`) | 100% pure, zero browser APIs      | Direct port to Rust/C++ crate compiled to native + WASM                |
| `IScoreEngine` (`AlphaTabBridge.ts`)                                                                            | Browser Web API adapter           | Host transport adapter (VST3/AU `ProcessContext` or standalone engine) |
| `IAudioSynthEngine` (`FallbackSynth.ts`)                                                                        | WebAudio adapter                  | `AudioWorklet` + WASM DSP (#15) or native VST3/AU audio callback       |
| `src/core/export/OfflineMp4Exporter.ts`                                                                         | WebCodecs + `mp4-muxer`           | Native VideoToolbox / MediaFoundation / FFmpeg CLI pipeline            |
