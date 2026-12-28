const ID_PATTERN = /^[a-zA-Z0-9_-]{10,120}$/;

interface ApiRequest {
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
  send: (body: Buffer) => void;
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

    const arrayBuffer = await upstream.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).send(buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to download file from Drive.';
    res.status(502).json({ error: message });
  }
}
