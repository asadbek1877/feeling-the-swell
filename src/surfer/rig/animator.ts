import { addScaled, clamp, cross, dot, length, lerp, normalize, scale, sub, v3 } from '../../core/vec';
import type { Vec3 } from '../../ocean/waveField';
import { boardOffset, HOLD_GRIP, type BoardOffset, type BoardTrick } from './boardPath';
import { CHANNELS, POSES, STANCE, type Channel, type Pose } from './poses';
import { place, riderBasis, SIZE, toWorld, type Basis, type Frame, type Joints } from './skeleton';

export type GrabKind = 'indy' | 'method' | 'nose' | 'tail';

/** What the rider is doing now; the animator never looks at the physics itself. */
export interface Motion {
  air: boolean;
  /** -1..1, + = towards the toe side (up the wave) */
  lean: number;
  /** Pump charge 0..1 */
  charge: number;
  speed: number;
  /** m/s up the face */
  climb: number;
  /** 0..1, how deep in the barrel */
  barrel: number;
  airTime: number;
  /** Seconds until the board meets the water */
  left: number;
  /** -1..1, share of the full trick speed right now */
  spin: number;
  flip: number;
  grab: GrabKind | null;
  board: BoardTrick | null;
  /** Progress of the board trick, see `boardOffset` */
  boardP: number;
  /** Acceleration in rider space, m/s2 */
  push: Vec3;
  /** Rotation of the board in rider space, rad/s */
  turn: Vec3;
}

export interface Figure {
  joints: Joints;
  board: Frame;
}

const COUNT = CHANNELS.length;
const at = Object.fromEntries(CHANNELS.map((c, i) => [c, i])) as Record<Channel, number>;
const REST = Float64Array.from(CHANNELS, (c) => STANCE[c]);
/** Poses as index-value pairs. */
const compiled = new Map<Pose, [number, number][]>(
  Object.values(POSES).map((p) => [p, Object.entries(p).map(([c, v]) => [at[c as Channel], v] as [number, number])]),
);

/** Spring of each channel: hertz and damping (below 1 it overshoots a little, like a loose arm). */
const SPRINGS: [RegExp, number, number][] = [
  [/^hy$/, 3.6, 0.6], [/^h[xz]$/, 3.6, 0.8], [/^p.$/, 4.2, 0.85], [/^c.$/, 3.6, 0.72], [/^l.$/, 4.6, 0.85],
  [/^[ab][xyz]$/, 3.1, 0.58], [/^[fr].$/, 6, 0.95], [/^(tilt|twist|nose)$/, 2.6, 0.8],
];
const STIFF = new Float64Array(COUNT), DAMP = new Float64Array(COUNT);
CHANNELS.forEach((c, i) => {
  const [, hertz, damping] = SPRINGS.find(([r]) => r.test(c))!;
  const w = hertz * 2 * Math.PI;
  STIFF[i] = w * w;
  DAMP[i] = 2 * damping * w;
});

const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Where each grab holds the board, in board space; `L` is the front hand. */
export const GRABS: Record<GrabKind, { hand: 'L' | 'R'; at: Vec3 }> = {
  indy: { hand: 'R', at: v3(-0.06, 0.08, 0.25) },
  method: { hand: 'L', at: v3(0.1, 0.08, -0.25) },
  nose: { hand: 'L', at: v3(0.76, 0.14, 0.1) },
  tail: { hand: 'R', at: v3(-0.82, 0.08, 0.12) },
};

interface Grip {
  /** 0 = free arm, 1 = the hand is on `place` */
  weight: number;
  place: Vec3;
  /** Board space or rider space */
  onBoard: boolean;
}
type Wanted = Readonly<Grip>;
const free = (): Grip => ({ weight: 0, place: v3(), onBoard: true });

/** Which way knees and elbows point: front knee, rear knee, front elbow, rear elbow. */
type Bends = [Vec3, Vec3, Vec3, Vec3];

export const POP_UP_TIME = 0.95;

/**
 * Turns what the rider does into a pose. Key poses are layered into targets,
 * springs carry the body there with weight and follow-through, and inverse
 * kinematics keeps feet on the board and hands on what they hold. Limbs
 * therefore never stretch and no change of state can make the body jump.
 */
export class Animator {
  private value = Float64Array.from(REST);
  private before = Float64Array.from(REST);
  private readonly speed = new Float64Array(COUNT);
  private readonly target = Float64Array.from(REST);
  private grips = { L: free(), R: free() };
  private gripsBefore = { L: 0, R: 0 };
  private board: { kind: BoardTrick | null; p: number; before: number; sway: number } = { kind: null, p: 0, before: 0, sway: 0 };
  private swaySpeed = 0;
  /** Remembered, so that a joint swings round instead of flipping when its direction is unclear. */
  private bends: Bends | null = null;
  private bendsBefore: Bends | null = null;
  private time = 0;
  private barrel = 0;
  private popUp = POP_UP_TIME;
  private absorb = 0;
  private wobble = 0;
  private cheerLeft = 0;
  private cheerPose: Pose = POSES.cheer;

  /** Lying on the board at the start of a wave, about to jump up. */
  start(): void {
    this.popUp = 0;
    this.absorb = this.wobble = this.cheerLeft = this.barrel = 0;
    this.grips = { L: free(), R: free() };
    this.gripsBefore = { L: 0, R: 0 };
    this.board = { kind: null, p: 0, before: 0, sway: 0 };
    this.speed.fill(0);
    this.bends = this.bendsBefore = null;
    this.target.set(REST);
    this.layer(POSES.prone, 1);
    this.value.set(this.target);
    this.before.set(this.target);
  }

  /** The board hits the water at `speed` m/s; `shaky` 0..1 is how badly. */
  land(speed: number, shaky: number): void {
    this.absorb = 1;
    this.wobble = shaky;
    const hit = clamp(speed, 0, 16);
    this.speed[at.hy] -= hit * 0.32;
    this.speed[at.cp] += hit * 0.35;
    this.speed[at.ay] -= hit * 0.3;
    this.speed[at.by] -= hit * 0.3;
  }

  /** Celebrates with one arm, or with both. */
  cheer(both: boolean): void {
    this.cheerLeft = 1.15;
    this.cheerPose = both ? POSES.cheer : POSES.shaka;
  }

  /** A hand is in the water or on the wall of the barrel. */
  get dragging(): boolean {
    return !this.grips.R.onBoard && this.grips.R.weight > 0.6;
  }

  private layer(pose: Pose, weight: number): void {
    if (weight <= 0) return;
    const w = Math.min(1, weight);
    for (const [i, v] of compiled.get(pose)!) this.target[i] += (v - this.target[i]) * w;
  }

  private hold(side: 'L' | 'R', wanted: Wanted | null, dt: number): void {
    const g = this.grips[side];
    // From the water to the board the hand first lets go.
    if (wanted && wanted.onBoard !== g.onBoard && g.weight > 0.02) wanted = null;
    if (wanted && wanted.weight > 0) {
      const k = g.weight < 0.02 ? 1 : 1 - Math.exp(-12 * dt);
      g.place = lerp(g.place, wanted.place, k);
      g.onBoard = wanted.onBoard;
    }
    g.weight += ((wanted?.weight ?? 0) - g.weight) * (1 - Math.exp(-(wanted ? 9 : 14) * dt));
    if (g.weight < 1e-3) g.weight = 0;
  }

  step(m: Motion, dt: number): void {
    this.before.set(this.value);
    this.gripsBefore.L = this.grips.L.weight;
    this.gripsBefore.R = this.grips.R.weight;
    this.board.before = m.board === this.board.kind ? this.board.p : 0;
    this.board.kind = m.board;
    this.board.p = m.boardP;
    this.time += dt;
    const t = this.target, time = this.time;
    t.set(REST);
    let left: Wanted | null = null, right: Wanted | null = null;

    if (m.air) {
      this.barrel = 0;
      const rotating = Math.max(Math.abs(m.spin), Math.abs(m.flip));
      this.layer(POSES.air, 1);
      this.layer(POSES.pop, 1 - smooth(0.1, 0.42, m.airTime));
      this.layer(POSES.spin, Math.abs(m.spin) * 0.9);
      this.layer(m.flip > 0 ? POSES.frontflip : POSES.backflip, Math.abs(m.flip));
      // Head and shoulders lead the spin, the legs follow.
      t[at.py] -= m.spin * 0.25;
      t[at.cy] -= m.spin * 0.55;
      t[at.ly] -= m.spin * 0.75;
      if (m.grab) {
        const g = GRABS[m.grab];
        this.layer(POSES[m.grab], 1);
        const grip = { place: g.at, onBoard: true, weight: 1 };
        if (g.hand === 'L') left = grip;
        else right = grip;
      }
      if (m.board === 'spin') this.layer(POSES.hover, smooth(-0.02, 0.1, m.boardP) * smooth(1, 0.86, m.boardP));
      if (m.board === 'hold') {
        // Down to the rail first, then up with the board.
        this.layer(POSES.indy, (1 - smooth(0.05, 0.5, m.boardP)) * Math.min(1, m.boardP * 10));
        this.layer(POSES.hold, smooth(0.08, 0.7, m.boardP));
        // Feet out of the way while the board swings past them.
        const clear = Math.sin(Math.PI * m.boardP);
        t[at.fy] += 0.3 * clear;
        t[at.ry] += 0.3 * clear;
        left = { place: HOLD_GRIP, onBoard: true, weight: Math.min(1, m.boardP * 12) };
      }
      const away = m.board === 'hold' ? m.boardP : m.board ? 1 - smooth(0.8, 1, m.boardP) : 0;
      this.layer(POSES.land, smooth(0.6, 0.2, m.left) * (1 - rotating * 0.85) * (1 - away) * (m.grab ? 0.35 : 1));
    } else {
      const up = smooth(2, 9, m.climb), down = smooth(1, 8, -m.climb);
      this.barrel += (m.barrel - this.barrel) * (1 - Math.exp(-5 * dt));
      this.layer(POSES.tuck, 0.3 * smooth(9, 19, m.speed) + 0.6 * down);
      this.layer(POSES.toeTurn, Math.max(0, m.lean) * (1 - 0.65 * up));
      this.layer(POSES.heelTurn, Math.max(0, -m.lean) * (1 - 0.35 * down));
      this.layer(POSES.climb, up * 0.85);
      this.layer(POSES.barrel, this.barrel);
      this.layer(POSES.coil, Math.max(m.charge, this.absorb * 0.75));
      // The rear hand cuts the water in a hard toe-side turn and feels the wall in the barrel.
      const drag = smooth(0.55, 0.95, m.lean) * (1 - smooth(3, 7, m.climb)) * smooth(7, 11, m.speed);
      if (this.barrel > 0.2) right = { place: v3(-0.42, 0.62, 0.62), onBoard: false, weight: smooth(0.2, 0.7, this.barrel) };
      else if (drag > 0.02) right = { place: v3(-0.42, 0.3, 0.66), onBoard: false, weight: drag };
    }

    if (this.popUp < POP_UP_TIME) {
      this.popUp += dt;
      const u = this.popUp;
      this.layer(POSES.press, 1 - smooth(0.45, 0.8, u));
      this.layer(POSES.prone, 1 - smooth(0.12, 0.42, u));
      const weight = 1 - smooth(0.45, 0.62, u);
      if (weight > 0) {
        left = { place: v3(0.2, 0.12, -0.23), onBoard: true, weight };
        right = { place: v3(0.2, 0.12, 0.23), onBoard: true, weight };
      }
    } else if (this.cheerLeft > 0) {
      const w = smooth(0, 0.25, this.cheerLeft) * smooth(1.15, 0.95, this.cheerLeft);
      this.layer(this.cheerPose, w * (1 - Math.abs(m.lean) * 0.6) * (1 - m.charge) * (m.air ? 0 : 1));
      t[at.ay] += 0.05 * Math.sin(time * 17) * w;
    }
    this.cheerLeft = Math.max(0, this.cheerLeft - dt);
    this.absorb *= Math.exp(-5.5 * dt);
    this.wobble *= Math.exp(-1.7 * dt);

    this.alive(m, time);
    this.integrate(m, dt);
    this.hold('L', left, dt);
    this.hold('R', right, dt);
    this.bendsBefore = this.bends;
    const next = [v3(), v3(), v3(), v3()] as Bends;
    solve(this.value, this.offset(1), this.grips.L, this.grips.R, this.bends, next, 14 * dt);
    this.bends = next;
  }

  private offset(alpha: number): BoardOffset {
    const b = this.board;
    return boardOffset(b.kind, b.before + (b.p - b.before) * alpha, 1, b.sway + 0.06 * Math.sin(this.time * 3));
  }

  /** Small movements that never stop, and the arms waving after a bad landing. */
  private alive(m: Motion, time: number): void {
    const t = this.target;
    const busy = 0.5 + Math.min(1, m.speed / 20);
    const n = (f: number, o: number) => (Math.sin(time * f + o) + 0.6 * Math.sin(time * f * 1.73 + o * 2.1)) * busy;
    t[at.ax] += 0.012 * n(2.3, 0);
    t[at.ay] += 0.03 * n(2.9, 1);
    t[at.az] += 0.02 * n(2.1, 2);
    t[at.bx] += 0.012 * n(2.5, 3);
    t[at.by] += 0.03 * n(2.7, 4);
    t[at.bz] += 0.02 * n(1.9, 5);
    t[at.cr] += 0.025 * n(1.7, 6);
    t[at.cp] += 0.015 * Math.sin(time * 3.1); // breath
    t[at.hy] += 0.008 * n(3.7, 7);
    t[at.ly] += 0.05 * n(0.7, 8);
    const w = this.wobble;
    if (w < 0.02) return;
    t[at.ay] += 0.34 * w * Math.sin(time * 15);
    t[at.az] += 0.2 * w * Math.cos(time * 15);
    t[at.by] += 0.34 * w * Math.sin(time * 15 + 2.4);
    t[at.bz] += 0.2 * w * Math.cos(time * 15 + 2.4);
    t[at.cr] += 0.32 * w * Math.sin(time * 9.5);
    t[at.pr] -= 0.16 * w * Math.sin(time * 9.5);
    t[at.hz] += 0.07 * w * Math.sin(time * 7.7);
  }

  private integrate(m: Motion, dt: number): void {
    const v = this.value, s = this.speed, t = this.target;
    // Free parts lag behind what the board does under them.
    const px = clamp(m.push.x, -25, 25), py = clamp(m.push.y, -20, 35), pz = clamp(m.push.z, -25, 25);
    const force = (c: Channel, a: number) => (s[at[c]] += a * dt);
    const grounded = m.air || this.popUp < POP_UP_TIME ? 0 : 1;
    force('hy', -py * 2.6 * grounded);
    force('hx', -px * 1.2 * grounded);
    force('hz', -pz * 0.9 * grounded);
    force('cp', py * 3.2 * grounded);
    force('cr', px * 4 * grounded);
    force('ay', -py * 2.2);
    force('by', -py * 2.2);
    force('ax', -px * 1.6);
    force('bx', -px * 1.6);
    const turn = v3(clamp(m.turn.x, -8, 8), clamp(m.turn.y, -8, 8), clamp(m.turn.z, -8, 8));
    for (const [side, x] of [['a', 0.6], ['b', -0.6]] as const) {
      const swing = cross(turn, v3(x, 0.3, 0.1));
      force(`${side}x`, -swing.x * 9);
      force(`${side}y`, -swing.y * 9);
      force(`${side}z`, -swing.z * 9);
    }
    for (let i = 0; i < COUNT; i++) {
      s[i] += ((t[i] - v[i]) * STIFF[i] - s[i] * DAMP[i]) * dt;
      v[i] += s[i] * dt;
    }
    if (grounded && v[at.hy] < 0.38) {
      v[at.hy] = 0.38;
      s[at.hy] = Math.max(0, s[at.hy]);
    }
    // The held board swings like a pendulum.
    this.swaySpeed += (-this.board.sway * 60 - this.swaySpeed * 5 + (m.board === 'hold' ? m.turn.y * 6 - m.push.x * 0.6 : 0)) * dt;
    this.board.sway = clamp(this.board.sway + this.swaySpeed * dt, -0.5, 0.5);
  }

  /** Body and board in the world, `alpha` of the way through the last step. */
  figure(root: Frame, alpha: number): Figure {
    const c = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i++) c[i] = this.before[i] + (this.value[i] - this.before[i]) * alpha;
    const offset = this.offset(alpha);
    const weight = (s: 'L' | 'R') => this.gripsBefore[s] + (this.grips[s].weight - this.gripsBefore[s]) * alpha;
    const old = this.bendsBefore ?? this.bends;
    const bends = this.bends && (this.bends.map((b, i) => lerp(old![i], b, alpha)) as Bends);
    const joints = solve(c, offset, { ...this.grips.L, weight: weight('L') }, { ...this.grips.R, weight: weight('R') }, bends);
    // Tweaks turn body and board together about the middle of the body.
    const world = riderBasis(root);
    const tweak = rotation(c[at.twist], c[at.tilt], -c[at.nose]);
    const basis = tweak.map((a) => place(a, v3(), world)) as Basis;
    const heavy = v3(0, 0.75, 0);
    const position = place(sub(heavy, place(heavy, v3(), tweak)), root.position, world);
    const frame = { position, forward: basis[0], normal: basis[1] };
    return {
      joints: toWorld(joints, frame),
      board: { position: place(offset.position, position, basis), forward: place(offset.basis[0], v3(), basis), normal: place(offset.basis[1], v3(), basis) },
    };
  }
}

/** Axes after yaw (front to nose), pitch (bend forward) and roll (lean to the nose). */
function rotation(yaw: number, pitch: number, roll: number): Basis {
  const cw = Math.cos(yaw), sw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const turn = (x: number, y: number, z: number) => {
    const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
    return v3(x * cw + z1 * sw, y1, -x * sw + z1 * cw);
  };
  return [turn(cr, -sr, 0), turn(sr, cr, 0), turn(0, 0, 1)];
}

/** Middle joint of a two-part limb, bent towards `pole`; also the end it can really reach. */
function bend(a: Vec3, b: Vec3, upper: number, lower: number, pole: Vec3): [Vec3, Vec3] {
  const d = sub(b, a);
  const dir = normalize(d);
  const len = clamp(length(d), Math.abs(upper - lower) + 0.06, (upper + lower) * 0.998);
  const along = (upper * upper - lower * lower + len * len) / (2 * len);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = normalize(addScaled(pole, dir, -dot(pole, dir)));
  return [addScaled(addScaled(a, dir, along), side, out), addScaled(a, dir, len)];
}

const ARM = SIZE.upperArm + SIZE.forearm;
const LEG = SIZE.thigh + SIZE.shin;

/**
 * Joints in rider space for the given channels. Knees and elbows point along
 * `bends`; with `next` given, those directions are first turned towards where
 * the pose wants them, by the share `rate`, and written there.
 */
function solve(c: Float64Array, board: BoardOffset, gripL: Grip, gripR: Grip, bends: Bends | null, next?: Bends, rate = 0): Joints {
  const pelvis = rotation(c[at.py], c[at.pp], c[at.pr]);
  const chest = rotation(c[at.cy], c[at.cp], c[at.cr]);
  // A neck turns only so far.
  const skull = rotation(c[at.cy] + clamp(c[at.ly] - c[at.cy], -1.15, 1.15), c[at.cp] + clamp(c[at.lp] - c[at.cp], -1.05, 0.8), c[at.lr]);
  const foot = (x: Channel, y: Channel, z: Channel, yaw: Channel, pitch: Channel) => {
    const down = 0.36 + c[at[pitch]];
    const dir = v3(Math.sin(c[at[yaw]]) * Math.cos(down), -Math.sin(down), Math.cos(c[at[yaw]]) * Math.cos(down));
    return { ankle: v3(c[at[x]], c[at[y]], c[at[z]]), dir };
  };
  const front = foot('fx', 'fy', 'fz', 'fw', 'fp'), rear = foot('rx', 'ry', 'rz', 'rw', 'rp');
  const lift = (up: number, ahead: number) => v3(0, clamp(up, -0.1, 0.5) * 0.11, clamp(ahead, -0.2, 0.5) * 0.08);
  const shrug = { L: lift(c[at.ay], c[at.az]), R: lift(c[at.by], c[at.bz]) };
  const grips = { L: gripL, R: gripR };
  const held = {
    L: grips.L.onBoard ? place(grips.L.place, board.position, board.basis) : grips.L.place,
    R: grips.R.onBoard ? place(grips.R.place, board.position, board.basis) : grips.R.place,
  };

  let hips = v3(c[at.hx], c[at.hy], c[at.hz]);
  const j = {} as Joints;
  const trunk = () => {
    j.spine = addScaled(hips, pelvis[1], SIZE.waist);
    const neck = addScaled(j.spine, chest[1], SIZE.ribs);
    for (const [s, sign] of [['L', 1], ['R', -1]] as const) {
      j[`hip${s}`] = addScaled(hips, pelvis[0], SIZE.hipWidth * sign);
      const raised = shrug[s];
      j[`shoulder${s}`] = addScaled(addScaled(addScaled(neck, chest[0], SIZE.shoulderWidth * sign), chest[1], raised.y), chest[2], raised.z);
    }
    return neck;
  };
  // Move the body until the hands reach what they hold and the legs reach the board.
  for (let i = 0; i < 4; i++) {
    trunk();
    for (const s of ['L', 'R'] as const) {
      const g = grips[s];
      if (g.weight < 0.01) continue;
      const d = sub(held[s], j[`shoulder${s}`]);
      const far = length(d) - ARM * 0.985 - 0.03;
      if (far > 0) hips = addScaled(hips, normalize(d), far * g.weight ** 3); // gently at first
    }
    trunk();
    for (const [s, f] of [['L', front], ['R', rear]] as const) {
      const d = sub(f.ankle, j[`hip${s}`]);
      const far = length(d) - LEG * 0.985;
      if (far > 0) hips = addScaled(hips, normalize(d), far);
    }
  }
  const neck = trunk();
  const towards = (i: number, from: Vec3, to: Vec3, wanted: Vec3): Vec3 => {
    const dir = normalize(sub(to, from));
    const flat = (v: Vec3) => addScaled(v, dir, -dot(v, dir));
    if (!bends) return next ? (next[i] = normalize(flat(wanted))) : wanted;
    if (!next) return bends[i];
    // Nearly in line with the limb a wish says little, so it also pulls little.
    return (next[i] = normalize(addScaled(normalize(flat(bends[i])), flat(wanted), rate)));
  };
  j.head = addScaled(neck, normalize(addScaled(chest[1], skull[1], 1.1)), SIZE.neck);
  j.face = addScaled(j.head, skull[2], SIZE.face);

  for (const [s, f, sign] of [['L', front, 1], ['R', rear, -1]] as const) {
    // Knees follow the toes and stay a little apart.
    const pole = addScaled(addScaled(normalize(v3(f.dir.x, 0, f.dir.z)), pelvis[2], 0.5), pelvis[0], 0.35 * sign);
    const n = sign > 0 ? 0 : 1;
    [j[`knee${s}`], j[`foot${s}`]] = bend(j[`hip${s}`], f.ankle, SIZE.thigh, SIZE.shin, towards(n, j[`hip${s}`], f.ankle, normalize(pole)));
    j[`toe${s}`] = addScaled(j[`foot${s}`], f.dir, SIZE.foot);

    const g = grips[s];
    const [x, y, z] = s === 'L' ? [c[at.ax], c[at.ay], c[at.az]] : [c[at.bx], c[at.by], c[at.bz]];
    const shoulder = j[`shoulder${s}`];
    let hand = place(v3(x, y, z), shoulder, chest);
    if (g.weight > 0) {
      // The wrist stops short of the rail so that the fingers close round it.
      const wrist = addScaled(held[s], normalize(sub(shoulder, held[s])), 0.055);
      hand = lerp(hand, wrist, smooth(0, 1, g.weight));
    }
    const elbowOut = addScaled(addScaled(scale(chest[1], -0.75), chest[2], -0.55), chest[0], 0.35 * sign);
    const [elbow, wrist] = bend(shoulder, hand, SIZE.upperArm, SIZE.forearm, towards(n + 2, shoulder, hand, elbowOut));
    j[`elbow${s}`] = elbow;
    j[`hand${s}`] = wrist;
    const reach = normalize(sub(wrist, elbow));
    const relaxed = normalize(addScaled(addScaled(reach, chest[1], -0.12), chest[2], 0.12));
    const round = g.weight > 0 ? normalize(addScaled(normalize(sub(held[s], shoulder)), reach, 0.8)) : relaxed;
    j[`tip${s}`] = addScaled(wrist, normalize(lerp(relaxed, round, g.weight)), SIZE.hand);
  }
  return j;
}
