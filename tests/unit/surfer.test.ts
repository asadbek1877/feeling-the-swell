import { describe, expect, it } from 'vitest';
import { ChaseCamera } from '../../src/camera/chaseCamera';
import { FIXED_DT, FixedLoop } from '../../src/core/loop';
import { createRandom } from '../../src/core/random';
import { dot, length, sub } from '../../src/core/vec';
import { defaultOcean } from '../../src/ocean/config';
import { WaveField } from '../../src/ocean/waveField';
import { botInput } from '../../src/surfer/bot';
import { defaultSurfer } from '../../src/surfer/config';
import { SurferController, type RideInput } from '../../src/surfer/controller';

const START = 60;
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
      held = { lean: Math.floor(rnd() * 3) - 1, trim: Math.floor(rnd() * 3) - 1, pump: rnd() > 0.6 };
    }
    return held;
  };
}

function checkStep(s: SurferController, t: number) {
  const p = s.pose;
  for (const v of [p.position, p.velocity, p.forward, p.normal]) {
    if (!Number.isFinite(v.x + v.y + v.z)) throw new Error(`not finite at t=${t}`);
  }
  if (length(sub(p.position, s.surface.position)) > 1e-9) throw new Error(`off the surface at t=${t}`);
  if (Math.abs(dot(p.forward, p.normal)) > 1e-6) throw new Error(`board not flat on water at t=${t}`);
}

describe('riding', () => {
  it.each([1, -1])('never strands a player who holds one direction (%i)', (lean) => {
    let off = 0, worst = 0;
    const { surfer } = run(60, () => ({ ...idle, lean }), (s) => {
      const lost = s.mode === 'ride' && (s.surface.xi < -1 || s.surface.xi > 4.5 || s.surface.breakDistance > 13);
      off = lost ? off + FIXED_DT : 0;
      worst = Math.max(worst, off);
    });
    expect(worst).toBeLessThan(1.5);
    expect(surfer.recoverCount).toBeGreaterThan(0);
  });

  it('bot rides 10 minutes without leaving the water or stalling', () => {
    let slow = 0, steps = 0, upsideDown = 0, top = 0, sum = 0;
    const { surfer } = run(600, botInput, (s, t) => {
      checkStep(s, t);
      if (s.mode !== 'ride') return;
      steps++;
      sum += s.speed;
      top = Math.max(top, s.speed);
      if (s.speed < 6) slow++;
      if (s.pose.normal.y < 0) upsideDown++;
    });
    console.log(`bot: mean ${(sum / steps).toFixed(1)} m/s, top ${top.toFixed(1)}, slow ${((slow / steps) * 100).toFixed(1)}%, recovers ${surfer.recoverCount}`);
    expect(upsideDown / steps).toBeLessThan(0.001);
    expect(slow / steps).toBeLessThan(0.02);
    expect(sum / steps).toBeGreaterThan(12);
    expect(top).toBeLessThan(42);
    // Each wave lasts about 40 s, then the rider is put on the next one.
    expect(surfer.recoverCount).toBeLessThan(26);
  });

  it.each([1, 2, 3, 4])('survives 2 minutes of random input (seed %i)', (seed) => {
    let jump = 0;
    let before: { x: number; y: number; z: number } | null = null;
    run(120, randomPlayer(seed), (s, t) => {
      checkStep(s, t);
      expect(s.speed).toBeLessThan(50);
      if (before && s.mode === 'ride' && s.previous.position !== s.pose.position) {
        jump = Math.max(jump, length(sub(s.pose.position, s.previous.position)));
      }
      before = s.pose.position;
    });
    // 0.6 m per step would be 72 m/s: anything above is a teleport.
    expect(jump).toBeLessThan(0.6);
  });

  it.each([30, 60, 144])('gives the same ride at %i FPS', (fps) => {
    const { field, surfer } = world();
    let step = 0;
    const loop = new FixedLoop((dt) => {
      const t = START + ++step * dt;
      surfer.step(botInput(surfer, field, t), t, dt);
    });
    while (step < 1200) loop.advance(1 / fps);
    const reference = world();
    for (let i = 1; i <= step; i++) {
      const t = START + i * FIXED_DT;
      reference.surfer.step(botInput(reference.surfer, reference.field, t), t, FIXED_DT);
    }
    expect(surfer.x).toBe(reference.surfer.x);
    expect(surfer.q).toBe(reference.surfer.q);
  });
});

describe('controls', () => {
  it('leaning right turns right, leaning left turns left', () => {
    for (const lean of [1, -1]) {
      const { field, surfer } = world();
      const f0 = surfer.pose.forward;
      const n = surfer.pose.normal;
      const right = { x: f0.y * n.z - f0.z * n.y, y: f0.z * n.x - f0.x * n.z, z: f0.x * n.y - f0.y * n.x };
      for (let i = 1; i <= 30; i++) surfer.step({ ...idle, lean }, START + i * FIXED_DT, FIXED_DT);
      expect(Math.sign(dot(surfer.pose.forward, right))).toBe(lean);
      expect(field.config.waveHeight).toBeGreaterThan(0);
    }
  });

  it('hands off, the board holds a line on the face', () => {
    let off = 0;
    run(25, () => idle, (s) => {
      if (s.surface.xi < 0.4 || s.surface.xi > 2.2 || s.surface.breakDistance > 9) off++;
    });
    expect(off).toBe(0);
  });

  it('trim is faster than coasting, braking is slower', () => {
    const speed = (trim: number) => run(1.2, () => ({ ...idle, trim })).surfer.speed;
    expect(speed(1)).toBeGreaterThan(speed(0));
    expect(speed(-1)).toBeLessThan(speed(0));
  });

  it('a pump released while climbing beats one released while dropping', () => {
    const boost = (vy: number) => {
      const { surfer } = world();
      for (let i = 1; i <= 60; i++) surfer.step({ ...idle, pump: true }, START + i * FIXED_DT, FIXED_DT);
      surfer.pose.velocity.y = vy;
      surfer.step(idle, START + 61 * FIXED_DT, FIXED_DT);
      return surfer.lastBoost;
    };
    expect(boost(6)).toBeGreaterThan(boost(-6) * 3);
  });
});

describe('chase camera', () => {
  it.each([
    ['bot', botInput],
    ['random', randomPlayer(9)],
  ] as const)('stays out of the water and moves smoothly (%s)', (_, player) => {
    const camera = new ChaseCamera();
    let i = 0, wet = 0, frames = 0, turnWorst = 0;
    let snapsIn = 0, jumpsOut = 0;
    let last: ReturnType<ChaseCamera['update']> | null = null;
    let recovers = 0;
    run(90, player, (s, t, f) => {
      if (++i % 2) return;
      if (s.recoverCount !== recovers || s.mode !== 'ride') {
        recovers = s.recoverCount;
        camera.reset();
        last = null;
        return;
      }
      const pose = camera.update(s.pose, f, t, 1 / 60);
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
