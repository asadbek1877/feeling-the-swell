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

type P = readonly [z: number, y: number];

const ANCHOR_XI = [-5.5, -3, -1.6, -0.5, -0.1, 0.06, 0.2, 0.45, 0.7, 1.05, 1.4, 1.8, 2.5, 3.5] as const;

const FLAT_A: P = [-5.5, 0];
const FLAT_B: P = [3.5, 0];

const SWELL: P[] = [
  FLAT_A, [-3, 0.09], [-1.6, 0.31], [-0.52, 0.58], [-0.13, 0.64], [0.02, 0.648], [0.15, 0.645], [0.39, 0.62], [0.63, 0.56],
  [0.98, 0.42], [1.35, 0.26], [1.78, 0.11], [2.5, 0.0], FLAT_B,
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

/** Key shapes by distance to the break, from unbroken to spent. */
const KEYS: ReadonlyArray<{ d: number; shape: P[] }> = [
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
 * Control net of displacements from rest: pairs (dz, y) in wave heights,
 * row-major by d. The same array feeds the CPU evaluator and the GPU texture.
 */
export function buildProfileNet(): Float32Array {
  const net = new Float32Array(NET_I * NET_J * 2);
  for (let j = 0; j < NET_J; j++) {
    const d = D_MAX - j * D_STEP;
    let k = 0;
    while (k < KEYS.length - 2 && d < KEYS[k + 1].d) k++;
    const a = KEYS[k];
    const b = KEYS[k + 1];
    const t = Math.min(1, Math.max(0, (a.d - d) / (a.d - b.d)));
    for (let i = 0; i < NET_I; i++) {
      const xi = XI_MIN + i * XI_STEP;
      const o = (j * NET_I + i) * 2;
      const mix = (axis: 0 | 1) => sampleShape(a.shape, xi, axis) * (1 - t) + sampleShape(b.shape, xi, axis) * t;
      net[o] = mix(0) - xi;
      net[o + 1] = mix(1);
    }
  }
  return net;
}

const clampIndex = (v: number, n: number) => (v < 0 ? 0 : v > n - 1 ? n - 1 : v);

/** Uniform bicubic B-spline lookup. Returns [dz, y] in wave heights. */
export function evalProfile(net: Float32Array, xi: number, d: number, out: [number, number]): void {
  const u = (xi - XI_MIN) / XI_STEP;
  const v = Math.min(NET_J - 1, Math.max(0, (D_MAX - d) / D_STEP));
  out[0] = 0;
  out[1] = 0;
  if (u <= -2 || u >= NET_I + 1) return;
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  const fu = u - iu;
  const fv = v - iv;
  for (let b = 0; b < 4; b++) {
    const row = clampIndex(iv - 1 + b, NET_J) * NET_I;
    const wv = bspline(b, fv);
    for (let a = 0; a < 4; a++) {
      const o = (row + clampIndex(iu - 1 + a, NET_I)) * 2;
      const w = wv * bspline(a, fu);
      out[0] += net[o] * w;
      out[1] += net[o + 1] * w;
    }
  }
}

function bspline(i: number, t: number): number {
  const s = 1 - t;
  switch (i) {
    case 0:
      return (s * s * s) / 6;
    case 1:
      return (3 * t * t * t - 6 * t * t + 4) / 6;
    case 2:
      return (3 * s * s * s - 6 * s * s + 4) / 6;
    default:
      return (t * t * t) / 6;
  }
}
