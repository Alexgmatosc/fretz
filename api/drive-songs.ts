const ID_PATTERN = /^[a-zA-Z0-9_-]{10,120}$/;
const GP_EXT_PATTERN = /\.(gp|gp3|gp4|gp5|gpx)$/i;

interface ApiRequest {
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(parseInt(dec, 10)));
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const rawFolder = req.query?.folderId;
  const folderId = (
    Array.isArray(rawFolder) ? rawFolder[0] : (rawFolder ?? process.env.VITE_GDRIVE_FOLDER_ID ?? '')
  ).trim();

  if (!ID_PATTERN.test(folderId)) {
    res.status(400).json({ error: 'Invalid or missing Google Drive folder ID.' });
    return;
  }

  try {
    const driveUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
    const upstream = await fetch(driveUrl, {
      headers: { 'User-Agent': 'Fretz-Cloud-Library/1.0' },
    });

    if (!upstream.ok) {
      res.status(502).json({ error: `Google Drive returned HTTP ${upstream.status}.` });
      return;
    }

    const html = await upstream.text();
    const entryRegex =
      /id="entry-([a-zA-Z0-9_-]{10,})"[\s\S]*?<div class="flip-entry-title">([^<]+)<\/div>/g;

    const files: Array<{ id: string; name: string; sizeBytes: number; modifiedTime: string }> = [];
    const seen = new Set<string>();
    let match: RegExpExecArray | null;

    while ((match = entryRegex.exec(html)) !== null) {
      const id = match[1];
      const rawName = match[2];
      if (!id || !rawName || seen.has(id)) continue;
      const name = decodeHtmlEntities(rawName.trim());
      if (!GP_EXT_PATTERN.test(name)) continue;
      seen.add(id);
      files.push({ id, name, sizeBytes: 0, modifiedTime: '' });
    }

    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.status(200).json({ files });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Google Drive.';
    res.status(502).json({ error: message });
  }
}
