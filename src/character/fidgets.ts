import { POSES, type Channel, type Pose } from './poses';

/** Where a small habit fits: astride the board, standing still, gliding, or riding a wave hands off. */
export type Spell = 'sit' | 'stand' | 'glide' | 'wave';

/** One of the small things nobody has to ask for: how it looks and what moves in it. */
export interface Fidget {
  seconds: number;
  pose: Pose;
  /** Takes over from `pose` half way. */
  then?: Pose;
  /** Adds to channels: `t` seconds since it began. */
  move?: (add: (c: Channel, v: number) => void, t: number) => void;
  /** The hand nearer to the wall, or the rear one, trails in the water. */
  dip?: boolean;
  /** Both hands on the board behind the back. */
  lean?: boolean;
}

const wave = (t: number, hertz: number, shift = 0) => Math.sin((t * hertz + shift) * Math.PI * 2);

const loosen: Fidget = {
  seconds: 1.9, pose: { hy: 0.7, pp: 0.35, cp: 0.4, ax: 0.36, ay: -0.26, az: 0.12, bx: -0.36, by: -0.26, bz: 0.12 },
  move: (add, t) => {
    add('ax', 0.05 * wave(t, 5)); add('az', 0.07 * wave(t, 5, 0.25)); add('bx', 0.05 * wave(t, 5, 0.5)); add('bz', 0.07 * wave(t, 5, 0.75));
    add('hy', 0.04 * wave(t, 2.5)); add('lr', 0.2 * wave(t, 1.2));
  },
};
const shoulderCheck: Fidget = { seconds: 1.7, pose: { py: 0.15, cy: -0.15, ly: -1.15, lp: -0.02, cr: -0.06, ax: 0.42, ay: 0.02, bx: -0.4, by: 0.02, bz: 0.14 } };
const hair: Fidget = {
  seconds: 1.8, pose: { hy: 0.8, pp: 0.12, cp: 0.12, lp: -0.12, ax: -0.08, ay: 0.3, az: 0.15, bx: -0.4, by: -0.1, bz: 0.05 },
  move: (add, t) => {
    add('az', -0.12 * t); add('ay', 0.05 * wave(t, 1.6)); add('lr', 0.08 * wave(t, 1.6));
  },
};
const stretch: Fidget = {
  seconds: 2.6, pose: { hy: 0.86, pp: 0, cp: -0.12, lp: -0.3, ax: 0.03, ay: 0.54, az: 0.04, bx: -0.03, by: 0.54, bz: 0.04 },
  move: (add, t) => {
    add('cr', 0.24 * wave(t, 0.5)); add('pr', -0.08 * wave(t, 0.5));
  },
};
const greet: Fidget = {
  seconds: 2, pose: { ...POSES.shaka, ax: 0.26, ay: 0.46, az: 0.14, lp: -0.05 },
  move: (add, t) => {
    add('ax', 0.13 * wave(t, 2.2)); add('cr', 0.05 * wave(t, 1.1));
  },
};
/** Chest out, hands behind the back: enjoying it. */
const soul: Fidget = {
  seconds: 2.8, pose: { hx: 0.03, hy: 0.85, hz: 0.05, pp: -0.16, cy: 0.85, cp: -0.28, cr: 0.02, ly: 1.3, lp: -0.22, ax: 0.1, ay: -0.46, az: -0.24, bx: -0.1, by: -0.46, bz: -0.24 },
  move: (add, t) => add('cr', 0.05 * wave(t, 0.45)),
};
const trail: Fidget = { seconds: 2.4, dip: true, pose: { hx: -0.1, hy: 0.42, hz: 0.02, pp: 0.8, cy: 0.5, cp: 1.12, cr: -0.12, ly: 0.75, lp: 0.45, ax: 0.44, ay: 0.16, az: 0.16 } };
const wings: Fidget = {
  seconds: 2.6, pose: { hy: 0.76, pp: 0.12, cy: 0.35, cp: 0.12, lp: -0.14, ax: 0.52, ay: 0.06, az: 0.02, bx: -0.52, by: 0.06, bz: 0.02 },
  move: (add, t) => {
    const bank = wave(t, 0.7);
    add('ay', 0.2 * bank); add('by', -0.2 * bank); add('cr', -0.16 * bank); add('hz', 0.03 * bank);
  },
};
/** Two quick bounces to feel the board. */
const bounce: Fidget = {
  seconds: 1.3, pose: { hy: 0.62, pp: 0.5, cp: 0.6, ax: 0.4, ay: 0, bx: -0.4, by: 0 },
  move: (add, t) => {
    const b = wave(t, 1.7, -0.25);
    add('hy', 0.14 * b); add('ay', -0.22 * b); add('by', -0.22 * b); add('cp', -0.2 * b);
  },
};

const sit = POSES.sit;
const sitBack: Fidget = { seconds: 4.2, lean: true, pose: { ...sit, pp: -0.18, cp: -0.42, lp: -0.32, nose: 0.17 }, move: (add, t) => add('ly', 0.25 * wave(t, 0.24)) };
/** A handful of water over the face. */
const sitWash: Fidget = {
  seconds: 2.8, pose: { ...sit, cp: 0.62, lp: 0.7, ax: 0.2, ay: -0.52, az: 0.24, bx: -0.2, by: -0.52, bz: 0.24 }, then: { ...sit, cp: 0.05, lp: -0.3, ax: -0.02, ay: 0.13, az: 0.24, bx: 0.02, by: 0.13, bz: 0.24 },
  move: (add, t) => {
    if (t < 1.5) return;
    add('ay', 0.05 * wave(t, 2.4)); add('by', 0.05 * wave(t, 2.4)); add('lr', 0.06 * wave(t, 2.4));
  },
};
const sitGreet: Fidget = {
  seconds: 2.3, pose: { ...sit, cp: 0.02, cr: 0.08, bx: -0.2, by: 0.5, bz: 0.12, lp: -0.08 },
  move: (add, t) => {
    add('bx', 0.15 * wave(t, 1.9)); add('cr', 0.04 * wave(t, 1.9));
  },
};
const sitStretch: Fidget = {
  seconds: 3, pose: { ...sit, cp: -0.1, lp: -0.35, ax: 0.02, ay: 0.55, az: 0.02, bx: -0.02, by: 0.55, bz: 0.02 },
  move: (add, t) => {
    add('cr', 0.26 * wave(t, 0.42)); add('tilt', 0.05 * wave(t, 0.42));
  },
};
/** Hands stir the water beside the board. */
const sitStir: Fidget = {
  seconds: 3.4, pose: { ...sit, cp: 0.3, lp: 0.35, ax: 0.42, ay: -0.5, az: 0.16, bx: -0.42, by: -0.5, bz: 0.16 },
  move: (add, t) => {
    add('ax', 0.08 * wave(t, 0.9)); add('az', 0.14 * wave(t, 0.9, 0.25)); add('bx', -0.08 * wave(t, 0.9)); add('bz', 0.14 * wave(t, 0.9, 0.75)); add('tilt', 0.03 * wave(t, 0.9));
  },
};
/** Drumming on the deck while the set takes its time. */
const sitDrum: Fidget = {
  seconds: 2.4, pose: { ...sit, cp: 0.34, lp: 0.12, ax: 0.1, ay: -0.44, az: 0.3, bx: -0.1, by: -0.44, bz: 0.3 },
  move: (add, t) => {
    add('ay', 0.07 * Math.max(0, wave(t, 2.6))); add('by', 0.07 * Math.max(0, wave(t, 2.6, 0.5))); add('lp', 0.08 * wave(t, 2.6)); add('lr', 0.06 * wave(t, 1.3));
  },
};
const sitLook: Fidget = { seconds: 2.4, pose: { ...sit, cy: 0.75, ly: -0.15, lp: -0.03, ax: 0.1, ay: -0.42, bx: -0.2, by: -0.44, bz: 0.02 } };

export const FIDGETS: Record<Spell, readonly Fidget[]> = {
  sit: [sitLook, sitWash, sitGreet, sitBack, sitStir, sitStretch, sitDrum],
  stand: [loosen, shoulderCheck, hair, stretch, bounce, greet],
  glide: [trail, wings, shoulderCheck, soul, loosen, greet, bounce],
  wave: [soul, trail, shoulderCheck, wings, greet],
};
