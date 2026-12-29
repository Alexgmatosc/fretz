import { Suspense, lazy, useRef } from 'react';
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
import { findTuningPresetById } from './core/music/TuningRemapper';
import { ACCEPTED_SOUNDFONT_EXTENSIONS } from './core/engine/soundFonts';
import { ACCEPTED_GP_EXTENSIONS, useFretzStudio } from './hooks/useFretzStudio';
import { useAppStore } from './store/useAppStore';

const VideoExportStudioModal = lazy(() =>
  import('./components/export/VideoExportStudioModal').then((m) => ({
    default: m.VideoExportStudioModal,
  })),
);

export default function App() {
  const alphaTabHostRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const customSfInputRef = useRef<HTMLInputElement>(null);
  const studio = useFretzStudio(alphaTabHostRef);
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
      onDrop={studio.handleDrop}
      onDragOver={studio.handleDragOver}
      onDragLeave={studio.handleDragLeave}
    >
      {/* Offscreen host container required by alphaTab Web API */}
      <div
        ref={alphaTabHostRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 -left-[9999px] h-px w-px overflow-hidden opacity-0"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_GP_EXTENSIONS.join(',')}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void studio.handleLoadFile(file);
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
          if (file) void studio.handleLoadCustomSoundFont(file, false);
          event.target.value = '';
        }}
      />

      {/* Full-screen Drag & Drop overlay */}
      {studio.isDragging && (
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
      {studio.isMobile ? (
        <MobileStudioShell
          activeStringCount={studio.activeStringCount}
          activeTuning={studio.activeTuning}
          selectedTrackName={studio.selectedTrack?.name ?? 'Studio Preview'}
          instrumentFilter={studio.instrumentFilter}
          instrumentModel={studio.instrumentModel}
          onInstrumentModelChange={studio.handleInstrumentModelChange}
          cameraPreset={studio.cameraPreset}
          onCameraPresetChange={studio.handleCameraPresetChange}
          targetFps={studio.targetFps}
          onTargetFpsChange={studio.handleTargetFpsChange}
          canPlay={studio.canPlay}
          hasExternalAudio={studio.audioSyncState.enabled}
          fallbackSynthEnabled={studio.fallbackSynthEnabled}
          fallbackAutoEnabled={studio.fallbackAutoEnabled}
          onToggleFallbackSynth={studio.handleToggleFallbackSynth}
          onOpenFile={() => fileInputRef.current?.click()}
          onLoadDemo={() => void studio.handleLoadDemo()}
          onSelectTrack={studio.handleSelectTrack}
          onPlayPause={studio.handlePlayPause}
          onStop={studio.handleStop}
          onToggleLoop={studio.handleToggleLoop}
          onSpeedChange={studio.handleSpeedChange}
          onMetronomeToggle={studio.handleMetronomeToggle}
          onCountInToggle={studio.handleCountInToggle}
          onSeekMeasure={studio.handleSeekMeasure}
          onSetLoopRange={studio.handleSetLoopRange}
          tuningBadgeText={hasTuningBadge ? tuningBadgeText : null}
          onOpenTuning={() => setTuningOpen(true)}
          onOpenLibrary={studio.openLibraryDrawer}
        />
      ) : (
        <>
          {/* Sleek 44px Top Studio Bar (stays visible in fullscreen unless UI is explicitly hidden) */}
          {!studio.uiHidden && (
            <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#16181c] px-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/8 text-white">
                    <Guitar className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <h1 className="text-sm font-semibold tracking-tight text-white">Fretz</h1>
                </div>

                {studio.metadata && (
                  <>
                    <span className="h-4 w-px bg-white/10" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => studio.setLibraryOpen(true)}
                      className="flex min-w-0 items-baseline gap-1.5 rounded px-1.5 py-0.5 text-left transition hover:bg-white/6"
                      title="Open song library"
                    >
                      <span className="truncate text-xs font-medium text-neutral-100">
                        {studio.metadata.title}
                      </span>
                      {studio.metadata.artist && (
                        <span className="hidden truncate text-[11px] text-neutral-500 md:inline">
                          — {studio.metadata.artist}
                        </span>
                      )}
                    </button>
                  </>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {!studio.soundFontReady && (
                  <span className="hidden items-center gap-1.5 font-mono text-[10px] text-neutral-400 sm:inline-flex">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                    <span>Audio {studio.soundFontProgress}%</span>
                  </span>
                )}

                {studio.tracks.length > 0 && (
                  <select
                    aria-label="Active track"
                    value={studio.selectedTrackIndex}
                    onChange={(e) => studio.handleSelectTrack(Number(e.target.value))}
                    className="h-7 max-w-[200px] truncate rounded-md border border-white/10 bg-[#111215] px-2.5 text-xs font-medium text-neutral-100 transition focus:border-[#3b82f6] focus:outline-none"
                  >
                    {studio.tracks.map((track) => (
                      <option key={track.index} value={track.index} className="bg-[#16181c]">
                        {track.name} ({track.stringCount} str)
                      </option>
                    ))}
                  </select>
                )}

                {studio.metadata && hasTuningBadge && (
                  <button
                    type="button"
                    onClick={() => setTuningOpen(true)}
                    title="Open Tuning, Pitch & Capo panel"
                    className="inline-flex h-7 items-center rounded-md border border-sky-400/35 bg-sky-500/15 px-2 font-mono text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
                  >
                    {tuningBadgeText}
                  </button>
                )}

                {studio.metadata && (
                  <button
                    type="button"
                    onClick={() => studio.setExportStudioOpen(true)}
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
                  {studio.fileName ? (
                    <FileMusic className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
                  ) : (
                    <Upload className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
                  )}
                  <span>{studio.fileName ? 'Open' : 'Open .gp'}</span>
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
                  onClick={() => studio.setShortcutsOpen(true)}
                  title="Keyboard shortcuts (?)"
                  aria-label="Open keyboard shortcuts"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
                >
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={studio.handleToggleUiHidden}
                  title="Hide UI (H)"
                  aria-label="Hide interface"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
                >
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={studio.handleTogglePracticeMode}
                  title={studio.practiceMode ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                  aria-label={studio.practiceMode ? 'Exit fullscreen' : 'Enter fullscreen'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/8 bg-[#111215] text-neutral-400 transition hover:bg-[#1d2026] hover:text-white"
                >
                  {studio.practiceMode ? (
                    <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </header>
          )}

          {studio.uiHidden && (
            <button
              type="button"
              onClick={studio.handleToggleUiHidden}
              title="Show UI (H)"
              className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0d0f14]/88 px-3 py-1.5 text-xs font-medium text-neutral-100 shadow-lg hover:bg-[#1d2026]"
            >
              <Eye className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />
              <span>Show UI (H)</span>
            </button>
          )}

          <main className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
            {studio.errorMessage && (
              <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <span>{studio.errorMessage}</span>
                <button
                  type="button"
                  onClick={studio.dismissError}
                  aria-label="Dismiss error"
                  className="rounded p-0.5 text-rose-200/80 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {studio.metadata ? (
              <ScrollingTabCanvas
                stringCount={studio.activeStringCount}
                tuning={studio.activeTuning}
                onSeekMs={studio.handleSeekMs}
                onShiftClickMeasure={(measureIdx) => {
                  const loopStart = useAppStore.getState().loopStartMeasure;
                  if (loopStart === null) {
                    studio.handleSetLoopRange(measureIdx, measureIdx);
                  } else {
                    studio.handleSetLoopRange(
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
                    onClick={() => void studio.handleLoadDemo()}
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
              {!studio.exportStudioOpen && (
                <FretboardScene
                  stringCount={studio.activeStringCount}
                  tuning={studio.activeTuning}
                  trackName={studio.selectedTrack?.name ?? 'Studio Preview'}
                  instrumentFilter={studio.instrumentFilter}
                  instrumentModel={studio.instrumentModel}
                  onInstrumentModelChange={studio.handleInstrumentModelChange}
                  cameraPreset={studio.cameraPreset}
                  onCameraPresetChange={studio.handleCameraPresetChange}
                  targetFps={studio.targetFps}
                  onTargetFpsChange={studio.handleTargetFpsChange}
                />
              )}

              <div className="pointer-events-none absolute bottom-3 left-3 z-10">
                <FingerLegend />
              </div>

              {studio.metadata && studio.showChords && (
                <div className="pointer-events-none absolute right-3 bottom-3 z-10">
                  <ChordCard chord={studio.currentChord} compact />
                </div>
              )}
            </div>
          </main>

          {!studio.uiHidden && (
            <footer className="shrink-0 border-t border-white/8 bg-[#16181c]">
              {studio.metadata && (
                <TimelineBar
                  onSeekMeasure={studio.handleSeekMeasure}
                  onSetLoopRange={studio.handleSetLoopRange}
                />
              )}

              <TransportBar
                disabled={!studio.canPlay}
                hasExternalAudio={studio.audioSyncState.enabled}
                onPlayPause={studio.handlePlayPause}
                onStop={studio.handleStop}
                onToggleLoop={studio.handleToggleLoop}
                onSpeedChange={studio.handleSpeedChange}
                onMetronomeToggle={studio.handleMetronomeToggle}
                onCountInToggle={studio.handleCountInToggle}
                onSpeedTrainerToggle={studio.handleSpeedTrainerToggle}
                onOpenLibrary={studio.openLibraryDrawer}
              />
            </footer>
          )}
        </>
      )}

      {studio.showDiagnostics && (
        <div className="fixed right-4 bottom-20 z-40 w-[min(92vw,560px)]">
          <div className="relative">
            <button
              type="button"
              onClick={() => studio.setShowDiagnostics(false)}
              aria-label="Close diagnostics"
              className="absolute top-3 right-3 z-10 rounded-lg bg-slate-800/90 p-1 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <DiagnosticsPanel
              measureCount={studio.metadata?.measureCount ?? 0}
              selectedTrackName={studio.selectedTrack?.name ?? 'None'}
            />
          </div>
        </div>
      )}

      <ShortcutsModal open={studio.shortcutsOpen} onClose={() => studio.setShortcutsOpen(false)} />

      {!studio.isMobile && studio.exportStudioOpen && (
        <Suspense fallback={null}>
          <VideoExportStudioModal
            open={studio.exportStudioOpen}
            onClose={() => studio.setExportStudioOpen(false)}
            stringCount={studio.activeStringCount}
            tuning={studio.activeTuning}
            trackName={studio.selectedTrack?.name ?? 'Guitar'}
            instrumentModel={studio.instrumentModel}
            onSeekMeasure={studio.handleSeekMeasure}
            onPlayPause={studio.handlePlayPause}
            onStop={studio.handleStop}
            onCaptureAudioStream={studio.handleCaptureAudioStream}
            onExportAudioRangePcm={studio.handleExportAudioRangePcm}
          />
        </Suspense>
      )}

      <TuningDrawer
        onTargetTuningChange={studio.handleTargetTuningChange}
        onTransposeChange={studio.handleTransposeChange}
        onCapoEnabledChange={studio.handleCapoEnabledChange}
        onCapoAutoChange={studio.handleCapoAutoChange}
        onCapoFretChange={studio.handleCapoFretChange}
        onResetTuning={studio.handleResetTuning}
      />

      <SettingsDrawer
        onColorThemeChange={studio.handleColorThemeChange}
        onToggleDynamicBackground={studio.handleToggleDynamicBackground}
      />

      <LibraryDrawer
        open={studio.libraryOpen}
        onClose={() => studio.setLibraryOpen(false)}
        songHistory={studio.songHistory}
        activeSongId={studio.activeSongId}
        savedLoops={studio.savedLoops}
        audioSync={studio.audioSyncState}
        onLoadDemo={() => void studio.handleLoadDemo()}
        onLoadBuffer={studio.handleLoadBuffer}
        onLoadSavedSong={(song) => void studio.handleLoadSavedSong(song)}
        onDeleteSavedSong={(id) => void studio.handleDeleteSavedSong(id)}
        onSaveCurrentLoop={(label) => void studio.handleSaveCurrentLoop(label)}
        onApplySavedLoop={studio.handleApplySavedLoop}
        onDeleteSavedLoop={(id) => void studio.handleDeleteSavedLoop(id)}
        onLoadExternalAudio={(file) => void studio.handleLoadExternalAudio(file)}
        onUnloadExternalAudio={studio.handleUnloadExternalAudio}
        onToggleExternalAudio={studio.handleToggleExternalAudio}
        onAudioOffsetChange={studio.handleAudioOffsetChange}
        onAudioVolumeChange={studio.handleAudioVolumeChange}
      />

      <MixerDrawer
        onSelectTrack={studio.handleSelectTrack}
        onToggleMute={studio.handleToggleMute}
        onToggleSolo={studio.handleToggleSolo}
        onVolumeChange={studio.handleVolumeChange}
        onSelectBuiltInSoundFont={studio.handleSelectBuiltInSoundFont}
        onLoadCustomSoundFont={(file, append) =>
          void studio.handleLoadCustomSoundFont(file, append)
        }
        onResetSoundFontLayers={studio.handleResetSoundFontLayers}
      />
    </div>
  );
}
