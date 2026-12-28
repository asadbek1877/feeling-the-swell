import type { Collider } from '../player/playerController';
import { addScaled, dot, length, lerp, normalize, scale, sub, v3 } from '../core/vec';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import { JOINTS, LINKS, type Frame, type Joint, type Joints } from './skeleton';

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
  /** Rest point of the water nearest to it at the last step. */
  near?: { x: number; z: number };
}

/**
 * Rider and board after a fall: joined particles (Verlet integration) that fall,
 * float and are dragged along by the moving water.
 */
export class Ragdoll {
  readonly joints = {} as Record<Joint, Particle>;
  readonly nose: Particle;
  readonly tail: Particle;
  /** 0 keeps the distance, 1 is a longest and -1 a shortest distance. */
  private readonly links: [Particle, Particle, number, -1 | 0 | 1][] = [];
  private pending = 0;
  private age = 0;
  /** How churned the water around the body is, 0..1 */
  private churned = 0;

  constructor(joints: Joints, board: Frame, velocity: Vec3, spin: Vec3) {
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
    const link = (a: Particle, b: Particle) => this.links.push([a, b, length(sub(a.p, b.p)), 0]);
    for (const [a, b] of LINKS) link(this.joints[a], this.joints[b]);
    // Braces keep the trunk from folding flat.
    const j = this.joints;
    link(j.face, j.shoulderL);
    link(j.face, j.shoulderR);
    link(j.shoulderL, j.hipR);
    link(j.shoulderR, j.hipL);
    link(j.head, j.shoulderL);
    link(j.head, j.shoulderR);
    link(this.nose, this.tail);
    // Knees, elbows, wrists and ankles fold only so far.
    const atLeast = (a: Particle, b: Particle, far: number) => this.links.push([a, b, far, -1]);
    for (const s of ['L', 'R'] as const) {
      atLeast(j[`hip${s}`], j[`foot${s}`], 0.36);
      atLeast(j[`shoulder${s}`], j[`hand${s}`], 0.24);
      atLeast(j[`knee${s}`], j[`toe${s}`], 0.42);
      atLeast(j[`elbow${s}`], j[`tip${s}`], 0.37);
      atLeast(j[`knee${s}`], j[`shoulder${s}`], 0.3);
    }
    atLeast(j.kneeL, j.kneeR, 0.14);
    this.links.push([j.footR, this.tail, LEASH, 1]);
  }

  get centre(): Vec3 {
    return lerp(this.joints.hipL.p, this.joints.hipR.p, 0.5);
  }

  get all(): Particle[] {
    return [...Object.values(this.joints), this.nose, this.tail];
  }

  /** Whether the water has calmed down enough around the body to swim. */
  get calm(): boolean {
    return this.age > 1.2 && this.churned < 0.25;
  }

  advance(sea: OceanSimulation, dt: number, collide?: Collider): void {
    this.pending += dt;
    while (this.pending >= STEP - 1e-9) {
      this.pending -= STEP;
      this.age += STEP;
      this.step(sea, collide);
    }
  }

  private step(sea: OceanSimulation, collide?: Collider): void {
    const near = sea.nearest(this.centre);
    const water = sea.sample(near.x, near.z);
    // Broken water rolls forward with the wave; clean water only orbits.
    const xi = water.xi, wave = water.wave;
    const broken = water.breakDistance < 0 && xi > -0.6 && xi < 2.2 ? 1 : 0;
    const pushed = xi > 0.2 && xi < 1.7 ? Math.min(1, water.height / 2) : 0;
    this.churned = Math.max(this.churned * Math.exp(-1.6 * STEP), broken * Math.min(1, water.height));
    // A body is dragged through the rising face rather than shot up by it.
    const c = wave ? wave.wave.speed : 0;
    const along = wave ? v3(wave.wave.dirX * c, 0, wave.wave.dirZ * c) : v3();
    // The wave drags the body along at first, then rolls on over it.
    const caught = Math.exp(-0.75 * Math.max(0, this.age - 0.6));
    const flow = addScaled(water.velocity, along, (broken * 0.7 + (1 - broken) * pushed * 0.5) * caught);
    flow.y *= 0.75;
    const turn = Math.floor(this.age / STEP);
    this.all.forEach((a, i) => {
      // Now and then the whole neighbourhood is searched, in case the water folded over.
      const gap = sea.nearest(a.p, (turn + i) % 24 ? a.near : undefined);
      a.near = gap;
      const wet = Math.min(1, Math.max(0, -gap.distance / 0.45));
      let v = scale(sub(a.p, a.last), 1 / STEP);
      v.y -= GRAVITY * STEP;
      if (wet > 0) {
        // In a wave the pressure pushes out of the water at a right angle to its
        // surface, so a steep face carries the body ahead of it. Foam carries less.
        const lift = a.lift * wet * (1 - 0.3 * this.churned) * STEP;
        v = addScaled(v, v3(gap.outX, gap.outY, gap.outZ), lift);
        v = lerp(v, flow, 1 - Math.exp(-a.drag * wet * STEP));
        // Churning water tumbles the body; smooth in time, so it never jitters.
        const churn = (4 * Math.exp(-this.age * 0.8) + 17 * this.churned) * wet * STEP;
        const k = a.lift + a.p.x * 1.7;
        v.x += Math.sin(this.age * 9 + k) * churn;
        v.y += Math.sin(this.age * 7.3 + k * 1.9) * churn;
        v.z += Math.cos(this.age * 8.1 + k * 2.7) * churn;
      }
      const speed = length(v);
      if (speed > 30) v = scale(v, 30 / speed);
      a.last = { ...a.p };
      a.p = addScaled(a.p, v, STEP);
      const ground = sea.map.height(a.p.x, a.p.z) + 0.12;
      if (a.p.y < ground) a.p.y = ground;
      const rock = collide?.(a.p, 0.15);
      if (rock) a.p = addScaled(a.p, rock.normal, rock.depth);
    });
    for (let i = 0; i < ITERATIONS; i++) {
      for (const [a, b, rest, limit] of this.links) {
        const d = sub(b.p, a.p);
        const len = length(d) || 1e-6;
        if ((len - rest) * limit < 0) continue;
        const push = (0.5 * (len - rest)) / len;
        a.p = addScaled(a.p, d, push);
        b.p = addScaled(b.p, d, -push);
      }
    }
  }

  /** Body and board `extra` seconds after the last call of `advance`. */
  figure(extra: number): { joints: Joints; board: Frame } {
    const k = Math.min(1, (this.pending + extra) / STEP);
    const at = (a: Particle) => lerp(a.last, a.p, k);
    const joints = {} as Joints;
    for (const j of JOINTS) joints[j] = at(this.joints[j]);
    return { joints, board: this.board(at(this.nose), at(this.tail)) };
  }

  /** Board orientation; its deck side stays as near to "up" as it can. */
  private board(nose: Vec3, tail: Vec3): Frame {
    const forward = normalize(sub(nose, tail));
    const up = v3(0, 1, 0);
    let normal = addScaled(up, forward, -dot(up, forward));
    normal = length(normal) > 0.05 ? normalize(normal) : v3(1, 0, 0);
    return { position: lerp(nose, tail, 0.5), forward, normal };
  }
}
