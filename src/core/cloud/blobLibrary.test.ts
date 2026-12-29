import { describe, expect, it } from 'vitest';
import {
  cleanSongFileName,
  formatCloudFileSize,
  isSupportedGuitarProFile,
  isValidGuitarProHeader,
  splitSongDisplayName,
} from './blobLibrary';

describe('blobLibrary', () => {
  it('detects supported Guitar Pro extensions', () => {
    expect(isSupportedGuitarProFile('song.gp')).toBe(true);
    expect(isSupportedGuitarProFile('song.GP5')).toBe(true);
    expect(isSupportedGuitarProFile('song.gpx')).toBe(true);
    expect(isSupportedGuitarProFile('song.mp3')).toBe(false);
    expect(isSupportedGuitarProFile('notes.txt')).toBe(false);
  });

  it('validates Guitar Pro magic headers', () => {
    // ZIP / GP7+
    expect(isValidGuitarProHeader(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    // BCFZ / GP6
    expect(isValidGuitarProHeader(new Uint8Array([0x42, 0x43, 0x46, 0x5a]))).toBe(true);
    // GP5 header
    const gp5 = new TextEncoder().encode('\x18FICHIER GUITAR PRO v5.00');
    expect(isValidGuitarProHeader(gp5)).toBe(true);
    // Invalid HTML / random bytes
    const html = new TextEncoder().encode('<!DOCTYPE html><html></html>');
    expect(isValidGuitarProHeader(html)).toBe(false);
    expect(isValidGuitarProHeader(new Uint8Array([1, 2]))).toBe(false);
  });

  it('formats cloud file sizes', () => {
    expect(formatCloudFileSize(0)).toBe('—');
    expect(formatCloudFileSize(512)).toBe('512 B');
    expect(formatCloudFileSize(4096)).toBe('4 KB');
    expect(formatCloudFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });

  it('cleans and splits song display names', () => {
    expect(cleanSongFileName('Daft Punk - Get Lucky (ver 2 by user).gp5')).toBe(
      'Daft Punk - Get Lucky.gp5',
    );
    expect(splitSongDisplayName('Daft Punk - Get Lucky.gp5')).toEqual({
      artist: 'Daft Punk',
      title: 'Get Lucky',
    });
  });
});
