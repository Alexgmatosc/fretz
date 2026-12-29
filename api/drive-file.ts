const ID_PATTERN = /^[a-zA-Z0-9_-]{10,120}$/;
export const MAX_GP_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

interface ApiRequest {
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
  send: (body: Buffer) => void;
}

/**
 * Validates Guitar Pro file magic bytes:
 * - `PK` (0x50 0x4B): GP7 / GP8 (`.gp`) and ZIP-wrapped `.gpx`
 * - `BCFZ` / `BCFS`: GP6 (`.gpx`) container
 * - `FICHIER GUITAR PRO`: GP3 / GP4 / GP5 (`.gp3`, `.gp4`, `.gp5`, typically preceded by a 1-byte length prefix)
 */
export function isValidGuitarProHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false;

  // ZIP / GP7+ (.gp)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return true;
  }

  // GP6 (.gpx): BCFZ or BCFS
  if (
    bytes[0] === 0x42 &&
    bytes[1] === 0x43 &&
    bytes[2] === 0x46 &&
    (bytes[3] === 0x5a || bytes[3] === 0x53)
  ) {
    return true;
  }

  // GP3 / GP4 / GP5: length-prefixed ASCII "FICHIER GUITAR PRO"
  const headerLen = Math.min(bytes.byteLength, 40);
  let ascii = '';
  for (let i = 0; i < headerLen; i++) {
    const c = bytes[i]!;
    ascii += c >= 32 && c <= 126 ? String.fromCharCode(c) : ' ';
  }
  return ascii.includes('FICHIER GUITAR PRO');
}

async function readStreamWithLimit(
  response: Response,
  maxBytes: number,
): Promise<{ buffer: Buffer; exceeded: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      return { buffer: Buffer.alloc(0), exceeded: true };
    }
    return { buffer: Buffer.from(ab), exceeded: false };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { buffer: Buffer.alloc(0), exceeded: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { buffer: Buffer.concat(chunks, total), exceeded: false };
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const rawId = req.query?.id;
  const fileId = (Array.isArray(rawId) ? rawId[0] : (rawId ?? '')).trim();

  if (!ID_PATTERN.test(fileId)) {
    res.status(400).json({ error: 'Invalid or missing Google Drive file ID.' });
    return;
  }

  try {
    const driveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    const upstream = await fetch(driveUrl, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Fretz-Cloud-Library/1.0' },
    });

    if (!upstream.ok) {
      res.status(502).json({ error: `Google Drive returned HTTP ${upstream.status}.` });
      return;
    }

    const contentType = upstream.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      res
        .status(502)
        .json({ error: 'File is not publicly readable by link or requires confirmation.' });
      return;
    }

    // 1. Fast reject via Content-Length header when present
    const rawLength = upstream.headers.get('content-length');
    if (rawLength) {
      const declaredBytes = Number(rawLength);
      if (Number.isFinite(declaredBytes) && declaredBytes > MAX_GP_FILE_BYTES) {
        void upstream.body?.cancel();
        res.status(413).json({
          error: `File exceeds the maximum allowed size of ${MAX_GP_FILE_BYTES / (1024 * 1024)} MB for Guitar Pro files.`,
        });
        return;
      }
    }

    // 2. Enforce 5 MB hard cap while streaming (protects when Content-Length is absent or spoofed)
    const { buffer, exceeded } = await readStreamWithLimit(upstream, MAX_GP_FILE_BYTES);
    if (exceeded) {
      res.status(413).json({
        error: `File exceeds the maximum allowed size of ${MAX_GP_FILE_BYTES / (1024 * 1024)} MB for Guitar Pro files.`,
      });
      return;
    }

    // 3. Validate Guitar Pro magic bytes before serving
    if (!isValidGuitarProHeader(buffer)) {
      res.status(415).json({
        error:
          'Unsupported file type: only valid Guitar Pro files (.gp, .gp3, .gp4, .gp5, .gpx) are allowed.',
      });
      return;
    }

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).send(buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to download file from Drive.';
    res.status(502).json({ error: message });
  }
}
