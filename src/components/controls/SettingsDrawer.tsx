import { Check, Palette, Settings, Sparkles, X } from 'lucide-react';
import { COLOR_THEMES, type ColorThemeId } from '../../core/visual/colorThemes';
import { useAppStore } from '../../store/useAppStore';

interface SettingsDrawerProps {
  onColorThemeChange: (themeId: ColorThemeId) => void;
  onToggleDynamicBackground: (enabled: boolean) => void;
}

export function SettingsDrawer({
  onColorThemeChange,
  onToggleDynamicBackground,
}: SettingsDrawerProps) {
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const colorThemeId = useAppStore((s) => s.colorThemeId);
  const dynamicBackgroundEnabled = useAppStore((s) => s.dynamicBackgroundEnabled);
  const showChords = useAppStore((s) => s.showChords);
  const setShowChords = useAppStore((s) => s.setShowChords);
  const showDiagnostics = useAppStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useAppStore((s) => s.setShowDiagnostics);

  if (!settingsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="flex h-full w-full max-w-sm flex-col border-l border-white/8 bg-[#16181c] shadow-2xl"
        role="dialog"
        aria-label="Studio Settings"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-neutral-300" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-white">Configuración</h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings panel"
            className="rounded-md p-1.5 text-neutral-400 transition hover:bg-white/6 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-white/8 overflow-y-auto">
          {/* 1. Color Theme / Palette Selector */}
          <section className="space-y-3 px-5 py-4">
            <div className="flex items-center gap-2">
              <Palette className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
              <div>
                <h3 className="text-xs font-semibold text-white">Paleta de colores</h3>
                <p className="text-[11px] text-neutral-400">
                  Cambia notas, cuerdas, tablatura 2D y estilo del Video Studio en vivo.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {COLOR_THEMES.map((theme) => {
                const active = theme.id === colorThemeId;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onColorThemeChange(theme.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-white/25 bg-white/[0.07] ring-1 ring-white/15'
                        : 'border-white/8 bg-[#111215] hover:border-white/16 hover:bg-[#17191f]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {/* Tri-color palette swatches */}
                      <div className="flex shrink-0 items-center -space-x-1">
                        {theme.swatches.map((hex, idx) => (
                          <span
                            key={`${theme.id}-${idx}`}
                            className="h-5 w-5 rounded-full border-2 border-[#111215] shadow-sm"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">
                          {theme.name}
                        </div>
                        <div className="truncate text-[10.5px] text-neutral-400">
                          {theme.tagline}
                        </div>
                      </div>
                    </div>

                    {active && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[#111215]">
                        <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Quick Visual Preferences */}
          <section className="space-y-3 px-5 py-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-neutral-300" aria-hidden="true" />
              <h3 className="text-xs font-semibold text-white">Visualización</h3>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-neutral-100">Fondo dinámico</div>
                  <div className="text-[11px] text-neutral-400">
                    Reacciona a la dificultad y percusión de la canción.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={dynamicBackgroundEnabled}
                  aria-label="Toggle dynamic background"
                  onClick={() => onToggleDynamicBackground(!dynamicBackgroundEnabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition ${
                    dynamicBackgroundEnabled
                      ? 'border-blue-400/60 bg-blue-500/80'
                      : 'border-white/15 bg-[#111215]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                      dynamicBackgroundEnabled ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-neutral-100">Mostrar acordes</div>
                  <div className="text-[11px] text-neutral-400">
                    Tarjeta flotante con el diagrama del acorde actual.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showChords}
                  aria-label="Toggle chord card"
                  onClick={() => setShowChords(!showChords)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition ${
                    showChords
                      ? 'border-blue-400/60 bg-blue-500/80'
                      : 'border-white/15 bg-[#111215]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                      showChords ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-neutral-100">Panel de diagnóstico</div>
                  <div className="text-[11px] text-neutral-400">
                    Métricas técnicas de sincronización y pista activa.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showDiagnostics}
                  aria-label="Toggle diagnostics panel"
                  onClick={() => setShowDiagnostics(!showDiagnostics)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition ${
                    showDiagnostics
                      ? 'border-blue-400/60 bg-blue-500/80'
                      : 'border-white/15 bg-[#111215]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                      showDiagnostics ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
