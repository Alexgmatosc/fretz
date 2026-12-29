# Fretz

Interactive 3D Guitar & Bass practice studio for Guitar Pro files (`.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`) — 100% client-side, zero backend required.

Live demo: **https://fretz.alexmatos.dev**

## Features

- **3D Interactive Fretboard (Three.js / React Three Fiber):**
  - Aligned Meshopt-compressed 3D Red Stratocaster (`strat-red.glb`, 6-string) plus parametric 4–8 string guitar & bass models (`LTD TE-200`, `Fender P-Bass`) with automatic parametric fallback on 5/7/8-string tracks.
  - Real-time physical string bending & vibrato, flush fretboard slides, cyan legato Hammer-On/Pull-Off trails, crystalline diamond (`◇`) harmonics over fret wires, glowing speaking strings, and adaptive phrase-window zoom in/out camera (`Follow`, `POV`, `Full`, `Top-Down`) with Eco `30 FPS` / `60 FPS` demand rendering.
  - Resilient WebGL `ErrorBoundary` + `webglcontextlost` recovery so 2D tablature and audio remain operational even if 3D context is lost.
- **60 FPS Scrolling 2D Tablature:** Frame-interpolated Canvas 2D renderer synchronized via `alphaTab`'s `tickCache` (exact unrolled repeats, alternate endings, simile marks `%`/`%%`, and speed-locked timestamps from `25%` to `150%`).
- **Tuning Interpolation & Pitch-to-Fret Remapping:** Play any song in another guitar/bass tuning or transpose `±12` semitones — Fretz recalculates ergonomic frets with automatic `±12 st` octave fallback reflected in both visuals and synthesized MIDI audio.
- **Desktop & Mobile Studio UI:** Songsterr / Guitar Pro-inspired desktop console plus an auto-detected mobile studio shell (`MobileStudioShell`) keeping both the 2D tab and 3D instrument always visible, with iOS audio unlock and a zero-dependency Web Audio API fallback synthesizer (`FallbackSynth`).
- **Practice Suite & Persistence:** Multitrack Band Mixer (Volume, Mute, Solo, SoundFont switcher & custom `.sf2`/`.sf3` layering), direct `Clip` (Loop A–B) toggle, Speed Trainer, Metronome + Count-in, opt-in mathematical Chord Card ($\mathbb{Z}_{12}$ + Krumhansl-Schmuckler), IndexedDB song/loop history, Google Drive cloud library sync, and local `.mp3`/`.wav` backing track sync.
- **Desktop Video Export Studio:** Dedicated offline MP4 (`H.264` + `AAC-LC`) renderer via WebCodecs + `mp4-muxer` (`9:16` vertical Shorts/Reels/TikTok and `16:9` horizontal, `30/60/90 FPS`, `1080p`/`720p`), difficulty-reactive dynamic backgrounds, studio softbox reflections & GLSL atmosphere shader, safe-zone guides, and seamless loopable intro/outro animations.
- **Modular Architecture:** Strict UI-agnostic `src/core/` layer with documented cross-platform contracts (`docs/ARCHITECTURE.md`).

## Keyboard Shortcuts

Press `?` anywhere in the studio to toggle the shortcuts overlay. Shortcuts are automatically ignored when typing inside inputs or selects.

| Key       | Action                                               |
| --------- | ---------------------------------------------------- |
| `Space`   | Play / Pause                                         |
| `←` / `→` | Previous / Next measure                              |
| `[` / `]` | Set Loop A (start) / Loop B (end) at current measure |
| `L`       | Toggle Clip / Loop A–B on or off                     |
| `-` / `+` | Decrease / Increase playback speed by 5%             |
| `M`       | Toggle Metronome click                               |
| `C`       | Show / Hide Chord diagram overlay                    |
| `F`       | Toggle Fullscreen Practice Mode                      |
| `?`       | Open / Close keyboard shortcuts modal                |
| `Esc`     | Close modal / Exit Practice Mode                     |

## Local Development

```bash
npm install
npm run dev
```

> **Note on Google Drive Cloud Library locally:** Plain `npm run dev` (Vite only) does not serve Vercel serverless functions, so `/api/drive-songs` and `/api/drive-file` will return `404`. To test the zero-key Google Drive proxy locally, run `vercel dev` instead (or configure an optional Google Drive API Key directly in the Library drawer's Drive settings).

## Verification & Testing

```bash
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
```

## Third-Party Assets & Licenses

- **Red Stratocaster 3D Model (`public/models/strat-red.glb`):** Generic Strat Electric Guitar 3D asset (Meshopt + WebP optimized for web delivery).
- **Bravura Music Font (`public/font/Bravura.woff2`):** Licensed under the [SIL Open Font License 1.1](public/font/Bravura-OFL.txt) by Steinberg Media Technologies GmbH.
- **GeneralUser GS (`public/soundfont/default.sf3`):** GeneralUser GS v2.0.3 by S. Christian Collins — free for private and commercial music/software projects ([License](public/soundfont/default-LICENSE.txt)).
- **Sonivox GM (`public/soundfont/sonivox.sf3`):** Copyright (c) 2004–2006 Sonic Network Inc., licensed under the [Apache License 2.0](public/soundfont/sonivox-LICENSE.txt).
- **Geoff's Guitar DI (`public/audio/samples/geoffs-di/`):** Real recorded 48 kHz guitar DI multi-layer samples (sustain, palm mute, legato, dead notes) by Geoffrey Waggott ([`gwaggott/geoffs-guitar-di`](https://github.com/gwaggott/geoffs-guitar-di)), licensed under **CC BY 4.0**. Transcoded to compact mono MP3 for lazy web delivery via `npm run prepare:guitar-di`.
- **Neural Amp Modeler WASM & Amp/IR Library (`public/audio/nam/`, `public/audio/irs/`):** Powered by [`tone-3000/neural-amp-modeler-wasm`](https://github.com/tone-3000/neural-amp-modeler-wasm) (`neural-amp-modeler-wasm`, **MIT License**) and [NeuralAmpModelerCore](https://github.com/sdatkinson/NeuralAmpModelerCore) by TONE3000 / Steven Atkinson.
