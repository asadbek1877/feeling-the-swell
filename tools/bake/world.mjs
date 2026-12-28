// Bakes the island world: node tools/bake/world.mjs
// Everything is generated here, so the terrain is original and repeatable.
// Output: public/world/world.bin, Int16 little-endian, 0.05 m per unit,
// N x N samples, STEP metres apart, centred on the origin. x = east, z = inland.
// Then E x E bytes: how open the sea is to the swell there, 0..255.
import { mkdirSync, writeFileSync } from 'node:fs';

const N = 1024, STEP = 6, HALF = (N * STEP) / 2;
let seed = 20262;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Gradient noise with features about `size` metres wide, roughly -1..1. */
function noise(size) {
  const R = 256, g = Float32Array.from({ length: R * R }, () => random() * Math.PI * 2);
  const dot = (ix, iy, fx, fy) => { const a = g[(iy & (R - 1)) * R + (ix & (R - 1))]; return Math.cos(a) * fx + Math.sin(a) * fy; };
  return (x, z) => {
    const u = x / size + 71.3, v = z / size + 37.9, iu = Math.floor(u), iv = Math.floor(v), fx = u - iu, fy = v - iv;
    const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    return mix(mix(dot(iu, iv, fx, fy), dot(iu + 1, iv, fx - 1, fy), sx), mix(dot(iu, iv + 1, fx, fy - 1), dot(iu + 1, iv + 1, fx - 1, fy - 1), sx), sy) * 1.5;
  };
}
const bays = noise(520), coves = noise(190), warp = noise(330), warp2 = noise(330), spurs = noise(290), spurs2 = noise(125), hills = noise(900), rough = noise(70), rough2 = noise(27), bed = noise(140);
const ridge = (n) => 1 - Math.abs(n) * 1.9;
/** Distance to a tapered capsule */
const spine = (x, z, ax, az, bx, bz, ra, rb) => {
  const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return mix(ra, rb, t) - Math.hypot(x - ax - dx * t, z - az - dz * t);
};
const soft = (a, b, k) => { const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1); return mix(b, a, h) + k * h * (1 - h); }; // smooth maximum

/** Islands: x, z, radius, height, stretch along x */
const ISLES = [[-1080, -2060, 250, 210, 1.5], [1330, -1830, 190, 150, 1.25], [2380, -1010, 230, 240, 0.8], [-2330, -1330, 210, 190, 1], [250, -2560, 130, 80, 1.7]];
/** Shallow reefs under the breaks: x, z, radius along x, along z, depth */
const REEFS = [[250, 60, 300, 170, 4.5], [-360, 380, 190, 110, 2.6], [905, 215, 260, 170, 3.6], [-420, -930, 340, 210, 7], [-1120, -40, 220, 150, 4]];

const h = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = (i + 0.5) * STEP - HALF, z = (j + 0.5) * STEP - HALF;
  const wx = x + 60 * warp(x, z), wz = z + 60 * warp2(x, z);
  // Metres inland from the shoreline.
  const bay = 1 - smooth(500, 1150, Math.abs(x));
  let s = z - (650 + 95 * bays(x, 0) * (1 - 0.6 * bay) + 30 * coves(x, 0) - 60 * bay);
  s = soft(s, spine(wx, wz, 1620, 900, 1390, -190, 330, 95), 130);
  s = soft(s, spine(wx, wz, -1960, 900, -1590, -330, 380, 120), 150);
  s = soft(s, Math.min(wx - 2560 + 0.12 * wz, wz + 700), 160);
  s = soft(s, Math.min(-2640 - wx + 0.1 * wz, wz + 1000), 160);
  let peak = 0;
  for (const [ix, iz, r, top, sx] of ISLES) {
    const d = r - Math.hypot((wx - ix) / sx, wz - iz);
    if (d > s) { s = d; peak = top; }
  }
  // How far this coast is a cliff rather than a beach.
  const cliff = peak ? 0.85 : clamp(smooth(620, 1000, Math.abs(x)) + 0.35 * coves(x + 900, z), 0, 1);
  let y;
  if (s > 0) {
    const a = ridge(spurs(wx, wz * 0.45)), b = ridge(spurs2(wx, wz * 0.5));
    if (peak) {
      const k = clamp(s / 230, 0, 1);
      y = peak * (0.35 * smooth(0, 0.22, k) + 0.65 * k) * (0.62 + 0.38 * a) + 12 * b * smooth(10, 60, s);
    } else {
      const inland = smooth(90, 900, s), far = clamp(0.72 + 0.8 * hills(x, z), 0.3, 1.25);
      const crest = 640 * far * (0.22 + 0.78 * clamp(a, 0, 1)) + 130 * far * b;
      y = crest * inland * (0.55 + 0.45 * smooth(300, 1400, s));
      // Cliffs stand straight out of the water, the bay has a wide beach with a wooded foot.
      y += cliff * (34 + 26 * a + 14 * b) * smooth(2, 34, s) + (1 - cliff) * 17 * smooth(70, 230, s) * (1 + 0.6 * rough(x, z));
    }
    y += (7 * rough(x, z) + 3.5 * rough2(x, z)) * smooth(8, 90, s) * (0.4 + 0.6 * cliff);
    y += mix(Math.min(4.2, s * 0.075), Math.min(3, s * 0.4), cliff);
  } else {
    // Sea bed: a shelf that drops off, steeper below cliffs.
    const out = -s;
    y = -mix(Math.min(out * 0.028, 7) + 24 * smooth(230, 900, out), Math.min(out * 0.16, 13) + 20 * smooth(120, 700, out), cliff);
    y += 1.1 * bed(x, z) * smooth(20, 120, out);
    for (const [rx, rz, rw, rd, depth] of REEFS) {
      const k = 1 - smooth(0.35, 1, Math.hypot((x - rx) / rw, (z - rz) / rd));
      if (k > 0) y = mix(y, Math.max(y, -depth + 0.9 * bed(x * 2.3, z * 2.3) + 0.5 * coves(x * 3, z * 3)), k);
    }
    y = Math.min(y, -0.02 * out);
  }
  h[j * N + i] = y;
}

// Droplet erosion cuts the drainage lines that make mountains read as mountains.
const at = (i, j) => clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1);
const BRUSH = [];
for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const w = 2.6 - Math.hypot(x, y); if (w > 0) BRUSH.push([x, y, w]); }
const total = BRUSH.reduce((s, b) => s + b[2], 0);
for (let n = 0; n < 620000; n++) {
  let px = random() * (N - 6) + 2, pz = random() * (N - 6) + 2, dx = 0, dz = 0, speed = 1, water = 1, load = 0;
  if (h[at(Math.floor(px), Math.floor(pz))] < 12) continue;
  for (let k = 0; k < 60; k++) {
    const i = Math.floor(px), j = Math.floor(pz), fx = px - i, fz = pz - j;
    const a = h[at(i, j)], b = h[at(i + 1, j)], c = h[at(i, j + 1)], d = h[at(i + 1, j + 1)];
    const here = (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
    if (here < 6) break;
    dx = dx * 0.08 - ((b - a) * (1 - fz) + (d - c) * fz) * 0.92;
    dz = dz * 0.08 - ((c - a) * (1 - fx) + (d - b) * fx) * 0.92;
    const l = Math.hypot(dx, dz);
    if (l < 1e-5) break;
    dx /= l; dz /= l; px += dx; pz += dz;
    if (px < 2 || pz < 2 || px > N - 4 || pz > N - 4) break;
    const i2 = Math.floor(px), j2 = Math.floor(pz), gx = px - i2, gz = pz - j2;
    const next = (h[at(i2, j2)] * (1 - gx) + h[at(i2 + 1, j2)] * gx) * (1 - gz) + (h[at(i2, j2 + 1)] * (1 - gx) + h[at(i2 + 1, j2 + 1)] * gx) * gz;
    const drop = here - next, capacity = Math.max(drop, 0.15) * speed * water * 1.6;
    if (load > capacity || drop < 0) {
      const put = drop < 0 ? Math.min(-drop, load) : (load - capacity) * 0.25;
      load -= put;
      h[at(i, j)] += put * (1 - fx) * (1 - fz); h[at(i + 1, j)] += put * fx * (1 - fz);
      h[at(i, j + 1)] += put * (1 - fx) * fz; h[at(i + 1, j + 1)] += put * fx * fz;
    } else {
      const take = Math.min((capacity - load) * 0.2, drop);
      for (const [x, y, w] of BRUSH) h[at(i + x, j + y)] -= (take * w) / total;
      load += take;
    }
    speed = Math.min(6, Math.sqrt(Math.max(0, speed * speed + drop * 0.3)));
    water *= 0.97;
  }
}

const out = new Int16Array(N * N);
let top = 0, low = 0;
for (let i = 0; i < out.length; i++) { out[i] = clamp(Math.round(h[i] * 20), -32000, 32000); top = Math.max(top, h[i]); low = Math.min(low, h[i]); }

// Swell comes in from the open sea (-Z). Land in the way leaves calm water behind it.
const E = 256, open = new Float32Array(E * E), SIDE = (N * STEP) / E;
const heightAt = (x, z) => h[at(Math.floor((x + HALF) / STEP), Math.floor((z + HALF) / STEP))];
for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) {
  const x = (i + 0.5) * SIDE - HALF, z = (j + 0.5) * SIDE - HALF;
  let sum = 0, weight = 0;
  for (let a = -65; a <= 65; a += 6.5) {
    const w = Math.cos((a * Math.PI) / 180) ** 2, dx = Math.sin((a * Math.PI) / 180), dz = -Math.cos((a * Math.PI) / 180);
    let pass = 1;
    for (let r = 20; r < 2600 && pass > 0; r += 30) {
      const y = heightAt(clamp(x + dx * r, -HALF, HALF - 1), clamp(z + dz * r, -HALF, HALF - 1));
      if (y > 0) pass = 0;
      else if (y > -6) pass *= 1 - 0.06 * (1 + y / 6); // reefs take their share
    }
    sum += w * pass; weight += w;
  }
  // The inner bay is sheltered even where it faces the sea.
  open[j * E + i] = (sum / weight) * mix(1, 0.3, smooth(-250, 520, z));
}
const exposure = new Uint8Array(E * E);
for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) {
  let sum = 0, n = 0;
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { sum += open[clamp(j + y, 0, E - 1) * E + clamp(i + x, 0, E - 1)]; n++; }
  exposure[j * E + i] = Math.round((sum / n) * 255);
}
mkdirSync('public/world', { recursive: true });
writeFileSync('public/world/world.bin', Buffer.concat([Buffer.from(out.buffer), Buffer.from(exposure.buffer)]));
console.log(`world.bin ${((out.byteLength + E * E) / 1024).toFixed(0)} KB, ${low.toFixed(0)}..${top.toFixed(0)} m`);
if (process.argv[2]) {
  // Top view with hill shading, for checking the map: node tools/bake/world.mjs map.ppm
  const px = Buffer.alloc(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const y = h[j * N + i], sl = clamp(0.6 + (h[at(i - 1, j)] - y) * 0.05 + (h[at(i, j - 1)] - y) * 0.05, 0.1, 1.2);
    const c = y > 5 ? [90, 130, 60] : y > 0 ? [230, 210, 160] : [clamp(90 + y * 9, 5, 90), clamp(200 + y * 7, 40, 200), clamp(210 + y * 3, 90, 210)];
    const o = ((N - 1 - j) * N + i) * 3;
    for (let k = 0; k < 3; k++) px[o + k] = clamp(c[k] * (y > 0 ? sl : 1), 0, 255);
  }
  writeFileSync(process.argv[2], Buffer.concat([Buffer.from(`P6 ${N} ${N} 255\n`), px]));
}
