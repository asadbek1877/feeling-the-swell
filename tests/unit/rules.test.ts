import { describe, expect, it } from 'vitest';
import { Score } from '../../src/game/score';
import { nextWave } from '../../src/ocean/waveWatch';
import { AutoQuality, guessQuality } from '../../src/quality/auto';
import { Game } from './play';

describe('score', () => {
  const land = (over: object) => ({ type: 'land', quality: 'clean', spin: 0, flip: 0, grab: 0, grabKind: 'indy', kicks: 0, hold: 0, air: 2, ...over }) as const;

  it('builds a combo, pays less for repeats and drops it on a fall', () => {
    const s = new Score();
    expect(s.onEvent(land({ spin: 360 }))).toMatchObject({ parts: [{ name: 'spin', n: 360 }], combo: 1 });
    const first = s.onEvent(land({ flip: -1 }))!, again = s.onEvent(land({ flip: -1 }))!;
    expect(first).toMatchObject({ parts: [{ name: 'backflip', n: 1 }], combo: 2 });
    expect(again.combo).toBe(3);
    expect(again.points / 3).toBeLessThan(first.points / 2);
    const total = s.total;
    s.onEvent({ type: 'wipeout', reason: 'landing', height: 3 });
    expect(s.combo).toBe(1);
    expect(s.total).toBe(total);
  });

  it('knows board tricks, grabs and jumps over a wave, and pays the hard ones more', () => {
    const points = (over: object) => new Score().onEvent(land(over))!.points;
    expect(new Score().onEvent(land({ grab: 1, grabKind: 'method', spin: 180, over: true }))!.parts.map((p) => p.name)).toEqual(['over', 'spin', 'method']);
    expect(points({ hold: 0.5 })).toBeGreaterThan(points({ kicks: 1 }));
    expect(points({ kicks: 1 })).toBeGreaterThan(points({ spin: 180 }));
    expect(points({ over: true })).toBeGreaterThan(points({}));
    expect(new Score().onEvent(land({ air: 0.8 }))).toBeNull();
  });

  it('pays for turns on the wave by how hard they are', () => {
    const turn = (kind: 'bottom' | 'carve' | 'snap', power = 1) => new Score().onEvent({ type: 'turn', kind, power })?.points ?? 0;
    expect(turn('bottom')).toBe(0);
    expect(turn('snap')).toBeGreaterThan(turn('carve'));
    expect(turn('snap')).toBeGreaterThan(turn('snap', 0.4));
  });

  it('pays for a long ride, more on a bigger wave', () => {
    const ride = (distance: number, top: number) => new Score().onEvent({ type: 'kickout', seconds: 10, distance, top });
    expect(ride(10, 3)).toBeNull();
    expect(ride(120, 6)!.points).toBeGreaterThan(ride(120, 2)!.points);
  });

  it('ends the combo when time runs out', () => {
    const s = new Score();
    s.onEvent(land({ spin: 180 }));
    s.step(20);
    expect(s.combo).toBe(1);
  });
});

describe('wave watch', () => {
  it('counts down to a wave that really comes', () => {
    const g = new Game(), spot = g.sea.waves.spawner.spots.find((s) => s.id === 'reef')!, here = { x: spot.x, y: 0, z: spot.z };
    let checked = 0;
    for (let t = 60; t < 200 && checked < 3; t += 1) {
      g.sea.setTime(t);
      const r = nextWave(g.sea, here);
      if (!r || r.eta < 5 || r.eta > 12 || r.height < 2) continue;
      checked++;
      let top = 0;
      for (let s = r.eta - 2; s < r.eta + 2; s += 0.1) {
        g.sea.setTime(t + s);
        top = Math.max(top, g.sea.heightAt(here.x, here.z));
      }
      expect(top).toBeGreaterThan(r.height * 0.4);
      t += 10;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('automatic quality', () => {
  const feed = (a: AutoQuality, ms: number, gpu: number, from: 'low' | 'medium' | 'high') => {
    let q = from as string;
    for (let i = 0; i < 12000 / ms; i++) q = a.push(ms, gpu, q as 'low') ?? q;
    return q;
  };
  it('steps down on a slow card, then draws fewer pixels, and does not climb back to what was too much', () => {
    const a = new AutoQuality();
    expect(feed(a, 40, 38, 'high')).toBe('low');
    feed(a, 40, 38, 'low');
    expect(a.scale).toBeLessThan(0.8);
    // The load was somebody else's: full sharpness comes back, step by step.
    for (let i = 0; i < 2; i++) expect(feed(a, 16.6, 4, 'low')).toBe('low');
    expect(a.scale).toBe(1);
  });
  it('gives up a little sharpness before it takes a cheaper preset', () => {
    const a = new AutoQuality();
    let q: 'high' | 'medium' | 'low' | 'ultra' = 'high', at = 1;
    for (let i = 0; i < 400 && q === 'high'; i++) {
      at = a.scale;
      q = a.push(20, 19, q) ?? q;
    }
    expect(at).toBeLessThan(0.9);
    expect(q).toBe('medium');
    expect(a.scale).toBe(1);
  });
  it('leaves quality alone when the tab is throttled but the card is idle', () => {
    expect(feed(new AutoQuality(), 33, 3, 'high')).toBe('high');
    expect(feed(new AutoQuality(), 1000, 3, 'high')).toBe('high');
  });
  it('guesses the first preset from the name of the card', () => {
    expect(guessQuality('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU Direct3D11)')).toBe('high');
    expect(guessQuality('ANGLE (Intel, Intel(R) UHD Graphics Direct3D11)')).toBe('low');
    expect(guessQuality('Mali-G78')).toBe('low');
  });
});
