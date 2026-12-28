export interface BuiltInSoundFont {
  id: string;
  name: string;
  shortName: string;
  url: string;
  sizeLabel: string;
  description: string;
}

export const BUILT_IN_SOUNDFONTS: readonly BuiltInSoundFont[] = [
  {
    id: 'generaluser-gs',
    name: 'GeneralUser GS (Standard)',
    shortName: 'GeneralUser',
    url: '/soundfont/default.sf3',
    sizeLabel: '4.1 MB (SF3)',
    description: 'Balanced GeneralUser GS compressed bank for crisp desktop & web playback',
  },
  {
    id: 'sonivox',
    name: 'Sonivox GM (Mobile Lite)',
    shortName: 'Sonivox Lite',
    url: '/soundfont/sonivox.sf3',
    sizeLabel: '0.95 MB (SF3)',
    description: 'Ultra-lightweight compressed GM bank ideal for fast mobile loading',
  },
] as const;

export const DEFAULT_SOUNDFONT = BUILT_IN_SOUNDFONTS[0]!;

export const ACCEPTED_SOUNDFONT_EXTENSIONS = ['.sf2', '.sf3'] as const;

export function isSupportedSoundFontFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ACCEPTED_SOUNDFONT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
