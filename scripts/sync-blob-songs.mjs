import fs from 'node:fs';
import path from 'node:path';
import { put } from '@vercel/blob';

const SOURCE_DIR =
  process.env.FRETZ_SONGS_DIR ||
  '/Users/alexander/Library/CloudStorage/GoogleDrive-alexgmatosc@gmail.com/Mi unidad/Fretz Songs';

const TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
if (!TOKEN) {
  console.error('Missing BLOB_READ_WRITE_TOKEN environment variable.');
  process.exit(1);
}

// Explicit clean names for special files & latest versions (deduplicates old drafts)
const RENAME_MAP = new Map([
  ['fretz-techniques-showcase.gp', 'Fretz Studio - Techniques Showcase.gp'],
  ['obsidian-horizon-rock.gp', 'Fretz Studio - Obsidian Horizon.gp'],
  ['querer-querernos-estudio-v2.gp', 'Canserbero - Querer Querernos.gp'],
]);

const SKIP_FILES = new Set([
  'querer-querernos-estudio.gp',
  'querer-querernos-estudio-corregido.gp',
]);

const GP_EXT_RE = /\.(gp|gp3|gp4|gp5|gpx)$/i;

function cleanSongFileName(fileName) {
  if (RENAME_MAP.has(fileName)) return RENAME_MAP.get(fileName);
  const extMatch = fileName.match(GP_EXT_RE);
  if (!extMatch) return fileName;
  const ext = extMatch[0].toLowerCase();
  const base = fileName
    .slice(0, -ext.length)
    .replace(/\s*\((?:ver|version|v)\s*\d+[^)]*\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${base}${ext}`;
}

async function main() {
  const entries = fs
    .readdirSync(SOURCE_DIR)
    .filter((name) => GP_EXT_RE.test(name) && !SKIP_FILES.has(name))
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

  console.log(`Found ${entries.length} song(s) to sync to Vercel Blob...`);

  for (const fileName of entries) {
    const cleanName = cleanSongFileName(fileName);
    const fullPath = path.join(SOURCE_DIR, fileName);
    const buffer = fs.readFileSync(fullPath);

    const blob = await put(`songs/${cleanName}`, buffer, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/octet-stream',
      token: TOKEN,
    });

    console.log(
      `  ✓ ${fileName}  →  ${cleanName} (${(buffer.byteLength / 1024).toFixed(1)} KB) [${blob.pathname}]`,
    );
  }

  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
