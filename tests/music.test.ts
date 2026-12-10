import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
const { titleFromPath, shuffled } = await import('../src/engine/music');

describe('music', () => {
  it('turns filenames into titles', () => {
    expect(titleFromPath('../music/03-Drifting_Home.mp3')).toBe('Drifting Home');
    expect(titleFromPath('../music/01 Orbit.MP3')).toBe('Orbit');
    expect(titleFromPath('../music/Space Lullaby.mp3')).toBe('Space Lullaby');
    expect(titleFromPath('../music/2049.mp3')).toBe('2049');
    expect(titleFromPath('../music/12-Baton - Gleam.mp3')).toBe('Baton - Gleam');
    expect(titleFromPath('../music/40-RetroTune - S.T.A.R.D.U.S.T..mp3')).toBe('RetroTune - S.T.A.R.D.U.S.T.');
  });

  it('shuffles every track once and never repeats the last one first', () => {
    const items = ['a', 'b', 'c'];
    for (let i = 0; i < 200; i++) {
      const s = shuffled(items, 'a');
      expect(s.slice().sort()).toEqual(items);
      expect(s[0]).not.toBe('a');
    }
    expect(shuffled(['solo'], 'solo')).toEqual(['solo']);
  });
});
