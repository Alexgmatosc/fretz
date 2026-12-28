import { useRef, useState } from 'react';
import {
  BookmarkPlus,
  Clock,
  Disc3,
  FileAudio,
  Minus,
  Plus,
  Repeat,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ACCEPTED_AUDIO_EXTENSIONS, type AudioSyncState } from '../../core/engine/AudioSyncEngine';
import type { SavedLoopPreset, SavedSongSummary } from '../../store/persistence';
import { useAppStore } from '../../store/useAppStore';

interface LibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  songHistory: SavedSongSummary[];
  activeSongId: string | null;
  savedLoops: SavedLoopPreset[];
  audioSync: AudioSyncState;
  onLoadSavedSong: (song: SavedSongSummary) => void;
  onDeleteSavedSong: (songId: string) => void;
  onSaveCurrentLoop: (label: string) => void;
  onApplySavedLoop: (loop: SavedLoopPreset) => void;
  onDeleteSavedLoop: (loopId: string) => void;
  onLoadExternalAudio: (file: File) => void;
  onUnloadExternalAudio: () => void;
  onToggleExternalAudio: (enabled: boolean) => void;
  onAudioOffsetChange: (offsetMs: number) => void;
  onAudioVolumeChange: (volume: number) => void;
}

export function LibraryDrawer({
  open,
  onClose,
  songHistory,
  activeSongId,
  savedLoops,
  audioSync,
  onLoadSavedSong,
  onDeleteSavedSong,
  onSaveCurrentLoop,
  onApplySavedLoop,
  onDeleteSavedLoop,
  onLoadExternalAudio,
  onUnloadExternalAudio,
  onToggleExternalAudio,
  onAudioOffsetChange,
  onAudioVolumeChange,
}: LibraryDrawerProps) {
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [loopLabel, setLoopLabel] = useState('');

  const loopStartMeasure = useAppStore((s) => s.loopStartMeasure);
  const loopEndMeasure = useAppStore((s) => s.loopEndMeasure);
  const hasActiveLoop = loopStartMeasure !== null && loopEndMeasure !== null;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-start bg-black/55 backdrop-blur-xs">
      <div
        className="flex h-full w-full max-w-md flex-col border-r border-white/10 bg-[#18191d] shadow-2xl"
        role="dialog"
        aria-label="Song Library, Saved Loops, and Real Audio Sync"
      >
        <input
          ref={audioInputRef}
          type="file"
          accept={ACCEPTED_AUDIO_EXTENSIONS.join(',')}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onLoadExternalAudio(file);
            e.target.value = '';
          }}
        />

        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-white uppercase">
              Library &amp; Real Audio Sync
            </h2>
            <p className="text-xs text-neutral-400">
              Recent .gp songs, saved Loop A-B bookmarks &amp; MP3/WAV backing sync
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close library"
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* v0.6.0: Real Audio Sync (MP3 / WAV) */}
          <section className="rounded-2xl border border-white/10 bg-[#141518] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Disc3 className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <h3 className="text-xs font-semibold tracking-wider text-neutral-200 uppercase">
                  Real Audio Sync (MP3 / WAV)
                </h3>
              </div>

              {audioSync.fileName && (
                <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#1c1e23] p-0.5 text-[10px]">
                  <button
                    type="button"
                    aria-pressed={!audioSync.enabled}
                    onClick={() => onToggleExternalAudio(false)}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      !audioSync.enabled
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Synth
                  </button>
                  <button
                    type="button"
                    aria-pressed={audioSync.enabled}
                    onClick={() => onToggleExternalAudio(true)}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      audioSync.enabled
                        ? 'bg-[#2d8cff]/30 text-sky-200'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Original
                  </button>
                </div>
              )}
            </div>

            {!audioSync.fileName ? (
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/5 px-3 py-3 text-xs font-medium text-neutral-200 transition hover:border-sky-400/60 hover:bg-white/10"
              >
                <Upload className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <span>Load local .mp3 / .wav track</span>
              </button>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileAudio className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
                    <span className="truncate font-medium text-sky-100">{audioSync.fileName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onUnloadExternalAudio}
                    title="Remove external audio"
                    className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Offset fine-tuning */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-neutral-400">Sync Offset</span>
                    <span className="font-mono font-semibold text-sky-300">
                      {audioSync.offsetMs >= 0 ? `+${audioSync.offsetMs}` : audioSync.offsetMs} ms
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[-50, -10, 10, 50].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => onAudioOffsetChange(audioSync.offsetMs + delta)}
                        className="inline-flex flex-1 items-center justify-center gap-0.5 rounded-lg border border-white/10 bg-[#1c1e23] py-1 font-mono text-[10px] text-neutral-200 hover:bg-white/10"
                      >
                        {delta < 0 ? (
                          <Minus className="h-2.5 w-2.5" />
                        ) : (
                          <Plus className="h-2.5 w-2.5" />
                        )}
                        <span>{Math.abs(delta)}ms</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Audio Volume */}
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-neutral-400">Vol</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(audioSync.volume * 100)}
                    onChange={(e) => onAudioVolumeChange(Number(e.target.value) / 100)}
                    aria-label="External audio volume"
                    className="h-1.5 flex-1 accent-[#2d8cff]"
                  />
                  <span className="w-8 text-right font-mono text-neutral-300">
                    {Math.round(audioSync.volume * 100)}%
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* v0.5.0: Saved Loops for current song */}
          {activeSongId && (
            <section className="rounded-2xl border border-white/10 bg-[#141518] p-4">
              <div className="mb-2.5 flex items-center gap-1.5">
                <Repeat className="h-4 w-4 text-purple-400" aria-hidden="true" />
                <h3 className="text-xs font-semibold tracking-wider text-neutral-200 uppercase">
                  Saved Loops ({savedLoops.length})
                </h3>
              </div>

              {hasActiveLoop && (
                <form
                  className="mb-3 flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSaveCurrentLoop(loopLabel);
                    setLoopLabel('');
                  }}
                >
                  <input
                    type="text"
                    value={loopLabel}
                    onChange={(e) => setLoopLabel(e.target.value)}
                    placeholder={`Name (Bars ${loopStartMeasure + 1}–${loopEndMeasure + 1})`}
                    className="min-w-0 flex-1 rounded-lg border border-white/12 bg-[#1c1e23] px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-purple-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg bg-purple-500/25 px-2.5 py-1.5 text-xs font-medium text-purple-200 ring-1 ring-purple-400/50 hover:bg-purple-500/35"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save</span>
                  </button>
                </form>
              )}

              {savedLoops.length === 0 ? (
                <p className="text-[11px] text-neutral-500">
                  {hasActiveLoop
                    ? 'Name and save your active Loop A-B above for 1-click recall.'
                    : 'Set a Loop A-B on the timeline to save favorite riffs here.'}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {savedLoops.map((loop) => (
                    <div
                      key={loop.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#1c1e23] px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => onApplySavedLoop(loop)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-xs font-semibold text-white">
                          {loop.label}
                        </div>
                        <div className="font-mono text-[10px] text-purple-300">
                          Bars {loop.startMeasure + 1}–{loop.endMeasure + 1}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedLoop(loop.id)}
                        aria-label={`Delete loop ${loop.label}`}
                        className="rounded p-1 text-neutral-500 hover:bg-white/10 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* v0.5.0: Recent .gp Song History (IndexedDB) */}
          <section className="rounded-2xl border border-white/10 bg-[#141518] p-4">
            <div className="mb-2.5 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold tracking-wider text-neutral-200 uppercase">
                Recent Songs ({songHistory.length})
              </h3>
            </div>

            {songHistory.length === 0 ? (
              <p className="text-[11px] text-neutral-500">
                Loaded Guitar Pro files are automatically cached locally in IndexedDB for instant
                offline reload.
              </p>
            ) : (
              <div className="space-y-1.5">
                {songHistory.map((song) => {
                  const isCurrent = song.id === activeSongId;
                  return (
                    <div
                      key={song.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                        isCurrent
                          ? 'border-amber-400/50 bg-amber-500/10'
                          : 'border-white/10 bg-[#1c1e23] hover:border-white/20'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onLoadSavedSong(song)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-xs font-semibold text-white">
                          {song.title}
                        </div>
                        <div className="truncate text-[10px] text-neutral-400">
                          {song.artist} · {song.tempo} BPM · {song.measureCount} bars
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedSong(song.id)}
                        aria-label={`Remove ${song.title} from history`}
                        className="rounded p-1 text-neutral-500 hover:bg-white/10 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
