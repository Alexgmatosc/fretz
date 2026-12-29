#!/usr/bin/env node
/**
 * Reproducible packaging script for Geoff's Guitar DI (CC BY 4.0, Geoffrey Waggott).
 * Downloads release v1.0 (`geoffs-guitar-di-2026-11-26.zip`), parses exact SFZ regions
 * (pitch_keycenter, volume dB, tune cents, string, fret, articulation, velocity layer),
 * transcodes 48 kHz mono FLAC -> compact MP3 (64 kbps mono, trimmed to <= 3.2 s) using ffmpeg,
 * and writes `public/audio/samples/geoffs-di/manifest.json`.
 *
 * Usage: node scripts/prepare-guitar-di.mjs
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const OUT_DIR = resolve(__dirname, '../public/audio/samples/geoffs-di');
const TMP_DIR = '/tmp/fretz-geoffs-guitar-di';
const ZIP_PATH = join(TMP_DIR, 'geoffs-guitar-di.zip');
const EXTRACT_DIR = join(TMP_DIR, 'extracted');
const RELEASE_URL =
  'https://github.com/gwaggott/geoffs-guitar-di/releases/download/v1.0/geoffs-guitar-di-2026-11-26.zip';

// Standard 6-string tuning index in Fretz (0 = High E ... 5 = Low E)
const STRING_PREFIX_TO_INDEX = {
  HighE: 0,
  B: 1,
  G: 2,
  D: 3,
  A: 4,
  LowE: 5,
};

const OPEN_MIDI_BY_STRING = [64, 59, 55, 50, 45, 40];

function ensureDownloaded() {
  mkdirSync(TMP_DIR, { recursive: true });
  if (!existsSync(ZIP_PATH)) {
    console.log(`Downloading Geoff's Guitar DI v1.0...`);
    execFileSync('curl', ['-fsSL', '-L', RELEASE_URL, '-o', ZIP_PATH], { stdio: 'inherit' });
  }
  if (!existsSync(EXTRACT_DIR)) {
    mkdirSync(EXTRACT_DIR, { recursive: true });
    console.log('Extracting archive...');
    execFileSync('unzip', ['-q', '-o', ZIP_PATH, '-d', EXTRACT_DIR], { stdio: 'inherit' });
  }
}

function findDirRecursive(root, predicate) {
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (predicate(full, entry.name)) return full;
        stack.push(full);
      }
    }
  }
  return null;
}

function findFileRecursive(root, fileName) {
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.name === fileName) {
        return full;
      }
    }
  }
  return null;
}

function parseSfzMetadata(sfzPath) {
  const text = readFileSync(sfzPath, 'utf8');
  const metaByFile = new Map();

  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('<region>')) continue;
    const sampleMatch = line.match(/sample=([^\s]+\.flac)/i);
    if (!sampleMatch) continue;
    const sampleFile = basename(sampleMatch[1]);
    if (metaByFile.has(sampleFile)) continue;

    const pitchMatch = line.match(/pitch_keycenter=(\d+)/);
    const volMatch = line.match(/volume=([-+]?\d+(?:\.\d+)?)/);
    const tuneMatch = line.match(/tune=([-+]?\d+(?:\.\d+)?)/);

    metaByFile.set(sampleFile, {
      pitchKeycenter: pitchMatch ? Number(pitchMatch[1]) : null,
      volumeDb: volMatch ? Number(volMatch[1]) : 0,
      tuneCents: tuneMatch ? Number(tuneMatch[1]) : 0,
    });
  }
  return metaByFile;
}

function parseSampleFilename(fileName) {
  // Examples:
  //   LowE_f00_soft.flac, LowE_f01_med.flac, LowE_f04_hard.flac
  //   LowE_f00_pm_soft.flac, LowE_f00_pm_hard.flac
  //   LowE_f00_ho.flac, LowE_f00_po.flac
  //   LowE_f00_dead.flac (or LowE_dead_1.flac)
  const stem = fileName.replace(/\.flac$/i, '');
  const parts = stem.split('_');
  const strPrefix = parts[0];
  const stringIndex = STRING_PREFIX_TO_INDEX[strPrefix];
  if (stringIndex === undefined) return null;

  let fret = 0;
  let restIdx = 1;
  if (parts[1] && /^f\d+$/i.test(parts[1])) {
    fret = Number(parts[1].slice(1));
    restIdx = 2;
  }

  const tail = parts.slice(restIdx).join('_').toLowerCase();
  let articulation = 'sustain';
  let velocityLayer = 'medium';

  if (tail === 'soft') {
    articulation = 'sustain';
    velocityLayer = 'soft';
  } else if (tail === 'med' || tail === 'medium') {
    articulation = 'sustain';
    velocityLayer = 'medium';
  } else if (tail === 'hard') {
    articulation = 'sustain';
    velocityLayer = 'hard';
  } else if (tail === 'mute_med' || tail === 'mute_soft' || tail.startsWith('pm')) {
    articulation = 'palm-mute';
    velocityLayer = tail.includes('hard') ? 'hard' : 'soft';
  } else if (tail === 'mute_hard') {
    articulation = 'palm-mute';
    velocityLayer = 'hard';
  } else if (tail === 'ho' || tail === 'po' || tail.includes('legato')) {
    articulation = 'legato';
    velocityLayer = tail === 'ho' ? 'hard' : 'soft';
  } else if (tail.includes('dead')) {
    articulation = 'dead';
    velocityLayer = 'medium';
  } else {
    return null;
  }

  return {
    stringIndex,
    fret,
    articulation,
    velocityLayer,
    fallbackMidi: OPEN_MIDI_BY_STRING[stringIndex] + fret,
  };
}

function transcodeFlacToMp3(srcPath, dstPath, articulation) {
  const maxSec = articulation === 'dead' ? '0.45' : articulation === 'palm-mute' ? '0.75' : '3.2';
  const bitrate = articulation === 'sustain' ? '64k' : '56k';
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      srcPath,
      '-ac',
      '1',
      '-ar',
      '48000',
      '-t',
      maxSec,
      '-af',
      'afade=t=out:st=' + (Number(maxSec) - 0.12).toFixed(2) + ':d=0.12',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      bitrate,
      dstPath,
    ],
    { stdio: 'inherit' },
  );
}

function main() {
  ensureDownloaded();

  const samplesDir = findDirRecursive(
    EXTRACT_DIR,
    (_full, name) => name.toLowerCase() === 'samples',
  );
  const sfzPath = findFileRecursive(EXTRACT_DIR, 'geoffs-guitar-di.sfz');
  if (!samplesDir || !sfzPath) {
    throw new Error(`Could not locate Samples/ or geoffs-guitar-di.sfz inside ${EXTRACT_DIR}`);
  }

  const sfzMeta = parseSfzMetadata(sfzPath);
  mkdirSync(OUT_DIR, { recursive: true });

  const flacFiles = readdirSync(samplesDir)
    .filter((f) => f.toLowerCase().endsWith('.flac'))
    .sort();

  const entries = [];
  let totalBytes = 0;

  for (const fileName of flacFiles) {
    const parsed = parseSampleFilename(fileName);
    if (!parsed) continue;

    const outName = fileName.replace(/\.flac$/i, '.mp3');
    const srcPath = join(samplesDir, fileName);
    const dstPath = join(OUT_DIR, outName);

    if (!existsSync(dstPath)) {
      transcodeFlacToMp3(srcPath, dstPath, parsed.articulation);
    }

    const size = statSync(dstPath).size;
    totalBytes += size;
    const meta = sfzMeta.get(fileName);

    entries.push({
      id: outName.replace(/\.mp3$/i, ''),
      url: `/audio/samples/geoffs-di/${outName}`,
      stringIndex: parsed.stringIndex,
      fret: parsed.fret,
      articulation: parsed.articulation,
      velocityLayer: parsed.velocityLayer,
      midiPitch: meta?.pitchKeycenter ?? parsed.fallbackMidi,
      volumeDb: meta?.volumeDb ?? 0,
      tuneCents: meta?.tuneCents ?? 0,
      bytes: size,
    });
  }

  const manifest = {
    version: 2,
    name: "Geoff's Guitar DI",
    license: 'CC BY 4.0',
    author: 'Geoffrey Waggott',
    sourceUrl: 'https://github.com/gwaggott/geoffs-guitar-di',
    sampleRate: 48000,
    totalSamples: entries.length,
    totalBytes,
    samples: entries,
  };

  writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(
    `Packaged ${entries.length} real DI samples (${(totalBytes / 1024 / 1024).toFixed(2)} MB) -> ${OUT_DIR}`,
  );
}

main();
