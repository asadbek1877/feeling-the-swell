/**
 * Key poses in rider space: x = nose, y = up from the board, z = toe side, metres
 * and radians. The deck is at y = 0.09. A pose only names what it cares about.
 */
export const CHANNELS = [
  // Hips, then pelvis and chest: yaw (+ opens to the nose), pitch (+ bends forward), roll (+ leans to the nose)
  'hx', 'hy', 'hz', 'py', 'pp', 'pr', 'cy', 'cp', 'cr',
  // Head: the same three angles, not relative to the chest
  'ly', 'lp', 'lr',
  // Wrists, seen from the chest: x = to the nose side, y = up, z = in front
  'ax', 'ay', 'az', 'bx', 'by', 'bz',
  // Ankles (f = front, r = rear): place, yaw of the toes (+ to the nose), pitch (+ toes down)
  'fx', 'fy', 'fz', 'fw', 'fp', 'rx', 'ry', 'rz', 'rw', 'rp',
  // Whole figure with the board, about the body: tilt to the toe side, twist, nose up
  'tilt', 'twist', 'nose',
] as const;
export type Channel = (typeof CHANNELS)[number];
export type Pose = Partial<Record<Channel, number>>;

/** Easy trim stance; every channel has its resting value here. */
export const STANCE: Record<Channel, number> = {
  hx: -0.05, hy: 0.78, hz: -0.07, py: 0.35, pp: 0.28, pr: 0, cy: 0.6, cp: 0.42, cr: 0.06,
  ly: 1.2, lp: 0.08, lr: 0,
  ax: 0.42, ay: -0.2, az: 0.24, bx: -0.44, by: -0.14, bz: 0.06,
  fx: 0.33, fy: 0.166, fz: -0.075, fw: 0.55, fp: 0, rx: -0.43, ry: 0.166, rz: -0.07, rw: 0.05, rp: 0,
  tilt: 0, twist: 0, nose: 0,
};

const pose = (p: Pose) => p;
export const POSES = {
  // ---- On the water ----
  /** Racing down the line. */
  tuck: pose({ hx: -0.08, hy: 0.62, hz: -0.14, pp: 0.5, cy: 0.75, cp: 0.72, cr: 0.08, ly: 1.35, lp: 0, ax: 0.38, ay: -0.18, az: 0.36, bx: -0.45, by: 0.06, bz: -0.16 }),
  /** Toe-side turn: low, chest open, front arm reaching up the wave. */
  toeTurn: pose({ hx: -0.03, hy: 0.52, hz: -0.02, py: 0.45, pp: 0.5, cy: 0.85, cp: 0.8, cr: -0.12, ly: 1.4, lp: -0.15, ax: 0.44, ay: 0.12, az: 0.26, bx: -0.4, by: -0.3, bz: 0.25 }),
  /** Heel-side turn: sitting back, arms swung over the toes. */
  heelTurn: pose({ hx: -0.07, hy: 0.58, hz: -0.24, py: 0.15, pp: 0.45, cy: 0.35, cp: 0.62, cr: 0.16, ly: 1.05, lp: 0.12, ax: 0.42, ay: 0.02, az: 0.34, bx: -0.3, by: 0.1, bz: 0.4 }),
  /** Straight up the face: weight on the tail, eyes on the lip. */
  climb: pose({ hx: 0.03, hy: 0.62, hz: -0.1, pp: 0.4, cy: 0.7, cp: 0.55, cr: 0.3, ly: 1.4, lp: -0.35, ax: 0.42, ay: 0.16, az: 0.26, bx: -0.42, by: -0.24, bz: -0.04 }),
  /** Loaded like a spring. */
  coil: pose({ hy: 0.44, hz: -0.14, pp: 0.7, cp: 1.05, ax: 0.27, ay: -0.38, az: 0.08, bx: -0.33, by: -0.33, bz: -0.16 }),
  barrel: pose({ hx: -0.08, hy: 0.46, hz: -0.12, py: 0.5, pp: 0.7, cy: 0.95, cp: 0.98, cr: 0.1, ly: 1.5, lp: -0.02, ax: 0.42, ay: -0.02, az: 0.3 }),

  // ---- In the air ----
  pop: pose({ hx: 0.02, hy: 0.88, hz: -0.03, pp: 0.08, cy: 0.75, cp: 0.08, cr: 0.16, ly: 1.2, lp: -0.15, ax: 0.26, ay: 0.4, az: 0.2, bx: -0.46, by: 0.06, bz: -0.18, fp: 0.15, rp: 0.3 }),
  air: pose({ hx: -0.03, hy: 0.52, hz: -0.1, py: 0.35, pp: 0.5, cy: 0.62, cp: 0.62, cr: -0.12, ly: 1.1, lp: 0.12, ax: 0.42, ay: 0.02, az: 0.3, bx: -0.42, by: 0.34, bz: -0.06, tilt: 0.16, twist: 0.12, nose: 0.2 }),
  /** Reaching for the water with the legs. */
  land: pose({ hy: 0.83, hz: -0.06, pp: 0.22, cp: 0.36, cy: 0.5, ly: 1.05, lp: 0.42, ax: 0.47, ay: 0.12, az: 0.14, bx: -0.47, by: 0.14, bz: 0.08, tilt: 0, twist: 0, nose: 0.05 }),
  spin: pose({ hy: 0.56, pp: 0.45, cp: 0.5, cr: 0, ax: 0.2, ay: -0.2, az: 0.3, bx: -0.2, by: -0.16, bz: 0.28 }),
  frontflip: pose({ hx: 0.04, hy: 0.46, hz: -0.1, pp: 0.8, cy: 0.7, cp: 1.25, cr: 0.35, ly: 0.8, lp: 1.35, ax: 0.12, ay: -0.42, az: 0.3, bx: -0.14, by: -0.42, bz: 0.28 }),
  backflip: pose({ hx: -0.04, hy: 0.55, hz: -0.02, pp: 0.1, cy: 0.25, cp: -0.1, cr: -0.35, ly: -0.2, lp: -0.6, ax: 0.38, ay: 0.32, az: 0.08, bx: -0.36, by: 0.26, bz: 0.02 }),

  // ---- Grabs: one hand holds the board, the rest of the body makes the shape ----
  indy: pose({ hx: -0.02, hy: 0.44, hz: -0.1, py: 0.15, pp: 0.75, cy: 0.35, cp: 1.05, cr: -0.12, ly: 1.05, lp: 0.15, ax: 0.44, ay: 0.3, az: -0.08, tilt: -0.3, nose: 0.15 }),
  method: pose({ hx: 0.02, hy: 0.5, hz: 0.12, py: 0.1, pp: -0.15, cy: 0.35, cp: 0.08, cr: 0.2, ly: 0.9, lp: -0.2, bx: -0.42, by: 0.3, bz: 0.02, fp: 0.35, rp: 0.35, tilt: 0.85, twist: -0.35, nose: 0.1 }),
  nose: pose({ hx: 0.16, hy: 0.46, hz: -0.1, py: 0.55, pp: 0.65, cy: 0.95, cp: 0.95, cr: 0.3, ly: 1.3, lp: 0.1, bx: -0.42, by: 0.32, bz: -0.12, tilt: -0.1, nose: 0.55 }),
  tail: pose({ hx: -0.2, hy: 0.46, hz: -0.1, py: -0.1, pp: 0.6, cy: -0.35, cp: 0.95, cr: -0.35, ly: 0.7, lp: 0.05, ax: 0.44, ay: 0.32, az: 0.02, tilt: -0.1, nose: -0.4 }),

  // ---- Board tricks: the feet let go ----
  /** Knees up, arms high, looking down at the turning board. */
  hover: pose({ hx: 0, hy: 0.98, hz: -0.05, py: 0.3, pp: 0.35, cy: 0.5, cp: 0.55, cr: -0.08, ly: 0.5, lp: 0.85, ax: 0.44, ay: 0.08, az: 0.24, bx: -0.38, by: 0.38, bz: -0.02, fx: 0.24, fy: 0.58, fz: 0.06, fp: 0.35, rx: -0.2, ry: 0.42, rz: -0.12, rp: 0.65, tilt: 0, nose: 0 }),
  /** The signature: hanging tall with the board held out in one hand. */
  hold: pose({ hx: -0.06, hy: 0.98, hz: 0, py: 0.05, pp: 0.02, cy: 0.05, cp: -0.08, cr: -0.06, ly: 0.75, lp: -0.02, bx: -0.44, by: 0.34, bz: 0.02, fx: 0.06, fy: 0.17, fz: 0.02, fw: 0.35, fp: 0.75, rx: -0.2, ry: 0.27, rz: -0.26, rw: -0.1, rp: 0.9, tilt: 0, twist: 0, nose: 0 }),

  // ---- Moments ----
  /** Face down on the board; the start of a wave. */
  prone: pose({ hx: -0.2, hy: 0.21, hz: 0, py: 1.55, pp: 1.5, pr: 0, cy: 1.55, cp: 1.22, cr: 0, ly: 1.55, lp: 0.1, fx: -0.98, fy: 0.17, fz: -0.09, fw: -1.4, fp: 1.1, rx: -0.98, ry: 0.17, rz: 0.09, rw: -1.4, rp: 1.1 }),
  press: pose({ hx: -0.16, hy: 0.42, hz: -0.02, py: 1.25, pp: 1.3, cy: 1.35, cp: 0.9, cr: 0, ly: 1.5, lp: -0.05, fx: -0.05, fy: 0.24, fz: -0.06, fw: 0.9, fp: 0.4, rx: -0.62, ry: 0.19, rz: -0.02, rw: 0.4, rp: 0.7 }),
  cheer: pose({ hy: 0.84, pp: 0.1, cp: 0.05, lp: -0.15, ax: 0.26, ay: 0.46, az: 0.1, bx: -0.3, by: 0.44, bz: 0.08 }),
  shaka: pose({ hy: 0.82, pp: 0.15, cp: 0.12, ax: 0.3, ay: 0.42, az: 0.16 }),
};
