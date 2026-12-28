// Rocks and ground textures: node tools/bake/nature.mjs <folder with Poly Haven downloads>
// Each rock: three levels of detail, a table of its radius by direction (for collisions) and its textures.
// All sources are CC0, see CREDITS.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { MeshoptSimplifier } from 'meshoptimizer';

const source = process.argv[2];
const out = new URL('../../public/world/', import.meta.url);
const ROCKS = ['boulder_01', 'namaqualand_boulder_04', 'namaqualand_boulder_03', 'rock_07', 'rock_09', 'namaqualand_cliff_01'];
const TARGETS = [4200, 900, 180]; // triangles per level
export const RAYS = [32, 16]; // around, up
await MeshoptSimplifier.ready;

const SIZE = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }, COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function readModel(id) {
  const dir = `${source}/${id}/`, g = JSON.parse(readFileSync(`${dir}${id}.gltf`, 'utf8'));
  const buffers = g.buffers.map((b) => readFileSync(dir + decodeURIComponent(b.uri)));
  const read = (k) => {
    const a = g.accessors[k], v = g.bufferViews[a.bufferView], n = COUNT[a.type], size = SIZE[a.componentType], step = v.byteStride ?? n * size, b = buffers[v.buffer];
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), o = a.componentType === 5126 ? new Float32Array(a.count * n) : new Uint32Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) { const p = at + i * step + c * size; o[i * n + c] = size === 1 ? b[p] : size === 2 ? b.readUInt16LE(p) : a.componentType === 5126 ? b.readFloatLE(p) : b.readUInt32LE(p); }
    return o;
  };
  const position = [], normal = [], uv = [], index = [];
  const visit = (k) => {
    const node = g.nodes[k], s = node.scale ?? [1, 1, 1], t = node.translation ?? [0, 0, 0], [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
    const turn = (v) => { const a = [y * v[2] - z * v[1] + w * v[0], z * v[0] - x * v[2] + w * v[1], x * v[1] - y * v[0] + w * v[2]]; return [v[0] + 2 * (y * a[2] - z * a[1]), v[1] + 2 * (z * a[0] - x * a[2]), v[2] + 2 * (x * a[1] - y * a[0])]; };
    if (node.mesh !== undefined) for (const p of g.meshes[node.mesh].primitives) {
      const P = read(p.attributes.POSITION), N = read(p.attributes.NORMAL), U = read(p.attributes.TEXCOORD_0), I = read(p.indices), base = position.length / 3;
      for (let i = 0; i < P.length; i += 3) { const q = turn([P[i] * s[0], P[i + 1] * s[1], P[i + 2] * s[2]]); position.push(q[0] + t[0], q[1] + t[1], q[2] + t[2]); normal.push(...turn([N[i], N[i + 1], N[i + 2]])); }
      for (const v of U) uv.push(v);
      for (const i of I) index.push(i + base);
    }
    for (const c of node.children ?? []) visit(c);
  };
  for (const k of g.scenes[g.scene ?? 0].nodes) visit(k);
  return { position: new Float32Array(position), normal: new Float32Array(normal), uv: new Float32Array(uv), index: new Uint32Array(index) };
}

const chunks = [], models = [];
let offset = 0;
const add = (array) => { const b = Buffer.from(array.buffer, array.byteOffset, array.byteLength), at = offset, pad = (4 - (b.length % 4)) % 4; chunks.push(b, Buffer.alloc(pad)); offset += b.length + pad; return [at, array.length]; };

for (const id of ROCKS) {
  const m = readModel(id), n = m.position.length / 3;
  // Middle at 0, longest half side 1.
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], m.position[i]); hi[i % 3] = Math.max(hi[i % 3], m.position[i]); }
  const half = Math.max(...hi.map((h, k) => (h - lo[k]) / 2));
  for (let i = 0; i < n * 3; i++) m.position[i] = (m.position[i] - (hi[i % 3] + lo[i % 3]) / 2) / half;
  const levels = [];
  let P0, I0;
  for (const target of TARGETS) {
    const attributes = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) { attributes.set(m.normal.subarray(i * 3, i * 3 + 3), i * 5); attributes.set(m.uv.subarray(i * 2, i * 2 + 2), i * 5 + 3); }
    let [index] = MeshoptSimplifier.simplifyWithAttributes(m.index, m.position, 3, attributes, 5, [0.25, 0.25, 0.25, 0.6, 0.6], null, target * 3, 1, []);
    // Seams of the texture can stop it early: then shape goes before texture.
    if (index.length > target * 3 * 1.6) [index] = MeshoptSimplifier.simplifySloppy(m.index, m.position, 3, null, target * 3, 1);
    const map = new Map(), keep = [];
    const I = Uint16Array.from(index, (i) => { if (!map.has(i)) { map.set(i, keep.length); keep.push(i); } return map.get(i); });
    const P = new Int16Array(keep.length * 4), N = new Int8Array(keep.length * 4), U = new Uint16Array(keep.length * 2);
    keep.forEach((i, k) => {
      for (let c = 0; c < 3; c++) { P[k * 4 + c] = Math.round(m.position[i * 3 + c] * 32767); N[k * 4 + c] = Math.round(m.normal[i * 3 + c] * 127); }
      for (let c = 0; c < 2; c++) U[k * 2 + c] = Math.round((m.uv[i * 2 + c] - Math.floor(m.uv[i * 2 + c])) * 65535);
    });
    if (levels.length === 1) { P0 = P; I0 = I; }
    levels.push({ position: add(P), normal: add(N), uv: add(U), index: add(I), triangles: I.length / 3 });
  }
  // Radius by direction: the outermost hit of a ray from the middle.
  const radius = new Float32Array(RAYS[0] * RAYS[1]);
  for (let j = 0; j < RAYS[1]; j++) for (let i = 0; i < RAYS[0]; i++) {
    const a = ((i + 0.5) / RAYS[0]) * Math.PI * 2, e = ((j + 0.5) / RAYS[1] - 0.5) * Math.PI, d = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
    let best = 0;
    for (let t = 0; t < I0.length; t += 3) {
      const v = [0, 1, 2].map((k) => [0, 1, 2].map((c) => P0[I0[t + k] * 4 + c] / 32767)), e1 = v[1].map((q, c) => q - v[0][c]), e2 = v[2].map((q, c) => q - v[0][c]);
      const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
      if (Math.abs(det) < 1e-9) continue;
      const s = v[0].map((q) => -q), u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
      if (u < 0 || u > 1) continue;
      const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
      if (w < 0 || u + w > 1) continue;
      best = Math.max(best, (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det);
    }
    radius[j * RAYS[0] + i] = best;
  }
  const holes = radius.filter((r) => r === 0).length;
  models.push({ id, half: hi.map((h, k) => +((h - lo[k]) / 2 / half).toFixed(3)), levels, radius: add(radius) });
  console.log(id, m.index.length / 3, '->', levels.map((l) => l.triangles).join(), 'open directions', holes, 'half', models.at(-1).half.join());
}
const head = Buffer.from(JSON.stringify({ rays: RAYS, models }));
const pad = Buffer.alloc((4 - ((head.length + 4) % 4)) % 4, 32), size = Buffer.alloc(4);
size.writeUInt32LE(head.length + pad.length);
const bin = Buffer.concat([size, head, pad, ...chunks]);
writeFileSync(new URL('nature.bin', out), bin);
console.log('nature.bin', (bin.length / 1024).toFixed(0), 'KB');

// ---- Textures: one tall sheet for the colours of the rocks and one for their normals; the ground ----
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const data = (file) => 'data:image/jpeg;base64,' + readFileSync(`${source}/${file}`).toString('base64');
const save = async (name, files, side, quality) => {
  const text = await page.evaluate(async ({ files, side, quality }) => {
    const c = new OffscreenCanvas(side, side * files.length), g = c.getContext('2d');
    for (let i = 0; i < files.length; i++) { const im = new Image(); im.src = files[i]; await im.decode(); g.drawImage(im, 0, i * side, side, side); }
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
    let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768));
    return btoa(t);
  }, { files: files.map(data), side, quality });
  const b = Buffer.from(text, 'base64');
  writeFileSync(new URL(name, out), b);
  console.log(name, (b.length / 1024).toFixed(0), 'KB');
};
const texture = (id, kind) => { const g = JSON.parse(readFileSync(`${source}/${id}/${id}.gltf`, 'utf8')); return `${id}/${g.images.map((i) => decodeURIComponent(i.uri)).find((u) => u.includes(kind))}`; };
await save('rocks-color.webp', ROCKS.map((id) => texture(id, 'diff')), 1024, 0.82);
await save('rocks-normal.webp', ROCKS.map((id) => texture(id, 'nor')), 1024, 0.85);
await save('ground.webp', ['coast_sand_01/Diffuse.jpg', 'cliff_side/Diffuse.jpg', 'forest_floor/Diffuse.jpg'], 1024, 0.82);
await browser.close();
