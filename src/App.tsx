import { Suspense, lazy, useRef, useState } from 'react';
import { Eye, Upload, X } from 'lucide-react';
import { DiagnosticsPanel } from './components/controls/DiagnosticsPanel';
import { LibraryDrawer } from './components/controls/LibraryDrawer';
import { MixerDrawer } from './components/controls/MixerDrawer';
import { SettingsDrawer } from './components/controls/SettingsDrawer';
import { ShortcutsModal } from './components/controls/ShortcutsModal';
import { AppHeader } from './components/layout/AppHeader';
import { MobileStudioShell } from './components/mobile/MobileStudioShell';
import { ACCEPTED_SOUNDFONT_EXTENSIONS } from './core/engine/soundFonts';
import { findTuningPresetById } from './core/music/TuningRemapper';
import { useStudioKeyboardShortcuts } from './hooks/useStudioKeyboardShortcuts';
import { PlayerProvider } from './modules/player/PlayerProvider';
import { PlayerWorkspace } from './modules/player/PlayerWorkspace';
import { useMixerAndAudio } from './modules/player/hooks/useMixerAndAudio';
import { ACCEPTED_GP_EXTENSIONS, useScoreEngine } from './modules/player/hooks/useScoreEngine';
import { usePlayerContext } from './modules/player/playerContext';
import { TrainerWorkspace } from './modules/trainer/TrainerWorkspace';
import { TuningDrawer } from './modules/trainer/components/TuningDrawer';
import { usePracticeSession } from './modules/trainer/hooks/usePracticeSession';
import { useTuningAndCapo } from './modules/trainer/hooks/useTuningAndCapo';
import { useAppStore } from './store/useAppStore';

const StudioWorkspace = lazy(() =>
  import('./modules/studio/StudioWorkspace').then((m) => ({
    default: m.StudioWorkspace,
  })),
);

function AppShell() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const customSfInputRef = useRef<HTMLInputElement>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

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

  const activeModule = useAppStore((s) => s.activeModule);
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const targetTuningPresetId = useAppStore((s) => s.targetTuningPresetId);
  const transposeSemitones = useAppStore((s) => s.transposeSemitones);
  const capoFret = useAppStore((s) => s.capoFret);
  const setTuningOpen = useAppStore((s) => s.setTuningOpen);

  const mobileTuningBadge = (() => {
    const preset = targetTuningPresetId ? findTuningPresetById(targetTuningPresetId) : null;
    const parts: string[] = [];
    if (preset) parts.push(preset.shortLabel);
    if (transposeSemitones !== 0) {
      parts.push(`${transposeSemitones > 0 ? '+' : ''}${transposeSemitones} st`);
    }
    if (capoFret > 0) parts.push(`Capo ${capoFret}`);
    return parts.length > 0 ? parts.join(' · ') : null;
  })();

  const sharedWorkspaceProps = {
    metadata: score.metadata,
    errorMessage: score.errorMessage,
    onDismissError: score.dismissError,
    activeStringCount: score.activeStringCount,
    activeTuning: score.activeTuning,
    selectedTrackName: score.selectedTrack?.name ?? 'Studio Preview',
    instrumentFilter: score.instrumentFilter,
    instrumentModel: player.instrumentModel,
    onInstrumentModelChange: player.handleInstrumentModelChange,
    cameraPreset: player.cameraPreset,
    onCameraPresetChange: player.handleCameraPresetChange,
    targetFps: player.targetFps,
    onTargetFpsChange: player.handleTargetFpsChange,
    canPlay: score.canPlay,
    hasExternalAudio: mixer.audioSyncState.enabled,
    uiHidden: practice.uiHidden,
    onOpenFile: () => fileInputRef.current?.click(),
    onLoadDemo: () => void score.handleLoadDemo(),
    onPlayPause: score.handlePlayPause,
    onStop: score.handleStop,
    onSeekMeasure: score.handleSeekMeasure,
    onSeekMs: score.handleSeekMs,
    onSetLoopRange: practice.handleSetLoopRange,
    onOpenLibrary: player.openLibraryDrawer,
  };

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
          tuningBadgeText={mobileTuningBadge}
          onOpenTuning={() => setTuningOpen(true)}
          onOpenLibrary={player.openLibraryDrawer}
        />
      ) : (
        <>
          {!practice.uiHidden && (
            <AppHeader
              metadata={score.metadata}
              fileName={score.fileName}
              soundFontReady={score.soundFontReady}
              soundFontProgress={score.soundFontProgress}
              tracks={score.tracks}
              selectedTrackIndex={score.selectedTrackIndex}
              practiceMode={practice.practiceMode}
              onSelectTrack={score.handleSelectTrack}
              onOpenLibrary={() => player.setLibraryOpen(true)}
              onOpenFile={() => fileInputRef.current?.click()}
              onOpenShortcuts={() => setShortcutsOpen(true)}
              onToggleUiHidden={practice.handleToggleUiHidden}
              onTogglePracticeMode={practice.handleTogglePracticeMode}
            />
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

          {activeModule === 'player' && <PlayerWorkspace {...sharedWorkspaceProps} />}

          {activeModule === 'trainer' && (
            <TrainerWorkspace
              {...sharedWorkspaceProps}
              currentChord={practice.currentChord}
              showChords={practice.showChords}
              onToggleLoop={practice.handleToggleLoop}
              onSpeedChange={practice.handleSpeedChange}
              onMetronomeToggle={practice.handleMetronomeToggle}
              onCountInToggle={practice.handleCountInToggle}
              onSpeedTrainerToggle={practice.handleSpeedTrainerToggle}
            />
          )}

          {activeModule === 'studio' && (
            <Suspense
              fallback={
                <div className="flex flex-1 items-center justify-center bg-[#0c0d11] text-xs text-neutral-400">
                  Loading Video Export Studio...
                </div>
              }
            >
              <StudioWorkspace
                stringCount={score.activeStringCount}
                tuning={score.activeTuning}
                trackName={score.selectedTrack?.name ?? 'Guitar'}
                instrumentModel={player.instrumentModel}
                onExitStudio={() => setActiveModule('player')}
                onSeekMeasure={score.handleSeekMeasure}
                onPlayPause={score.handlePlayPause}
                onStop={score.handleStop}
                onCaptureAudioStream={score.handleCaptureAudioStream}
                onExportAudioRangePcm={score.handleExportAudioRangePcm}
              />
            </Suspense>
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
