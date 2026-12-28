/**
 * Wave cross-sections as a control net.
 *
 * `xi` is the rest position across the wave in units of wave height (sea side
 * negative, shore side positive). `d` is the distance to the breaking front
 * along the crest, also in wave heights: positive = not broken yet.
 *
 * Every key shape lists the same material points, so blending between keys moves
 * water continuously from a smooth swell to a throwing lip and then whitewater.
 */
export const XI_MIN = -5.6;
export const XI_STEP = 0.1;
export const NET_I = 93;
export const D_MAX = 13;
export const D_STEP = 0.7;
export const NET_J = 44;
/** Ways to break, softest first: crumbling, steep, hollow. */
export const VARIANTS = 3;

type P = readonly [z: number, y: number];

const ANCHOR_XI = [-5.5, -3, -1.6, -0.5, -0.1, 0.06, 0.2, 0.45, 0.7, 1.05, 1.4, 1.8, 2.5, 3.5] as const;

const FLAT_A: P = [-5.5, 0];
const FLAT_B: P = [3.5, 0];

/** Far from the break: already a tall, smooth ridge with a clean front to climb. */
const SWELL: P[] = [
  FLAT_A, [-3.02, 0.09], [-1.68, 0.36], [-0.62, 0.72], [-0.23, 0.83], [-0.09, 0.85], [0.04, 0.85], [0.23, 0.81], [0.42, 0.7],
  [0.7, 0.47], [1.06, 0.23], [1.54, 0.05], [2.42, -0.02], FLAT_B,
];
const WALL: P[] = [
  FLAT_A, [-3.05, 0.1], [-1.75, 0.42], [-0.72, 0.85], [-0.36, 0.97], [-0.24, 0.995], [-0.12, 1.0], [0.03, 0.93], [0.16, 0.77],
  [0.38, 0.47], [0.75, 0.18], [1.32, 0.0], [2.35, -0.05], FLAT_B,
];
const PITCH: P[] = [
  FLAT_A, [-3.05, 0.1], [-1.75, 0.42], [-0.68, 0.86], [-0.15, 1.01], [0.12, 0.985], [0.34, 0.91], [0.2, 0.82], [0.02, 0.67],
  [0.06, 0.37], [0.44, 0.08], [1.12, -0.05], [2.3, -0.05], FLAT_B,
];
const BARREL: P[] = [
  FLAT_A, [-3.05, 0.1], [-1.75, 0.42], [-0.6, 0.86], [0.22, 1.0], [0.8, 0.79], [1.15, 0.4], [0.82, 0.55], [0.26, 0.77],
  [-0.15, 0.45], [0.2, 0.05], [0.98, -0.09], [2.25, -0.05], FLAT_B,
];
const CLOSED: P[] = [
  FLAT_A, [-3.05, 0.1], [-1.75, 0.4], [-0.55, 0.8], [0.5, 0.94], [1.14, 0.6], [1.5, 0.0], [1.14, 0.34], [0.55, 0.68],
  [0.0, 0.42], [0.32, 0.04], [1.08, -0.1], [2.25, -0.05], FLAT_B,
];
const COLLAPSE: P[] = [
  FLAT_A, [-3.04, 0.1], [-1.7, 0.36], [-0.52, 0.68], [0.5, 0.8], [1.18, 0.5], [1.52, 0.08], [1.3, 0.2], [1.02, 0.31],
  [0.78, 0.28], [0.98, 0.08], [1.5, -0.05], [2.35, -0.04], FLAT_B,
];
const BORE: P[] = [
  FLAT_A, [-3.02, 0.09], [-1.65, 0.28], [-0.5, 0.52], [0.35, 0.64], [0.78, 0.6], [1.12, 0.5], [1.34, 0.31], [1.5, 0.15],
  [1.7, 0.03], [1.9, -0.02], [2.12, -0.03], [2.6, -0.02], FLAT_B,
];
const FOAM: P[] = [
  FLAT_A, [-3, 0.06], [-1.6, 0.17], [-0.5, 0.29], [0.0, 0.33], [0.26, 0.335], [0.5, 0.33], [0.8, 0.29], [1.05, 0.22],
  [1.35, 0.12], [1.62, 0.04], [1.95, 0.0], [2.55, 0.0], FLAT_B,
];

// A soft wave: foam tumbles down the front instead of a lip throwing clear of it.
const CRUMBLE: P[] = [
  FLAT_A, [-3.05, 0.1], [-1.75, 0.41], [-0.7, 0.83], [-0.25, 0.97], [-0.04, 0.985], [0.15, 0.95], [0.32, 0.84], [0.44, 0.7],
  [0.62, 0.45], [0.93, 0.18], [1.42, 0.0], [2.35, -0.05], FLAT_B,
];
const TUMBLE: P[] = [
  FLAT_A, [-3.05, 0.1], [-1.73, 0.38], [-0.64, 0.78], [-0.1, 0.91], [0.18, 0.92], [0.43, 0.86], [0.66, 0.72], [0.81, 0.56],
  [0.97, 0.36], [1.18, 0.15], [1.54, 0.0], [2.35, -0.05], FLAT_B,
];
const SPILL: P[] = [
  FLAT_A, [-3.03, 0.1], [-1.7, 0.33], [-0.57, 0.65], [0.08, 0.78], [0.42, 0.78], [0.72, 0.7], [0.97, 0.55], [1.12, 0.4],
  [1.28, 0.23], [1.46, 0.08], [1.78, 0.0], [2.42, -0.04], FLAT_B,
];

type Keys = ReadonlyArray<{ d: number; shape: P[] }>;
const SOFT: Keys = [
  { d: 12, shape: SWELL },
  { d: 3.6, shape: WALL },
  { d: 1.0, shape: CRUMBLE },
  { d: -0.9, shape: TUMBLE },
  { d: -3.4, shape: SPILL },
  { d: -7.4, shape: BORE },
  { d: -15, shape: FOAM },
];
/** Key shapes by distance to the break, from unbroken to spent. */
const HOLLOW: Keys = [
  { d: 12, shape: SWELL },
  { d: 3.6, shape: WALL },
  { d: 1.0, shape: PITCH },
  { d: -0.9, shape: BARREL },
  { d: -3.0, shape: CLOSED },
  { d: -4.4, shape: CLOSED },
  { d: -5.8, shape: COLLAPSE },
  { d: -7.4, shape: BORE },
  { d: -15, shape: FOAM },
];

/** Hermite interpolation through non-uniform anchors. */
function sampleShape(shape: P[], xi: number, axis: 0 | 1): number {
  const n = ANCHOR_XI.length;
  if (xi <= ANCHOR_XI[0] || xi >= ANCHOR_XI[n - 1]) return axis === 0 ? xi : 0;
  let i = 0;
  while (xi > ANCHOR_XI[i + 1]) i++;
  const tangent = (k: number): number => {
    if (k === 0 || k === n - 1) return axis === 0 ? 1 : 0;
    const h0 = ANCHOR_XI[k] - ANCHOR_XI[k - 1];
    const h1 = ANCHOR_XI[k + 1] - ANCHOR_XI[k];
    const s0 = (shape[k][axis] - shape[k - 1][axis]) / h0;
    const s1 = (shape[k + 1][axis] - shape[k][axis]) / h1;
    return (s0 * h1 + s1 * h0) / (h0 + h1);
  };
  const h = ANCHOR_XI[i + 1] - ANCHOR_XI[i];
  const t = (xi - ANCHOR_XI[i]) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * shape[i][axis] +
    (t3 - 2 * t2 + t) * h * tangent(i) +
    (3 * t2 - 2 * t3) * shape[i + 1][axis] +
    (t3 - t2) * h * tangent(i + 1)
  );
}

/**
 * Control nets of displacements from rest: pairs (dz, y) in wave heights,
 * row-major by d, one net of NET_J rows after the other for each variant.
 * The same array feeds the CPU evaluator and the GPU texture.
 */
export function buildProfileNet(): Float32Array {
  const size = NET_I * NET_J * 2;
  const net = new Float32Array(size * VARIANTS);
  const fill = (keys: Keys, variant: number) => {
    for (let j = 0; j < NET_J; j++) {
      const d = D_MAX - j * D_STEP;
      let k = 0;
      while (k < keys.length - 2 && d < keys[k + 1].d) k++;
      const a = keys[k], b = keys[k + 1];
      const t = Math.min(1, Math.max(0, (a.d - d) / (a.d - b.d)));
      for (let i = 0; i < NET_I; i++) {
        const xi = XI_MIN + i * XI_STEP;
        const o = variant * size + (j * NET_I + i) * 2;
        const mix = (axis: 0 | 1) => sampleShape(a.shape, xi, axis) * (1 - t) + sampleShape(b.shape, xi, axis) * t;
        net[o] = mix(0) - xi;
        net[o + 1] = mix(1);
      }
    }
  };
  fill(SOFT, 0);
  fill(HOLLOW, 2);
  for (let i = 0; i < size; i++) net[size + i] = net[i] * 0.4 + net[2 * size + i] * 0.6;
  return net;
}

const cu = new Float64Array(4), cv = new Float64Array(4), du = new Float64Array(4), dv = new Float64Array(4);

/** Cubic B-spline weights and their derivatives. */
function weights(t: number, w: Float64Array, d: Float64Array): void {
  const s = 1 - t;
  w[0] = (s * s * s) / 6;
  w[1] = (3 * t * t * t - 6 * t * t + 4) / 6;
  w[2] = (3 * s * s * s - 6 * s * s + 4) / 6;
  w[3] = (t * t * t) / 6;
  d[0] = (-s * s) / 2;
  d[1] = (3 * t * t - 4 * t) / 2;
  d[2] = (4 * s - 3 * s * s) / 2;
  d[3] = (t * t) / 2;
}

/**
 * Uniform bicubic B-spline lookup. Writes [dz, y] in wave heights and their
 * derivatives: [dz, y, dz/dxi, y/dxi, dz/dd, y/dd].
 */
export function evalProfile(net: Float32Array, variant: number, xi: number, d: number, out: Float64Array): void {
  const u = (xi - XI_MIN) / XI_STEP;
  const raw = (D_MAX - d) / D_STEP;
  const v = raw < 0 ? 0 : raw > NET_J - 1 ? NET_J - 1 : raw;
  out.fill(0);
  if (u <= -2 || u >= NET_I + 1) return;
  const iu = Math.floor(u), iv = Math.floor(v);
  weights(u - iu, cu, du);
  weights(v - iv, cv, dv);
  const base = variant * NET_J * NET_I;
  for (let b = 0; b < 4; b++) {
    const j = iv - 1 + b;
    const row = base + (j < 0 ? 0 : j > NET_J - 1 ? NET_J - 1 : j) * NET_I;
    let z = 0, y = 0, zu = 0, yu = 0;
    for (let a = 0; a < 4; a++) {
      const i = iu - 1 + a;
      const o = (row + (i < 0 ? 0 : i > NET_I - 1 ? NET_I - 1 : i)) * 2;
      const nz = net[o], ny = net[o + 1];
      z += nz * cu[a];
      y += ny * cu[a];
      zu += nz * du[a];
      yu += ny * du[a];
    }
    out[0] += z * cv[b];
    out[1] += y * cv[b];
    out[2] += zu * cv[b];
    out[3] += yu * cv[b];
    out[4] += z * dv[b];
    out[5] += y * dv[b];
  }
  out[2] /= XI_STEP;
  out[3] /= XI_STEP;
  const inside = raw === v ? -1 / D_STEP : 0;
  out[4] *= inside;
  out[5] *= inside;
}
