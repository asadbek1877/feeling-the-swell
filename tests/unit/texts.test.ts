import { describe, expect, it } from 'vitest';
import * as strings from '../../src/i18n/strings';
import { OceanSimulation } from '../../src/ocean/oceanSimulation';
import { findLineUp } from '../../src/game/lineUp';
import { Game } from './play';

const { en, ru } = strings as unknown as Record<'en' | 'ru', Record<string, string>>;
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();

describe('texts', () => {
  it('are complete in both languages, with the same places to fill in', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en)) {
      expect(en[k].trim(), k).not.toBe('');
      expect(holes(ru[k]), k).toBe(holes(en[k]));
    }
  });
  it('are written in their own alphabet', () => {
    for (const [k, v] of Object.entries(en)) expect(v, k).not.toMatch(/[\u0400-\u04ff]/);
    for (const [k, v] of Object.entries(ru)) if (/[a-z]{3}/i.test(v.replace(/\{\w+\}/g, ''))) expect(v, k).toMatch(/[\u0400-\u04ff]|FPS|Shift|Space/);
  });
});

describe('line-up', () => {
  it('always finds a place in deep water with a good wave on its way', () => {
    const g = new Game(), sea: OceanSimulation = g.sea;
    for (let t = 100; t < 1000; t += 45) {
      sea.setTime(t);
      const place = findLineUp(sea, { x: 160, z: 0 });
      expect(place, `t = ${t}`).not.toBeNull();
      expect(sea.map.height(place!.x, place!.z)).toBeLessThan(-3);
      const p = g.at(place!.x, place!.z).player.pose.position;
      expect(Math.hypot(p.x - place!.x, p.z - place!.z)).toBeLessThan(8); // the swell carries whoever floats on it
    }
  });

  it('gives time to look round before the first wave falls on the player', () => {
    let falls = 0;
    for (let t = 100; t < 1100; t += 15) {
      const g = new Game(t), p = findLineUp(g.sea, { x: 160, z: 0 })!;
      if (g.at(p.x, p.z).play(3, () => ({ moveX: p.dirX, moveZ: p.dirZ })).has('wipeout')) falls++;
    }
    expect(falls).toBe(0);
  });
});
