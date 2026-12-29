import { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, FileMusic, Loader2, RefreshCw, Search, Upload } from 'lucide-react';
import {
  downloadCloudSong,
  formatCloudFileSize,
  listCloudSongs,
  splitSongDisplayName,
  uploadCloudSong,
  type CloudSongFile,
} from '../../core/cloud/blobLibrary';

interface CloudLibrarySectionProps {
  onOpenBuffer: (fileName: string, buffer: ArrayBuffer) => void;
}

export function CloudLibrarySection({ onOpenBuffer }: CloudLibrarySectionProps) {
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<CloudSongFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [query, setQuery] = useState('');

  const refresh = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const list = await listCloudSongs();
      setFiles(list);
      setHasLoadedOnce(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load cloud library.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void listCloudSongs()
      .then((list) => {
        if (!active) return;
        setFiles(list);
        setHasLoadedOnce(true);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load cloud library.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleOpenFile = useCallback(
    async (file: CloudSongFile) => {
      setError(null);
      setDownloadingId(file.id);
      try {
        const buffer = await downloadCloudSong(file);
        onOpenBuffer(file.name, buffer);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to download song.');
      } finally {
        setDownloadingId(null);
      }
    },
    [onOpenBuffer],
  );

  const handleUpload = useCallback(async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const uploaded = await uploadCloudSong(file);
      setFiles((prev) => {
        const next = prev.filter((item) => item.id !== uploaded.id);
        next.push(uploaded);
        next.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        return next;
      });
      setHasLoadedOnce(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload song.');
    } finally {
      setUploading(false);
    }
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleFiles = normalizedQuery
    ? files.filter((f) => f.name.toLowerCase().includes(normalizedQuery))
    : files;

  return (
    <section className="space-y-2.5 px-5 py-4">
      <input
        ref={uploadInputRef}
        type="file"
        accept=".gp,.gp3,.gp4,.gp5,.gpx"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleUpload(file);
          e.target.value = '';
        }}
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Cloud className="h-3.5 w-3.5 text-[#3b82f6]" aria-hidden="true" />
          <h3 className="text-[11px] font-semibold tracking-wider text-neutral-300 uppercase">
            Cloud Library {hasLoadedOnce ? `(${files.length})` : ''}
          </h3>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={uploading}
            onClick={() => uploadInputRef.current?.click()}
            title="Upload a Guitar Pro file to Cloud Library"
            className="inline-flex items-center gap-1 rounded-md bg-[#3b82f6]/18 px-2 py-1 text-[10px] font-medium text-blue-200 ring-1 ring-[#3b82f6]/40 transition hover:bg-[#3b82f6]/28 disabled:opacity-40"
          >
            {uploading ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-3 w-3" aria-hidden="true" />
            )}
            <span>Upload</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh()}
            title="Refresh cloud library"
            aria-label="Refresh cloud library"
            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1d2026] px-2 py-1 text-[10px] font-medium text-neutral-200 transition hover:bg-[#262a33] disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {files.length > 4 && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by artist or title..."
            className="w-full rounded-lg border border-white/8 bg-[#111215] py-1.5 pr-2.5 pl-8 text-xs text-white placeholder:text-neutral-500 focus:border-[#3b82f6] focus:outline-none"
          />
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
          {error}
        </div>
      )}

      {loading && files.length === 0 && (
        <div className="flex items-center gap-2 py-2 text-xs text-neutral-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>Loading songs from Vercel Blob...</span>
        </div>
      )}

      {hasLoadedOnce && visibleFiles.length === 0 && !loading && (
        <p className="py-1 text-xs text-neutral-500">
          {normalizedQuery ? 'No matching songs found.' : 'No songs uploaded yet.'}
        </p>
      )}

      {visibleFiles.length > 0 && (
        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
          {visibleFiles.map((file) => {
            const isBusy = downloadingId === file.id;
            const { artist, title } = splitSongDisplayName(file.name);
            return (
              <button
                key={file.id}
                type="button"
                disabled={isBusy}
                onClick={() => void handleOpenFile(file)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#111215] px-3 py-2 text-left transition hover:border-white/18 hover:bg-[#1a1d24] disabled:opacity-60"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {isBusy ? (
                    <Loader2
                      className="h-3.5 w-3.5 shrink-0 animate-spin text-[#3b82f6]"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileMusic
                      className="h-3.5 w-3.5 shrink-0 text-neutral-400"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-white">{title}</div>
                    {artist && (
                      <div className="truncate text-[10px] text-neutral-400">{artist}</div>
                    )}
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-neutral-500 tabular-nums">
                  {formatCloudFileSize(file.sizeBytes)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
