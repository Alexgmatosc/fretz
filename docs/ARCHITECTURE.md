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
  CoreAudio["Audio Engines (AudioEngineManager, HybridWasmAudioEngine, AlphaTabBridge, FallbackSynth, AudioSyncEngine)"]
  API["Serverless Edge Proxies (api/songs.ts, api/drive-songs.ts, api/drive-file.ts)"]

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
   - `IAudioSynthEngine` / `IAudioEngine` — coordinated by `AudioEngineManager` (`src/core/audio/`), which initializes the real-time `HybridWasmAudioEngine` (`AudioWorklet` + `public/audio/fretz-dsp.wasm` with UPOLS FFT IR convolution, wave-shaping, multiband bass compression, and LRU multi-layer dry samples) and transparently falls back to native `@coderline/alphatab` + `FallbackSynth` if unsupported or if runtime errors occur.
   - `IExternalAudioSync` — implemented on web by `AudioSyncEngine`.

## Future Native / VST3 / AU / WASM Mapping

| TypeScript Module / Interface                                                                                   | Pure / Platform-Bound             | Native Rust / C++ / WASM Target                                        |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| `src/core/engine/types.ts` (`NoteEvent`, `ChordEvent`, `TrackInfo`, `MeasureInfo`)                              | Pure data structs                 | `#[repr(C)]` / FlatBuffers / `wasm-bindgen` shared structs             |
| `src/core/engine/PlaybackClock.ts`                                                                              | Pure math                         | Shared deterministic clock / sample-accurate DAW transport sync        |
| `src/core/engine/ScoreNormalizer.ts`                                                                            | Pure (alphaTab AST → flat arrays) | Native GP3–GP8 parser → flat `NoteEvent[]` buffer                      |
| `src/core/music/*` (`ChordResolver`, `TuningRemapper`, `DifficultyAnalyzer`, `FingerHeuristic`, `TuningHelper`) | 100% pure, zero browser APIs      | Direct port to Rust/C++ crate compiled to native + WASM                |
| `IScoreEngine` (`AlphaTabBridge.ts`)                                                                            | Browser Web API adapter           | Host transport adapter (VST3/AU `ProcessContext` or standalone engine) |
| `IAudioEngine` (`AudioEngineManager.ts`, `HybridWasmAudioEngine.ts`)                                            | WebAudio + WASM DSP kernel        | Direct port of `fretz-dsp` routines to Rust/C++ VST3/AU `processBlock` |
| `src/core/audio/DspProfileSelector.ts`, `ImpulseResponseBank.ts`, `MultiLayerSampleBank.ts`                     | 100% pure DSP config / IR / LRU   | Shared DSP parameter & IR presets across web, desktop, and VST3/AU     |
| `src/core/export/OfflineMp4Exporter.ts`                                                                         | WebCodecs + `mp4-muxer`           | Native VideoToolbox / MediaFoundation / FFmpeg CLI pipeline            |
