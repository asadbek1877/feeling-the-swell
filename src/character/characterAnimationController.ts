import { addScaled, clamp, cross, dot, length, lerp, normalize, scale, sub, v3 } from '../core/vec';
import type { Vec3 } from '../ocean/oceanSimulation';
import { boardOffset, HOLD_GRIP, type BoardOffset, type BoardTrick } from './boardPath';
import { createRandom } from '../core/random';
import { FIDGETS, type Fidget, type Spell } from './fidgets';
import { CHANNELS, POSES, STANCE, type Channel, type Pose } from './poses';
import { BIND, place, riderBasis, SIZE, toWorld, type Basis, type Frame, type Joint, type Joints } from './skeleton';

export type GrabKind = 'indy' | 'method' | 'nose' | 'tail';

export type AnimationMode = 'paddle' | 'dive' | 'ride' | 'air' | 'swim' | 'mount';

/** What the rider is doing now; the animator never looks at the physics itself. */
export interface Motion {
  mode: AnimationMode;
  /** -1..1, + = towards the toe side */
  lean: number;
  /** 0..1: a wave is about to arrive; up on the knees, eyes on it */
  ready: number;
  crouch: number;
  speed: number;
  /** m/s up the face */
  climb: number;
  /** 0..1, how deep in the barrel */
  barrel: number;
  /** 1 = the wall of water is on the toe side, -1 = behind the heels */
  wall: number;
  /** 0 = about to fall */
  balance: number;
  /** Shaken by whitewater, 0..1 */
  shaken: number;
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
  /** Which way it goes round, 1 or -1 */
  boardSide: number;
  /** Phase of the arm stroke in turns and how hard it is, 0..1 */
  stroke: number;
  effort: number;
  /** Turning while lying down, -1..1, + = right */
  steer: number;
  /** Depth under the surface, metres */
  depth: number;
  /** Progress of climbing on the board, 0..1 */
  mount: number;
  /** Where the player wants to go, -1..1 to the right */
  look: number;
  /** Working for more speed right now */
  sprint: boolean;
  /** Seconds without any command */
  calm: number;
  /** 0..1: standing on a board that has lost its way; at 1 the rider lies down */
  still: number;
  /** 0..1: out of breath */
  tired: number;
  /** A wave carries the board */
  riding: boolean;
  /** Acceleration in rider space, m/s2 */
  push: Vec3;
  /** Rotation of the board in rider space, rad/s */
  turn: Vec3;
  /** What the hand still lacks to be in the water, rider space; null while no hand is out */
  lacks: Vec3 | null;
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
  [...Object.values(POSES), ...Object.values(FIDGETS).flatMap((all) => all.flatMap((f) => (f.then ? [f.pose, f.then] : [f.pose])))]
    .map((p) => [p, Object.entries(p).map(([c, v]) => [at[c as Channel], v] as [number, number])]),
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

const ARMS = new Set(['ax', 'ay', 'az', 'bx', 'by', 'bz'].map((c) => at[c as Channel]));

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

export const POP_UP_TIME = 0.8;
const LIE_TIME = 0.6;
const CHEER_TIME = 1.35;
const FADE_TIME = 0.55;
/** Seconds without a command until the rider finds something to do. */
const BORED = 1.3;
const AIRS: readonly (Pose | null)[] = [null, POSES.tuckAir, POSES.openAir, POSES.shiftyAir];
const PLAIN = [POSES.shaka, POSES.fist, POSES.claim], GREAT = [POSES.cheer, POSES.claim, POSES.fist];
/** Rails beside the chest, where both hands press the board. */
const RAIL_L = v3(0.16, 0.1, -0.225), RAIL_R = v3(0.16, 0.1, 0.225);

/** Joints that hang on another one, from the trunk outwards. */
const HANGING: [Joint, Joint][] = [
  ...(['L', 'R'] as const).flatMap((s): [Joint, Joint][] => [
    [`shoulder${s}`, `elbow${s}`], [`elbow${s}`, `hand${s}`], [`hand${s}`, `tip${s}`], [`hip${s}`, `knee${s}`], [`knee${s}`, `foot${s}`], [`foot${s}`, `toe${s}`],
  ]),
  ['head', 'face'],
];
const TRUNK: [Joint, Joint][] = [['hipL', 'hipR'], ['hipL', 'spine'], ['hipR', 'spine'], ['spine', 'shoulderL'], ['spine', 'shoulderR'], ['shoulderL', 'shoulderR'], ['shoulderL', 'head'], ['shoulderR', 'head'], ['spine', 'head']];
const span = (a: Joint, b: Joint) => length(sub(BIND[a], BIND[b]));

/** Mixes `old` into `joints` by turning the bones: mixing positions alone would shrink the body on the way. */
function crossFade(joints: Joints, old: Joints, keep: number): void {
  const turned = HANGING.map(([a, b]) => normalize(lerp(normalize(sub(joints[b], joints[a])), normalize(sub(old[b], old[a])), keep)));
  for (const name of ['hipL', 'hipR', 'spine', 'shoulderL', 'shoulderR', 'head'] as const) joints[name] = lerp(joints[name], old[name], keep);
  for (let round = 0; round < 24; round++) {
    for (const [a, b] of TRUNK) {
      const d = sub(joints[b], joints[a]), l = length(d) || 1e-6, push = (0.5 * (span(a, b) - l)) / l;
      joints[a] = addScaled(joints[a], d, -push);
      joints[b] = addScaled(joints[b], d, push);
    }
  }
  HANGING.forEach(([a, b], i) => (joints[b] = addScaled(joints[a], turned[i], span(a, b))));
}

/**
 * Turns what the rider does into a pose. Key poses are layered into targets,
 * springs carry the body there with weight and follow-through, and inverse
 * kinematics keeps feet on the board and hands on what they hold. Limbs
 * therefore never stretch and no change of state can make the body jump.
 */
export class CharacterAnimationController {
  private value = Float64Array.from(REST);
  private before = Float64Array.from(REST);
  private readonly speed = new Float64Array(COUNT);
  private readonly target = Float64Array.from(REST);
  private grips = { L: free(), R: free() };
  private gripsBefore = { L: 0, R: 0 };
  private board: { kind: BoardTrick | null; p: number; before: number; sway: number; side: number } = { kind: null, p: 0, before: 0, sway: 0, side: 1 };
  private swaySpeed = 0;
  /** Remembered, so that a joint swings round instead of flipping when its direction is unclear. */
  private bends: Bends | null = null;
  private bendsBefore: Bends | null = null;
  private time = 0;
  private barrel = 0;
  /** How much further the hand goes to meet the water where it really is. */
  private stretch = v3();
  private popUp = POP_UP_TIME;
  private absorb = 0;
  private wobble = 0;
  private cheerLeft = 0;
  private cheerPose: Pose = POSES.cheer;
  private lie = LIE_TIME;
  /** Work for speed: how much, where in the swing, and for how long already. */
  private drive = 0;
  private pump = 0;
  private driven = 0;
  private fidget: { what: Fidget; t: number; on: number } | null = null;
  private lastFidget = -1;
  private boredom = 2.2;
  private airStyle = 0;
  private flying = false;
  /** Seconds since the head came out of the water after a fall. */
  private wet = 9;
  /** Seconds without paddling; the rider then sits up. */
  private idle = 0;
  private sitting = 0;
  private fade: { joints: Joints; left: number } | null = null;
  /** How closely the arms follow their target; strokes need more than the loose arms of a ride. */
  private armGrip = 1;

  /** Everybody moves in their own way. */
  constructor(seed = 1) {
    this.random = createRandom(seed * 7919);
  }
  private readonly random: () => number;

  /** Straight into the resting pose of a mode, without a transition. */
  reset(mode: AnimationMode): void {
    this.popUp = POP_UP_TIME;
    this.lie = LIE_TIME;
    this.fade = null;
    this.idle = 0;
    this.absorb = this.wobble = this.cheerLeft = this.barrel = this.drive = this.driven = 0;
    this.fidget = null;
    this.stretch = v3();
    this.flying = false;
    this.grips = { L: free(), R: free() };
    this.gripsBefore = { L: 0, R: 0 };
    this.board = { kind: null, p: 0, before: 0, sway: 0, side: 1 };
    this.speed.fill(0);
    this.bends = this.bendsBefore = null;
    this.target.set(REST);
    this.layer(mode === 'swim' ? POSES.tread : POSES.prone, 1);
    this.value.set(this.target);
    this.before.set(this.target);
  }

  /** From lying on the board to the feet in one jump. */
  popUpNow(): void {
    this.popUp = 0;
  }

  popUpDone(): void {
    this.popUp = POP_UP_TIME;
  }

  lieDown(): void {
    this.lie = 0;
  }

  /** Continues from a body that was moved by something else, such as the ragdoll. */
  from(joints: Joints): void {
    this.reset('swim');
    this.fade = { joints, left: FADE_TIME };
    this.wet = 0;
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
    this.cheerLeft = CHEER_TIME;
    const from = both ? GREAT : PLAIN;
    this.cheerPose = from[Math.floor(this.random() * from.length)];
  }

  /** A shout goes through the whole body. */
  shout(level: number): void {
    this.speed[at.cp] -= 1.6 * level;
    this.speed[at.lp] -= 2.4 * level;
    this.speed[at.ay] += 1.2 * level;
    this.speed[at.by] += 1.2 * level;
  }

  /** The hand that is in the water or on the wall of the barrel. */
  get dragging(): 'L' | 'R' | null {
    const { L, R } = this.grips;
    return !R.onBoard && R.weight > 0.6 ? 'R' : !L.onBoard && L.weight > 0.6 ? 'L' : null;
  }

  /** What to do when there is nothing to do. Returns the hand that trails in the water, if any. */
  private bored(m: Motion, dt: number): { left: Wanted | null; right: Wanted | null } {
    const spell: Spell | null = m.mode === 'paddle' ? (this.sitting > 0.85 && m.ready < 0.05 ? 'sit' : null)
      : m.mode !== 'ride' || this.popUp < POP_UP_TIME || this.barrel > 0.1 || m.balance < 0.7 || m.shaken > 0.15 || this.absorb > 0.3 || this.cheerLeft > 0 || Math.abs(m.lean) > 0.45 ? null
        : m.riding ? 'wave' : m.still > 0.55 ? null : m.speed < 4 ? 'stand' : 'glide';
    const free = spell !== null && m.calm > BORED;
    if (!this.fidget && free && (this.boredom -= dt) <= 0) {
      const all = FIDGETS[spell];
      let i = Math.floor(this.random() * (all.length - 1));
      if (i >= this.lastFidget) i++;
      this.lastFidget = i %= all.length;
      this.fidget = { what: all[i], t: 0, on: 1 };
      this.boredom = 0.5 + 2 * this.random();
    }
    const f = this.fidget, none = { left: null, right: null };
    if (!f) return none;
    f.t += dt;
    // A command ends it at once.
    if (!free) f.on -= dt * 6;
    if (f.t >= f.what.seconds || f.on <= 0) {
      this.fidget = null;
      return none;
    }
    const w = smooth(0, 0.35, f.t) * smooth(f.what.seconds, f.what.seconds - 0.4, f.t) * smooth(0, 1, f.on), half = f.what.then ? smooth(0.42, 0.56, f.t / f.what.seconds) : 0;
    this.layer(f.what.pose, w);
    if (f.what.then) this.layer(f.what.then, w * half);
    f.what.move?.((c, v) => (this.target[at[c]] += v * w), f.t);
    if (f.what.lean) return { left: { place: v3(-0.62, 0.1, -0.15), onBoard: true, weight: w }, right: { place: v3(-0.62, 0.1, 0.15), onBoard: true, weight: w } };
    if (!f.what.dip) return none;
    const calm = m.riding && m.wall < 0;
    return calm ? { left: { place: v3(0.12, 0.34, -0.66), onBoard: false, weight: w }, right: null } : { left: null, right: { place: v3(-0.4, m.riding ? 0.26 : 0.03, 0.56), onBoard: false, weight: w } };
  }

  /** The body works for speed: down and up over the board, arms swinging along. */
  private work(m: Motion, dt: number): void {
    const on = m.sprint && m.mode === 'ride' && this.popUp >= POP_UP_TIME ? 1 : 0;
    this.drive += (on - this.drive) * (1 - Math.exp(-(on ? 7 : 5) * dt));
    this.driven = on ? this.driven + dt : Math.max(0, this.driven - 2 * dt);
    if (this.drive < 0.02) {
      this.pump = 0;
      return;
    }
    // Fast and hard at first; once the board runs, long easy strokes low over it.
    const fresh = Math.max(smooth(20, 9, m.speed), smooth(2.6, 0.8, this.driven));
    this.pump += (1.25 + 0.65 * fresh) * dt;
    const high = 0.5 - 0.5 * Math.cos((this.pump % 1) * Math.PI * 2), free = this.drive * (1 - 0.75 * Math.abs(m.lean)) * (1 - this.barrel) * (1 - 0.6 * smooth(3, 8, Math.abs(m.climb)));
    this.layer(POSES.tuck, 0.8 * free);
    this.layer(POSES.pumpLow, free * (1 - high) * (0.4 + 0.6 * fresh));
    this.layer(POSES.pumpHigh, free * high * (0.22 + 0.68 * fresh));
    // Weight from foot to foot drives the board on.
    const t = this.target, step = Math.sin(this.pump * Math.PI * 2) * free * (0.4 + 0.6 * fresh);
    t[at.hx] += 0.05 * step;
    t[at.pr] += 0.1 * step;
    t[at.nose] += 0.045 * step;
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
    this.board.side = m.boardSide;
    this.time += dt;
    const t = this.target, time = this.time;
    t.set(REST);
    let left: Wanted | null = null, right: Wanted | null = null;

    this.armGrip = 1;
    if (m.mode !== 'paddle') this.idle = 0;
    if (this.fade && (this.fade.left -= dt) <= 0) this.fade = null;
    if (m.mode === 'paddle' || m.mode === 'dive' || m.mode === 'mount' || m.mode === 'swim') {
      this.barrel = 0;
      [left, right] = this.inWater(m, dt);
      const habit = this.bored(m, dt);
      left = habit.left ?? left;
      right = habit.right ?? right;
    } else if (m.mode === 'air') {
      this.barrel = 0;
      const rotating = Math.max(Math.abs(m.spin), Math.abs(m.flip));
      if (!this.flying) this.airStyle = Math.floor(this.random() * AIRS.length);
      this.layer(POSES.air, 1);
      const style = AIRS[this.airStyle], plain = (1 - rotating) * (m.grab || m.board ? 0 : 1) * smooth(0.25, 0.55, m.airTime);
      if (style) this.layer(style, plain);
      // High up the arms never keep still.
      const paddle = m.airTime * 7;
      t[at.ay] += 0.09 * plain * Math.sin(paddle);
      t[at.az] += 0.07 * plain * Math.cos(paddle);
      t[at.by] += 0.09 * plain * Math.sin(paddle + 2.2);
      t[at.bz] += 0.07 * plain * Math.cos(paddle + 2.2);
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
      if (m.board && m.board !== 'hold') this.layer(POSES.hover, smooth(-0.02, 0.1, m.boardP) * smooth(1, 0.86, m.boardP));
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
      this.layer(POSES.spent, 0.75 * smooth(0.45, 0.9, m.tired) * smooth(12, 7, m.speed) * (1 - Math.abs(m.lean)) * (m.sprint ? 0 : 1));
      this.work(m, dt);
      const back = smooth(-0.62, -0.95, m.lean) * smooth(8, 12, m.speed) * (1 - up);
      this.layer(POSES.layback, back);
      this.layer(POSES.crouch, m.crouch);
      this.layer(m.wall > 0 ? POSES.barrel : POSES.backBarrel, this.barrel);
      this.layer(POSES.coil, this.absorb * 0.75);
      if (this.barrel > 0.05) {
        // Low, with small corrections all the time.
        t[at.hy] += 0.035 * this.barrel * Math.sin(time * 5.3);
        t[at.cr] += 0.05 * this.barrel * Math.sin(time * 3.7);
        t[at.ax] += 0.04 * this.barrel * Math.sin(time * 4.4);
      }
      // The hand next to the wave cuts the water in a hard turn and feels the wall in the barrel.
      const drag = smooth(0.55, 0.95, m.lean) * (1 - smooth(3, 7, m.climb)) * smooth(7, 11, m.speed);
      const feel = smooth(0.2, 0.7, this.barrel), ripple = 0.05 * Math.sin(time * 2.9);
      this.stretch = m.lacks && feel > 0 ? addScaled(this.stretch, m.lacks, 1 - Math.exp(-9 * dt)) : scale(this.stretch, Math.exp(-3 * dt));
      const far = length(this.stretch);
      if (far > 0.7) this.stretch = scale(this.stretch, 0.7 / far);
      const habit = this.bored(m, dt);
      if (feel > 0 && m.wall > 0) right = { place: addScaled(v3(-0.36, 0.6 + ripple, 0.64), this.stretch, 1), onBoard: false, weight: feel };
      else if (feel > 0) {
        left = { place: addScaled(v3(0.16, 0.6 + ripple, -0.68), this.stretch, 1), onBoard: false, weight: feel };
        right = { place: v3(-0.02, 0.1, 0.24), onBoard: true, weight: feel };
      } else if (drag > 0.02 && m.wall > 0) right = { place: v3(-0.42, 0.3, 0.66), onBoard: false, weight: drag };
      else if (back > 0.02) right = { place: v3(-0.5, 0.2, -0.6), onBoard: false, weight: back };
      else ({ left, right } = habit);
    }

    this.flying = m.mode === 'air';
    if (this.popUp < POP_UP_TIME && m.mode === 'ride') {
      this.popUp += dt * 1.5;
      const u = this.popUp;
      this.layer(POSES.press, 1 - smooth(0.32, 0.62, u));
      this.layer(POSES.prone, 1 - smooth(0.05, 0.28, u));
      const weight = 1 - smooth(0.34, 0.5, u);
      if (weight > 0) {
        left = { place: RAIL_L, onBoard: true, weight };
        right = { place: RAIL_R, onBoard: true, weight };
      }
    } else if (this.cheerLeft > 0) {
      const w = smooth(0, 0.3, this.cheerLeft) * smooth(CHEER_TIME, CHEER_TIME - 0.2, this.cheerLeft);
      this.layer(this.cheerPose, w * (1 - Math.abs(m.lean) * 0.6) * (m.mode === 'ride' ? 1 : 0));
      const beat = Math.sin(time * 17) * w;
      if (this.cheerPose === POSES.fist) t[at.by] += 0.13 * beat;
      else t[at.ay] += 0.05 * beat;
      t[at.hy] += 0.02 * beat;
    }
    this.cheerLeft = Math.max(0, this.cheerLeft - dt);
    this.absorb *= Math.exp(-5.5 * dt);
    this.wobble *= Math.exp(-1.7 * dt);

    this.alive(m, time, dt);
    this.integrate(m, dt);
    this.hold('L', left, dt);
    this.hold('R', right, dt);
    this.bendsBefore = this.bends;
    const next = [v3(), v3(), v3(), v3()] as Bends;
    solve(this.value, this.offset(1), this.grips.L, this.grips.R, this.bends, next, 14 * dt);
    this.bends = next;
  }

  /** Lying, sitting, diving, swimming and climbing on: everything but standing. */
  private inWater(m: Motion, dt: number): [Wanted | null, Wanted | null] {
    const t = this.target;
    let left: Wanted | null = null, right: Wanted | null = null;
    /** Arms go round: reach ahead, pull down and back, come forward over the water. */
    const stroke = (reach: number, deep: number, weight: number) => {
      for (const [side, sign, phase] of [['a', 1, 0], ['b', -1, 0.5]] as const) {
        const p = ((m.stroke + phase) % 1) * Math.PI * 2;
        const pull = Math.max(0, Math.sin(p)), back = Math.max(0, -Math.sin(p));
        const x = sign * (0.23 + 0.05 * pull + 0.15 * back), y = 0.02 + reach * Math.cos(p), z = 0.1 + deep * pull - 0.24 * back;
        t[at[`${side}x`]] += (x - t[at[`${side}x`]]) * weight;
        t[at[`${side}y`]] += (y - t[at[`${side}y`]]) * weight;
        t[at[`${side}z`]] += (z - t[at[`${side}z`]]) * weight;
      }
      // The body rolls towards the pulling arm.
      const roll = Math.sin(m.stroke * Math.PI * 2);
      t[at.tilt] -= roll * 0.07 * weight;
      t[at.cy] += roll * 0.09 * weight;
      this.armGrip = 1 + 1.8 * weight;
    };
    if (m.mode === 'paddle') {
      this.idle = m.effort > 0.12 || m.speed > 3.2 || m.shaken > 0.1 ? 0 : this.idle + dt;
      this.sitting += ((this.idle > 0.9 && m.ready < 0.1 ? 1 : 0) - this.sitting) * (1 - Math.exp(-(this.idle > 0 ? 2.6 : 7) * dt));
      this.layer(POSES.prone, 1);
      const effort = smooth(0.02, 0.3, m.effort) * (1 - this.sitting);
      t[at.cp] -= 0.1 * effort;
      stroke(0.5, 0.42, effort);
      const flutter = Math.sin(m.stroke * Math.PI * 4) * 0.05 * effort;
      t[at.fy] += 0.05 + flutter;
      t[at.ry] += 0.05 - flutter;
      t[at.cr] += m.steer * 0.16;
      t[at.ly] -= m.steer * 0.4;
      t[at.tilt] += m.steer * 0.1;
      const rest = (1 - effort) * (1 - this.sitting);
      if (rest > 0.02) {
        left = { place: RAIL_L, onBoard: true, weight: rest };
        right = { place: RAIL_R, onBoard: true, weight: rest };
      }
      this.layer(POSES.sit, this.sitting);
      if (this.sitting > 0.3) {
        // Legs dangle, eyes wander over the horizon.
        const w = this.sitting, time = this.time;
        t[at.fx] += 0.05 * w * Math.sin(time * 1.3);
        t[at.rx] += 0.05 * w * Math.sin(time * 1.3 + 2);
        t[at.ly] += w * (0.45 * Math.sin(time * 0.31) - 0.5 * m.look);
        t[at.cy] += w * 0.12 * Math.sin(time * 0.31);
        t[at.nose] += 0.03 * w * Math.sin(time * 1.1);
      }
      if (m.ready > 0.02) {
        // Up on the knees, hands on the rails, looking back over the shoulder at the wave.
        this.layer(POSES.kneel, m.ready);
        t[at.ly] += m.ready * 0.12 * Math.sin(this.time * 2.1);
        left = { place: RAIL_L, onBoard: true, weight: Math.max(rest, m.ready) };
        right = rest > 0.02 ? { place: RAIL_R, onBoard: true, weight: rest * (1 - m.ready) } : null;
      }
      if (this.lie < LIE_TIME) {
        this.lie += dt;
        this.layer(POSES.press, 1 - smooth(0.2, 0.6, this.lie));
        this.layer(POSES.crouch, 1 - smooth(0, 0.28, this.lie));
        const weight = smooth(0.1, 0.3, this.lie);
        left = { place: RAIL_L, onBoard: true, weight };
        right = { place: RAIL_R, onBoard: true, weight };
      }
    } else if (m.mode === 'dive') {
      const deep = smooth(0.25, 1.1, m.depth);
      this.layer(POSES.duck, 1);
      this.layer(POSES.glide, deep * 0.85);
      // Dolphin kicks: a wave runs from the chest to the feet.
      // On the way up the chest leads and the eyes look for the light.
      const rise = smooth(0.5, 2, m.climb);
      this.layer(POSES.breach, 0.9 * rise);
      const go = deep * (0.35 + 0.65 * m.effort) * (1 - 0.4 * rise), beat = m.stroke * Math.PI * 4;
      t[at.cp] += 0.14 * go * Math.sin(beat);
      t[at.pp] += 0.2 * go * Math.sin(beat - 0.9);
      t[at.hy] += 0.07 * go * Math.sin(beat - 0.9);
      t[at.fy] += 0.24 * go * Math.sin(beat - 1.9);
      t[at.ry] += 0.24 * go * Math.sin(beat - 1.75);
      t[at.tilt] += m.steer * 0.35 * deep;
      left = { place: RAIL_L, onBoard: true, weight: 1 };
      right = { place: RAIL_R, onBoard: true, weight: 1 };
      this.sitting = 0;
    } else {
      const go = smooth(0.05, 0.4, m.effort), time = this.time;
      this.layer(POSES.tread, 1);
      // Sculling hands and slow circles with the legs.
      t[at.ax] += 0.1 * Math.sin(time * 3.1);
      t[at.bx] -= 0.1 * Math.sin(time * 3.1);
      t[at.ay] += 0.06 * Math.cos(time * 3.1);
      t[at.by] += 0.06 * Math.cos(time * 3.1);
      t[at.fx] += 0.16 * Math.sin(time * 3.7);
      t[at.rx] -= 0.16 * Math.sin(time * 3.7);
      t[at.fy] += 0.12 * Math.cos(time * 3.7);
      t[at.ry] -= 0.12 * Math.cos(time * 3.7);
      // Water out of the eyes and the hair first.
      this.wet += dt;
      const shake = smooth(0.25, 0.45, this.wet) * smooth(1.35, 0.9, this.wet) * (1 - go);
      t[at.ly] += 0.42 * shake * Math.sin(this.wet * 34);
      t[at.lr] += 0.2 * shake * Math.sin(this.wet * 34 + 1);
      t[at.lp] += 0.25 * shake;
      this.layer(POSES.crawl, go);
      stroke(0.55, 0.5, go);
      const kick = Math.sin(time * 15) * 0.13 * go;
      t[at.fy] += kick;
      t[at.ry] -= kick;
      if (m.mode === 'mount') {
        this.layer(POSES.haul, smooth(0, 0.35, m.mount));
        this.layer(POSES.prone, smooth(0.55, 1, m.mount));
        const weight = smooth(0.1, 0.3, m.mount);
        left = { place: RAIL_L, onBoard: true, weight };
        right = { place: RAIL_R, onBoard: true, weight };
      }
      this.sitting = 0;
    }
    return [left, right];
  }

  private offset(alpha: number): BoardOffset {
    const b = this.board;
    return boardOffset(b.kind, b.before + (b.p - b.before) * alpha, b.side, b.sway + 0.06 * Math.sin(this.time * 3));
  }

  /** Small movements that never stop, and the arms waving after a bad landing. */
  private lungs = 0;
  private alive(m: Motion, time: number, dt: number): void {
    const t = this.target;
    if (m.mode !== 'ride' && m.mode !== 'air') {
      this.lungs += dt * (2.4 + 9 * m.tired);
      t[at.cp] += (0.02 + 0.05 * m.tired) * Math.sin(this.lungs);
      t[at.lp] -= 0.06 * m.tired * Math.sin(this.lungs - 0.5);
      t[at.tilt] += m.shaken * 0.3 * Math.sin(time * 11);
      t[at.cr] += m.shaken * 0.2 * Math.sin(time * 8.3);
      return;
    }
    const busy = 0.5 + Math.min(1, m.speed / 20);
    const n = (f: number, o: number) => (Math.sin(time * f + o) + 0.6 * Math.sin(time * f * 1.73 + o * 2.1)) * busy;
    t[at.ax] += 0.012 * n(2.3, 0);
    t[at.ay] += 0.03 * n(2.9, 1);
    t[at.az] += 0.02 * n(2.1, 2);
    t[at.bx] += 0.012 * n(2.5, 3);
    t[at.by] += 0.03 * n(2.7, 4);
    t[at.bz] += 0.02 * n(1.9, 5);
    t[at.cr] += 0.025 * n(1.7, 6);
    // Breath: calm at first, heaving after hard work.
    this.lungs += dt * (3.1 + 9 * m.tired);
    t[at.cp] += (0.015 + 0.06 * m.tired) * Math.sin(this.lungs);
    t[at.lp] -= 0.07 * m.tired * Math.sin(this.lungs - 0.5);
    if (m.mode === 'ride') {
      // Without speed under it the board rocks, and the whole body works to stay on top of it.
      const slow = smooth(6.5, 2.5, m.speed) * (this.popUp < POP_UP_TIME ? 0 : 1), rock = slow * (0.55 + 0.9 * m.still);
      const a = Math.sin(time * 2.05) + 0.45 * Math.sin(time * 3.3 + 1), b = Math.sin(time * 1.4 + 2) + 0.4 * Math.sin(time * 2.7);
      t[at.tilt] += 0.055 * rock * a;
      t[at.nose] += 0.045 * rock * b;
      t[at.hz] -= 0.05 * rock * a;
      t[at.hx] += 0.04 * rock * b;
      t[at.hy] -= 0.05 * rock * (1 + 0.6 * Math.sin(time * 2.6));
      t[at.cp] += 0.1 * rock * a;
      t[at.cr] += 0.12 * rock * b;
      t[at.ay] += rock * (0.16 + 0.16 * Math.sin(time * 2.05 + 0.7));
      t[at.by] += rock * (0.14 - 0.16 * Math.sin(time * 2.05 + 0.7));
      t[at.az] -= 0.08 * rock;
    }
    t[at.hy] += 0.008 * n(3.7, 7);
    t[at.ly] += 0.05 * n(0.7, 8);
    // Losing balance shows before the fall comes.
    const w = Math.max(this.wobble, m.mode === 'ride' ? Math.max(smooth(0.55, 0.1, m.balance) * 0.9, 0.55 * smooth(0.62, 1, m.still)) : 0);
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
    const grounded = m.mode === 'ride' && this.popUp >= POP_UP_TIME ? 1 : 0;
    const loose = m.mode === 'ride' || m.mode === 'air' ? 1 : 0.15;
    force('hy', -py * 2.6 * grounded);
    force('hx', -px * 1.2 * grounded);
    force('hz', -pz * 0.9 * grounded);
    force('cp', py * 3.2 * grounded);
    force('cr', px * 4 * grounded);
    force('ay', -py * 2.2 * loose);
    force('by', -py * 2.2 * loose);
    force('ax', -px * 1.6 * loose);
    force('bx', -px * 1.6 * loose);
    const turn = v3(clamp(m.turn.x, -8, 8), clamp(m.turn.y, -8, 8), clamp(m.turn.z, -8, 8));
    for (const [side, x] of [['a', 0.6], ['b', -0.6]] as const) {
      const swing = cross(turn, v3(x, 0.3, 0.1));
      force(`${side}x`, -swing.x * 9 * loose);
      force(`${side}y`, -swing.y * 9 * loose);
      force(`${side}z`, -swing.z * 9 * loose);
    }
    for (let i = 0; i < COUNT; i++) {
      const grip = ARMS.has(i) ? this.armGrip : 1;
      s[i] += ((t[i] - v[i]) * STIFF[i] * grip * grip - s[i] * DAMP[i] * grip) * dt;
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
    let joints = solve(c, offset, { ...this.grips.L, weight: weight('L') }, { ...this.grips.R, weight: weight('R') }, bends);
    // Tweaks turn body and board together about the middle of the body.
    const world = riderBasis(root);
    const tweak = rotation(c[at.twist], c[at.tilt], -c[at.nose]);
    const basis = tweak.map((a) => place(a, v3(), world)) as Basis;
    const heavy = v3(0, 0.75, 0);
    const position = place(sub(heavy, place(heavy, v3(), tweak)), root.position, world);
    const frame = { position, forward: basis[0], normal: basis[1] };
    joints = toWorld(joints, frame);
    if (this.fade) {
      const keep = smooth(0, FADE_TIME, this.fade.left);
      crossFade(joints, this.fade.joints, keep);
    }
    return {
      joints,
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
