import { describe, expect, it } from 'vitest';
import { ChaseCamera } from '../../src/camera/chaseCamera';
import { FIXED_DT, FixedLoop } from '../../src/core/loop';
import { createRandom } from '../../src/core/random';
import { dot, length, sub } from '../../src/core/vec';
import { defaultOcean } from '../../src/ocean/config';
import { WaveField } from '../../src/ocean/waveField';
import { Score } from '../../src/game/score';
import { AutoQuality } from '../../src/quality/auto';
import { Bot } from '../../src/surfer/bot';
import { defaultSurfer } from '../../src/surfer/config';
import { SurferController, type RideInput } from '../../src/surfer/controller';

const START = 60;
const botPlayer = (tricks = true) => {
  const bot = new Bot(tricks);
  return (s: SurferController) => bot.input(s);
};
const idle: RideInput = { lean: 0, trim: 0, pump: false };

function world() {
  const field = new WaveField(defaultOcean());
  return { field, surfer: new SurferController(field, defaultSurfer(), START) };
}

function run(seconds: number, input: (s: SurferController, f: WaveField, t: number) => RideInput, each?: (s: SurferController, t: number, f: WaveField) => void) {
  const { field, surfer } = world();
  let t = START;
  for (let i = 0; i < seconds * 120; i++) {
    t += FIXED_DT;
    surfer.step(input(surfer, field, t), t, FIXED_DT);
    each?.(surfer, t, field);
  }
  return { surfer, field, t };
}

/** Holds random keys for random times, like a restless player. */
function randomPlayer(seed: number) {
  const rnd = createRandom(seed);
  let until = 0;
  let held = idle;
  return (_: SurferController, __: WaveField, t: number) => {
    if (t > until) {
      until = t + 0.1 + rnd() * 1.4;
      held = { lean: Math.floor(rnd() * 3) - 1, trim: Math.floor(rnd() * 3) - 1, pump: rnd() > 0.6, kick: rnd() > 0.8, hold: rnd() > 0.8 };
    }
    return held;
  };
}

function checkStep(s: SurferController, t: number) {
  const p = s.pose;
  for (const v of [p.position, p.velocity, p.forward, p.normal]) {
    if (!Number.isFinite(v.x + v.y + v.z)) throw new Error(`not finite at t=${t}`);
  }
  if (s.mode === 'ride' && length(sub(p.position, s.surface.position)) > 1e-9) throw new Error(`off the surface at t=${t}`);
  if (Math.abs(dot(p.forward, p.normal)) > 1e-6) throw new Error(`board axes not square at t=${t}`);
  if (s.ragdoll) {
    for (const a of s.ragdoll.all) {
      if (!Number.isFinite(a.p.x + a.p.y + a.p.z)) throw new Error(`ragdoll not finite at t=${t}`);
      if (length(sub(a.p, p.position)) > 12) throw new Error(`ragdoll torn apart at t=${t}`);
    }
  }
}

describe('riding', () => {
  it('bot rides 10 minutes in the rhythm of the reference', () => {
    const airs: number[] = [], landings: number[] = [];
    let under = 0;
    const { surfer } = run(600, botPlayer(), (s, t, f) => {
      checkStep(s, t);
      if (s.mode === 'air' && s.airTime > 0.5 && f.clearance(s.pose.position.x, s.pose.position.y, s.pose.position.z, t).distance < -0.4) under++;
      for (const e of s.events.splice(0)) {
        if (e.type === 'land') {
          airs.push(e.air);
          landings.push(t);
        }
      }
    });
    const mean = airs.reduce((a, b) => a + b, 0) / airs.length;
    const cycles = landings.slice(1).map((t, i) => t - landings[i]).filter((c) => c < 8);
    const cycle = cycles.reduce((a, b) => a + b, 0) / cycles.length;
    console.log(`bot: ${airs.length} landings, air ${mean.toFixed(2)} s, cycle ${cycle.toFixed(2)} s, resets ${surfer.recoverCount}`);
    expect(under).toBe(0);
    expect(mean).toBeGreaterThan(1.7);
    expect(mean).toBeLessThan(2.4);
    expect(cycle).toBeGreaterThan(4);
    expect(cycle).toBeLessThan(5.8);
    // Each wave lasts about 32 s, then the rider is put on the next one.
    expect(surfer.recoverCount).toBeLessThan(24);
  });

  it.each([1, 2, 3, 4])('survives 2 minutes of random input (seed %i)', (seed) => {
    let jump = 0;
    run(120, randomPlayer(seed), (s, t) => {
      checkStep(s, t);
      expect(s.speed).toBeLessThan(60);
      if (s.mode === 'ride' || s.mode === 'air') jump = Math.max(jump, length(sub(s.pose.position, s.previous.position)));
    });
    // 0.5 m per step would be 60 m/s: anything above is a teleport.
    expect(jump).toBeLessThan(0.5);
  });

  it.each([30, 60, 144])('gives the same ride at %i FPS', (fps) => {
    const { surfer } = world();
    const player = botPlayer();
    let step = 0;
    const loop = new FixedLoop((dt) => surfer.step(player(surfer), START + ++step * dt, dt));
    while (step < 1200) loop.advance(1 / fps);
    const reference = world();
    const other = botPlayer();
    for (let i = 1; i <= step; i++) reference.surfer.step(other(reference.surfer), START + i * FIXED_DT, FIXED_DT);
    expect(surfer.x).toBe(reference.surfer.x);
    expect(surfer.pose.position.y).toBe(reference.surfer.pose.position.y);
  });

  it('keeps real time down to 12 FPS, so slow computers do not get slow motion', () => {
    let steps = 0;
    const loop = new FixedLoop(() => steps++);
    for (let i = 0; i < 24; i++) loop.advance(1 / 12);
    expect(steps).toBeGreaterThan(238);
  });
});

describe('controls', () => {
  it.each([
    ['nothing', idle],
    ['right', { ...idle, lean: 1 }],
    ['left', { ...idle, lean: -1 }],
    ['forward', { ...idle, trim: 1 }],
  ])('holding %s for 25 s never loses the wave', (_, held) => {
    const reasons: string[] = [];
    run(25, () => held, (s) => {
      for (const e of s.events.splice(0)) if (e.type === 'recover' || e.type === 'wipeout') reasons.push(e.reason);
    });
    expect(reasons).toEqual([]);
  });

  it('right goes up the face and left goes down it, within 0.4 s', () => {
    const y = (lean: number) => run(0.4, () => ({ ...idle, lean })).surfer;
    expect(y(1).climb).toBeGreaterThan(4);
    expect(y(-1).climb).toBeLessThan(-4);
    expect(y(1).pose.position.y).toBeGreaterThan(y(-1).pose.position.y + 1);
  });

  it('letting go stops the climb within half a second', () => {
    const { surfer } = run(0.9, (_, __, t) => ({ ...idle, lean: t < START + 0.4 ? 1 : 0 }));
    expect(Math.abs(surfer.climb)).toBeLessThan(3);
  });

  it('forward moves ahead of the break, back lets it catch up', () => {
    const d = (trim: number) => run(3, () => ({ ...idle, trim })).surfer.surface.breakDistance;
    expect(d(1)).toBeGreaterThan(d(0) + 0.8);
    expect(d(-1)).toBeLessThan(d(0) - 0.8);
  });

  it('braking leads into the barrel and forward leads out again', () => {
    let inside = false;
    const made: number[] = [];
    run(12, (s) => {
      inside ||= s.surface.breakDistance < -0.6;
      return { ...idle, trim: inside ? 1 : -1 };
    }, (s) => {
      for (const e of s.events.splice(0)) if (e.type === 'barrel') made.push(e.seconds);
    });
    expect(made.length).toBe(1);
    expect(made[0]).toBeGreaterThan(1);
  });

  it('a pump released on the way up gives a higher jump', () => {
    const jump = (pump: boolean) => {
      let speed = 0;
      run(3, (s, _, t) => ({ ...idle, lean: 1, pump: pump && s.mode === 'ride' && t < START + 0.6 }), (s) => {
        for (const e of s.events.splice(0)) if (e.type === 'launch') speed ||= e.speed;
      });
      return speed;
    };
    expect(jump(true)).toBeGreaterThan(jump(false) + 0.7);
  });
});

describe('air and falls', () => {
  /** Climbs with a key held, then flies with the given keys. */
  const fly = (air: (t: number) => Partial<RideInput>) => {
    const out: { land?: { spin: number; flip: number; quality: string; grab: number; grabKind: string; kicks: number; hold: number }; fell?: string } = {};
    run(5, (s) => (s.mode === 'air' ? { ...idle, ...air(s.airTime) } : { ...idle, lean: 1 }), (s) => {
      for (const e of s.events.splice(0)) {
        if (e.type === 'land') out.land ??= e;
        if (e.type === 'wipeout') out.fell ??= e.reason;
      }
    });
    return out;
  };

  it('a key still held from the climb does not start a trick', () => {
    const r = fly(() => ({ lean: 1, trim: 1 }));
    // The climb used only `lean`; `trim` is new and must have been neutral before.
    expect(r.land?.spin ?? 0).toBe(0);
  });

  it('spins, flips and grabs are counted', () => {
    expect(fly((t) => ({ lean: t > 0.1 && t < 0.95 ? 1 : 0 })).land).toMatchObject({ spin: 360, quality: 'perfect' });
    expect(Math.abs(fly((t) => ({ trim: t > 0.1 && t < 0.98 ? 1 : 0 })).land!.flip)).toBe(1);
    expect(fly((t) => ({ pump: t > 0.1 && t < 1.1 })).land!.grab).toBeGreaterThan(0.8);
  });

  it('board tricks count when the board is back in time, and are a fall when it is not', () => {
    expect(fly((t) => ({ kick: t > 0.15 && t < 0.3 })).land).toMatchObject({ kicks: 1, hold: 0 });
    const held = fly((t) => ({ hold: t > 0.15 && t < 0.9 }));
    expect(held.land!.hold).toBeGreaterThan(0.3);
    expect(fly((t) => ({ hold: t > 0.15 })).fell).toBe('landing');
    // A short tap still shows the whole trick and comes back by itself.
    expect(fly((t) => ({ hold: t > 0.15 && t < 0.2 })).land!.hold).toBeGreaterThan(0);
  });

  it('the direction held picks the grab', () => {
    const grab = (over: Partial<RideInput>) => fly((t) => (t > 0.1 && t < 0.18 ? { ...over, pump: true } : { pump: t > 0.1 && t < 1 })).land!.grabKind;
    expect([grab({}), grab({ trim: 1 }), grab({ trim: -1 }), grab({ lean: 1 })]).toEqual(['indy', 'nose', 'tail', 'method']);
  });

  it('landing in the middle of a flip is a fall, and the ride goes on after it', () => {
    let fell = 0, back = false, worst = 0;
    run(8, (s) => (s.mode === 'air' ? { ...idle, trim: s.airTime > 0.45 ? 1 : 0 } : { ...idle, lean: fell ? 0 : 1 }), (s, t) => {
      checkStep(s, t);
      for (const e of s.events.splice(0)) {
        if (e.type === 'wipeout') fell = t;
        if (e.type === 'spawn' && fell) {
          back = true;
          worst = t - fell;
        }
      }
    });
    expect(fell).toBeGreaterThan(0);
    expect(back).toBe(true);
    expect(worst).toBeLessThan(2.6);
  });

  it('the body floats up after a fall and keeps its limbs', () => {
    const { field, surfer } = world();
    surfer.wipeout('manual');
    const doll = surfer.ragdoll!;
    const j = doll.joints;
    const arm = length(sub(j.shoulderL.p, j.elbowL.p));
    let t = START;
    for (let i = 0; i < 360; i++) doll.advance(field, (t += FIXED_DT), FIXED_DT);
    const gap = field.clearance(doll.centre.x, doll.centre.y, doll.centre.z, t).distance;
    expect(gap).toBeGreaterThan(-1.5);
    expect(gap).toBeLessThan(1);
    expect(Math.abs(length(sub(j.shoulderL.p, j.elbowL.p)) - arm)).toBeLessThan(0.08);
  });
});

describe('score', () => {
  const land = (over: object) => ({ type: 'land', quality: 'clean', spin: 0, flip: 0, grab: 0, grabKind: 'indy', kicks: 0, hold: 0, air: 2, ...over }) as const;

  it('builds a combo, pays less for repeats and drops it on a fall', () => {
    const s = new Score();
    expect(s.onEvent(land({ spin: 360 }))).toMatchObject({ name: '360', points: 250, combo: 1 });
    expect(s.onEvent(land({ flip: -1 }))).toMatchObject({ name: 'Backflip', points: 700, combo: 2 });
    expect(s.onEvent(land({ flip: -1 }))).toMatchObject({ points: 630, combo: 3 });
    s.onEvent({ type: 'wipeout', reason: 'landing' });
    expect(s.combo).toBe(1);
    expect(s.total).toBe(1580);
  });

  it('names and pays board tricks and grabs', () => {
    const s = new Score();
    expect(s.onEvent(land({ kicks: 1 }))).toMatchObject({ name: 'Board Spin', points: 450 });
    expect(new Score().onEvent(land({ hold: 0.5 }))).toMatchObject({ name: 'Board Hold', points: 750 });
    expect(new Score().onEvent(land({ grab: 1, grabKind: 'method', spin: 180 }))!.name).toBe('180 + Method');
  });

  it('ends the combo when time runs out', () => {
    const s = new Score();
    s.onEvent(land({ spin: 180 }));
    s.step(20);
    expect(s.combo).toBe(1);
  });
});

describe('automatic quality', () => {
  const feed = (a: AutoQuality, ms: number, gpu: number, from: 'low' | 'medium' | 'high') => {
    let q = from as string;
    for (let i = 0; i < 12000 / ms; i++) q = a.push(ms, gpu, q as 'low') ?? q;
    return q;
  };
  it('steps down on a slow card and does not climb back', () => {
    const a = new AutoQuality();
    expect(feed(a, 40, 38, 'high')).toBe('low');
    expect(feed(a, 16.6, 4, 'low')).toBe('low');
  });
  it('leaves quality alone when the tab is throttled but the card is idle', () => {
    expect(feed(new AutoQuality(), 33, 3, 'high')).toBe('high');
    expect(feed(new AutoQuality(), 1000, 3, 'high')).toBe('high');
  });
});

describe('chase camera', () => {
  it.each([
    ['bot', botPlayer()],
    ['random', randomPlayer(9)],
  ] as const)('stays out of the water and moves smoothly (%s)', (_, player) => {
    const camera = new ChaseCamera();
    let i = 0, wet = 0, frames = 0, turnWorst = 0;
    let snapsIn = 0, jumpsOut = 0;
    let last: ReturnType<ChaseCamera['update']> | null = null;
    let recovers = 0;
    run(90, player, (s, t, f) => {
      if (++i % 2) return;
      if (s.recoverCount !== recovers || (s.mode !== 'ride' && s.mode !== 'air')) {
        recovers = s.recoverCount;
        camera.reset();
        last = null;
        return;
      }
      const pose = camera.update(s.pose, s.side, f, t, 1 / 60);
      frames++;
      if (f.clearance(pose.position.x, pose.position.y, pose.position.z, t).distance < 0.15) wet++;
      if (last) {
        const a = sub(last.target, last.position), b = sub(pose.target, pose.position);
        // A snap towards the rider is allowed when a lip falls on the camera;
        // a jump away from the rider never is.
        if (length(sub(pose.position, last.position)) > (s.speed + 45) / 60) {
          const change = length(sub(pose.position, s.pose.position)) - length(sub(last.position, s.previous.position));
          if (change < -0.3) snapsIn++;
          else if (change > 0.3) jumpsOut++;
        }
        turnWorst = Math.max(turnWorst, Math.acos(Math.min(1, dot(a, b) / (length(a) * length(b)))));
      }
      last = pose;
    });
    console.log(`camera ${_}: wet ${wet}/${frames}, snaps in ${snapsIn}, jumps ${jumpsOut}, worst turn ${((turnWorst * 180) / Math.PI).toFixed(1)} deg/frame`);
    expect(wet / frames).toBeLessThan(0.005);
    expect(jumpsOut).toBe(0);
    // The bot stays in clean water, the random player lives in the white water.
    expect(snapsIn / frames).toBeLessThan(_ === 'bot' ? 0.0005 : 0.01);
    expect(turnWorst).toBeLessThan(_ === 'bot' ? 0.06 : 0.35);
  });
});
