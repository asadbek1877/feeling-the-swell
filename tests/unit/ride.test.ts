import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/game/bot';
import { DynamicCamera } from '../../src/camera/dynamicCamera';
import { FIXED_DT } from '../../src/core/loop';
import { length, sub } from '../../src/core/vec';
import { Game, randomKeys } from './play';

describe('riding', () => {
  it('can be started from open water by paddling for a wave', () => {
    const g = new Game(), spot = g.sea.waves.spawner.spots.find((s) => s.id === 'reef')!, bot = new Bot(g.sea);
    g.at(spot.x + 30, spot.z + 30);
    g.play(150, (p) => bot.input(p, FIXED_DT));
    expect(g.events.filter((e) => e.type === 'takeoff').length).toBeGreaterThan(0);
    expect(g.has('land')).toBe(true);
  });

  it('goes on by itself when no key is held', () => {
    const g = new Game().onWave().play(8);
    expect(g.has('wipeout')).toBe(false);
    expect(['ride', 'air']).toContain(g.player.mode);
  });

  it('steers up the face one way and down it the other way, at once', () => {
    const climb = (moveY: number) => {
      const g = new Game().onWave('reef', 3, 3, 1, 4, 1.05), f = g.player.rideFrame!;
      return g.play(0.7, () => ({ moveX: f.dirX * moveY, moveZ: f.dirZ * moveY, ahead: moveY })).player.surface.xi;
    };
    const still = new Game().onWave('reef', 3, 3, 1, 4, 1.05).play(0.7).player.surface.xi;
    // The face rises towards the crest behind the rider; xi grows down the wave.
    expect(climb(-1)).toBeLessThan(still - 0.05);
    expect(climb(1)).toBeGreaterThan(still + 0.05);
  });

  it('flies off the crest far higher than from flat water, and lands to ride on', () => {
    const air = (climb: boolean) => {
      const g = new Game().onWave('reef', 3, 3, 1, 3, 1.1), f = g.player.rideFrame!;
      const up = climb ? { moveX: -f.dirX, moveZ: -f.dirZ, ahead: -1 } : {};
      let asked = false;
      g.play(6, (p, t) => {
        if (p.mode === 'air' || asked) return {};
        asked = climb ? p.surface.xi < 0.55 : t > 1;
        return { ...up, action: asked };
      });
      return g.events.reduce((most, e) => (e.type === 'land' ? Math.max(most, e.air) : most), 0);
    };
    expect(air(false)).toBeGreaterThan(0.3);
    expect(air(true)).toBeGreaterThan(air(false) + 0.4);
  });

  it('goes from one wave to the next', () => {
    const g = new Game(), spot = g.sea.waves.spawner.spots.find((s) => s.id === 'heart')!, bot = new Bot(g.sea, 'heart');
    g.at(spot.x + 20, spot.z + 20);
    const ridden = new Set<number>();
    g.play(120, (p) => bot.input(p, FIXED_DT), (p) => p.rideFrame && p.surface.wave && ridden.add(p.surface.wave.wave.id));
    expect(ridden.size).toBeGreaterThan(3);
  });

  it('a fall ends in the water and the player can go on', () => {
    const g = new Game().onWave('reef', 3, 3, 1, 1);
    g.player.wipeout('balance');
    g.play(12);
    expect(g.has('swim')).toBe(true);
    expect(['swim', 'mount', 'paddle', 'ride', 'air', 'wipeout']).toContain(g.player.mode);
  });
});

describe('any input', () => {
  it.each([3, 11, 29])('keeps the player in the world and the numbers finite (random keys %i)', (seed) => {
    const g = new Game(), keys = randomKeys(seed), modes = new Set<string>();
    g.onWave('reef', 2 + (seed % 4), 2);
    for (let round = 0; round < 5; round++) {
      g.play(16, keys, (p) => {
        const q = p.pose.position, v = p.pose.velocity;
        if (!Number.isFinite(q.x + q.y + q.z + v.x + v.y + v.z)) throw new Error(`not finite in ${p.mode}`);
        modes.add(p.mode);
        expect(length(v)).toBeLessThan(45);
        expect(q.y).toBeGreaterThan(g.sea.map.height(q.x, q.z) - 2);
      });
      g.onWave('reef', 2 + ((seed + round) % 4), 2, round % 2 ? 1 : -1);
    }
    expect(modes.size).toBeGreaterThan(3);
  });
});

describe('camera', () => {
  it('stays out of the water and never jumps while riding', () => {
    const g = new Game().onWave(), cam = new DynamicCamera(), bot = new Bot(g.sea);
    let last: { x: number; y: number; z: number } | null = null, worst = 0, wet = 0, n = 0;
    g.play(20, (p) => bot.input(p, FIXED_DT), (p) => {
      if (n++ % 2) return;
      const v = cam.update(p, p.pose, g.sea, FIXED_DT * 2);
      if (p.mode === 'ride' || p.mode === 'air') {
        if (last) worst = Math.max(worst, length(sub(v.position, last)) / (FIXED_DT * 2) - length(p.pose.velocity));
        if (v.submerged) wet++;
        last = { ...v.position };
      } else last = null;
    });
    expect(wet).toBe(0);
    expect(worst).toBeLessThan(30);
  });

  it('never loses the player from the picture, whatever happens', () => {
    const g = new Game().onWave(), cam = new DynamicCamera(), keys = randomKeys(5);
    let widest = 0, n = 0;
    g.play(60, keys, (p) => {
      if (n++ % 2) return;
      const v = cam.update(p, p.pose, g.sea, FIXED_DT * 2);
      if (n < 60) return;
      const middle = { ...p.pose.position, y: p.pose.position.y + (p.mode === 'ride' || p.mode === 'air' ? 0.9 : 0.3) }, to = sub(middle, v.position), ahead = sub(v.target, v.position);
      const cos = (to.x * ahead.x + to.y * ahead.y + to.z * ahead.z) / length(to) / length(ahead);
      widest = Math.max(widest, Math.acos(Math.min(1, cos)) / ((v.fov / 360) * Math.PI));
    });
    // 1 is the upper and lower edge of the picture.
    expect(widest).toBeLessThan(0.95);
  });
});
