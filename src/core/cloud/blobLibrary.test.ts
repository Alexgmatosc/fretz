import { describe, expect, it } from 'vitest';
import { cleanSongFileName, splitSongDisplayName } from './blobLibrary';

describe('blobLibrary helpers', () => {
  it('cleans community version tags while preserving Artist - Title.ext format', () => {
    expect(cleanSongFileName('Arctic Monkeys - Do I Wanna Know (ver 2 by monti_36).gp5')).toBe(
      'Arctic Monkeys - Do I Wanna Know.gp5',
    );
    expect(cleanSongFileName('Metallica - Enter Sandman (ver 5).gp')).toBe(
      'Metallica - Enter Sandman.gp',
    );
    expect(cleanSongFileName('Red Hot Chili Peppers - Californication.GPX')).toBe(
      'Red Hot Chili Peppers - Californication.gpx',
    );
    expect(cleanSongFileName('Tool - Right In Two (ver 2 by Maitinin).gp5')).toBe(
      'Tool - Right In Two.gp5',
    );
  });

  it('splits Artist - Title cleanly for display', () => {
    expect(splitSongDisplayName('Dire Straits - Money For Nothing.gp5')).toEqual({
      artist: 'Dire Straits',
      title: 'Money For Nothing',
    });
    expect(splitSongDisplayName('Untitled.gp')).toEqual({
      artist: '',
      title: 'Untitled',
    });
  });
});
