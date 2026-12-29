# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) (pre-1.0 `0.MINOR.PATCH` while stabilizing desktop and mobile web).

## [Unreleased]

## [0.7.0] - 2026-12-29

### Added

- **Google Drive Cloud Library (PR #10):** Zero-key Vercel serverless proxies (`api/drive-songs.ts`, `api/drive-file.ts`) and `GoogleDriveSection` inside `LibraryDrawer` for browsing and loading link-shared `.gp*` folders directly into the studio.
- **Desktop Video Export Studio (#20):** Dedicated desktop-only modal (`VideoExportStudioModal`, `StudioFretboardStage`, `VideoExportEngine`, `OfflineMp4Exporter`) with:
  - Deterministic offline frame-by-frame **MP4 (`H.264` + `AAC-LC`, `fastStart`)** rendering via WebCodecs + `mp4-muxer` at `30 / 60 / 90 FPS` and `1080p` / `720p Fast`, powered by alphaTab's offline `api.exportAudio()` worker.
  - Vertical **9:16** (Reels / TikTok / YouTube Shorts) and horizontal **16:9** formats, verified organic safe-zone overlays (`SafeZoneOverlay`), editable multi-line wrapped bottom-left title/artist/track, floating transparent 2D tab (`Off` / `Floating` / `Card`), custom background image support (`idb-keyval`), and symmetric loopable `1.0 s` intro/outro zoom animations.
  - Studio-exclusive procedural `PMREMGenerator` softbox reflections (`StudioSoftboxEnvironment`), `maxAnisotropy` material polish, and custom GLSL volumetric atmosphere shader (`StudioAtmosphereShader`).
- **Difficulty-Reactive Dynamic Backgrounds (#19):** Pure O(N) `DifficultyAnalyzer` scoring attack density (NPS), fretboard travel, chord span complexity, and techniques per measure, driving `DynamicBackdrop` in `FretboardScene` with a persisted `Dynamic BG` toggle on desktop and mobile.
- **Open-String Red Vibration & Look-Ahead (#14):** Open ringing strings (`fret === 0`) hide fretboard focus discs/orbs, show a growing red pre-glow during the look-ahead window, and vibrate red from nut to bridge on impact.
- **Modular Architecture & Cross-Platform Contracts (#16):** Formalized `IScoreEngine`, `IAudioSynthEngine`, and `IExternalAudioSync` in `src/core/engine/contracts.ts`, extracted pure `ScoreNormalizer.ts` from `AlphaTabBridge.ts`, extracted `useStudioKeyboardShortcuts.ts` from `useFretzStudio.ts`, added automated `src/core/architecture.test.ts` boundary checks, and documented the native Rust/C++/WASM & VST3/AU migration map in `docs/ARCHITECTURE.md`.

### Changed

- **Portrait / Mobile 3D Neck Angle:** Automatically tilts the 3D fretboard steeper (`~54°`) on mobile and vertical viewports and moves enlarged fret numbers to the upper-right side of the neck.
- **Camera Framing:** Excluded open strings (`fret === 0`) from phrase-window framing and containment zoom calculations in both `FretboardScene` and `StudioFretboardStage`.
- **2D Tab Colors:** Aligned open strings to vivid red (`#ef4444`) with enhanced contrast, active glow, and transparent floating export mode in `ScrollingTabCanvas`.

### Fixed

- **Memory & Long-Session Stability (#17):** Disconnected `FallbackSynth` voice nodes in `onended`, cached reusable muted-pluck noise buffer, suspended `AudioContext` when disabled, cleared score/AST references on `AlphaTabBridge.dispose()`, and eliminated per-frame `new Map()` / `new Set()` allocations in `DynamicStrings` and `FretNumbers`.
- Reset `ctx.globalAlpha` in `ScrollingTabCanvas` to prevent scrolling ghosting trails, removed harsh note/string shadows in `StudioFretboardStage`, and unmounted the background practice 3D scene during Studio export to eliminate duplicate WebGL rendering.

## [0.6.0] - 2026-12-28

### Added

- Centralized studio keyboard shortcuts (`Space`, `←`/`→`, `[`/`]`, `L`, `-`/`+`, `M`, `C`, `F`, `?`, `Esc`) that safely ignore input/select focus, plus an interactive `?` `ShortcutsModal` and header button.
- `WebGLErrorBoundary` and `webglcontextlost`/`webglcontextrestored` handling in `FretboardScene` so 2D tablature and audio stay operational if WebGL fails or loses context, with 1-click 3D recovery.
- Dismissible corrupt/empty file error banner and validation in `useFretzStudio`.
- Updated `README.md` with local dev/test/build workflow, full keyboard shortcuts table, and explicit third-party asset licenses (`strat-red.glb`, `Bravura`, `GeneralUser GS`, `Sonivox`).

### Changed

- Restricted the fixed 6-string `strat-red-glb` model strictly to 6-string tracks, automatically falling back to the parametric `NeckMesh` + `InstrumentBody` for 5-string bass and 7/8-string guitar tracks and disabling the 6-string GLB selector option with an explanatory tooltip.

## [0.5.0] - 2026-12-28

### Added

- Vitest unit test suite (`npm test` / `npm run test:watch`) integrated into `.github/workflows/ci.yml`, with 17 deterministic tests covering `TuningRemapper`, `ChordResolver`, `FingerHeuristic`, `PlaybackClock`/`playbackRef`, and `FallbackSynth`.

### Changed

- Extracted studio orchestration (`AlphaTabBridge`, `AudioSyncEngine`, `FallbackSynth`, transport/mixer/tuning/persistence handlers) out of `src/App.tsx` into `src/hooks/useFretzStudio.ts` (shrinking `App.tsx` from ~1,115 lines to ~295 lines).
- Split `MobileStudioShell.tsx` into focused subcomponents (`MobileHeader.tsx`, `MobileTransportBar.tsx`, `MobileSettingsSheet.tsx`).

### Fixed

- Preserved same-string continuity for slide, hammer-on, and pull-off destinations during tuning remapping in `TuningRemapper.ts` (caught by the new unit test suite).

## [0.4.0] - 2026-12-28

### Changed

- Compressed `public/models/strat-red.glb` with Meshopt geometry compression and 1024px WebP textures (`8.96 MB` → `732 KB`, ~92% reduction) while preserving exact nut/fret vertex alignment.
- Made `GlbGuitarModel` strictly lazy-loaded (removed eager `useGLTF.preload`) and avoided cloning geometries/materials on mount to prevent GPU memory growth when switching instruments.
- Pruned redundant SoundFonts in `public/soundfont/`, keeping two compressed `.sf3` banks: `default.sf3` (`4.1 MB`, GeneralUser GS Standard) and `sonivox.sf3` (`0.95 MB`, Mobile Lite).
- Removed legacy Bravura font formats (`.svg`, `.eot`, `.otf`, `.woff`), keeping only `Bravura.woff2` and license files, and cleaned up unused `.gitkeep` placeholders.

## [0.3.0] - 2026-12-28

### Added

- Auto-detected mobile studio interface (`MobileStudioShell` + `useIsMobile`) keeping both the 2D scrolling tab and 3D fretboard always visible on narrow/touch screens while leaving desktop unchanged.
- Zero-dependency Web Audio API plucked-string fallback synthesizer (`FallbackSynth`) selectable in mobile View settings and auto-enabled on mobile if the SoundFont bank is not yet ready.
- Non-intrusive `"SoundFont listo — cambiar"` banner on mobile when `FallbackSynth` was auto-enabled and the full SoundFont finishes loading, enabling seamless mid-playback switching without losing the current measure.

### Fixed

- Routed `FallbackSynth` voice outputs (`triggerPluckedNote` and `triggerMutedPluck`) through `DynamicsCompressorNode` before `masterGain` to prevent digital clipping on full 4–6 note strummed chords, and cleaned up the compressor reference in `dispose()`.
- iOS Safari/Chrome audio unlock (`navigator.audioSession.type = 'playback'` and `AudioContext.resume()` inside the Play tap gesture).
- Explicit `core.fontDirectory = '/font/'` and suppression of non-fatal offscreen SMuFL music font warnings in `AlphaTabBridge`.

## [0.2.0] - 2026-12-28

### Added

- Aligned 3D electric guitar GLB model (`strat-red.glb`) with realistic nut-to-bridge string taper, track-based instrument filtering (Bass vs. Guitar), and high-contrast note markers.
- Unified tuning interpolation and pitch-to-fret translation (`TuningRemapper`) with automatic octave fallback (±12 st) reflected in both fretboard/tab visuals and synthesized MIDI audio.
- Dedicated `Tuning & Pitch` studio panel separate from the multitrack `Mixer`.
- Redesigned Guitar Pro / Songsterr-inspired studio chrome with direct `Clip` (Loop A–B) toggle, live effective BPM readout, opt-in `Chords` overlay (off by default), and streamlined `Mixer` and `Library` drawers.
- Refined 3D technique animations: flush fretboard slides, tactile lateral bends and vibrato, cyan legato Hammer-On/Pull-Off trails, and crystalline diamond (`◇`) harmonics over fret wires.
- Adaptive phrase-window camera zoom in/out with lateral deadzone in `FretboardScene` to keep rapid note jumps steady and always framed.
- Built-in Guitar Pro showcase demos (`fretz-techniques-showcase.gp` and 4-track rock song `obsidian-horizon-rock.gp`).

### Fixed

- Unrolled repeats, alternate endings, simile marks (`%` / `%%`), and tied note durations via alphaTab `tickCache` so visuals match synthesized audio bar-for-bar.
- Locked audio/tab/3D sync across all playback speeds (`25%`–`150%`) using `tickCache.tickToTime(event.currentTick)`.
- Prevented `ReferenceError` on synchronous `midiLoaded` replay when remapping tunings, and ensured 2D tablature redraws immediately while paused on tuning/pitch changes.

## [0.1.0] - 2026-12-28

### Added

- Initial Fretz 3D prototype built with Vite, React, TypeScript (strict), Tailwind CSS, Three.js / React Three Fiber, and alphaTab.
- Drag & Drop Guitar Pro file loading (`.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`) with local SoundFont playback, multitrack mixer, and real-time 2D scrolling tablature synchronized with a 3D guitar/bass fretboard.
- Mathematical chord analysis (`ChordResolver` in Z12 with Krumhansl-Schmuckler key estimation), Speed Trainer, IndexedDB song/loop persistence, local MP3/WAV audio sync, and thermal-friendly 30/60 FPS demand rendering.

[Unreleased]: https://github.com/Alexgmatosc/fretz/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/Alexgmatosc/fretz/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/Alexgmatosc/fretz/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Alexgmatosc/fretz/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Alexgmatosc/fretz/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Alexgmatosc/fretz/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Alexgmatosc/fretz/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Alexgmatosc/fretz/releases/tag/v0.1.0
