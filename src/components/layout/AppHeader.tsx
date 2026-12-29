import {
  EyeOff,
  FileMusic,
  Film,
  GraduationCap,
  Guitar,
  Keyboard,
  Maximize2,
  Minimize2,
  Play,
  Settings,
  Upload,
} from 'lucide-react';
import type { ScoreMetadata, TrackInfo } from '../../core/engine/types';
import { findTuningPresetById } from '../../core/music/TuningRemapper';
import type { ActiveModuleId } from '../../store/slices/uiSlice';
import { useAppStore } from '../../store/useAppStore';

interface AppHeaderProps {
  metadata: ScoreMetadata | null;
  fileName: string | null;
  soundFontReady: boolean;
  soundFontProgress: number;
  tracks: TrackInfo[];
  selectedTrackIndex: number;
  practiceMode: boolean;
  onSelectTrack: (trackIndex: number) => void;
  onOpenLibrary: () => void;
  onOpenFile: () => void;
  onOpenShortcuts: () => void;
  onToggleUiHidden: () => void;
  onTogglePracticeMode: () => void;
}

const DESKTOP_MODULES: { id: ActiveModuleId; label: string }[] = [
  { id: 'player', label: 'Player' },
  { id: 'trainer', label: 'Trainer' },
  { id: 'studio', label: 'Studio' },
];

export function AppHeader({
  metadata,
  fileName,
  soundFontReady,
  soundFontProgress,
  tracks,
  selectedTrackIndex,
  practiceMode,
  onSelectTrack,
  onOpenLibrary,
  onOpenFile,
  onOpenShortcuts,
  onToggleUiHidden,
  onTogglePracticeMode,
}: AppHeaderProps) {
  const activeModule = useAppStore((s) => s.activeModule);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);
  const capoFret = useAppStore((s) => s.capoFret);
  const setTuningOpen = useAppStore((s) => s.setTuningOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const hasTuningBadge = targetTuningPresetId !== null || transposeSemitones !== 0 || capoFret > 0;
  const tuningBadgeText = (() => {
    const preset = targetTuningPresetId ? findTuningPresetById(targetTuningPresetId) : null;
    const parts: string[] = [];
    if (preset) parts.push(preset.shortLabel);
    if (transposeSemitones !== 0) {
      parts.push(`${transposeSemitones > 0 ? '+' : ''}${transposeSemitones} st`);
    }
    if (capoFret > 0) parts.push(`Capo ${capoFret}`);
    if (preset && transposeSemitones === 0 && capoFret === 0) parts.push('Remapped');
    return parts.join(' · ');
  })();

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#16181c] px-3.5">
      {/* LEFT: Brand + Unified Module Switcher + Song Title */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/8 text-white">
            <Guitar className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <h1 className="text-sm font-semibold tracking-tight text-white">Fretz</h1>
        </div>

        <nav
          aria-label="Workspace modules"
          className="flex h-7 items-center rounded-lg border border-white/10 bg-[#111215] p-0.5"
        >
          {DESKTOP_MODULES.map((mod) => {
            const isStudioDisabled = mod.id === 'studio' && !metadata;
            const active = activeModule === mod.id;
            return (
              <button
                key={mod.id}
                type="button"
                disabled={isStudioDisabled}
                aria-current={active ? 'page' : undefined}
                title={
                  isStudioDisabled
                    ? 'Load a song first to open Video Export Studio'
                    : `Switch to ${mod.label}`
                }
                onClick={() => setActiveModule(mod.id)}
                className={`inline-flex h-6 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                  active
                    ? 'bg-[#3b82f6] text-white shadow-xs'
                    : 'text-neutral-400 hover:bg-white/6 hover:text-neutral-100'
                }`}
              >
                {mod.id === 'player' && <Play className="h-3 w-3" aria-hidden="true" />}
                {mod.id === 'trainer' && <GraduationCap className="h-3 w-3" aria-hidden="true" />}
                {mod.id === 'studio' && <Film className="h-3 w-3" aria-hidden="true" />}
                <span>{mod.label}</span>
              </button>
            );
          })}
        </nav>

        {metadata && (
          <>
            <span className="hidden h-4 w-px bg-white/10 sm:inline-block" aria-hidden="true" />
            <button
              type="button"
              onClick={onOpenLibrary}
              className="hidden min-w-0 items-baseline gap-1.5 rounded px-1.5 py-0.5 text-left transition hover:bg-white/6 sm:flex"
              title="Open song library"
            >
              <span className="truncate text-xs font-medium text-neutral-100">
                {metadata.title}
              </span>
              {metadata.artist && (
                <span className="hidden truncate text-[11px] text-neutral-500 lg:inline">
                  — {metadata.artist}
                </span>
              )}
            </button>
          </>
        )}
      </div>

      {/* RIGHT: Audio status, Track selector, Tuning pill, Open, Settings, Shortcuts, Zen, Fullscreen */}
      <div className="flex shrink-0 items-center gap-2">
        {!soundFontReady && (
          <span className="hidden items-center gap-1.5 font-mono text-[10px] text-neutral-400 sm:inline-flex">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
            <span>Audio {soundFontProgress}%</span>
          </span>
        )}

        {tracks.length > 0 && (
          <select
            aria-label="Active track"
            value={selectedTrackIndex}
            onChange={(e) => onSelectTrack(Number(e.target.value))}
            className="h-7 max-w-[190px] truncate rounded-md border border-white/10 bg-[#111215] px-2.5 text-xs font-medium text-neutral-100 transition focus:border-[#3b82f6] focus:outline-none"
          >
            {tracks.map((track) => (
              <option key={track.index} value={track.index} className="bg-[#16181c]">
                {track.name} ({track.stringCount} str)
              </option>
            ))}
          </select>
        )}

        {metadata && hasTuningBadge && (
          <button
            type="button"
            onClick={() => setTuningOpen(true)}
            title="Open Tuning, Pitch & Capo panel"
            className="inline-flex h-7 items-center rounded-md border border-sky-400/35 bg-sky-500/15 px-2 font-mono text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
          >
            {tuningBadgeText}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenFile}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-[#1d2026] px-2.5 text-xs font-medium text-neutral-100 transition hover:bg-[#262a33]"
        >
          {fileName ? (
            <FileMusic className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
          ) : (
            <Upload className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
          )}
          <span>{fileName ? 'Open' : 'Open .gp'}</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="Configuración y paletas de color"
          aria-label="Open settings and color palettes"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
        >
          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts (?)"
          aria-label="Open keyboard shortcuts"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
        >
          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleUiHidden}
          title="Hide UI (H)"
          aria-label="Hide interface"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
        >
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onTogglePracticeMode}
          title={practiceMode ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
          aria-label={practiceMode ? 'Exit fullscreen' : 'Enter fullscreen'}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
        >
          {practiceMode ? (
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
