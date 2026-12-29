import { describe, expect, it } from 'vitest';
import {
  extractDriveFolderId,
  formatDriveFileSize,
  isSupportedGuitarProFile,
  isValidGuitarProHeader,
  MAX_GP_FILE_BYTES,
} from './googleDrive';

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

  it('validates Guitar Pro magic bytes and enforces 5 MB size cap (#11)', () => {
    expect(MAX_GP_FILE_BYTES).toBe(5 * 1024 * 1024);

    // GP7/GP8 ZIP ("PK\x03\x04")
    expect(isValidGuitarProHeader(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    // GP6 BCFZ / BCFS
    expect(isValidGuitarProHeader(new TextEncoder().encode('BCFZxxxx'))).toBe(true);
    expect(isValidGuitarProHeader(new TextEncoder().encode('BCFSxxxx'))).toBe(true);
    // GP3/GP4/GP5 length-prefixed header
    expect(isValidGuitarProHeader(new TextEncoder().encode('\x18FICHIER GUITAR PRO v5.00'))).toBe(
      true,
    );

    // Reject HTML, PNG, plain text, empty
    expect(isValidGuitarProHeader(new TextEncoder().encode('<!DOCTYPE html>'))).toBe(false);
    expect(isValidGuitarProHeader(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
    expect(isValidGuitarProHeader(new TextEncoder().encode('hello world'))).toBe(false);
    expect(isValidGuitarProHeader(new Uint8Array([]))).toBe(false);
  });
});
