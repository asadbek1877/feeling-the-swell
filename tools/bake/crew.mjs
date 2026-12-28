// Builds the other surfers: node tools/bake/crew.mjs <folder with the MakeHuman assets>
// A woman in a rash guard and a man, light enough to have eight of them on the water,
// on the same bones as the surfer (data/rider.json).
// Writes public/world/woman.bin, public/world/man.bin and public/world/crew/*.webp.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { buildBody, packBody, root } from './body.mjs';

const source = process.argv[2];
if (!source) throw new Error('Give the folder with the MakeHuman assets, see CREDITS.md');
await MeshoptSimplifier.ready;

/** Fewer triangles; the vertices that are left keep everything they carry. */
function thinner(mesh, triangles, error) {
  const p = new Float32Array(mesh.p.flat()), more = new Float32Array(mesh.p.length * 5);
  mesh.p.forEach((_, i) => more.set([...mesh.n[i], ...mesh.uv[i]], i * 5));
  return Array.from(MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(mesh.index), p, 3, more, 5, [0.35, 0.35, 0.35, 0.6, 0.6], null, triangles * 3, error, [])[0]);
}
function slim(mesh, near, far) {
  const index = near ? thinner(mesh, near, 0.02) : mesh.index, used = [...new Set(index)], place = new Map(used.map((v, i) => [v, i]));
  const m = { index: index.map((v) => place.get(v)) };
  for (const k of ['p', 'n', 'uv', 'w', 'tag', 'ao']) m[k] = used.map((v) => mesh[k][v]);
  if (far) m.far = thinner(m, far, 0.12);
  return m;
}

const KINDS = {
  woman: { sex: 'female', kin: { caucasian: 0.75, african: 0.25 }, muscles: 0.62, lean: 0.62, cut: 'ponytail01', top: true },
  man: { sex: 'male', kin: { caucasian: 0.7, african: 0.3 }, muscles: 0.8, lean: 0.5, cut: 'short02', guard: true },
};
const kept = {};
for (const [name, kind] of Object.entries(KINDS)) {
  const { parts, BONES } = buildBody({ source, ...kind });
  const light = { skin: slim(parts.skin, 8400, 1400), cloth: slim(parts.cloth, 3600, 700), eyes: slim(parts.eyes, 420), hair: slim(parts.hair, kind.cut === 'short02' ? 1700 : 0, 420), lashes: slim(parts.lashes, 0) };
  const file = packBody(light, BONES, name);
  writeFileSync(new URL(`public/world/${name}.bin`, root), file);
  console.log(`${name}.bin`, (file.length / 1024).toFixed(0), 'KB', Object.entries(light).map(([k, m]) => `${k} ${(m.far?.length ?? 0) / 3}`).join(', '));
  // Only the skin that shows goes into the picture.
  const s = parts.skin, corners = [];
  for (const i of s.index) corners.push(s.uv[i][0], 1 - s.uv[i][1]);
  kept[name] = corners;
}

// ---- Pictures ----
const { chromium } = await import('@playwright/test');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const png = (file) => `data:image/png;base64,${readFileSync(`${source}/${file}`).toString('base64')}`;
const pictures = {
  'woman-light': ['skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png', 1024, 'woman', 0.84],
  'woman-dark': ['skins/young_african_female/young_darkskinned_female_diffuse.png', 1024, 'woman', 0.84],
  'man-light': ['skins/young_caucasian_male2/young_lightskinned_male_diffuse2.png', 1024, 'man', 0.84],
  'man-dark': ['skins/young_african_male/young_darkskinned_male_diffuse.png', 1024, 'man', 0.84],
  ponytail: ['hair/ponytail01/ponytail01_diffuse.png', 1024, null, 0.88],
};
mkdirSync(new URL('public/world/crew/', root), { recursive: true });
for (const [name, [src, size, mask, quality]] of Object.entries(pictures)) {
  const data = await page.evaluate(async ({ src, size, corners, quality }) => {
    const i = new Image();
    i.src = src;
    await i.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), c = canvas.getContext('2d');
    if (corners) {
      // The mean colour everywhere, then the triangles in use with a margin.
      c.drawImage(i, 0, 0, 1, 1);
      const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
      c.fillStyle = `rgb(${r},${g},${b})`;
      c.fillRect(0, 0, size, size);
      c.beginPath();
      for (let k = 0; k < corners.length; k += 6) {
        c.moveTo(corners[k] * size, corners[k + 1] * size);
        c.lineTo(corners[k + 2] * size, corners[k + 3] * size);
        c.lineTo(corners[k + 4] * size, corners[k + 5] * size);
        c.closePath();
      }
      const pen = document.createElement('canvas');
      pen.width = pen.height = size;
      const q = pen.getContext('2d');
      q.drawImage(i, 0, 0, size, size);
      c.fillStyle = c.strokeStyle = c.createPattern(pen, 'no-repeat');
      c.lineWidth = 8;
      c.fill();
      c.stroke();
    } else c.drawImage(i, 0, 0, size, size);
    return canvas.toDataURL('image/webp', quality);
  }, { src: png(src), size, corners: mask && kept[mask], quality });
  const file = Buffer.from(data.split(',')[1], 'base64');
  writeFileSync(new URL(`public/world/crew/${name}.webp`, root), file);
  console.log(`${name}.webp`, (file.length / 1024).toFixed(0), 'KB');
}
await browser.close();
