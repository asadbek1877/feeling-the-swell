import { addScaled, dot, length, lerp, normalize, scale, sub, v3 } from '../core/vec';
import type { Vec3, WaveField } from '../ocean/waveField';
import { BONES, JOINTS, type Joint, type Joints } from './rider';

const STEP = 1 / 60;
const GRAVITY = 9.81;
const LEASH = 2.4;
const ITERATIONS = 6;

interface Particle {
  p: Vec3;
  last: Vec3;
  /** Outward acceleration when fully under water; more than gravity = floats. */
  lift: number;
  drag: number;
}

/**
 * Rider and board after a fall: joined particles (Verlet integration) that fall,
 * float and are dragged along by the moving water.
 */
export class Ragdoll {
  readonly joints = {} as Record<Joint, Particle>;
  readonly nose: Particle;
  readonly tail: Particle;
  private readonly links: [Particle, Particle, number, boolean][] = [];
  private pending = 0;
  private age = 0;

  constructor(joints: Joints, board: { position: Vec3; forward: Vec3; normal: Vec3 }, velocity: Vec3, spin: Vec3) {
    const make = (p: Vec3, lift: number, drag: number, extra: Vec3): Particle => {
      // Rotation about the board's centre carries over into the fall.
      const r = sub(p, board.position);
      const turn = v3(spin.y * r.z - spin.z * r.y, spin.z * r.x - spin.x * r.z, spin.x * r.y - spin.y * r.x);
      const v = addScaled(addScaled(velocity, turn, 1), extra, 1);
      return { p: { ...p }, last: addScaled(p, v, -STEP), lift, drag };
    };
    for (const j of JOINTS) this.joints[j] = make(joints[j], 34, 3.4, scale(board.normal, 1.5));
    this.nose = make(addScaled(board.position, board.forward, 0.9), 26, 1.6, scale(board.normal, -1));
    this.tail = make(addScaled(board.position, board.forward, -0.9), 26, 1.6, scale(board.normal, 1.5));
    const link = (a: Particle, b: Particle, rigid = true) => this.links.push([a, b, length(sub(a.p, b.p)), rigid]);
    for (const [a, b] of BONES) link(this.joints[a], this.joints[b]);
    // Braces keep the trunk from folding flat.
    const j = this.joints;
    link(j.shoulderL, j.shoulderR);
    link(j.shoulderL, j.hipR);
    link(j.shoulderR, j.hipL);
    link(j.head, j.shoulderL);
    link(j.head, j.shoulderR);
    link(this.nose, this.tail);
    this.links.push([j.footR, this.tail, LEASH, false]);
  }

  get centre(): Vec3 {
    return lerp(this.joints.hipL.p, this.joints.hipR.p, 0.5);
  }

  get all(): Particle[] {
    return [...Object.values(this.joints), this.nose, this.tail];
  }

  advance(field: WaveField, t: number, dt: number): void {
    this.pending += dt;
    while (this.pending >= STEP - 1e-9) {
      this.pending -= STEP;
      this.age += STEP;
      this.step(field, t);
    }
  }

  private step(field: WaveField, t: number): void {
    const c = this.centre;
    const near = field.clearance(c.x, c.y, c.z, t);
    const water = field.sample(c.x, near.q, t);
    // Broken water rolls forward with the wave; clean water only orbits.
    const broken = water.breakDistance < 0 && water.xi > -0.6 && water.xi < 2.2 ? 1 : 0;
    const pushed = water.xi > 0.2 && water.xi < 1.7 ? 1 : 0;
    // A body is dragged through the rising face rather than shot up by it.
    const flow = addScaled(water.velocity, v3(0, 0, field.config.waveSpeed), broken * 0.75 + (1 - broken) * pushed * 0.6);
    flow.y *= 0.75;
    for (const a of this.all) {
      const gap = field.clearance(a.p.x, a.p.y, a.p.z, t);
      const wet = Math.min(1, Math.max(0, -gap.distance / 0.45));
      let v = scale(sub(a.p, a.last), 1 / STEP);
      v.y -= GRAVITY * STEP;
      if (wet > 0) {
        // In a wave the pressure pushes out of the water at a right angle to its
        // surface, so a steep face carries the body ahead of it.
        v.y += a.lift * wet * gap.outY * STEP;
        v.z += a.lift * wet * gap.outZ * STEP;
        v = lerp(v, flow, 1 - Math.exp(-a.drag * wet * STEP));
        // Churning water tumbles the body; smooth in time, so it never jitters.
        const churn = (4 + 16 * broken) * wet * Math.exp(-this.age * 0.8) * STEP;
        const k = a.lift + a.p.x * 1.7;
        v.x += Math.sin(this.age * 9 + k) * churn;
        v.y += Math.sin(this.age * 7.3 + k * 1.9) * churn;
        v.z += Math.cos(this.age * 8.1 + k * 2.7) * churn;
      }
      const speed = length(v);
      if (speed > 30) v = scale(v, 30 / speed);
      a.last = { ...a.p };
      a.p = addScaled(a.p, v, STEP);
    }
    for (let i = 0; i < ITERATIONS; i++) {
      for (const [a, b, rest, rigid] of this.links) {
        const d = sub(b.p, a.p);
        const len = length(d) || 1e-6;
        if (!rigid && len <= rest) continue;
        const push = (0.5 * (len - rest)) / len;
        a.p = addScaled(a.p, d, push);
        b.p = addScaled(b.p, d, -push);
      }
    }
  }

  /** Board orientation; its deck side stays as near to "up" as it can. */
  board(): { position: Vec3; forward: Vec3; normal: Vec3 } {
    const forward = normalize(sub(this.nose.p, this.tail.p));
    const up = v3(0, 1, 0);
    let normal = addScaled(up, forward, -dot(up, forward));
    normal = length(normal) > 0.05 ? normalize(normal) : v3(1, 0, 0);
    return { position: lerp(this.nose.p, this.tail.p, 0.5), forward, normal };
  }
}
