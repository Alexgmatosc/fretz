import { useCallback, useEffect, useState } from 'react';
import { Cloud, FileMusic, Loader2, RefreshCw, Settings2 } from 'lucide-react';
import {
  downloadDriveFile,
  formatDriveFileSize,
  getDefaultDriveConfig,
  listDriveGuitarProFiles,
  saveDriveConfig,
  type DriveSongFile,
} from '../../core/cloud/googleDrive';

interface GoogleDriveSectionProps {
  onOpenBuffer: (fileName: string, buffer: ArrayBuffer) => void;
}

export function GoogleDriveSection({ onOpenBuffer }: GoogleDriveSectionProps) {
  const initial = getDefaultDriveConfig();
  const [folderId, setFolderId] = useState(initial.folderId);
  const [apiKey, setApiKey] = useState(initial.apiKey);
  const [showConfig, setShowConfig] = useState(!initial.folderId);
  const [files, setFiles] = useState<DriveSongFile[]>([]);
  const [loading, setLoading] = useState(Boolean(initial.folderId));
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const runSync = useCallback(async (targetFolderId: string, targetApiKey: string) => {
    setError(null);
    setLoading(true);
    try {
      const saved = saveDriveConfig({ folderId: targetFolderId, apiKey: targetApiKey });
      setFolderId(saved.folderId);
      setApiKey(saved.apiKey);
      const list = await listDriveGuitarProFiles(saved);
      setFiles(list);
      setHasLoadedOnce(true);
      setShowConfig(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync Google Drive folder.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Automatically load the shared Drive folder whenever Library opens with a configured folder ID
  useEffect(() => {
    if (!initial.folderId) return;
    let active = true;

    void listDriveGuitarProFiles({ folderId: initial.folderId, apiKey: initial.apiKey })
      .then((list) => {
        if (!active) return;
        setFiles(list);
        setHasLoadedOnce(true);
        setShowConfig(false);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to sync Google Drive folder.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initial.apiKey, initial.folderId]);

  const handleOpenFile = useCallback(
    async (file: DriveSongFile) => {
      setError(null);
      setDownloadingId(file.id);
      try {
        const buffer = await downloadDriveFile(file.id, apiKey);
        onOpenBuffer(file.name, buffer);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to download file.');
      } finally {
        setDownloadingId(null);
      }
    },
    [apiKey, onOpenBuffer],
  );

  return (
    <section className="space-y-2.5 px-5 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Cloud className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
          <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
            Google Drive {hasLoadedOnce ? `(${files.length})` : ''}
          </h3>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={loading || !folderId.trim()}
            onClick={() => void runSync(folderId, apiKey)}
            title="Sync Drive folder"
            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1d2026] px-2 py-1 text-[10px] font-medium text-neutral-200 transition hover:bg-[#262a33] disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setShowConfig((prev) => !prev)}
            title="Configure Google Drive"
            aria-label="Configure Google Drive"
            className="rounded-md p-1 text-neutral-400 transition hover:bg-white/8 hover:text-white"
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {showConfig && (
        <form
          className="space-y-2 rounded-lg border border-white/8 bg-[#111215] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void runSync(folderId, apiKey);
          }}
        >
          <label className="block space-y-1">
            <span className="text-[10px] font-medium text-neutral-400">
              Shared Folder ID or URL
            </span>
            <input
              type="text"
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              placeholder="e.g. 1LlFojZi5p8RMs-..."
              className="w-full rounded-md border border-white/10 bg-[#16181c] px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-neutral-600 focus:border-[#3b82f6] focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-medium text-neutral-400">
              API Key (optional for link-shared folders)
            </span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Optional — leave blank to use link"
              className="w-full rounded-md border border-white/10 bg-[#16181c] px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-neutral-600 focus:border-[#3b82f6] focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={loading || !folderId.trim()}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-[#3b82f6] text-xs font-semibold text-white transition hover:bg-[#4f8ff7] disabled:opacity-40"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Connect &amp; Load Songs</span>
          </button>
        </form>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
          {error}
        </div>
      )}

      {loading && files.length === 0 && (
        <div className="flex items-center gap-2 py-2 text-xs text-neutral-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>Loading songs from Google Drive...</span>
        </div>
      )}

      {hasLoadedOnce && files.length === 0 && !loading && (
        <p className="py-1 text-xs text-neutral-500">
          No Guitar Pro files found in this Drive folder.
        </p>
      )}

      {files.length > 0 && (
        <div className="space-y-1.5">
          {files.map((file) => {
            const isBusy = downloadingId === file.id;
            return (
              <button
                key={file.id}
                type="button"
                disabled={isBusy}
                onClick={() => void handleOpenFile(file)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#111215] px-3 py-2 text-left transition hover:border-white/18 hover:bg-[#1a1d24] disabled:opacity-60"
              >
                <div className="flex min-w-0 items-center gap-2">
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
                  <span className="truncate text-xs font-medium text-white">{file.name}</span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-neutral-500 tabular-nums">
                  {formatDriveFileSize(file.sizeBytes)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
