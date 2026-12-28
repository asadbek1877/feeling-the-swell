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
  /** On the knees, turned to the wave behind: ready to go. */
  kneel: pose({ hx: -0.3, hy: 0.42, hz: 0, py: 1.35, pp: 0.75, pr: 0, cy: 1.1, cp: 0.55, cr: -0.1, ly: 0.15, lp: 0.05, bx: -0.42, by: 0.02, bz: 0.1, fx: -0.5, fy: 0.19, fz: -0.12, fw: -1.4, fp: 1.1, rx: -0.55, ry: 0.19, rz: 0.12, rw: -1.4, rp: 1.1 }),
  /** Astride the board, legs in the water, waiting for a set. */
  sit: pose({ hx: -0.27, hy: 0.185, hz: 0, py: 1.55, pp: 0.02, pr: 0, cy: 1.5, cp: 0.16, cr: 0, ly: 1.5, lp: 0.02, ax: 0.17, ay: -0.43, az: 0.2, bx: -0.17, by: -0.43, bz: 0.2, fx: 0.02, fy: -0.4, fz: -0.33, fw: 1.35, fp: 0.35, rx: 0.02, ry: -0.4, rz: 0.33, rw: 1.75, rp: 0.35, nose: 0.13 }),
  /** Pressing the board under: arms locked, head tucked, one knee on the tail. */
  duck: pose({ hx: -0.3, hy: 0.36, hz: 0, py: 1.55, pp: 1.62, pr: 0, cy: 1.55, cp: 1.42, cr: 0, ly: 1.55, lp: 1.75, fx: -0.92, fy: 0.62, fz: -0.1, fw: -1.4, fp: 1.4, rx: -0.8, ry: 0.17, rz: 0.08, rw: 1.2, rp: 0.9 }),
  /** Under the wave: flat along the board, as thin as possible. */
  glide: pose({ hx: -0.2, hy: 0.2, hz: 0, py: 1.55, pp: 1.56, pr: 0, cy: 1.55, cp: 1.5, cr: 0, ly: 1.55, lp: 1.6, fx: -1.0, fy: 0.2, fz: -0.08, fw: -1.4, fp: 1.35, rx: -1.0, ry: 0.2, rz: 0.08, rw: -1.4, rp: 1.35 }),
  /** Crawl; y = 0 is the surface of the water here. */
  crawl: pose({ hx: -0.32, hy: -0.13, hz: 0, py: 1.55, pp: 1.5, pr: 0, cy: 1.55, cp: 1.4, cr: 0, ly: 1.55, lp: 0.75, fx: -1.13, fy: -0.17, fz: -0.09, fw: -1.4, fp: 1.35, rx: -1.13, ry: -0.17, rz: 0.09, rw: -1.4, rp: 1.35 }),
  /** Upright in deep water, head out. */
  tread: pose({ hx: -0.1, hy: -0.62, hz: 0, py: 1.55, pp: 0.25, pr: 0, cy: 1.55, cp: 0.12, cr: 0, ly: 1.55, lp: -0.02, ax: 0.44, ay: -0.08, az: 0.34, bx: -0.44, by: -0.08, bz: 0.34, fx: 0.02, fy: -1.3, fz: -0.2, fw: 1.3, fp: 0.6, rx: -0.02, ry: -1.3, rz: 0.2, rw: 1.8, rp: 0.6 }),
  /** Chest over the board, legs still in the water. */
  haul: pose({ hx: -0.52, hy: 0.04, hz: 0, py: 1.55, pp: 1.25, pr: 0, cy: 1.55, cp: 0.95, cr: 0, ly: 1.55, lp: 0.2, fx: -1.2, fy: -0.42, fz: -0.16, fw: -1.4, fp: 1.3, rx: -1.25, ry: -0.36, rz: 0.16, rw: -1.4, rp: 1.3 }),
  /** Low and quiet, hands in front: the crouch key. */
  crouch: pose({ hx: -0.07, hy: 0.5, hz: -0.13, py: 0.45, pp: 0.62, cy: 0.85, cp: 0.92, cr: 0.08, ly: 1.45, lp: 0, ax: 0.38, ay: -0.12, az: 0.32, bx: -0.34, by: -0.1, bz: 0.2 }),
  // ---- Work and rest ----
  /** Working for speed: folded over the board with the arms swung back, then thrown up and ahead. */
  pumpLow: pose({ hx: -0.13, hy: 0.45, hz: -0.17, pp: 0.75, cy: 0.62, cp: 1.05, cr: 0, ly: 1.35, lp: -0.08, ax: 0.16, ay: -0.44, az: -0.12, bx: -0.36, by: -0.34, bz: -0.24 }),
  pumpHigh: pose({ hx: 0.05, hy: 0.76, hz: -0.05, pp: 0.32, cy: 1, cp: 0.44, cr: 0.16, ly: 1.42, lp: -0.02, ax: 0.36, ay: 0.22, az: 0.42, bx: -0.14, by: 0.08, bz: 0.48, rp: 0.42 }),
  /** Out of breath: hands nearly on the knees. */
  spent: pose({ hx: -0.05, hy: 0.7, hz: -0.14, pp: 0.6, cy: 0.5, cp: 0.95, ly: 1.05, lp: 0.3, ax: 0.2, ay: -0.47, az: 0.14, bx: -0.2, by: -0.47, bz: 0.14 }),
  /** In the barrel with the wall behind the back: rear hand on the rail, the front one trails in the wave. */
  backBarrel: pose({ hx: -0.12, hy: 0.44, hz: -0.13, py: 0.75, pp: 0.75, cy: 1.35, cp: 0.88, cr: 0.08, ly: 1.55, lp: -0.04, ax: 0.42, ay: 0.02, az: 0.1 }),
  /** Laid back on the wave in a hard heel-side turn. */
  layback: pose({ hx: -0.12, hy: 0.42, hz: -0.33, py: 0.1, pp: 0.08, cy: 0.3, cp: 0.05, cr: -0.28, ly: 0.95, lp: 0.05, ax: 0.42, ay: 0.3, az: 0.26 }),

  // ---- Styles of a plain jump ----
  tuckAir: pose({ hy: 0.4, hz: -0.1, pp: 0.78, cp: 0.9, lp: 0.05, ax: 0.48, ay: 0.24, az: 0.12, bx: -0.48, by: 0.42, bz: -0.04, nose: 0.25 }),
  openAir: pose({ hx: 0.02, hy: 0.76, hz: 0, py: 0.15, pp: 0.02, cy: 0.35, cp: -0.12, cr: -0.12, ly: 0.9, lp: -0.05, ax: 0.42, ay: 0.4, az: 0.02, bx: -0.44, by: 0.4, bz: -0.1, fp: 0.3, rp: 0.45, tilt: 0.3, twist: 0.3 }),
  shiftyAir: pose({ hy: 0.55, py: 0.95, pp: 0.5, cy: 0.1, cp: 0.55, ly: 0.9, ax: 0.4, ay: 0.12, az: 0.34, bx: -0.46, by: 0.3, bz: 0.1, tilt: 0.1, twist: 0.5, nose: 0.1 }),

  /** Coming up for air: chest and nose of the board first. */
  breach: pose({ hx: -0.22, hy: 0.24, hz: 0, py: 1.55, pp: 1.35, cy: 1.55, cp: 0.85, cr: 0, ly: 1.55, lp: -0.35, fx: -0.98, fy: 0.12, fz: -0.09, fw: -1.4, fp: 1.35, rx: -0.98, ry: 0.12, rz: 0.09, rw: -1.4, rp: 1.35 }),

  /** Arms spread low, chin up: did you see that? */
  claim: pose({ hy: 0.82, pp: 0, cp: -0.2, lp: -0.32, ax: 0.44, ay: -0.02, az: 0.16, bx: -0.44, by: -0.02, bz: 0.16 }),
  fist: pose({ hy: 0.66, pp: 0.35, cp: 0.4, cr: -0.06, bx: -0.06, by: 0.3, bz: 0.26, ax: 0.38, ay: -0.2, az: 0.16 }),
  cheer: pose({ hy: 0.84, pp: 0.1, cp: 0.05, lp: -0.15, ax: 0.26, ay: 0.46, az: 0.1, bx: -0.3, by: 0.44, bz: 0.08 }),
  shaka: pose({ hy: 0.82, pp: 0.15, cp: 0.12, ax: 0.3, ay: 0.42, az: 0.16 }),
};
