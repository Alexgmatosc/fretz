import { useRef, useState } from 'react';
import {
  BookmarkPlus,
  Clock,
  Disc3,
  FileAudio,
  FolderClock,
  Minus,
  Play,
  Plus,
  Repeat,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ACCEPTED_AUDIO_EXTENSIONS, type AudioSyncState } from '../../core/engine/AudioSyncEngine';
import type { SavedLoopPreset, SavedSongSummary } from '../../store/persistence';
import { useAppStore } from '../../store/useAppStore';
import { CloudLibrarySection } from './CloudLibrarySection';

interface LibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  songHistory: SavedSongSummary[];
  activeSongId: string | null;
  savedLoops: SavedLoopPreset[];
  audioSync: AudioSyncState;
  onLoadDemo: () => void;
  onLoadBuffer: (fileName: string, buffer: ArrayBuffer) => void;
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
  onLoadDemo,
  onLoadBuffer,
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
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-white/8 bg-[#16181c] shadow-2xl"
        role="dialog"
        aria-label="Library and Audio Sync"
        onClick={(e) => e.stopPropagation()}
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

        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FolderClock className="h-4 w-4 text-neutral-300" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Library &amp; Audio Sync</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close library"
            className="rounded-md p-1.5 text-neutral-400 transition hover:bg-white/6 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-white/8 overflow-y-auto">
          <CloudLibrarySection onOpenBuffer={onLoadBuffer} />

          {/* Built-in Demo + Recent Songs */}
          <section className="space-y-2.5 px-5 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                  Songs ({songHistory.length})
                </h3>
              </div>

              <button
                type="button"
                onClick={onLoadDemo}
                className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1d2026] px-2 py-1 text-[11px] font-medium text-neutral-200 transition hover:bg-[#262a33] hover:text-white"
              >
                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Techniques Demo</span>
              </button>
            </div>

            {songHistory.length === 0 ? (
              <p className="py-2 text-xs text-neutral-500">No recent songs yet.</p>
            ) : (
              <div className="space-y-1.5">
                {songHistory.map((song) => {
                  const isCurrent = song.id === activeSongId;
                  return (
                    <div
                      key={song.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition ${
                        isCurrent
                          ? 'border-[#3b82f6]/60 bg-[#3b82f6]/10'
                          : 'border-white/8 bg-[#111215] hover:border-white/16'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onLoadSavedSong(song)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-xs font-medium text-white">{song.title}</div>
                        <div className="truncate font-mono text-[10px] text-neutral-400 tabular-nums">
                          {song.artist} · {song.tempo} BPM · {song.measureCount} bars
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedSong(song.id)}
                        aria-label={`Remove ${song.title}`}
                        className="rounded p-1 text-neutral-500 transition hover:bg-white/8 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Saved Clips / Loops */}
          {activeSongId && (
            <section className="space-y-2.5 px-5 py-4">
              <div className="flex items-center gap-1.5">
                <Repeat className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                  Saved Clips ({savedLoops.length})
                </h3>
              </div>

              {hasActiveLoop && (
                <form
                  className="flex items-center gap-1.5"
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
                    placeholder={`Clip name (Bars ${loopStartMeasure + 1}–${loopEndMeasure + 1})`}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#111215] px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:border-[#3b82f6] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#3b82f6] px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#4f8ff7]"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save</span>
                  </button>
                </form>
              )}

              {savedLoops.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  {hasActiveLoop
                    ? 'Save your active clip above for instant recall.'
                    : 'Enable a Clip loop to bookmark sections here.'}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {savedLoops.map((loop) => (
                    <div
                      key={loop.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#111215] px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => onApplySavedLoop(loop)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-xs font-medium text-white">{loop.label}</div>
                        <div className="font-mono text-[10px] text-neutral-400 tabular-nums">
                          Bars {loop.startMeasure + 1}–{loop.endMeasure + 1}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedLoop(loop.id)}
                        aria-label={`Delete clip ${loop.label}`}
                        className="rounded p-1 text-neutral-500 transition hover:bg-white/8 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* External MP3 / WAV Audio Sync */}
          <section className="space-y-3 px-5 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Disc3 className="h-3.5 w-3.5 text-neutral-400" aria-hidden="true" />
                <h3 className="text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">
                  Backing Audio (MP3 / WAV)
                </h3>
              </div>

              {audioSync.fileName && (
                <div className="flex items-center rounded-md border border-white/10 bg-[#111215] p-0.5 text-[10px]">
                  <button
                    type="button"
                    aria-pressed={!audioSync.enabled}
                    onClick={() => onToggleExternalAudio(false)}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      !audioSync.enabled
                        ? 'bg-white/14 text-white'
                        : 'text-neutral-500 hover:text-neutral-200'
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
                        ? 'bg-[#3b82f6] text-white'
                        : 'text-neutral-500 hover:text-neutral-200'
                    }`}
                  >
                    Audio
                  </button>
                </div>
              )}
            </div>

            {!audioSync.fileName ? (
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-white/12 bg-[#111215] px-3 py-2.5 text-xs font-medium text-neutral-300 transition hover:border-white/25 hover:text-white"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Attach local .mp3 / .wav</span>
              </button>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#111215] px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileAudio className="h-3.5 w-3.5 shrink-0 text-[#3b82f6]" aria-hidden="true" />
                    <span className="truncate font-medium text-neutral-100">
                      {audioSync.fileName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onUnloadExternalAudio}
                    title="Remove backing audio"
                    className="rounded p-1 text-neutral-500 transition hover:bg-white/8 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-neutral-400">Offset</span>
                    <span className="font-mono font-medium text-white tabular-nums">
                      {audioSync.offsetMs >= 0 ? `+${audioSync.offsetMs}` : audioSync.offsetMs} ms
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[-50, -10, 10, 50].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => onAudioOffsetChange(audioSync.offsetMs + delta)}
                        className="inline-flex flex-1 items-center justify-center gap-0.5 rounded-md border border-white/8 bg-[#1d2026] py-1 font-mono text-[10px] text-neutral-200 transition hover:bg-[#262a33]"
                      >
                        {delta < 0 ? (
                          <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                        ) : (
                          <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                        <span>{Math.abs(delta)}ms</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-neutral-400">Vol</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(audioSync.volume * 100)}
                    onChange={(e) => onAudioVolumeChange(Number(e.target.value) / 100)}
                    aria-label="External audio volume"
                    className="h-1 flex-1 accent-[#3b82f6]"
                  />
                  <span className="w-8 text-right font-mono text-neutral-400 tabular-nums">
                    {Math.round(audioSync.volume * 100)}%
                  </span>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
