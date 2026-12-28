import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultOcean, SIDE_SWELL, SPOTS } from '../../src/ocean/config';
import { OceanSimulation } from '../../src/ocean/oceanSimulation';
import { lifeStage, MAX_WAVES, WaveManager } from '../../src/ocean/waveManager';
import { WaveSpawner } from '../../src/ocean/waveSpawner';
import { WorldMap } from '../../src/world/worldMap';

const file = readFileSync('public/world/world.bin');
const map = new WorldMap(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const make = () => new OceanSimulation(map, defaultOcean(), new WaveSpawner(SPOTS));

describe('wave spawner', () => {
  it('always gives the same waves for the same time', () => {
    const ids = (t: number) => new WaveSpawner(SPOTS).active(t).map((w) => [w.id, w.height, w.breakTime]);
    expect(ids(500)).toEqual(ids(500));
    expect(ids(500)).not.toEqual(ids(900));
  });

  it('gives every spot sets of its own size, with calm between them', () => {
    const spawner = new WaveSpawner(SPOTS);
    SPOTS.forEach((spot, s) => {
      const heights: number[] = [];
      for (let k = 0; k < 20; k++) {
        const set = spawner.set(spot, s, k);
        expect(set.length).toBeGreaterThanOrEqual(spot.set[0]);
        expect(set.length).toBeLessThanOrEqual(spot.set[1]);
        heights.push(...set.map((w) => w.height));
      }
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(spot.height[0]);
      expect(Math.max(...heights)).toBeLessThanOrEqual(spot.height[1]);
      expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan((spot.height[1] - spot.height[0]) * 0.4);
    });
  });

  it('fits the shader table, and no wave appears or vanishes at once', () => {
    const spawner = new WaveSpawner(SPOTS), manager = new WaveManager(spawner);
    let last = new Map<number, number>();
    for (let t = 60; t < 660; t += 0.1) {
      expect(spawner.active(t).length).toBeLessThan(MAX_WAVES);
      const now = new Map(manager.update(t).map((s) => [s.wave.id, s.amp]));
      for (const [id, amp] of last) expect(Math.abs((now.get(id) ?? 0) - amp)).toBeLessThan(0.2);
      last = now;
    }
  }, 20_000);

  it('lets a wave approach, break, roll on and leave foam, in this order', () => {
    const spawner = new WaveSpawner(SPOTS), manager = new WaveManager(spawner);
    const wave = spawner.set(SPOTS.find((s) => s.id === 'reef')!, 2, 3)[0];
    const seen: string[] = [];
    for (let t = wave.start; t < wave.end; t += 0.5) {
      const stage = lifeStage(manager.stateOf(wave, t));
      if (seen.at(-1) !== stage) seen.push(stage);
    }
    expect(seen).toEqual(['approaching', 'breaking', 'rolling', 'foam']);
  });
});

describe('ocean surface', () => {
  const sea = make();

  it('has derivatives that match finite differences', () => {
    const e = 1e-3;
    let worst = 0;
    for (const t of [70, 133, 260]) {
      sea.setTime(t);
      const waves = [...sea.waves.states].filter((w) => w.amp > 0.5);
      for (const w of waves) for (let i = 0; i < 60; i++) {
        const { x, z } = sea.restOn(w, (Math.sin(i * 7.3) * w.wave.halfWidth) * 0.9, -5 + (i % 17) * 0.5);
        const white = sea.sample(x, z);
        if (white.white > 0) continue; // the lumps of the foam have no derivative
        const p = sea.sample(x, z), a = sea.displace(x + e, z), b = sea.displace(x, z + e);
        for (const k of ['x', 'y', 'z'] as const) {
          worst = Math.max(worst, Math.abs((a[k] - p.position[k]) / e - p.tangentX[k]), Math.abs((b[k] - p.position[k]) / e - p.tangentZ[k]));
        }
      }
    }
    // The largest errors are in water a metre deep, where the slope of the ground is left out.
    expect(worst).toBeLessThan(0.11);
  });

  it('gives the velocity of the surface', () => {
    const t = 133, e = 1e-3;
    sea.setTime(t);
    const w = sea.waves.states.reduce((a, b) => (b.amp > a.amp ? b : a));
    for (let xi = -2; xi < 2; xi += 0.3) {
      const { x, z } = sea.restOn(w, w.wave.peak + 90, xi);
      sea.setTime(t);
      const p = sea.sample(x, z);
      if (p.white > 0) continue;
      sea.setTime(t + e);
      const q = sea.displace(x, z);
      expect(Math.abs((q.y - p.position.y) / e - p.velocity.y)).toBeLessThan(0.5);
      expect(Math.abs((q.z - p.position.z) / e - p.velocity.z)).toBeLessThan(0.5);
    }
  });

  it('finds the nearest water, also inside a barrel', () => {
    // Where two waves cross and both fold over there may be more than one answer.
    let crossed = 0, missed = 0;
    for (const t of [80, 150, 240]) {
      sea.setTime(t);
      for (const w of sea.waves.states.filter((s) => s.amp > 1)) for (let i = 0; i < 40; i++) {
        const r = sea.restOn(w, w.wave.peak + (i - 20) * 6, -2 + (i % 9) * 0.45);
        const s = sea.sample(r.x, r.z);
        if (s.white > 0.02) continue;
        const h = 0.25;
        const p = { x: s.position.x + s.normal.x * h, y: s.position.y + s.normal.y * h, z: s.position.z + s.normal.z * h };
        const n = sea.nearest(p);
        if (w.wave.spot.kind === SIDE_SWELL) {
          crossed++;
          if (Math.abs(n.distance) > h + 0.05) missed++;
        } else expect(Math.abs(n.distance)).toBeLessThan(h + 0.05);
      }
    }
    expect(crossed).toBeGreaterThan(100);
    expect(missed / crossed).toBeLessThan(0.015);
  });

  it('is calm in the lagoon, rough outside and still on the beach', () => {
    const range = (x: number, z: number) => {
      const plain = new OceanSimulation(map, defaultOcean(), new WaveSpawner([]));
      let lo = 9, hi = -9;
      for (let t = 0; t < 60; t += 0.5) { plain.setTime(t); const y = plain.displace(x, z).y; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      return hi - lo;
    };
    expect(range(0, 520)).toBeLessThan(1.1);
    expect(range(0, -2900)).toBeGreaterThan(1.8);
    let shore = 400;
    while (map.height(0, shore) < 0.3) shore++;
    expect(range(0, shore)).toBeLessThan(0.05);
  });
});
