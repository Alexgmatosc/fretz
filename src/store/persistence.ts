import { del, get, set } from 'idb-keyval';
import type {
  CameraPresetId,
  InstrumentModelId,
} from '../components/fretboard3d/instrumentPresets';
import type { AudioEngineMode } from '../core/audio/types';
import type { ScoreMetadata } from '../core/engine/types';

const HISTORY_INDEX_KEY = 'fretflow:songs:index:v1';
const SONG_DATA_PREFIX = 'fretflow:songs:data:';
const LOOPS_KEY_PREFIX = 'fretflow:loops:';
const PREFS_KEY = 'fretflow:prefs:v1';
const CUSTOM_EXPORT_BG_KEY = 'fretflow:export:bg:v1';
const MAX_SAVED_SONGS = 20;

export interface SavedSongSummary {
  id: string;
  fileName: string;
  title: string;
  artist: string;
  tempo: number;
  measureCount: number;
  lastPlayedAt: number;
}

export interface SavedLoopPreset {
  id: string;
  songId: string;
  label: string;
  startMeasure: number;
  endMeasure: number;
  createdAt: number;
}

export interface UserPreferences {
  instrumentModel: InstrumentModelId;
  cameraPreset: CameraPresetId;
  targetFps: 30 | 60;
  dynamicBackgroundEnabled: boolean;
  audioEnginePreferred: AudioEngineMode;
}

export function buildSongId(fileName: string, metadata: ScoreMetadata): string {
  return `${fileName.toLowerCase()}::${metadata.title.toLowerCase()}::${metadata.measureCount}`;
}

export async function listSongHistory(): Promise<SavedSongSummary[]> {
  try {
    const items = await get<SavedSongSummary[]>(HISTORY_INDEX_KEY);
    if (!Array.isArray(items)) return [];
    return [...items].sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  } catch {
    return [];
  }
}

export async function saveSongToHistory(
  fileName: string,
  metadata: ScoreMetadata,
  buffer: ArrayBuffer,
): Promise<SavedSongSummary> {
  const id = buildSongId(fileName, metadata);
  const summary: SavedSongSummary = {
    id,
    fileName,
    title: metadata.title,
    artist: metadata.artist,
    tempo: metadata.tempo,
    measureCount: metadata.measureCount,
    lastPlayedAt: Date.now(),
  };

  try {
    await set(`${SONG_DATA_PREFIX}${id}`, buffer.slice(0));
    const existing = await listSongHistory();
    const filtered = existing.filter((s) => s.id !== id);
    const next = [summary, ...filtered];

    // Prune oldest entries beyond MAX_SAVED_SONGS
    if (next.length > MAX_SAVED_SONGS) {
      const removed = next.splice(MAX_SAVED_SONGS);
      for (const old of removed) {
        await del(`${SONG_DATA_PREFIX}${old.id}`);
      }
    }

    await set(HISTORY_INDEX_KEY, next);
  } catch {
    // IndexedDB may be unavailable in private browsing; fail silently
  }

  return summary;
}

export async function loadSongBuffer(songId: string): Promise<ArrayBuffer | null> {
  try {
    const data = await get<ArrayBuffer>(`${SONG_DATA_PREFIX}${songId}`);
    return data ?? null;
  } catch {
    return null;
  }
}

export async function deleteSongFromHistory(songId: string): Promise<SavedSongSummary[]> {
  try {
    await del(`${SONG_DATA_PREFIX}${songId}`);
    await del(`${LOOPS_KEY_PREFIX}${songId}`);
    const existing = await listSongHistory();
    const next = existing.filter((s) => s.id !== songId);
    await set(HISTORY_INDEX_KEY, next);
    return next;
  } catch {
    return [];
  }
}

export async function listSavedLoops(songId: string): Promise<SavedLoopPreset[]> {
  try {
    const loops = await get<SavedLoopPreset[]>(`${LOOPS_KEY_PREFIX}${songId}`);
    return Array.isArray(loops) ? loops : [];
  } catch {
    return [];
  }
}

export async function saveLoopPreset(
  songId: string,
  label: string,
  startMeasure: number,
  endMeasure: number,
): Promise<SavedLoopPreset[]> {
  const existing = await listSavedLoops(songId);
  const preset: SavedLoopPreset = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    songId,
    label: label.trim() || `Bars ${startMeasure + 1}–${endMeasure + 1}`,
    startMeasure,
    endMeasure,
    createdAt: Date.now(),
  };
  const next = [...existing, preset];
  try {
    await set(`${LOOPS_KEY_PREFIX}${songId}`, next);
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export async function deleteSavedLoop(songId: string, loopId: string): Promise<SavedLoopPreset[]> {
  const existing = await listSavedLoops(songId);
  const next = existing.filter((l) => l.id !== loopId);
  try {
    await set(`${LOOPS_KEY_PREFIX}${songId}`, next);
  } catch {
    // ignore
  }
  return next;
}

export async function loadUserPreferences(): Promise<Partial<UserPreferences>> {
  try {
    const prefs = await get<Partial<UserPreferences>>(PREFS_KEY);
    return prefs ?? {};
  } catch {
    return {};
  }
}

export async function saveUserPreferences(patch: Partial<UserPreferences>): Promise<void> {
  try {
    const current = await loadUserPreferences();
    await set(PREFS_KEY, { ...current, ...patch });
  } catch {
    // ignore
  }
}

export async function saveCustomExportBg(dataUrl: string): Promise<void> {
  try {
    await set(CUSTOM_EXPORT_BG_KEY, dataUrl);
  } catch {
    // ignore storage quota errors
  }
}

export async function loadCustomExportBg(): Promise<string | null> {
  try {
    const value = await get<string>(CUSTOM_EXPORT_BG_KEY);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

export async function clearCustomExportBg(): Promise<void> {
  try {
    await del(CUSTOM_EXPORT_BG_KEY);
  } catch {
    // ignore
  }
}
