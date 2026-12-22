// Sculpts the rider as one smooth skinned mesh: node tools/bake/rider.mjs
// The body is a signed distance field (smoothly joined muscles) turned into
// triangles by surface nets, with bone weights, colours and soft shading baked in.
// Character space: x = left, y = up, z = front, metres. Writes public/world/rider.bin.
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const { bind, bones } = JSON.parse(readFileSync(new URL('data/rider.json', root), 'utf8'));
const J = bind;

// ---- Vectors and distance functions ----
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Smooth union */
const join = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const ball = (p, x, y, z, r) => Math.hypot(p[0] - x, p[1] - y, p[2] - z) - r;
function egg(p, x, y, z, a, b, c) {
  const px = p[0] - x, py = p[1] - y, pz = p[2] - z;
  const k0 = Math.hypot(px / a, py / b, pz / c);
  const k1 = Math.hypot(px / (a * a), py / (b * b), pz / (c * c));
  return k1 < 1e-9 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
}
/** Tapered capsule */
function limb(p, a, b, ra, rb) {
  const ab = sub(b, a), ap = sub(p, a);
  const t = clamp(dot(ap, ab) / dot(ab, ab));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t) - mix(ra, rb, t);
}

// ---- The body; `m` is the point mirrored to the left side ----
function trunk(p, m) {
  let d = egg(p, 0, 1.3, -0.004, 0.15, 0.185, 0.1);
  d = join(d, egg(p, 0, 1.09, 0, 0.124, 0.17, 0.084), 0.07);
  d = join(d, egg(p, 0, 0.965, -0.008, 0.15, 0.115, 0.1), 0.06);
  d = join(d, egg(m, 0.07, 1.345, 0.066, 0.083, 0.058, 0.04), 0.03); // chest
  d = join(d, egg(m, 0.105, 1.26, -0.04, 0.062, 0.14, 0.052), 0.04); // back
  d = join(d, egg(m, 0.06, 1.39, -0.075, 0.06, 0.09, 0.03), 0.04);
  d = join(d, limb(m, [0.025, 1.54, -0.018], [0.165, 1.462, -0.012], 0.044, 0.04), 0.045);
  d = join(d, limb(p, [0, 1.42, -0.008], [0, 1.6, 0.004], 0.058, 0.054), 0.03);
  for (const y of [1.185, 1.125, 1.065]) d = join(d, egg(m, 0.034, y, 0.07, 0.03, 0.027, 0.02), 0.014);
  d = join(d, egg(m, 0.075, 0.9, -0.062, 0.08, 0.085, 0.07), 0.04);
  // Lines down the front and the spine.
  d += 0.006 * Math.exp(-((p[0] / 0.009) ** 2)) * smooth(1.02, 1.1, p[1]) * smooth(1.46, 1.38, p[1]);
  return d;
}
const S = J.shoulderL, E = J.elbowL, H = J.handL, T = J.tipL;
const armDir = unit(sub(H, S)), handDir = unit(sub(T, H));
const onArm = (t, off = [0, 0, 0]) => { const q = mix3(S, E, t); return [q[0] + off[0], q[1] + off[1], q[2] + off[2]]; };
const biceps = onArm(0.5, [0, 0, 0.013]), triceps = onArm(0.45, [0, 0, -0.016]), forearm = mix3(E, H, 0.24);
/** Across the palm, thumb side; the palm faces down and to the body. */
const palmSide = (() => { const f = [0, 0, 1], k = dot(f, handDir); return unit(sub(f, handDir.map((v) => v * k))); })();
const palmOut = [handDir[1] * palmSide[2] - handDir[2] * palmSide[1], handDir[2] * palmSide[0] - handDir[0] * palmSide[2], handDir[0] * palmSide[1] - handDir[1] * palmSide[0]];
const onHand = (along, side, out = 0) => H.map((v, i) => v + handDir[i] * along + palmSide[i] * side + palmOut[i] * out);
function arm(m) {
  let d = limb(m, S, E, 0.05, 0.036);
  d = join(d, ball(m, S[0] + 0.012, S[1] - 0.004, S[2], 0.064), 0.03);
  d = join(d, ball(m, ...biceps, 0.039), 0.05);
  d = join(d, ball(m, ...triceps, 0.038), 0.05);
  d = join(d, limb(m, E, H, 0.036, 0.025), 0.02);
  d = join(d, limb(m, mix3(E, H, 0.06), forearm, 0.036, 0.043), 0.04);
  if (m[0] > 0.52) {
    d = join(d, limb(m, onHand(0.02, 0.012), onHand(0.075, 0.018), 0.021, 0.018), 0.02);
    d = join(d, limb(m, onHand(0.02, -0.012), onHand(0.07, -0.02), 0.02, 0.016), 0.02);
    [[0.03, 0.155, 0.03], [0.01, 0.17, 0.011], [-0.01, 0.163, -0.01], [-0.028, 0.142, -0.031]].forEach(([side, reach, end]) => {
      const knuckle = onHand(0.08, side), middle = onHand((0.08 + reach) / 2 + 0.005, (side + end) / 2);
      d = join(d, Math.min(limb(m, knuckle, middle, 0.0105, 0.0095), limb(m, middle, onHand(reach, end, 0.012), 0.0095, 0.0078)), 0.007);
    });
    d = join(d, limb(m, onHand(0.025, 0.025), onHand(0.095, 0.062, 0.012), 0.014, 0.0095), 0.012);
  }
  return d;
}
const HIP = J.hipL, K = J.kneeL, A = J.footL, TOE = J.toeL;
function leg(m) {
  let d = limb(m, HIP, K, 0.086, 0.052);
  d = join(d, egg(m, 0.112, 0.7, 0.028, 0.055, 0.15, 0.052), 0.04);
  d = join(d, ball(m, K[0], K[1] + 0.005, K[2] + 0.012, 0.048), 0.025);
  d = join(d, limb(m, K, A, 0.047, 0.031), 0.02);
  d = join(d, egg(m, 0.115, 0.365, -0.03, 0.045, 0.105, 0.042), 0.035);
  d = join(d, ball(m, A[0], A[1] - 0.005, A[2], 0.036), 0.02);
  d = join(d, egg(m, A[0], 0.032, A[2] - 0.04, 0.032, 0.033, 0.036), 0.025);
  d = join(d, limb(m, [A[0], 0.055, A[2] + 0.03], [TOE[0], 0.024, TOE[2] - 0.01], 0.034, 0.024), 0.03);
  d = join(d, egg(m, TOE[0] - 0.006, 0.021, TOE[2] - 0.005, 0.047, 0.021, 0.045), 0.02);
  for (let i = 0; i < 5; i++) {
    const x = TOE[0] - 0.036 + i * 0.0165, r = i === 0 ? 0.0135 : 0.0105;
    d = join(d, limb(m, [x, 0.018, TOE[2] + 0.02], [x + 0.002, 0.014, TOE[2] + 0.056 - i * 0.007], r, r * 0.9), 0.008);
  }
  return Math.max(d, -m[1]);
}
function head(p, m) {
  let d = egg(p, 0, 1.7, -0.008, 0.073, 0.09, 0.092);
  d = join(d, egg(p, 0, 1.635, 0.026, 0.057, 0.076, 0.062), 0.04);
  d = join(d, ball(p, 0, 1.573, 0.062, 0.021), 0.035);
  d = join(d, limb(m, [0.052, 1.615, 0.012], [0.02, 1.575, 0.055], 0.02, 0.018), 0.03);
  d = join(d, limb(m, [0.014, 1.697, 0.081], [0.045, 1.694, 0.066], 0.012, 0.011), 0.015);
  d = join(d, egg(m, 0.042, 1.645, 0.064, 0.02, 0.018, 0.016), 0.02); // cheeks
  d = Math.max(d, -(ball(m, 0.031, 1.672, 0.099, 0.0135) - 0.002));
  d = join(d, limb(p, [0, 1.683, 0.084], [0, 1.647, 0.108], 0.0075, 0.0115), 0.012);
  d = join(d, ball(m, 0.011, 1.644, 0.097, 0.008), 0.008);
  d = join(d, egg(m, 0.077, 1.664, -0.006, 0.01, 0.031, 0.019), 0.008);
  d = join(d, egg(p, 0, 1.613, 0.083, 0.023, 0.0055, 0.009), 0.006);
  d = join(d, egg(p, 0, 1.603, 0.081, 0.019, 0.0055, 0.009), 0.006);
  return d;
}
const wave = (x, y, z) => Math.sin(x * 1.3 + Math.sin(y * 0.7) * 1.7) * Math.sin(z * 1.1 + Math.sin(x * 0.6 + y * 0.5) * 1.9);
/** Sun-bleached, tangled, shoulder-length at the back. */
function hair(p) {
  let d = egg(p, 0, 1.715, -0.016, 0.086, 0.094, 0.104);
  d = join(d, egg(p, 0, 1.63, -0.066, 0.074, 0.105, 0.05), 0.05);
  d = join(d, egg(p, 0.012, 1.548, -0.088, 0.056, 0.06, 0.032), 0.04);
  // Open at the face, with a parted fringe.
  const face = egg(p, 0, 1.635, 0.1, 0.071, 0.098, 0.094);
  d = Math.max(d, -face);
  d = join(d, limb(p, [0.012, 1.8, 0.03], [0.066, 1.7, 0.076], 0.018, 0.009), 0.02);
  d = join(d, limb(p, [0.004, 1.8, 0.03], [-0.05, 1.725, 0.086], 0.019, 0.01), 0.02);
  d = join(d, limb(p, [0.055, 1.74, 0.045], [0.083, 1.63, 0.03], 0.014, 0.007), 0.02);
  d = join(d, limb(p, [-0.055, 1.74, 0.045], [-0.084, 1.635, 0.028], 0.014, 0.007), 0.02);
  const around = Math.atan2(p[0], p[2] + 0.02);
  return d + 0.0055 * Math.sin(around * 15 + p[1] * 26 + Math.sin(p[1] * 45) * 1.2) + 0.004 * wave(p[0] * 60, p[1] * 40, p[2] * 60);
}
function shorts(p, m) {
  const down = smooth(0.95, 0.6, p[1]);
  let d = join(trunk(p, m), limb(m, HIP, K, 0.09, 0.062), 0.035);
  d = join(d, egg(m, 0.112, 0.7, 0.024, 0.06, 0.16, 0.055), 0.04);
  d -= 0.011 + 0.021 * down;
  // Folds in the cloth.
  d += 0.0035 * Math.sin(p[1] * 62 + m[0] * 40 + p[2] * 25) * down + 0.003 * wave(m[0] * 45, p[1] * 30, p[2] * 45);
  return Math.max(d, 0.575 + 0.02 * p[2] - p[1], p[1] - 1.012 - 0.12 * p[2]);
}
function cuff(p) {
  const y = p[1] - 0.128;
  const ring = Math.hypot(p[0] + 0.12, p[2] + 0.018);
  return Math.max(Math.abs(ring - 0.039) - 0.008, Math.abs(y) - 0.023);
}

const PART = { skin: 0, shorts: 1, hair: 2, eye: 3, cuff: 4 };
function skin(p, m) {
  let d = Infinity;
  const y = p[1];
  if (y > 0.8 && y < 1.66) d = trunk(p, m);
  if (m[0] > 0.1 && y > 0.85 && y < 1.6) d = join(d, arm(m), 0.034);
  if (y < 1.12) d = join(d, leg(m), 0.03);
  if (y > 1.47) d = join(d, head(p, m), 0.02);
  return d;
}
let part = 0;
function body(p) {
  const m = [Math.abs(p[0]), p[1], p[2]];
  let d = skin(p, m);
  part = PART.skin;
  const add = (v, id) => { if (v < d) { d = v; part = id; } };
  if (p[1] > 0.53 && p[1] < 1.08 && m[0] < 0.34) add(shorts(p, m), PART.shorts);
  if (p[1] > 1.45) {
    add(hair(p), PART.hair);
    add(ball(m, 0.031, 1.672, 0.077, 0.0135), PART.eye);
  }
  if (p[1] < 0.2) add(cuff(p), PART.cuff);
  return d;
}

// ---- Bone weights ----
const id = Object.fromEntries(bones.map((b, i) => [b, i]));
/** Share of a joint with a helper bone in the middle: [before, helper, after]. */
const hinge = (s) => [Math.max(0, 1 - 2 * s), 1 - Math.abs(2 * s - 1), Math.max(0, 2 * s - 1)];
const along = (p, a, b) => dot(sub(p, a), unit(sub(b, a)));
function weights(p) {
  const w = new Float64Array(bones.length);
  const m = [Math.abs(p[0]), p[1], p[2]];
  const sideName = p[0] >= 0 ? 'L' : 'R';
  const put = (name, v) => (w[id[name]] += v);
  // Trunk, bottom to top
  const y = p[1];
  const up = [smooth(0.99, 1.09, y), smooth(1.1, 1.24, y), smooth(1.46, 1.52, y), smooth(1.55, 1.6, y + 0.35 * (p[2] - 0.02))];
  const back = [1 - up[0], up[0] * (1 - up[1]), up[1] * (1 - up[2]), up[2] * (1 - up[3]), up[3]];
  let left = 1;
  // Arm: only what is nearer to the arm than to the ribs
  if (y > 0.85 && y < 1.56 && m[0] > 0.1) {
    const near = smooth(-0.012, 0.03, trunk(p, m) - arm(m));
    const s = near * smooth(-0.075, 0.085, dot(sub(m, S), armDir));
    const [a, h, b] = hinge(s);
    put('clavicle' + sideName, h);
    const e = hinge(smooth(-0.06, 0.06, along(m, E, H) * 0.5 - along(m, E, S) * 0.5));
    const wrist = smooth(-0.025, 0.02, along(m, H, T));
    put('upperArm' + sideName, b * e[0]);
    put('elbow' + sideName, b * e[1]);
    put('forearm' + sideName, b * e[2] * (1 - wrist));
    put('hand' + sideName, b * e[2] * wrist);
    left = a;
  }
  if (y < 1.05 && m[0] < 0.36) {
    const [a, h, b] = hinge(smooth(1.0, 0.8, y + 0.25 * Math.max(0, -p[2]) * smooth(0.8, 0.9, y)));
    // Across the crotch both legs share the cloth.
    const mine = 0.5 + 0.5 * smooth(0, 0.045, m[0]);
    for (const [name, share] of [[sideName, mine], [sideName === 'L' ? 'R' : 'L', 1 - mine]]) {
      put('hip' + name, h * share);
      const k = hinge(smooth(0.07, -0.07, y - K[1]));
      const ankle = smooth(0.125, 0.075, y - 0.25 * Math.max(0, p[2]));
      put('thigh' + name, b * share * k[0]);
      put('knee' + name, b * share * k[1]);
      put('shin' + name, b * share * k[2] * (1 - ankle));
      put('foot' + name, b * share * k[2] * ankle);
    }
    left = a;
  }
  ['pelvis', 'spine', 'chest', 'neck', 'head'].forEach((n, i) => put(n, left * back[i]));
  const top = [...w].map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 4);
  const sum = top.reduce((s, [v]) => s + v, 0);
  const bytes = top.map(([v]) => Math.round((v / sum) * 255));
  bytes[0] += 255 - bytes.reduce((a, b) => a + b, 0);
  return { index: top.map(([v, i]) => (v > 0 ? i : 0)), weight: bytes };
}

// ---- Colours (linear light) ----
const rgb = (hex) => [16, 8, 0].map((s) => { const v = ((hex >> s) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const C = { skin: rgb(0xc58a60), flush: rgb(0xb8694a), lip: rgb(0xa8604c), brow: rgb(0x6b4a2a), red: rgb(0xe2492f), cream: rgb(0xfff1dc), teal: rgb(0x0f7f8c), hair: rgb(0xd6a060), dark: rgb(0x7d4e2a), white: rgb(0xf2efe8), iris: rgb(0x2b3a3c), black: rgb(0x20262a) };
function colour(p, which) {
  const m = [Math.abs(p[0]), p[1], p[2]];
  if (which === PART.shorts) {
    if (p[1] < 0.61) return C.cream;
    if (p[1] < 0.625) return C.teal;
    if (p[1] > 0.985 + 0.12 * p[2]) return C.cream;
    // Two waves run round the legs.
    const y = p[1] - 0.72 - 0.022 * Math.sin(Math.atan2(p[2], m[0] - 0.11) * 4);
    if (Math.abs(y) < 0.012) return C.cream;
    if (Math.abs(y + 0.035) < 0.009) return C.teal;
    return C.red;
  }
  if (which === PART.hair) {
    const strand = 0.5 + 0.5 * Math.sin(Math.atan2(p[0], p[2] + 0.02) * 21 + p[1] * 30);
    return mix3(C.dark, C.hair, clamp(0.35 + 0.55 * strand * smooth(1.5, 1.72, p[1]) + 0.25 * smooth(1.74, 1.8, p[1])));
  }
  if (which === PART.eye) return Math.hypot(m[0] - 0.03, p[1] - 1.671) < 0.0062 ? C.iris : C.white;
  if (which === PART.cuff) return C.black;
  let c = C.skin;
  const blush = Math.exp(-((ball(m, ...E, 0) / 0.045) ** 2)) + Math.exp(-((ball(m, K[0], K[1], K[2] + 0.05, 0) / 0.05) ** 2)) + Math.exp(-((ball(p, 0, 1.645, 0.11, 0) / 0.03) ** 2)) + Math.exp(-((ball(m, 0.045, 1.64, 0.075, 0) / 0.025) ** 2));
  c = mix3(c, C.flush, clamp(blush * 0.55));
  if (Math.hypot(p[0] * 0.35, p[1] - 1.608) < 0.0095 && p[2] > 0.075) c = mix3(c, C.lip, 0.8);
  if (Math.abs(p[1] - 1.697 + Math.abs(m[0] - 0.034) * 0.25) < 0.0048 && m[0] > 0.014 && m[0] < 0.052 && p[2] > 0.06) c = C.brow;
  return c;
}

// ---- Surface nets ----
const positions = [], normals = [], colours = [], boneIndex = [], boneWeight = [], indices = [];
function gradient(p) {
  const e = 0.0012;
  return unit([0, 1, 2].map((i) => {
    const a = [...p], b = [...p];
    a[i] += e; b[i] -= e;
    return body(a) - body(b);
  }));
}
function emit(q) {
  let p = q;
  for (let i = 0; i < 3; i++) {
    const d = body(p), n = gradient(p);
    p = p.map((v, k) => v - n[k] * clamp(d, -0.004, 0.004) * 0.9);
  }
  const n = gradient(p);
  body(p.map((v, k) => v + n[k] * 0.0004));
  const which = part;
  // Soft shading in creases, from how fast the surface leaves the body.
  let shade = 0;
  for (const [h, w] of [[0.012, 0.5], [0.03, 0.3], [0.06, 0.2]]) shade += w * clamp(body(p.map((v, k) => v + n[k] * h)) / h);
  const flutter = which === PART.shorts ? smooth(0.8, 0.58, p[1]) : which === PART.hair ? clamp(smooth(1.68, 1.5, p[1]) * smooth(0, -0.06, p[2])) : 0;
  const w = weights(p), c = colour(p, which);
  positions.push(...p.map((v) => Math.round(v * 16000)), Math.round(flutter * 32767));
  normals.push(...n.map((v) => Math.round(v * 127)), which === PART.eye ? 127 : which === PART.skin ? 64 : 0);
  colours.push(...c.map((v) => Math.round(Math.sqrt(clamp(v)) * 255)), Math.round(clamp(0.25 + 0.75 * shade) * 255));
  boneIndex.push(...w.index);
  boneWeight.push(...w.weight);
  return positions.length / 4 - 1;
}
/** `keep(p)` limits a patch; patches overlap by a cell, so no seam opens. */
function patch(lo, hi, step, keep) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / step) + 1);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const point = (i, j, k) => [lo[0] + i * step, lo[1] + j * step, lo[2] + k * step];
  const d = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) d[at(i, j, k)] = body(point(i, j, k));
  const vertex = new Int32Array(d.length).fill(-1);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const s = [0, 0, 0];
    let count = 0;
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2, u = e & 1, v = (e >> 1) & 1;
      const a = [i, j, k];
      a[(axis + 1) % 3] += u;
      a[(axis + 2) % 3] += v;
      const b = [...a];
      b[axis]++;
      const da = d[at(...a)], db = d[at(...b)];
      if (da < 0 === db < 0) continue;
      const t = da / (da - db), q = point(...a);
      q[axis] += t * step;
      for (let c = 0; c < 3; c++) s[c] += q[c];
      count++;
    }
    if (!count) continue;
    const q = s.map((v) => v / count);
    if (keep(q)) vertex[at(i, j, k)] = emit(q);
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const here = d[at(i, j, k)] < 0;
    for (let axis = 0; axis < 3; axis++) {
      const next = [i, j, k];
      next[axis]++;
      if (here === d[at(...next)] < 0) continue;
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const cell = (du, dv) => { const c = [i, j, k]; c[u] -= du; c[v] -= dv; return vertex[at(...c)]; };
      const [a, b, c, e] = [cell(0, 0), cell(1, 0), cell(1, 1), cell(0, 1)];
      if (a < 0 || b < 0 || c < 0 || e < 0) continue;
      if (here) indices.push(a, b, c, a, c, e);
      else indices.push(a, c, b, a, e, c);
    }
  }
}
const quick = process.argv.includes('--quick') ? 1.6 : 1;
const wristAt = (p) => dot(sub([Math.abs(p[0]), p[1], p[2]], H), handDir);
const isHand = (p) => Math.abs(p[0]) > 0.5 && wristAt(p) > 0;
patch([-0.62, 0.08, -0.17], [0.62, 1.56, 0.16], 0.0125 * quick, (p) => p[1] < 1.51 && p[1] > 0.17 && !(isHand(p) && wristAt(p) > 0.012));
patch([-0.12, 1.47, -0.16], [0.12, 1.84, 0.14], 0.0064 * quick, (p) => p[1] > 1.497);
for (const s of [-1, 1]) {
  patch([Math.min(s * 0.52, s * 0.76), 0.88, -0.05], [Math.max(s * 0.52, s * 0.76), 1.13, 0.17], 0.006 * quick, (p) => isHand(p) || wristAt(p) > -0.004);
  patch([Math.min(s * 0.05, s * 0.21), -0.015, -0.12], [Math.max(s * 0.05, s * 0.21), 0.2, 0.21], 0.0085 * quick, (p) => p[1] < 0.184);
}

const count = positions.length / 4;
if (count > 65535) throw new Error('Too many vertices for 16-bit indices');
const buffer = Buffer.concat([
  Buffer.from(new Uint32Array([count, indices.length]).buffer),
  Buffer.from(new Int16Array(positions).buffer),
  Buffer.from(new Int8Array(normals).buffer),
  Buffer.from(new Uint8Array(colours).buffer),
  Buffer.from(new Uint8Array(boneIndex).buffer),
  Buffer.from(new Uint8Array(boneWeight).buffer),
  Buffer.from(new Uint16Array(indices).buffer),
]);
writeFileSync(new URL('public/world/rider.bin', root), buffer);
console.log(`rider.bin ${count} vertices, ${indices.length / 3} triangles, ${(buffer.length / 1024).toFixed(0)} KB`);
