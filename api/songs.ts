import { list, put } from '@vercel/blob';

const SONGS_PREFIX = 'songs/';
const GP_EXT_PATTERN = /\.(gp|gp3|gp4|gp5|gpx)$/i;
const MAX_GP_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

interface ApiRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
}

function isValidGuitarProHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return true; // GP7 / GP8 (.gp) & ZIP .gpx
  if (
    bytes[0] === 0x42 &&
    bytes[1] === 0x43 &&
    bytes[2] === 0x46 &&
    (bytes[3] === 0x5a || bytes[3] === 0x53)
  ) {
    return true; // GP6 (.gpx) BCFZ / BCFS
  }
  const headerLen = Math.min(bytes.byteLength, 40);
  let ascii = '';
  for (let i = 0; i < headerLen; i++) {
    const c = bytes[i]!;
    ascii += c >= 32 && c <= 126 ? String.fromCharCode(c) : ' ';
  }
  return ascii.includes('FICHIER GUITAR PRO');
}

function cleanSongFileName(rawName: string): string {
  const safeBase = rawName.split(/[\\/]/).pop()?.trim() ?? '';
  const extMatch = safeBase.match(GP_EXT_PATTERN);
  if (!extMatch) return '';
  const ext = extMatch[0].toLowerCase();
  const title = safeBase
    .slice(0, -ext.length)
    .replace(/\s*\((?:ver|version|v)\s*\d+[^)]*\)\s*/gi, ' ')
    .replace(/[<>"|?*:]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) return '';
  return `${title}${ext}`;
}

function parseFileNameHeader(req: ApiRequest): string {
  const rawQuery = req.query?.name;
  const queryName = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;
  if (queryName) return queryName;
  const headerVal = req.headers?.['x-file-name'];
  const headerName = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (!headerName) return '';
  try {
    return decodeURIComponent(headerName);
  } catch {
    return headerName;
  }
}

async function readBinaryBody(req: ApiRequest): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  if (req.body instanceof ArrayBuffer) return Buffer.from(req.body);

  // Node IncomingMessage stream fallback (for raw binary POST bodies)
  const stream = req as unknown as AsyncIterable<Uint8Array | string>;
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of stream) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'binary') : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > MAX_GP_FILE_BYTES) {
      throw Object.assign(new Error('File exceeds the 5 MB limit for Guitar Pro files.'), {
        statusCode: 413,
      });
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks, total);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase();

  if (method === 'GET') {
    try {
      const files: Array<{
        id: string;
        name: string;
        url: string;
        sizeBytes: number;
        modifiedTime: string;
      }> = [];

      let cursor: string | undefined;
      do {
        const page = await list({
          prefix: SONGS_PREFIX,
          limit: 1000,
          cursor,
        });
        for (const blob of page.blobs) {
          const name = blob.pathname.slice(SONGS_PREFIX.length);
          if (!name || !GP_EXT_PATTERN.test(name)) continue;
          files.push({
            id: blob.pathname,
            name,
            url: blob.url,
            sizeBytes: blob.size,
            modifiedTime: blob.uploadedAt.toISOString(),
          });
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);

      files.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

      res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
      res.status(200).json({ files });
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to list songs from Vercel Blob.';
      res.status(502).json({ error: message });
      return;
    }
  }

  if (method === 'POST') {
    try {
      const rawName = parseFileNameHeader(req);
      const cleanName = cleanSongFileName(rawName);
      if (!cleanName) {
        res.status(400).json({
          error: 'Invalid filename. Use a supported extension (.gp, .gp3, .gp4, .gp5, .gpx).',
        });
        return;
      }

      const declaredLength = Number(req.headers?.['content-length'] ?? 0);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_GP_FILE_BYTES) {
        res.status(413).json({ error: 'File exceeds the 5 MB limit for Guitar Pro files.' });
        return;
      }

      const buffer = await readBinaryBody(req);
      if (buffer.byteLength === 0) {
        res.status(400).json({ error: 'Empty file body.' });
        return;
      }
      if (buffer.byteLength > MAX_GP_FILE_BYTES) {
        res.status(413).json({ error: 'File exceeds the 5 MB limit for Guitar Pro files.' });
        return;
      }
      if (!isValidGuitarProHeader(buffer)) {
        res.status(415).json({
          error: 'Unsupported file content: only valid Guitar Pro files are accepted.',
        });
        return;
      }

      const pathname = `${SONGS_PREFIX}${cleanName}`;
      const blob = await put(pathname, buffer, {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/octet-stream',
      });

      res.status(201).json({
        file: {
          id: blob.pathname,
          name: cleanName,
          url: blob.url,
          sizeBytes: buffer.byteLength,
          modifiedTime: new Date().toISOString(),
        },
      });
      return;
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: number }).statusCode) || 500
          : 500;
      const message = err instanceof Error ? err.message : 'Unable to upload song.';
      res.status(status).json({ error: message });
      return;
    }
  }

  res.setHeader('Allow', 'GET, POST');
  res.status(405).json({ error: `Method ${method} not allowed.` });
}
