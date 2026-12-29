const GP_EXTENSIONS = ['.gp', '.gp3', '.gp4', '.gp5', '.gpx'] as const;
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';

export const MAX_GP_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const GDRIVE_STORAGE_KEY = 'fretz:gdrive:config:v1';

/**
 * Validates Guitar Pro file magic bytes:
 * - `PK` (0x50 0x4B): GP7 / GP8 (`.gp`) and ZIP-wrapped `.gpx`
 * - `BCFZ` / `BCFS`: GP6 (`.gpx`) container
 * - `FICHIER GUITAR PRO`: GP3 / GP4 / GP5 (`.gp3`, `.gp4`, `.gp5`, typically preceded by a 1-byte length prefix)
 */
export function isValidGuitarProHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false;

  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return true;
  }

  if (
    bytes[0] === 0x42 &&
    bytes[1] === 0x43 &&
    bytes[2] === 0x46 &&
    (bytes[3] === 0x5a || bytes[3] === 0x53)
  ) {
    return true;
  }

  const headerLen = Math.min(bytes.byteLength, 40);
  let ascii = '';
  for (let i = 0; i < headerLen; i++) {
    const c = bytes[i]!;
    ascii += c >= 32 && c <= 126 ? String.fromCharCode(c) : ' ';
  }
  return ascii.includes('FICHIER GUITAR PRO');
}

export interface GoogleDriveConfig {
  folderId: string;
  apiKey: string;
}

export interface DriveSongFile {
  id: string;
  name: string;
  sizeBytes: number;
  modifiedTime: string;
}

export function isSupportedGuitarProFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return GP_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * Extracts a clean Google Drive folder ID from either a raw ID or a full share URL.
 */
export function extractDriveFolderId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) return folderMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch?.[1]) return idParamMatch[1];

  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getDefaultDriveConfig(): GoogleDriveConfig {
  const envFolder = (import.meta.env.VITE_GDRIVE_FOLDER_ID as string | undefined)?.trim() ?? '';
  const envKey = (import.meta.env.VITE_GDRIVE_API_KEY as string | undefined)?.trim() ?? '';

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(GDRIVE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GoogleDriveConfig>;
        return {
          folderId: extractDriveFolderId(parsed.folderId || envFolder),
          apiKey: (parsed.apiKey || envKey).trim(),
        };
      }
    } catch {
      // Ignore corrupt localStorage entries
    }
  }

  return {
    folderId: extractDriveFolderId(envFolder),
    apiKey: envKey,
  };
}

export function saveDriveConfig(config: GoogleDriveConfig): GoogleDriveConfig {
  const normalized: GoogleDriveConfig = {
    folderId: extractDriveFolderId(config.folderId),
    apiKey: config.apiKey.trim(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GDRIVE_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }

  return normalized;
}

export function formatDriveFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/**
 * Lists all Guitar Pro files inside a shared Google Drive folder.
 * Uses the zero-config Vercel proxy (`/api/drive-songs`) when no API Key is set,
 * or the official Google Drive REST API v3 when an API Key is provided.
 */
export async function listDriveGuitarProFiles(config: GoogleDriveConfig): Promise<DriveSongFile[]> {
  const folderId = extractDriveFolderId(config.folderId);
  const apiKey = config.apiKey.trim();

  if (!folderId) {
    throw new Error('Enter a Google Drive folder ID or share link.');
  }

  if (!apiKey) {
    const proxyRes = await fetch(`/api/drive-songs?folderId=${encodeURIComponent(folderId)}`);
    if (!proxyRes.ok) {
      let detail = '';
      try {
        const errJson = (await proxyRes.json()) as { error?: string };
        detail = errJson.error ? ` (${errJson.error})` : '';
      } catch {
        // Ignore parse failures
      }
      throw new Error(`Google Drive sync failed: HTTP ${proxyRes.status}${detail}`);
    }
    const payload = (await proxyRes.json()) as { files?: DriveSongFile[] };
    return (payload.files ?? []).filter((f) => isSupportedGuitarProFile(f.name));
  }

  const query = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const fields = encodeURIComponent('files(id,name,size,modifiedTime)');
  const url = `${DRIVE_API_BASE}?q=${query}&fields=${fields}&pageSize=100&orderBy=name&key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url);
  if (!response.ok) {
    let detail = '';
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      detail = errJson.error?.message ? ` (${errJson.error.message})` : '';
    } catch {
      // Ignore JSON parse failures
    }
    throw new Error(`Google Drive request failed: HTTP ${response.status}${detail}`);
  }

  const data = (await response.json()) as {
    files?: Array<{ id?: string; name?: string; size?: string; modifiedTime?: string }>;
  };

  const files = data.files ?? [];
  return files
    .filter((f): f is { id: string; name: string; size?: string; modifiedTime?: string } =>
      Boolean(f.id && f.name && isSupportedGuitarProFile(f.name)),
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      sizeBytes: f.size ? Number(f.size) || 0 : 0,
      modifiedTime: f.modifiedTime ?? '',
    }));
}

/**
 * Downloads a single Guitar Pro file binary from Google Drive.
 * Uses `/api/drive-file` proxy when no API Key is set, or Drive REST API v3 otherwise.
 */
export async function downloadDriveFile(fileId: string, apiKey = ''): Promise<ArrayBuffer> {
  if (!fileId) {
    throw new Error('Missing Google Drive file ID.');
  }

  const key = apiKey.trim();
  const url = key
    ? `${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(key)}`
    : `/api/drive-file?id=${encodeURIComponent(fileId)}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Unable to download file from Google Drive (HTTP ${response.status}).`);
  }

  return response.arrayBuffer();
}
