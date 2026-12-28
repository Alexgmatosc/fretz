# Fretz

Interactive 3D Guitar & Bass practice studio for Guitar Pro files (`.gp`, `.gp3`, `.gp4`, `.gp5`, `.gpx`) — 100% client-side, zero backend required.

## Features

- **3D Interactive Fretboard (Three.js / R3F):** Parametric 4–8 string guitar & bass models, real-time physical string bending & vibration, glowing speaking strings, parabolic leaping comet guides, look-ahead target rings, and locked camera angles (`Follow`, `POV`, `Full`, `Top-Down`) with Eco `30 FPS` / `60 FPS` demand rendering.
- **60 FPS Scrolling 2D Tablature:** Frame-interpolated Canvas 2D renderer with bends + releases, `H`/`P` slur arcs, slides, vibrato, palm mute (`PM`), harmonics (`<>`), ghost notes, and dead notes (`X`).
- **Mathematical Harmonic Chord Engine:** Full-band $\mathbb{Z}_{12}$ pitch-class analysis with Krumhansl-Schmuckler key estimation and algorithmic playable voicing solver for any tuning.
- **Practice Suite:** Multitrack Band Mixer (Volume, Mute, Solo, Transpose ±6 st), SoundFont library switcher + custom `.sf2`/`.sf3` layering, Speed Control (`25%–150%`), Loop A-B, Speed Trainer, Metronome + Count-in, and Distraction-Free Fullscreen Practice Mode (`F`).
- **Offline Persistence & Real Audio Sync:** Recent `.gp` song library, saved Loop A-B presets, and user preferences stored in IndexedDB, plus local `.mp3`/`.wav` original track sync with millisecond offset tuning.

## Local Development

```bash
npm install
npm run dev
```

## Build & Verify

```bash
npm run typecheck
npm run lint
npm run build
```
