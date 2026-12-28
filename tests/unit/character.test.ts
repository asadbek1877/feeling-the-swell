import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GRABS, type Figure } from '../../src/character/characterAnimationController';
import { HOLD_GRIP } from '../../src/character/boardPath';
import { BIND, BONES, JOINTS, LINKS, skinMatrices, type Joint } from '../../src/character/skeleton';
import { FIXED_DT } from '../../src/core/loop';
import { cross, dot, length, sub } from '../../src/core/vec';
import { Bot } from '../../src/game/bot';
import type { Vec3 } from '../../src/ocean/oceanSimulation';
import { Game, randomKeys, type Keys } from './play';

const far = (a: Vec3, b: Vec3) => length(sub(a, b));
/** The shoulders shrug, so only these have a fixed length. */
const BONE_LINKS = LINKS.filter(([a, b]) => !(a.startsWith('shoulder') && !b.startsWith('elbow')));
/** Board space: nose, deck, toe side. */
const local = (p: Vec3, b: Figure['board']) => {
  const d = sub(p, b.position);
  return { x: dot(d, b.forward), y: dot(d, b.normal), z: dot(d, cross(b.forward, b.normal)) };
};

describe('surfer animation', () => {
  it('never stands like a statue: hands and hips move although no key is held', () => {
    const g = new Game().onWave('reef', 3, 3), moved = new Set<number>();
    let before: Figure | null = null;
    g.play(12, () => ({}), (p, t) => {
      const f = p.figure(p.pose, 1, FIXED_DT);
      if (Math.round(t * 120) % 60) return;
      const last = before;
      if (last && (['handL', 'handR', 'head'] as const).some((j) => far(local(f.joints[j], f.board), local(last.joints[j], last.board)) > 0.03)) moved.add(Math.round(t * 2));
      before = f;
    });
    expect(moved.size).toBeGreaterThan(12);
  });

  it('puts a hand into the water inside a barrel, and crouches', () => {
    const heights: number[] = [], outside: number[] = [];
    let wet = 0, inside = 0;
    for (const set of [3, 6, 9]) {
      const g = new Game().onWave('reef', set, 1.8, set % 2 ? 1 : -1, 4), bot = new Bot(g.sea);
      g.play(40, (p) => {
        const f = p.rideFrame, s = p.surface;
        if (!f || p.mode !== 'ride' || p.popup < 1) return bot.input(p, FIXED_DT);
        if (p.inBarrel && p.barrelTime < 1.6) return {};
        const k = p.inBarrel || s.breakDistance < 0.1 ? 1 : s.breakDistance > 0.5 ? -1 : 0;
        return { moveX: f.dirZ * p.side * k, moveZ: -f.dirX * p.side * k };
      }, (p) => {
        const f = p.figure(p.pose, 1, FIXED_DT), head = local(f.joints.head, f.board).y;
        if (p.mode !== 'ride' || p.popup < 1) return;
        if (!p.inBarrel) outside.push(head);
        else if (p.barrelTime > 0.8) {
          inside++;
          heights.push(head);
          const hand = p.waterHand;
          if (hand && Math.abs(g.sea.nearest(hand).distance) < 0.35) wet++;
        }
      });
    }
    const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
    expect(inside).toBeGreaterThan(30);
    expect(wet / inside).toBeGreaterThan(0.6);
    expect(mean(heights)).toBeLessThan(mean(outside) - 0.1);
  });

  it.each(['bot', 5, 8] as const)('limbs keep their length and nothing snaps (%s)', (who) => {
    const g = new Game(), bot = new Bot(g.sea), keys: Keys = who === 'bot' ? (p) => bot.input(p, FIXED_DT) : randomKeys(who);
    g.onWave('reef', 3, 2);
    let last: Figure | null = null, lastMode = '', worst = 0, where = '', stretch = 0;
    g.play(45, keys, (p, t) => {
      const f = p.figure(p.pose, 1, FIXED_DT);
      for (const j of JOINTS) if (!Number.isFinite(f.joints[j].x + f.joints[j].y + f.joints[j].z)) throw new Error(`${j} not finite at ${t}`);
      if (!p.ragdoll) {
        for (const [a, b] of BONE_LINKS) stretch = Math.max(stretch, Math.abs(far(f.joints[a], f.joints[b]) / far(BIND[a], BIND[b]) - 1));
        if (last && lastMode !== 'wipeout') {
          const moved = sub(p.pose.position, p.previous.position);
          for (const j of JOINTS) {
            const speed = length(sub(sub(f.joints[j], last.joints[j]), moved)) / FIXED_DT;
            if (speed > worst) [worst, where] = [speed, `${j} ${lastMode}->${p.mode} t=${t.toFixed(2)}`];
          }
        }
      }
      last = f;
      lastMode = p.mode;
    });
    expect(stretch).toBeLessThan(0.05);
    // A hard landing in the middle of a flip moves the fingers by up to about 55 m/s; a snap would be hundreds.
    expect(worst, where).toBeLessThan(60);
  });

  it('hands really hold the board in grabs and in the board hold', () => {
    const reach = (air: Keys, hand: Joint, at: Vec3) => {
      let best = Infinity;
      const g = new Game().onWave('reef', 3, 3, 1, 3, 1.1), f = g.player.rideFrame!;
      g.play(4, (p) => (p.mode === 'air' ? air(p, p.airTime) : { moveX: -f.dirX, moveZ: -f.dirZ, ahead: -1 }), (p) => {
        if (p.mode !== 'air' || p.airTime < 0.75 || p.airTime > 0.95) return;
        const fig = p.figure(p.pose, 1, FIXED_DT);
        best = Math.min(best, far(local(fig.joints[hand], fig.board), at));
      });
      return best;
    };
    const press = (right: number, ahead: number): Keys => (_, t) => (t > 0.1 && t < 0.16 ? { right, ahead, grab: true } : { grab: t > 0.1 });
    // The wrist stops 5.5 cm short; the fingers close round the rail.
    for (const [kind, right, ahead] of [['indy', 0, 0], ['method', 1, 0], ['nose', 0, 1], ['tail', 0, -1]] as const) {
      expect(reach(press(right, ahead), `hand${GRABS[kind].hand}`, GRABS[kind].at), kind).toBeLessThan(0.1);
    }
    expect(reach((_, t) => ({ board: t > 0.13 }), 'handL', HOLD_GRIP)).toBeLessThan(0.1);
  });

  it('the baked body fits the skeleton', () => {
    const file = readFileSync('public/world/surfer.bin'), data = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
    const length = new Uint32Array(data, 0, 1)[0], header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as Record<string, { count: number; indices: number; offset: number }>;
    for (const part of Object.values(header)) expect(part.offset + part.indices * 2).toBeLessThan(data.byteLength);
    const m = new Float32Array(BONES.length * 16);
    skinMatrices(BIND, 0, m);
    for (let i = 0; i < m.length; i++) expect(m[i]).toBeCloseTo(i % 16 % 5 === 0 ? 1 : 0, 5);
  });
});
