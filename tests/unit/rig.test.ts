import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../src/core/loop';
import { createRandom } from '../../src/core/random';
import { addScaled, cross, dot, length, sub } from '../../src/core/vec';
import { defaultOcean } from '../../src/ocean/config';
import type { Vec3 } from '../../src/ocean/waveField';
import { WaveField } from '../../src/ocean/waveField';
import { Bot } from '../../src/surfer/bot';
import { defaultSurfer } from '../../src/surfer/config';
import { SurferController, type RideInput } from '../../src/surfer/controller';
import { GRABS, type Figure } from '../../src/surfer/rig/animator';
import { BIND, BONES, JOINTS, LINKS, skinMatrices, type Joint } from '../../src/surfer/rig/skeleton';

const far = (a: Vec3, b: Vec3) => length(sub(a, b));
/** The shoulders shrug, so only these have a fixed length. */
const BONE_LINKS = LINKS.filter(([a, b]) => !(a.startsWith('shoulder') && !b.startsWith('elbow')));

function play(seconds: number, input: (s: SurferController, t: number) => RideInput, each: (s: SurferController, f: Figure, t: number) => void) {
  const field = new WaveField(defaultOcean());
  const surfer = new SurferController(field, defaultSurfer(), 60);
  let t = 60;
  for (let i = 0; i < seconds / FIXED_DT; i++) {
    t += FIXED_DT;
    surfer.step(input(surfer, t), t, FIXED_DT);
    each(surfer, surfer.figure(surfer.pose, 1), t);
    surfer.events.length = 0;
  }
}
function randomKeys(seed: number) {
  const rnd = createRandom(seed);
  let until = 0, held: RideInput = { lean: 0, trim: 0, pump: false };
  return (_: SurferController, t: number) => {
    if (t > until) {
      until = t + 0.08 + rnd() * 0.9;
      held = { lean: Math.floor(rnd() * 3) - 1, trim: Math.floor(rnd() * 3) - 1, pump: rnd() > 0.6, kick: rnd() > 0.75, hold: rnd() > 0.75 };
    }
    return held;
  };
}
/** Board space: nose, deck, toe side. */
const local = (p: Vec3, b: Figure['board']) => {
  const d = sub(p, b.position);
  return { x: dot(d, b.forward), y: dot(d, b.normal), z: dot(d, cross(b.forward, b.normal)) };
};

describe('rider animation', () => {
  const bot = new Bot();
  it.each([
    ['bot', (s: SurferController) => bot.input(s)],
    ['random keys', randomKeys(5)],
    ['other random keys', randomKeys(8)],
  ] as const)('limbs keep their length and nothing snaps (%s)', (_name, input) => {
    let last: Figure | null = null, lastMode = '', worst = 0, where = '', stretch = 0, feet = 0;
    play(75, input, (s, f, t) => {
      for (const j of JOINTS) if (!Number.isFinite(f.joints[j].x + f.joints[j].y + f.joints[j].z)) throw new Error(`${j} not finite at ${t}`);
      if (!s.ragdoll) {
        for (const [a, b] of BONE_LINKS) stretch = Math.max(stretch, Math.abs(far(f.joints[a], f.joints[b]) / far(BIND[a], BIND[b]) - 1));
      }
      // The soles stay on the deck while riding, once the rider has jumped up.
      if (s.mode === 'ride' && t > 62) {
        const rear = local(f.joints.footR, f.board);
        if (Math.abs(rear.y - 0.166) < 0.2) feet = Math.max(feet, Math.abs(rear.z) - 0.2);
      }
      if (last && !s.ragdoll && lastMode !== 'recover' && lastMode !== 'wipeout') {
        const moved = sub(s.pose.position, s.previous.position);
        for (const j of JOINTS) {
          const step = length(sub(sub(f.joints[j], last.joints[j]), moved)) / FIXED_DT;
          if (step > worst) {
            worst = step;
            where = `${j} ${lastMode}->${s.mode} t=${t.toFixed(2)} air=${s.airTime.toFixed(2)} ${s.boardTrick}`;
          }
        }
      }
      last = f;
      lastMode = s.mode;
    });
    expect(stretch).toBeLessThan(0.002);
    expect(feet).toBeLessThan(0.1);
    // A full spin or flip moves a hand by up to about 12 m/s; a snap would be hundreds.
    expect(worst, where).toBeLessThan(30);
  });

  it('hands really hold the board in grabs and in the board hold', () => {
    const reach = (air: (t: number) => Partial<RideInput>, hand: Joint, at: Vec3) => {
      let best = Infinity;
      play(3.4, (s) => (s.mode === 'air' ? { lean: 0, trim: 0, pump: false, ...air(s.airTime) } : { lean: 1, trim: 0, pump: false }), (s, f) => {
        if (s.mode !== 'air' || s.airTime < 0.75 || s.airTime > 0.95) return;
        const p = local(f.joints[hand], f.board);
        best = Math.min(best, far(p, at));
      });
      return best;
    };
    const press = (over: Partial<RideInput>) => (t: number) => (t > 0.1 && t < 0.16 ? { ...over, pump: true } : { pump: t > 0.1 });
    // The wrist stops 5.5 cm short; the fingers close round the rail.
    expect(reach(press({}), 'handR', GRABS.indy.at)).toBeLessThan(0.09);
    expect(reach(press({ lean: 1 }), 'handL', GRABS.method.at)).toBeLessThan(0.09);
    expect(reach(press({ trim: 1 }), 'handL', GRABS.nose.at)).toBeLessThan(0.09);
    expect(reach(press({ trim: -1 }), 'handR', GRABS.tail.at)).toBeLessThan(0.09);
    expect(reach((t) => ({ hold: t > 0.13 }), 'handL', { x: 0.12, y: 0.075, z: 0.23 })).toBeLessThan(0.09);
  });

  it('the body turns about its middle in a flip', () => {
    let worst = 0;
    play(3.2, (s) => (s.mode === 'air' ? { lean: 0, trim: s.airTime > 0.12 && s.airTime < 1 ? -1 : 0, pump: false } : { lean: 1, trim: 0, pump: false }), (s, f) => {
      if (s.mode !== 'air' || s.airTime < 0.3 || s.airTime > 1.1) return;
      const middle = addScaled(f.joints.hipL, sub(f.joints.hipR, f.joints.hipL), 0.5);
      worst = Math.max(worst, far(middle, addScaled(s.pose.position, { x: 0, y: 1, z: 0 }, 0.8)));
    });
    expect(worst).toBeLessThan(0.55);
  });

  it('the baked body fits the skeleton', () => {
    const file = readFileSync('public/world/rider.bin');
    const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
    const [count, indices] = new Uint32Array(data, 0, 2);
    expect(data.byteLength).toBe(8 + count * 24 + indices * 2);
    const bone = new Uint8Array(data, 8 + count * 16, count * 4), weight = new Uint8Array(data, 8 + count * 20, count * 4);
    expect(bone.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(BONES.length);
    for (let i = 0; i < count; i++) expect(weight[i * 4] + weight[i * 4 + 1] + weight[i * 4 + 2] + weight[i * 4 + 3]).toBe(255);
    const m = new Float32Array(BONES.length * 16);
    skinMatrices(BIND, 0, m);
    for (let i = 0; i < m.length; i++) expect(m[i]).toBeCloseTo(i % 16 % 5 === 0 ? 1 : 0, 5);
  });
});
