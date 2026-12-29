import { Suspense, lazy, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  FileMusic,
  Film,
  Guitar,
  Keyboard,
  Maximize2,
  Minimize2,
  Play,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import { ChordCard } from './components/chords/ChordCard';
import { DiagnosticsPanel } from './components/controls/DiagnosticsPanel';
import { FingerLegend } from './components/controls/FingerLegend';
import { LibraryDrawer } from './components/controls/LibraryDrawer';
import { MixerDrawer } from './components/controls/MixerDrawer';
import { SettingsDrawer } from './components/controls/SettingsDrawer';
import { ShortcutsModal } from './components/controls/ShortcutsModal';
import { TimelineBar } from './components/controls/TimelineBar';
import { TransportBar } from './components/controls/TransportBar';
import { TuningDrawer } from './components/controls/TuningDrawer';
import { FretboardScene } from './components/fretboard3d/FretboardScene';
import { MobileStudioShell } from './components/mobile/MobileStudioShell';
import { ScrollingTabCanvas } from './components/tab2d/ScrollingTabCanvas';
import { ACCEPTED_SOUNDFONT_EXTENSIONS } from './core/engine/soundFonts';
import { findTuningPresetById } from './core/music/TuningRemapper';
import { useStudioKeyboardShortcuts } from './hooks/useStudioKeyboardShortcuts';
import { PlayerProvider } from './modules/player/PlayerProvider';
import { useMixerAndAudio } from './modules/player/hooks/useMixerAndAudio';
import { ACCEPTED_GP_EXTENSIONS, useScoreEngine } from './modules/player/hooks/useScoreEngine';
import { usePlayerContext } from './modules/player/playerContext';
import { usePracticeSession } from './modules/trainer/hooks/usePracticeSession';
import { useTuningAndCapo } from './modules/trainer/hooks/useTuningAndCapo';
import { useAppStore } from './store/useAppStore';

const VideoExportStudioModal = lazy(() =>
  import('./components/export/VideoExportStudioModal').then((m) => ({
    default: m.VideoExportStudioModal,
  })),
);

function AppShell() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const customSfInputRef = useRef<HTMLInputElement>(null);

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [exportStudioOpen, setExportStudioOpen] = useState(false);

  const player = usePlayerContext();
  const mixer = useMixerAndAudio();
  const score = useScoreEngine({
    onLoadCustomSoundFont: mixer.handleLoadCustomSoundFont,
    onLoadExternalAudio: mixer.handleLoadExternalAudio,
  });
  const tuning = useTuningAndCapo();
  const practice = usePracticeSession();

  useStudioKeyboardShortcuts({
    setShortcutsOpen,
    setPracticeMode: practice.setPracticeMode,
    onToggleUiHidden: practice.handleToggleUiHidden,
    onToggleLoop: practice.handleToggleLoop,
    onSetLoopRange: practice.handleSetLoopRange,
    onSpeedChange: practice.handleSpeedChange,
    onMetronomeToggle: practice.handleMetronomeToggle,
  });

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
    if (capoFret > 0) {
      parts.push(`Capo ${capoFret}`);
    }
    if (preset && transposeSemitones === 0 && capoFret === 0) {
      parts.push('Remapped');
    }
    return parts.join(' · ');
  })();

  return (
    <div
      className="flex h-dvh w-screen flex-col overflow-hidden bg-[#111215] text-neutral-100"
      onDrop={score.handleDrop}
      onDragOver={score.handleDragOver}
      onDragLeave={score.handleDragLeave}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_GP_EXTENSIONS.join(',')}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void score.handleLoadFile(file);
          event.target.value = '';
        }}
      />

      <input
        ref={customSfInputRef}
        type="file"
        accept={ACCEPTED_SOUNDFONT_EXTENSIONS.join(',')}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void mixer.handleLoadCustomSoundFont(file, false);
          event.target.value = '';
        }}
      />

      {/* Full-screen Drag & Drop overlay */}
      {score.isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#111215]/88 backdrop-blur-xs">
          <div className="rounded-2xl border border-dashed border-[#3b82f6] bg-[#16181c] px-12 py-9 text-center shadow-2xl">
            <Upload className="mx-auto mb-3 h-8 w-8 text-[#3b82f6]" aria-hidden="true" />
            <p className="text-base font-semibold text-white">Drop file to load</p>
            <p className="mt-1 font-mono text-[11px] text-neutral-400">
              .gp / .gp3 / .gp4 / .gp5 / .gpx · .sf2 / .sf3 · .mp3 / .wav
            </p>
          </div>
        </div>
      )}

      {/* Conditional Mobile Studio Interface vs. Untouched Desktop Studio */}
      {score.isMobile ? (
        <MobileStudioShell
          activeStringCount={score.activeStringCount}
          activeTuning={score.activeTuning}
          selectedTrackName={score.selectedTrack?.name ?? 'Studio Preview'}
          instrumentFilter={score.instrumentFilter}
          instrumentModel={player.instrumentModel}
          onInstrumentModelChange={player.handleInstrumentModelChange}
          cameraPreset={player.cameraPreset}
          onCameraPresetChange={player.handleCameraPresetChange}
          targetFps={player.targetFps}
          onTargetFpsChange={player.handleTargetFpsChange}
          canPlay={score.canPlay}
          hasExternalAudio={mixer.audioSyncState.enabled}
          fallbackSynthEnabled={mixer.fallbackSynthEnabled}
          fallbackAutoEnabled={mixer.fallbackAutoEnabled}
          onToggleFallbackSynth={mixer.handleToggleFallbackSynth}
          onOpenFile={() => fileInputRef.current?.click()}
          onLoadDemo={() => void score.handleLoadDemo()}
          onSelectTrack={score.handleSelectTrack}
          onPlayPause={score.handlePlayPause}
          onStop={score.handleStop}
          onToggleLoop={practice.handleToggleLoop}
          onSpeedChange={practice.handleSpeedChange}
          onMetronomeToggle={practice.handleMetronomeToggle}
          onCountInToggle={practice.handleCountInToggle}
          onSeekMeasure={score.handleSeekMeasure}
          onSetLoopRange={practice.handleSetLoopRange}
          tuningBadgeText={hasTuningBadge ? tuningBadgeText : null}
          onOpenTuning={() => setTuningOpen(true)}
          onOpenLibrary={player.openLibraryDrawer}
        />
      ) : (
        <>
          {/* Sleek 44px Top Studio Bar (stays visible in fullscreen unless UI is explicitly hidden) */}
          {!practice.uiHidden && (
            <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#16181c] px-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/8 text-white">
                    <Guitar className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <h1 className="text-sm font-semibold tracking-tight text-white">Fretz</h1>
                </div>

                {score.metadata && (
                  <>
                    <span className="h-4 w-px bg-white/10" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => player.setLibraryOpen(true)}
                      className="flex min-w-0 items-baseline gap-1.5 rounded px-1.5 py-0.5 text-left transition hover:bg-white/6"
                      title="Open song library"
                    >
                      <span className="truncate text-xs font-medium text-neutral-100">
                        {score.metadata.title}
                      </span>
                      {score.metadata.artist && (
                        <span className="hidden truncate text-[11px] text-neutral-500 md:inline">
                          — {score.metadata.artist}
                        </span>
                      )}
                    </button>
                  </>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {!score.soundFontReady && (
                  <span className="hidden items-center gap-1.5 font-mono text-[10px] text-neutral-400 sm:inline-flex">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                    <span>Audio {score.soundFontProgress}%</span>
                  </span>
                )}

                {score.tracks.length > 0 && (
                  <select
                    aria-label="Active track"
                    value={score.selectedTrackIndex}
                    onChange={(e) => score.handleSelectTrack(Number(e.target.value))}
                    className="h-7 max-w-[200px] truncate rounded-md border border-white/10 bg-[#111215] px-2.5 text-xs font-medium text-neutral-100 transition focus:border-[#3b82f6] focus:outline-none"
                  >
                    {score.tracks.map((track) => (
                      <option key={track.index} value={track.index} className="bg-[#16181c]">
                        {track.name} ({track.stringCount} str)
                      </option>
                    ))}
                  </select>
                )}

                {score.metadata && hasTuningBadge && (
                  <button
                    type="button"
                    onClick={() => setTuningOpen(true)}
                    title="Open Tuning, Pitch & Capo panel"
                    className="inline-flex h-7 items-center rounded-md border border-sky-400/35 bg-sky-500/15 px-2 font-mono text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
                  >
                    {tuningBadgeText}
                  </button>
                )}

                {score.metadata && (
                  <button
                    type="button"
                    onClick={() => setExportStudioOpen(true)}
                    title="Open Desktop Video Export Studio (9:16 / 16:9)"
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#3b82f6]/40 bg-[#3b82f6]/15 px-2.5 text-xs font-medium text-blue-100 transition hover:bg-[#3b82f6]/25"
                  >
                    <Film className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
                    <span>Export Video</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-[#1d2026] px-2.5 text-xs font-medium text-neutral-100 transition hover:bg-[#262a33]"
                >
                  {score.fileName ? (
                    <FileMusic className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
                  ) : (
                    <Upload className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
                  )}
                  <span>{score.fileName ? 'Open' : 'Open .gp'}</span>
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
                  onClick={() => setShortcutsOpen(true)}
                  title="Keyboard shortcuts (?)"
                  aria-label="Open keyboard shortcuts"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
                >
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={practice.handleToggleUiHidden}
                  title="Hide UI (H)"
                  aria-label="Hide interface"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
                >
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={practice.handleTogglePracticeMode}
                  title={practice.practiceMode ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                  aria-label={practice.practiceMode ? 'Exit fullscreen' : 'Enter fullscreen'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
                >
                  {practice.practiceMode ? (
                    <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </header>
          )}

          {practice.uiHidden && (
            <button
              type="button"
              onClick={practice.handleToggleUiHidden}
              title="Show UI (H)"
              className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0d0f14]/88 px-3 py-1.5 text-xs font-medium text-neutral-100 shadow-lg hover:bg-[#1d2026]"
            >
              <Eye className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
              <span>Show UI (H)</span>
            </button>
          )}

          <main className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
            {score.errorMessage && (
              <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <span>{score.errorMessage}</span>
                <button
                  type="button"
                  onClick={score.dismissError}
                  aria-label="Dismiss error"
                  className="rounded p-0.5 text-rose-200/80 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {score.metadata ? (
              <ScrollingTabCanvas
                stringCount={score.activeStringCount}
                tuning={score.activeTuning}
                onSeekMs={score.handleSeekMs}
                onShiftClickMeasure={(measureIdx) => {
                  const loopStart = useAppStore.getState().loopStartMeasure;
                  if (loopStart === null) {
                    practice.handleSetLoopRange(measureIdx, measureIdx);
                  } else {
                    practice.handleSetLoopRange(
                      Math.min(loopStart, measureIdx),
                      Math.max(loopStart, measureIdx),
                    );
                  }
                }}
              />
            ) : (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#16181c] px-4 py-3">
                <div className="flex items-center gap-3">
                  <Upload className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Drop a Guitar Pro file anywhere to start
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      {ACCEPTED_GP_EXTENSIONS.join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void score.handleLoadDemo()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1d2026] px-3 text-xs font-medium text-neutral-200 transition hover:bg-[#262a33] hover:text-white"
                  >
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>Load Demo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#3b82f6] px-3 text-xs font-semibold text-white transition hover:bg-[#4f8ff7]"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open File</span>
                  </button>
                </div>
              </div>
            )}

            <div className="relative min-h-0 flex-1">
              {!exportStudioOpen && (
                <FretboardScene
                  stringCount={score.activeStringCount}
                  tuning={score.activeTuning}
                  trackName={score.selectedTrack?.name ?? 'Studio Preview'}
                  instrumentFilter={score.instrumentFilter}
                  instrumentModel={player.instrumentModel}
                  onInstrumentModelChange={player.handleInstrumentModelChange}
                  cameraPreset={player.cameraPreset}
                  onCameraPresetChange={player.handleCameraPresetChange}
                  targetFps={player.targetFps}
                  onTargetFpsChange={player.handleTargetFpsChange}
                />
              )}

              <div className="pointer-events-none absolute bottom-3 left-3 z-10">
                <FingerLegend />
              </div>

              {score.metadata && practice.showChords && (
                <div className="pointer-events-none absolute right-3 bottom-3 z-10">
                  <ChordCard chord={practice.currentChord} compact />
                </div>
              )}
            </div>
          </main>

          {!practice.uiHidden && (
            <footer className="shrink-0 border-t border-white/8 bg-[#16181c]">
              {score.metadata && (
                <TimelineBar
                  onSeekMeasure={score.handleSeekMeasure}
                  onSetLoopRange={practice.handleSetLoopRange}
                />
              )}

              <TransportBar
                disabled={!score.canPlay}
                hasExternalAudio={mixer.audioSyncState.enabled}
                onPlayPause={score.handlePlayPause}
                onStop={score.handleStop}
                onToggleLoop={practice.handleToggleLoop}
                onSpeedChange={practice.handleSpeedChange}
                onMetronomeToggle={practice.handleMetronomeToggle}
                onCountInToggle={practice.handleCountInToggle}
                onSpeedTrainerToggle={practice.handleSpeedTrainerToggle}
                onOpenLibrary={player.openLibraryDrawer}
              />
            </footer>
          )}
        </>
      )}

      {practice.showDiagnostics && (
        <div className="fixed right-4 bottom-20 z-40 w-[min(92vw,560px)]">
          <div className="relative">
            <button
              type="button"
              onClick={() => practice.setShowDiagnostics(false)}
              aria-label="Close diagnostics"
              className="absolute top-3 right-3 z-10 rounded-lg bg-slate-800/90 p-1 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <DiagnosticsPanel
              measureCount={score.metadata?.measureCount ?? 0}
              selectedTrackName={score.selectedTrack?.name ?? 'None'}
            />
          </div>
        </div>
      )}

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {!score.isMobile && exportStudioOpen && (
        <Suspense fallback={null}>
          <VideoExportStudioModal
            open={exportStudioOpen}
            onClose={() => setExportStudioOpen(false)}
            stringCount={score.activeStringCount}
            tuning={score.activeTuning}
            trackName={score.selectedTrack?.name ?? 'Guitar'}
            instrumentModel={player.instrumentModel}
            onSeekMeasure={score.handleSeekMeasure}
            onPlayPause={score.handlePlayPause}
            onStop={score.handleStop}
            onCaptureAudioStream={score.handleCaptureAudioStream}
            onExportAudioRangePcm={score.handleExportAudioRangePcm}
          />
        </Suspense>
      )}

      <TuningDrawer
        onTargetTuningChange={tuning.handleTargetTuningChange}
        onTransposeChange={tuning.handleTransposeChange}
        onCapoEnabledChange={tuning.handleCapoEnabledChange}
        onCapoAutoChange={tuning.handleCapoAutoChange}
        onCapoFretChange={tuning.handleCapoFretChange}
        onResetTuning={tuning.handleResetTuning}
      />

      <SettingsDrawer
        onColorThemeChange={player.handleColorThemeChange}
        onToggleDynamicBackground={player.handleToggleDynamicBackground}
      />

      <LibraryDrawer
        open={player.libraryOpen}
        onClose={() => player.setLibraryOpen(false)}
        songHistory={player.songHistory}
        activeSongId={player.activeSongId}
        savedLoops={player.savedLoops}
        audioSync={mixer.audioSyncState}
        onLoadDemo={() => void score.handleLoadDemo()}
        onLoadBuffer={score.handleLoadBuffer}
        onLoadSavedSong={(song) => void score.handleLoadSavedSong(song)}
        onDeleteSavedSong={(id) => void score.handleDeleteSavedSong(id)}
        onSaveCurrentLoop={(label) => void practice.handleSaveCurrentLoop(label)}
        onApplySavedLoop={practice.handleApplySavedLoop}
        onDeleteSavedLoop={(id) => void practice.handleDeleteSavedLoop(id)}
        onLoadExternalAudio={(file) => void mixer.handleLoadExternalAudio(file)}
        onUnloadExternalAudio={mixer.handleUnloadExternalAudio}
        onToggleExternalAudio={mixer.handleToggleExternalAudio}
        onAudioOffsetChange={mixer.handleAudioOffsetChange}
        onAudioVolumeChange={mixer.handleAudioVolumeChange}
      />

      <MixerDrawer
        onSelectTrack={score.handleSelectTrack}
        onToggleMute={mixer.handleToggleMute}
        onToggleSolo={mixer.handleToggleSolo}
        onVolumeChange={mixer.handleVolumeChange}
        onSelectBuiltInSoundFont={mixer.handleSelectBuiltInSoundFont}
        onLoadCustomSoundFont={(file, append) => void mixer.handleLoadCustomSoundFont(file, append)}
        onResetSoundFontLayers={mixer.handleResetSoundFontLayers}
      />
    </div>
  );
}

export default function App() {
  return (
    <PlayerProvider>
      <AppShell />
    </PlayerProvider>
  );
}
