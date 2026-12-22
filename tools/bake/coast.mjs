// Bakes the coast heightmap: node tools/bake/coast.mjs
// Everything is generated here, so the terrain is original and repeatable.
// Output: public/world/coast.bin, Int16 little-endian, 0.05 m per unit,
// W x D samples (x wraps around, z runs inland), STEP metres apart.
import { mkdirSync, writeFileSync } from 'node:fs';

const W = 1024, D = 512, STEP = 6;
const PERIOD = W * STEP;
let seed = 20261;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Gradient noise, periodic in x. `cells` is the number of cells per period. */
function noise(cells) {
  const rows = 256;
  const g = Float32Array.from({ length: cells * rows }, () => random() * Math.PI * 2);
  const dot = (ix, iy, fx, fy) => {
    const a = g[(((iy % rows) + rows) % rows) * cells + (((ix % cells) + cells) % cells)];
    return Math.cos(a) * fx + Math.sin(a) * fy;
  };
  return (x, z, stretch = 1) => {
    const u = (x / PERIOD) * cells, v = (z / PERIOD) * cells * stretch + 40;
    const iu = Math.floor(u), iv = Math.floor(v), fx = u - iu, fy = v - iv;
    const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = dot(iu, iv, fx, fy) * (1 - sx) + dot(iu + 1, iv, fx - 1, fy) * sx;
    const b = dot(iu, iv + 1, fx, fy - 1) * (1 - sx) + dot(iu + 1, iv + 1, fx - 1, fy - 1) * sx;
    return (a * (1 - sy) + b * sy) * 1.5;
  };
}
const ridge = (n) => 1 - Math.abs(n) * 1.9;
const shape = noise(3), shape2 = noise(7), bays = noise(9), spurs = noise(13), spurs2 = noise(29), rough = noise(64), rough2 = noise(150), warp = noise(17);

const h = new Float32Array(W * D);
for (let j = 0; j < D; j++) {
  for (let i = 0; i < W; i++) {
    const x = i * STEP, z = j * STEP;
    // Shoreline with bays and headlands; z = 0 is the front edge of the map.
    const coast = 330 + 210 * bays(x, 0) + 230 * shape(x, 900);
    const s = z - coast;
    const wx = x + 130 * warp(x, z);
    const high = clamp(0.78 + 0.7 * shape(x, 0) + 0.45 * shape2(x, 300), 0.34, 1.25);
    // Fluted cliffs: sharp spurs that run down to the sea, gullies in between.
    const a = ridge(spurs(wx, z, 0.42)), b = ridge(spurs2(wx, z, 0.5));
    const rise = smooth(20, 620 + 260 * shape2(x, 2000), s);
    const crest = 830 * high * (0.2 + 0.8 * clamp(a, 0, 1)) + 190 * high * b;
    let y = crest * rise * (0.55 + 0.45 * smooth(300, 1500, s));
    y += (9 * rough(x, z) + 5 * rough2(x, z)) * smooth(40, 400, s);
    y += 22 * smooth(25, 190, s) * (1 + rough(x, z)); // wooded foot of the cliffs
    // Beach, then sea bed.
    y += s > 0 ? Math.min(3.5, s * 0.07) : Math.max(-14, s * 0.06);
    h[j * W + i] = y;
  }
}

// Droplet erosion cuts the drainage lines that make mountains read as mountains.
const at = (i, j) => clamp(j, 0, D - 1) * W + (((i % W) + W) % W);
const BRUSH = [];
for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const w = 2.6 - Math.hypot(x, y); if (w > 0) BRUSH.push([x, y, w]); }
const total = BRUSH.reduce((s, b) => s + b[2], 0);
for (let n = 0; n < 420000; n++) {
  let px = random() * W, pz = 40 + random() * (D - 44), dx = 0, dz = 0, speed = 1, water = 1, load = 0;
  for (let k = 0; k < 60; k++) {
    const i = Math.floor(px), j = Math.floor(pz), fx = px - i, fz = pz - j;
    const a = h[at(i, j)], b = h[at(i + 1, j)], c = h[at(i, j + 1)], d = h[at(i + 1, j + 1)];
    const here = (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
    if (here < 1) break;
    dx = dx * 0.08 - ((b - a) * (1 - fz) + (d - c) * fz) * 0.92;
    dz = dz * 0.08 - ((c - a) * (1 - fx) + (d - b) * fx) * 0.92;
    const l = Math.hypot(dx, dz);
    if (l < 1e-5) break;
    dx /= l; dz /= l;
    px += dx; pz += dz;
    if (pz < 1 || pz > D - 3) break;
    const i2 = Math.floor(px), j2 = Math.floor(pz), gx = px - i2, gz = pz - j2;
    const next = (h[at(i2, j2)] * (1 - gx) + h[at(i2 + 1, j2)] * gx) * (1 - gz) + (h[at(i2, j2 + 1)] * (1 - gx) + h[at(i2 + 1, j2 + 1)] * gx) * gz;
    const drop = here - next;
    const capacity = Math.max(drop, 0.15) * speed * water * 1.6;
    if (load > capacity || drop < 0) {
      const put = drop < 0 ? Math.min(-drop, load) : (load - capacity) * 0.25;
      load -= put;
      h[at(i, j)] += put * (1 - fx) * (1 - fz); h[at(i + 1, j)] += put * fx * (1 - fz);
      h[at(i, j + 1)] += put * (1 - fx) * fz; h[at(i + 1, j + 1)] += put * fx * fz;
    } else {
      const take = Math.min((capacity - load) * 0.22, drop);
      for (const [x, y, w] of BRUSH) h[at(i + x, j + y)] -= (take * w) / total;
      load += take;
    }
    speed = Math.min(6, Math.sqrt(Math.max(0, speed * speed + drop * 0.3)));
    water *= 0.97;
  }
}

const out = new Int16Array(W * D);
let top = 0;
for (let i = 0; i < out.length; i++) { out[i] = clamp(Math.round(h[i] * 20), -32000, 32000); top = Math.max(top, h[i]); }
mkdirSync('public/world', { recursive: true });
writeFileSync('public/world/coast.bin', Buffer.from(out.buffer));
console.log(`coast.bin ${(out.byteLength / 1024).toFixed(0)} KB, highest point ${top.toFixed(0)} m`);
