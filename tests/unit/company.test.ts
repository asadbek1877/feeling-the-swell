import { describe, expect, it } from 'vitest';
import looks from '../../data/crew.json';
import { FIXED_DT } from '../../src/core/loop';
import { Crew } from '../../src/game/crew';
import { Gates } from '../../src/game/gates';
import { Rogue, openSea } from '../../src/game/rogue';
import type { PlayerController } from '../../src/player/playerController';
import { buildGardens } from '../../src/world/gardens';
import { Game } from './play';

const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** Straight along, as somebody who only holds one key. */
const along = () => ({ moveX: 1, moveZ: -0.2, sprint: true });

describe('the other surfers', () => {
  it('are seven or eight, girls and boys, each with a taste of their own', () => {
    expect(looks.length).toBeGreaterThanOrEqual(7);
    expect(new Set(looks.map((l) => l.body))).toEqual(new Set(['woman', 'man']));
    expect(new Set(looks.map((l) => l.taste)).size).toBe(looks.length);
  });

  it('stay round the player, keep moving, do tricks and never bump into anybody', () => {
    const g = new Game(80).at(0, -500), crew = new Crew(g.sea, looks.map((l) => l.taste), () => null);
    crew.gather(g.player);
    const eye = { x: 0, y: 5, z: 0 }, tricks = new Set<string>();
    let near = 0, still = 0, samples = 0, closest = 99, step = 0;
    g.play(50, along, (p) => {
      Object.assign(eye, { x: p.pose.position.x - p.pose.forward.x * 7, y: p.pose.position.y + 3, z: p.pose.position.z - p.pose.forward.z * 7 });
      for (const { event } of crew.step(p, eye, () => false, FIXED_DT)) {
        if (event.type === 'turn') tricks.add(event.kind);
        else if (event.type === 'land' && (event.flips || event.shoves || Math.abs(event.spin ?? 0) > 2)) tricks.add('air');
      }
      if (++step % 60) return;
      for (const m of crew.present) {
        const at = m.player.pose.position;
        samples++;
        if (flat(at, p.pose.position) < 130) near++;
        if (m.player.speed < 1) still++;
        if (step > 400 && Math.abs(at.y - p.pose.position.y) < 1.5) closest = Math.min(closest, flat(at, p.pose.position));
      }
    });
    expect(near / samples).toBeGreaterThan(0.7);
    expect(still / samples).toBeLessThan(0.12);
    expect(closest).toBeGreaterThan(1.2);
    expect(tricks.size).toBeGreaterThan(1);
  });
});

describe('waves from the side', () => {
  it('come for the player in the middle of the sea, from both sides, and reach them', () => {
    const sides = new Set<number>(), nearest: number[] = [];
    for (const [start, x] of [[80, 0], [700, -600]]) {
      const g = new Game(start).at(x, -1500), rogue = new Rogue(g.sea);
      let watched: typeof rogue.wave = null;
      g.play(110, () => ({ moveX: 0.3, moveZ: -0.2 }), (p) => {
        if (rogue.step(p, 0.3, FIXED_DT)) {
          sides.add(rogue.side);
          watched = rogue.wave;
          nearest.push(99);
          // Not along with the usual swell, which runs towards the shore.
          expect(Math.abs(rogue.wave!.dirX)).toBeGreaterThan(0.8);
          expect(Math.sign(rogue.wave!.dirX)).toBe(-rogue.side);
        }
        const s = watched && g.sea.waves.states.find((w) => w.wave === watched);
        if (!s) return;
        const at = p.pose.position, across = Math.abs((at.x - s.x) * s.wave.dirX + (at.z - s.z) * s.wave.dirZ);
        if (s.amp > 1.5) nearest[nearest.length - 1] = Math.min(nearest[nearest.length - 1], across);
      });
    }
    // The last one of each run may still be on its way.
    expect(nearest.length).toBeGreaterThan(3);
    expect(sides.size).toBe(2);
    expect(nearest.filter((m) => m < 5).length).toBeGreaterThanOrEqual(nearest.length - 2);
  });

  it('leave the shore and whoever rides alone', () => {
    expect(openSea(0, -100)).toBe(0);
    expect(openSea(0, -1400)).toBe(1);
    const g = new Game(80).at(0, -60), rogue = new Rogue(g.sea);
    let sent = 0;
    g.play(20, () => ({}), (p) => {
      if (rogue.step(p, 1, FIXED_DT)) sent++;
    });
    expect(sent).toBe(0);
  });
});

describe('the rocks to weave through', () => {
  const { rocks, arches } = buildGardens();
  it('leave a way through every arch', () => {
    expect(arches.length).toBeGreaterThan(3);
    expect(rocks.length).toBeGreaterThan(40);
    for (const a of arches) {
      expect(a.half).toBeGreaterThan(3.5);
      expect(a.high).toBeGreaterThan(5);
    }
  });

  it('are praised under an arch and close past a cliff, not from far away', () => {
    const arch = arches[0];
    const fly = (side: number, clearance: number) => {
      const gates = new Gates([arch], () => clearance), said = new Set<string>();
      for (let m = -15; m <= 15; m += 0.15) {
        const position = { x: arch.x + arch.dirX * m + arch.dirZ * side, y: 1, z: arch.z + arch.dirZ * m - arch.dirX * side };
        const way = gates.step({ mode: 'ride', speed: 18, pose: { position } } as unknown as PlayerController, FIXED_DT);
        if (way) said.add(way);
      }
      return [...said];
    };
    expect(fly(0, 3)).toEqual(['arch']);
    expect(fly(arch.half + 25, 30)).toEqual([]);
  });
});
