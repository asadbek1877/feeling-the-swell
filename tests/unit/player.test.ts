import { describe, expect, it } from 'vitest';
import { nextWave } from '../../src/ocean/waveWatch';
import { Game } from './play';

/** The bay on a day without waves. */
const calm = () => new Game(60, []).at(0, -330);

describe('paddling', () => {
  it('goes in every direction of the compass, not only along a wave', () => {
    for (let k = 0; k < 8; k++) {
      const moveX = Math.sin((k * Math.PI) / 4), moveZ = Math.cos((k * Math.PI) / 4), g = calm();
      const from = { ...g.player.pose.position };
      g.play(8, () => ({ moveX, moveZ }));
      const dx = g.player.pose.position.x - from.x, dz = g.player.pose.position.z - from.z;
      expect(Math.hypot(dx, dz)).toBeGreaterThan(9);
      expect((dx * moveX + dz * moveZ) / Math.hypot(dx, dz)).toBeGreaterThan(0.85);
    }
  });

  it('is faster with Shift, for as long as it is held', () => {
    const slow = calm().play(5, () => ({ moveZ: -1 })), fast = calm().play(5, () => ({ moveZ: -1, sprint: true }));
    expect(fast.player.speed).toBeGreaterThan(slow.player.speed * 1.3);
    const speed = fast.player.speed;
    expect(fast.play(30, () => ({ moveZ: -1, sprint: true })).player.speed).toBeGreaterThan(speed * 0.95);
  });

  it('stands up on the board once it moves and sits down again at rest', () => {
    const g = calm().play(4, () => ({ moveX: 1 }));
    expect(g.player.mode).toBe('ride');
    g.play(12);
    expect(g.player.mode).toBe('paddle');
    expect(g.player.speed).toBeLessThan(1);
    const p = g.player.pose.position;
    expect(Math.abs(p.y - g.sea.heightAt(p.x, p.z))).toBeLessThan(0.4);
  });

  it('jumps with one key, from the feet and lying down', () => {
    for (const before of [0, 4]) {
      const g = calm().play(before, () => ({ moveX: 1 })), t = g.t;
      g.play(2.5, (_, now) => ({ moveX: 1, action: now - t < 0.15 }));
      expect(g.has('launch')).toBe(true);
      expect(g.has('land')).toBe(true);
      expect(g.has('wipeout')).toBe(false);
    }
  });

  it('stops at solid things and slides round them', () => {
    const g = calm(), rock = { x: 0, z: -345, r: 5 };
    g.player.collide = (p, radius) => {
      const dx = p.x - rock.x, dz = p.z - rock.z, d = Math.hypot(dx, dz), depth = rock.r + radius - d;
      return depth > 0 ? { normal: { x: dx / d, y: 0, z: dz / d }, depth } : null;
    };
    let nearest = 99;
    g.play(10, (_, t) => ({ moveZ: -1, moveX: t > 5 ? 0.7 : 0 }), (p) => (nearest = Math.min(nearest, Math.hypot(p.pose.position.x - rock.x, p.pose.position.z - rock.z))));
    expect(nearest).toBeGreaterThan(rock.r - 0.1);
    expect(g.player.pose.position.x).toBeGreaterThan(2);
  });

  it('cannot leave the world: currents bring everybody back', () => {
    const g = new Game().at(0, -2950).play(60, () => ({ moveZ: -1, sprint: true }));
    expect(g.player.current).toBeGreaterThan(0.2);
    expect(g.player.pose.position.z).toBeGreaterThan(-3072);
  });
});

describe('after a fall', () => {
  it('comes up, climbs on the board without a key and goes on', () => {
    const g = calm().play(4, () => ({ moveX: 1 }));
    g.player.wipeout('balance');
    g.play(8);
    expect(g.has('swim')).toBe(true);
    expect(g.has('mounted')).toBe(true);
    expect(g.player.mode).toBe('paddle');
  });

  it('does not carry the body through a rock', () => {
    const g = calm().play(4, () => ({ moveX: 1 })), at = g.player.pose.position, rock = { x: at.x + 5, z: at.z, r: 3 };
    g.player.collide = (p, radius) => {
      const dx = p.x - rock.x, dz = p.z - rock.z, d = Math.hypot(dx, dz), depth = rock.r + radius - d;
      return depth > 0 ? { normal: { x: dx / d, y: 0, z: dz / d }, depth } : null;
    };
    let nearest = 99;
    g.play(5, () => ({ moveX: 1, sprint: true }), (p) => (nearest = Math.min(nearest, Math.hypot(p.pose.position.x - rock.x, p.pose.position.z - rock.z))));
    expect(nearest).toBeGreaterThan(rock.r - 0.4);
  });
});

describe('duck dive', () => {
  /** In front of a wave that is already white, paddling out. */
  const before = () => {
    const g = new Game().onWave('reef', 4, 4), at = g.player.pose.position;
    const far = (o: { x: number; z: number }) => Math.hypot(o.x - at.x, o.z - at.z);
    const s = g.sea.waves.states.reduce((a, b) => (far(b) < far(a) ? b : a)), v = s.wave;
    const x = s.x + v.dirZ * v.peak + v.dirX * 45, z = s.z - v.dirX * v.peak + v.dirZ * 45;
    g.at(x, z);
    g.events.length = 0;
    return { g, x, z, v };
  };
  const pushed = (dive: boolean) => {
    const { g, x, z, v } = before();
    let deepest = 0;
    g.play(9, (p) => {
      const r = nextWave(g.sea, p.pose.position);
      // Whoever has speed bursts through the foam; this one just lies there.
      return dive ? { moveX: -v.dirX, moveZ: -v.dirZ, crouch: !!r && r.eta < 2.8 && r.eta > -1 } : {};
    }, (p) => (deepest = Math.max(deepest, p.depth)));
    const p = g.player.pose.position;
    return { g, deepest, back: (p.x - x) * v.dirX + (p.z - z) * v.dirZ };
  };

  it('goes under the white water, which carries off whoever does not dive', () => {
    const dived = pushed(true), hit = pushed(false);
    expect(dived.deepest).toBeGreaterThan(0.8);
    expect(dived.g.events.some((e) => e.type === 'surface' && e.passed)).toBe(true);
    expect(dived.g.has('wipeout')).toBe(false);
    expect(hit.back - dived.back).toBeGreaterThan(6);
  });
});
