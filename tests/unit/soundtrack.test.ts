import { describe, expect, it } from 'vitest';
import music from '../../data/music.json';
import { nextBar, SceneDirector, type Moment } from '../../src/audio/soundtrack';

const still: Moment = { menu: false, riding: false, barrel: false, fallen: false, height: 0, combo: 1 };
const play = (d: SceneDirector, seconds: number, m: Partial<Moment>) => {
  for (let t = 0; t < seconds; t += 1 / 60) d.step({ ...still, ...m }, 1 / 60);
  return d.scene;
};

describe('choice of music', () => {
  it('follows the player from the menu to a climax and back', () => {
    const d = new SceneDirector();
    expect(play(d, 1, { menu: true, riding: true, height: 9 })).toBe('menu');
    expect(play(d, 8, {})).toBe('cruise');
    expect(play(d, 3, { riding: true, height: 3 })).toBe('ride');
    expect(play(d, 1, { riding: true, height: 3, combo: 4 })).toBe('peak');
    expect(play(d, 16, { riding: true, height: 3 })).toBe('ride');
    expect(play(d, 9, {})).toBe('cruise');
  });
  it('is not interrupted by the way to the next wave', () => {
    const d = new SceneDirector();
    play(d, 8, {});
    play(d, 8, { riding: true, height: 3 });
    expect(play(d, 5, {})).toBe('ride');
    expect(play(d, 5, { combo: 3 })).toBe('ride');
  });
  it('greets a giant wave and a barrel, but does not play the climax for ever', () => {
    for (const m of [{ height: 9 }, { height: 3, barrel: true }]) {
      const d = new SceneDirector();
      play(d, 8, {});
      expect(play(d, 2, { riding: true, ...m })).toBe('peak');
      expect(play(d, 52, { riding: true, ...m })).toBe('ride');
    }
  });
  it('ends the climax with a fall', () => {
    const d = new SceneDirector();
    play(d, 8, {});
    play(d, 7, { riding: true, height: 9 });
    expect(play(d, 9, { fallen: true })).toBe('cruise');
  });
});

describe('bars', () => {
  it.each(Object.entries(music))('of %s are in order and about as long as each other', (_, bars) => {
    for (let i = 1; i < bars.length; i++) {
      expect(bars[i] - bars[i - 1]).toBeGreaterThan(1.75);
      expect(bars[i] - bars[i - 1]).toBeLessThan(2.05);
    }
  });
  it('gives the next one', () => {
    expect(nextBar('wave', 26)).toBe(26.16);
    expect(nextBar('wave', 9999)).toBe(9999);
  });
});
