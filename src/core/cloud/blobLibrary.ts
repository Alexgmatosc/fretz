import { get, set } from 'idb-keyval';
import {
  formatDriveFileSize,
  isSupportedGuitarProFile,
  isValidGuitarProHeader,
  MAX_GP_FILE_BYTES,
} from './googleDrive';

export interface CloudSongFile {
  id: string;
  name: string;
  url: string;
  sizeBytes: number;
  modifiedTime: string;
}

const CLOUD_CACHE_PREFIX = 'fretz:blob:cache:v1:';
const GP_EXT_RE = /\.(gp|gp3|gp4|gp5|gpx)$/i;

/**
 * Formats a Guitar Pro filename cleanly as `Artist - Title.ext` by stripping
 * community version tags like `(ver 2 by user)` and collapsing extra whitespace.
 */
export function cleanSongFileName(rawName: string): string {
  const safeBase = rawName.split(/[\\/]/).pop()?.trim() ?? '';
  const extMatch = safeBase.match(GP_EXT_RE);
  if (!extMatch) return safeBase;
  const ext = extMatch[0].toLowerCase();
  const base = safeBase
    .slice(0, -ext.length)
    .replace(/\s*\((?:ver|version|v)\s*\d+[^)]*\)\s*/gi, ' ')
    .replace(/[<>"|?*:]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `${base}${ext}`;
}

/**
 * Parses `Artist - Title.ext` for crisp two-line display in the Library drawer.
 */
export function splitSongDisplayName(fileName: string): { artist: string; title: string } {
  const withoutExt = fileName.replace(GP_EXT_RE, '').trim();
  const sepIdx = withoutExt.indexOf(' - ');
  if (sepIdx > 0) {
    return {
      artist: withoutExt.slice(0, sepIdx).trim(),
      title: withoutExt.slice(sepIdx + 3).trim(),
    };
  }
  return { artist: '', title: withoutExt };
}

export const formatCloudFileSize = formatDriveFileSize;

export async function listCloudSongs(): Promise<CloudSongFile[]> {
  const res = await fetch('/api/songs');
  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: string };
      detail = errJson.error ? ` (${errJson.error})` : '';
    } catch {
      // Ignore JSON parse errors
    }
    throw new Error(`Cloud library unavailable: HTTP ${res.status}${detail}`);
  }
  const payload = (await res.json()) as { files?: CloudSongFile[] };
  return (payload.files ?? []).filter((f) => isSupportedGuitarProFile(f.name));
}

/**
 * Downloads a song from Vercel Blob CDN with IndexedDB caching keyed by
 * `id + modifiedTime` so reopening a song is instant and uses 0 network bandwidth.
 */
export async function downloadCloudSong(file: CloudSongFile): Promise<ArrayBuffer> {
  const cacheKey = `${CLOUD_CACHE_PREFIX}${file.id}`;
  try {
    const cached = await get<{ modifiedTime: string; buffer: ArrayBuffer }>(cacheKey);
    if (cached && cached.modifiedTime === file.modifiedTime && cached.buffer.byteLength > 0) {
      return cached.buffer;
    }
  } catch {
    // Ignore IndexedDB read errors and fall through to network fetch
  }

  const res = await fetch(file.url);
  if (!res.ok) {
    throw new Error(`Unable to download "${file.name}" (HTTP ${res.status}).`);
  }
  const buffer = await res.arrayBuffer();

  try {
    await set(cacheKey, { modifiedTime: file.modifiedTime, buffer });
  } catch {
    // Ignore storage quota errors
  }

  return buffer;
}

/**
 * Validates and uploads a Guitar Pro file directly to Vercel Blob via `/api/songs`.
 */
export async function uploadCloudSong(file: File): Promise<CloudSongFile> {
  if (!isSupportedGuitarProFile(file.name)) {
    throw new Error('Only Guitar Pro files (.gp, .gp3, .gp4, .gp5, .gpx) are supported.');
  }
  if (file.size > MAX_GP_FILE_BYTES) {
    throw new Error(`File exceeds the ${MAX_GP_FILE_BYTES / (1024 * 1024)} MB limit.`);
  }

  const buffer = await file.arrayBuffer();
  if (!isValidGuitarProHeader(new Uint8Array(buffer))) {
    throw new Error('Invalid Guitar Pro file content.');
  }

  const cleanName = cleanSongFileName(file.name);
  const res = await fetch(`/api/songs?name=${encodeURIComponent(cleanName)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(cleanName),
    },
    body: buffer,
  });

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: string };
      detail = errJson.error ? ` (${errJson.error})` : '';
    } catch {
      // Ignore parse errors
    }
    throw new Error(`Upload failed: HTTP ${res.status}${detail}`);
  }

  const payload = (await res.json()) as { file: CloudSongFile };
  return payload.file;
}
