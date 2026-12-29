export type ColorThemeId =
  'crimson-studio' | 'cobalt-pro' | 'emerald-neon' | 'violet-synth' | 'amber-classic';

export interface ColorTheme {
  id: ColorThemeId;
  name: string;
  tagline: string;
  swatches: readonly [string, string, string];
  fretted: string;
  frettedText: string;
  frettedBorder: string;
  stringCore: string;
  openString: string;
  openStringCore: string;
  bend: string;
  bendText: string;
  legato: string;
  legatoText: string;
  slide: string;
  slideText: string;
  vibrato: string;
  harmonic: string;
  palmMute: string;
  muted: string;
  ghost: string;
  cometHalo: string;
  cometLeap: string;
  editorialEnd: string;
}

export const COLOR_THEMES: readonly ColorTheme[] = [
  {
    id: 'crimson-studio',
    name: 'Crimson Studio',
    tagline: 'Alto contraste en carmesí + esmeralda',
    swatches: ['#f43f5e', '#10b981', '#38bdf8'],
    fretted: '#f43f5e',
    frettedText: '#ffffff',
    frettedBorder: '#fff1f2',
    stringCore: '#fff1f2',
    openString: '#10b981',
    openStringCore: '#d1fae5',
    bend: '#f59e0b',
    bendText: '#09090b',
    legato: '#38bdf8',
    legatoText: '#e0f2fe',
    slide: '#a855f7',
    slideText: '#f3e8ff',
    vibrato: '#34d399',
    harmonic: '#38bdf8',
    palmMute: '#8b5cf6',
    muted: '#64748b',
    ghost: '#fb7185',
    cometHalo: '#fb7185',
    cometLeap: '#fda4af',
    editorialEnd: '#fb7185',
  },
  {
    id: 'cobalt-pro',
    name: 'Cobalt Electric',
    tagline: 'Azul eléctrico intenso + coral',
    swatches: ['#3b82f6', '#f43f5e', '#fbbf24'],
    fretted: '#2563eb',
    frettedText: '#ffffff',
    frettedBorder: '#eff6ff',
    stringCore: '#eff6ff',
    openString: '#f43f5e',
    openStringCore: '#ffe4e6',
    bend: '#fbbf24',
    bendText: '#09090b',
    legato: '#22d3ee',
    legatoText: '#cffafe',
    slide: '#e879f9',
    slideText: '#fae8ff',
    vibrato: '#34d399',
    harmonic: '#67e8f9',
    palmMute: '#6366f1',
    muted: '#64748b',
    ghost: '#60a5fa',
    cometHalo: '#60a5fa',
    cometLeap: '#93c5fd',
    editorialEnd: '#38bdf8',
  },
  {
    id: 'emerald-neon',
    name: 'Emerald Pulse',
    tagline: 'Esmeralda vivo + magenta vibrante',
    swatches: ['#10b981', '#ec4899', '#fbbf24'],
    fretted: '#10b981',
    frettedText: '#04120c',
    frettedBorder: '#ecfdf5',
    stringCore: '#ecfdf5',
    openString: '#ec4899',
    openStringCore: '#fce7f3',
    bend: '#fbbf24',
    bendText: '#09090b',
    legato: '#38bdf8',
    legatoText: '#e0f2fe',
    slide: '#fb923c',
    slideText: '#ffedd5',
    vibrato: '#6ee7b7',
    harmonic: '#67e8f9',
    palmMute: '#818cf8',
    muted: '#64748b',
    ghost: '#34d399',
    cometHalo: '#34d399',
    cometLeap: '#6ee7b7',
    editorialEnd: '#34d399',
  },
  {
    id: 'violet-synth',
    name: 'Violet Synth',
    tagline: 'Violeta profundo + menta + cian',
    swatches: ['#8b5cf6', '#10b981', '#22d3ee'],
    fretted: '#7c3aed',
    frettedText: '#ffffff',
    frettedBorder: '#f5f3ff',
    stringCore: '#f5f3ff',
    openString: '#10b981',
    openStringCore: '#d1fae5',
    bend: '#fbbf24',
    bendText: '#09090b',
    legato: '#22d3ee',
    legatoText: '#cffafe',
    slide: '#f43f5e',
    slideText: '#ffe4e6',
    vibrato: '#34d399',
    harmonic: '#38bdf8',
    palmMute: '#6366f1',
    muted: '#64748b',
    ghost: '#a78bfa',
    cometHalo: '#a78bfa',
    cometLeap: '#c4b5fd',
    editorialEnd: '#c084fc',
  },
  {
    id: 'amber-classic',
    name: 'Original (Amber)',
    tagline: 'Paleta clásica original de Fretz',
    swatches: ['#f59e0b', '#ef4444', '#38bdf8'],
    fretted: '#f59e0b',
    frettedText: '#09090b',
    frettedBorder: '#fef3c7',
    stringCore: '#fff7ed',
    openString: '#ef4444',
    openStringCore: '#fee2e2',
    bend: '#f97316',
    bendText: '#09090b',
    legato: '#38bdf8',
    legatoText: '#e0f2fe',
    slide: '#fb923c',
    slideText: '#ffedd5',
    vibrato: '#34d399',
    harmonic: '#67e8f9',
    palmMute: '#818cf8',
    muted: '#f43f5e',
    ghost: '#fbbf24',
    cometHalo: '#fde68a',
    cometLeap: '#fef08a',
    editorialEnd: '#fbbf24',
  },
] as const;

export const DEFAULT_COLOR_THEME_ID: ColorThemeId = 'crimson-studio';

export function getColorThemeById(id: string | null | undefined): ColorTheme {
  return COLOR_THEMES.find((t) => t.id === id) ?? COLOR_THEMES[0]!;
}
