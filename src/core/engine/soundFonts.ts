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
    id: 'timgm6mb',
    name: 'TimGM6mb Classic',
    shortName: 'TimGM6mb',
    url: '/soundfont/TimGM6mb.sf2',
    sizeLabel: '5.7 MB (SF2)',
    description: 'Warm, punchy classic GM bank — fast loading with distinct rock/clean character',
  },
  {
    id: 'generaluser-gs',
    name: 'GeneralUser GS (Compact)',
    shortName: 'GeneralUser Lite',
    url: '/soundfont/default.sf3',
    sizeLabel: '4.1 MB (SF3)',
    description: 'Compressed GM subset of GeneralUser GS for instant web loading',
  },
  {
    id: 'sonivox',
    name: 'Sonivox GM (Minimal)',
    shortName: 'Sonivox Light',
    url: '/soundfont/sonivox.sf2',
    sizeLabel: '1.3 MB (SF2)',
    description: 'Ultra-lightweight legacy synth bank for fast A/B comparison',
  },
] as const;

export const DEFAULT_SOUNDFONT = BUILT_IN_SOUNDFONTS[0]!;

export const ACCEPTED_SOUNDFONT_EXTENSIONS = ['.sf2', '.sf3'] as const;

export function isSupportedSoundFontFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ACCEPTED_SOUNDFONT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
