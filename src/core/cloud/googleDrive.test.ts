import { describe, expect, it } from 'vitest';
import { extractDriveFolderId, formatDriveFileSize, isSupportedGuitarProFile } from './googleDrive';

describe('googleDrive cloud helpers', () => {
  it('extracts folder ID from raw IDs and full Drive share URLs', () => {
    expect(extractDriveFolderId('1LlFojZi5p8RMs-JsyytzKtb39OnmLHU-')).toBe(
      '1LlFojZi5p8RMs-JsyytzKtb39OnmLHU-',
    );
    expect(
      extractDriveFolderId(
        'https://drive.google.com/drive/folders/1LlFojZi5p8RMs-JsyytzKtb39OnmLHU-?usp=sharing',
      ),
    ).toBe('1LlFojZi5p8RMs-JsyytzKtb39OnmLHU-');
    expect(
      extractDriveFolderId('https://drive.google.com/open?id=1LlFojZi5p8RMs-JsyytzKtb39OnmLHU-'),
    ).toBe('1LlFojZi5p8RMs-JsyytzKtb39OnmLHU-');
  });

  it('filters supported Guitar Pro file extensions case-insensitively', () => {
    expect(isSupportedGuitarProFile('Polyphia - Playing God.gp5')).toBe(true);
    expect(isSupportedGuitarProFile('Metallica.GP')).toBe(true);
    expect(isSupportedGuitarProFile('Track.gpx')).toBe(true);
    expect(isSupportedGuitarProFile('notes.txt')).toBe(false);
    expect(isSupportedGuitarProFile('audio.mp3')).toBe(false);
  });

  it('formats file sizes cleanly', () => {
    expect(formatDriveFileSize(0)).toBe('');
    expect(formatDriveFileSize(512)).toBe('512 B');
    expect(formatDriveFileSize(46080)).toBe('45 KB');
    expect(formatDriveFileSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });
});
