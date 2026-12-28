// Palms and pictures of trees: node tools/bake/plants.mjs <folder with Poly Haven downloads>
// The coconut palms are generated here; trees and bushes are photo-scanned CC0 models
// (see CREDITS.md) seen from the side, because nobody gets closer than the beach to them.
// Output: public/world/palms.bin (geometry), palm.webp (leaf and bark), trees.webp and trees-normal.webp.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { chromium } from '@playwright/test';

const source = process.argv[2];
const out = new URL('../../public/world/', import.meta.url), modules = new URL('../../node_modules/three/', import.meta.url);
const TYPES = { '.js': 'text/javascript', '.gltf': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.html': 'text/html' };
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
const page = await browser.newPage();
page.on('console', (m) => console.log(m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('ERROR', e.message));
await page.route('http://localhost:5999/**', (r) => {
  const path = decodeURIComponent(new URL(r.request().url()).pathname);
  if (path === '/') return r.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>' });
  const file = path.startsWith('/three/') ? new URL(path.slice(7), modules) : `${source}${path}`;
  return existsSync(file) ? r.fulfill({ body: readFileSync(file), contentType: TYPES[extname(path)] ?? 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' });
});
await page.goto('http://localhost:5999/');

const result = await page.evaluate(async () => {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  let seed = 5;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const between = (a, b) => a + (b - a) * random();

  // ---- Leaf and bark: left 3/4 a frond (stem at the bottom), right 1/4 the trunk ----
  const W = 1024, H = 1024, leafW = 768;
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 118; i++) {
    const k = i / 118, y = H - 16 - k * (H - 60), side = i % 2 ? 1 : -1;
    const length = (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.1)) ** 0.7) * (1 - 0.55 * k ** 3) * 365 * between(0.86, 1.04);
    const lean = 0.35 + 0.75 * k + between(-0.09, 0.09), x0 = leafW / 2 + side * 3;
    const x1 = x0 + side * Math.cos(lean) * length, y1 = y - Math.sin(lean) * length * 0.72, bx = (x0 + x1) / 2, by = (y + y1) / 2 - 16 * between(0.3, 1);
    const w = between(4.4, 7) * (1 - 0.35 * k), dry = random() < 0.07;
    const tone = between(0.75, 1.15), colour = dry ? [150, 122, 58] : [70 * tone + 26 * k, 112 * tone + 14 * k, 26 * tone];
    const grad = g.createLinearGradient(x0, y, x1, y1);
    grad.addColorStop(0, `rgb(${colour.map((v) => (v * 0.72) | 0)})`); grad.addColorStop(0.6, `rgb(${colour.map((v) => v | 0)})`); grad.addColorStop(1, `rgb(${[colour[0] * 1.35, colour[1] * 1.1, colour[2]].map((v) => Math.min(255, v) | 0)})`);
    g.fillStyle = grad;
    if (pass && random() < 0.5) continue;
    g.beginPath(); g.moveTo(x0, y - w); g.quadraticCurveTo(bx, by - w, x1, y1); g.quadraticCurveTo(bx, by + w, x0, y + w); g.fill();
    g.strokeStyle = 'rgba(190,200,110,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y); g.quadraticCurveTo(bx, by, x1, y1); g.stroke();
  }
  const rib = g.createLinearGradient(0, H, 0, 0); rib.addColorStop(0, '#a08a4c'); rib.addColorStop(0.5, '#8f9a4a'); rib.addColorStop(1, '#6f8a35');
  g.fillStyle = rib; g.beginPath(); g.moveTo(leafW / 2 - 7, H); g.lineTo(leafW / 2 - 1.5, 30); g.lineTo(leafW / 2 + 1.5, 30); g.lineTo(leafW / 2 + 7, H); g.fill();
  // Bark: rings where old leaves sat, cracks, lichen.
  for (let y = 0; y < H; y++) {
    const ring = (y % 64) / 64, dark = ring < 0.12 ? 0.55 : 0.85 + 0.15 * Math.sin(ring * 9);
    for (let x = leafW + 8; x < W; x += 2) { const v = dark * between(0.78, 1.1) * (0.92 + 0.08 * Math.sin(x * 0.35 + y * 0.01)); g.fillStyle = `rgb(${(150 * v) | 0},${(134 * v) | 0},${(112 * v) | 0})`; g.fillRect(x, y, 2, 1); }
  }
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${random() < 0.5 ? '205,205,190' : '70,64,52'},0.3)`; g.beginPath(); g.ellipse(between(leafW + 20, W - 10), between(0, H), between(4, 16), between(3, 9), 0, 0, 7); g.fill(); }

  // Colour bleeds under the transparent parts, so that small mip levels do not turn dark.
  const image = g.getImageData(0, 0, W, H);
  const solid = new OffscreenCanvas(W, H), sg = solid.getContext('2d');
  for (const blur of [24, 8, 3]) { sg.filter = `blur(${blur}px)`; sg.drawImage(c, 0, 0); sg.drawImage(c, 0, 0); }
  const back = sg.getImageData(0, 0, W, H);
  for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] < 200) { const a = back.data[i + 3] || 1; for (let k = 0; k < 3; k++) image.data[i + k] = a > 8 ? back.data[i + k] : [70, 105, 28][k]; }
  const png = async (canvas, quality) => { const b = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(t); };
  const leafCanvas = new OffscreenCanvas(W, H); leafCanvas.getContext('2d').putImageData(image, 0, 0);

  // ---- Palms: a bent trunk and a crown of folded, drooping leaves ----
  function palm(height, bend, fronds, sides, rings, parts) {
    const P = [], N = [], U = [], I = [];
    const trunk = (k) => new THREE.Vector3(bend * height * (k * k * 0.75 + 0.25 * k ** 4), height * k, bend * height * 0.12 * Math.sin(k * 3));
    for (let j = 0; j <= rings; j++) {
      const k = j / rings, o = trunk(k), r = 0.17 * (1 - 0.42 * k) + 0.2 * Math.max(0, 1 - k * 11) ** 2 + (k > 0.95 ? 0.05 : 0);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2, n = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        P.push(o.x + n.x * r, o.y + n.y * r - (j ? 0 : 1.2), o.z + n.z * r); N.push(n.x, 0.1, n.z); U.push(0.765 + 0.225 * (i / sides), (k * height) / 5.5);
      }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) { const a = j * (sides + 1) + i, b = a + sides + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    const top = trunk(1), middle = top.clone().add(new THREE.Vector3(0, -0.4, 0));
    for (let f = 0; f < fronds; f++) {
      const layer = f / fronds, a = f * 2.39996 + between(-0.2, 0.2), rise = 1.15 - 1.75 * layer + between(-0.12, 0.12), length = between(3.5, 4.4) * (1 - 0.16 * Math.abs(layer - 0.35)), width = between(0.85, 1.05);
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-out.z, 0, out.x);
      const o = top.clone(); let angle = rise; const base = P.length / 3, twist = between(-0.35, 0.35);
      for (let j = 0; j <= parts; j++) {
        const k = j / parts, dir = out.clone().multiplyScalar(Math.cos(angle)).add(new THREE.Vector3(0, Math.sin(angle), 0)), up = new THREE.Vector3().crossVectors(side, dir).negate();
        // The leaflets hang more towards the tip.
        const fold = 0.38 + 0.5 * k, s = side.clone().applyAxisAngle(dir, twist * k), hang = up.clone().multiplyScalar(-1);
        for (const e of [-1, 0, 1]) {
          const p = o.clone().addScaledVector(s, e * width * Math.cos(fold)).addScaledVector(hang, Math.abs(e) * width * Math.sin(fold));
          P.push(p.x, p.y, p.z);
          const n = up.clone().multiplyScalar(0.8).addScaledVector(s, e * 0.45).add(p.clone().sub(middle).normalize().multiplyScalar(0.7)).normalize();
          N.push(n.x, n.y, n.z); U.push(0.375 + e * 0.372, 0.012 + 0.975 * k);
        }
        o.addScaledVector(dir, length / parts); angle -= (1.5 + 0.45 * layer) / parts * (0.55 + 0.9 * k);
      }
      for (let j = 0; j < parts; j++) for (const e of [0, 1]) { const q = base + j * 3 + e; I.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); }
    }
    return { P, N, U, I, height, reach: Math.abs(bend * height) + 4.5 };
  }
  const palms = [palm(9.5, 0.16, 21, 7, 9, 7), palm(12.5, 0.27, 19, 7, 10, 7), palm(7, 0.42, 20, 7, 9, 7)];

  // ---- Pictures from the side ----
  const CELL = 512, COLS = 4, ROWS = 2;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(CELL * 2, CELL * 2); r.setClearColor(0x000000, 0);
  const colour = new OffscreenCanvas(CELL * COLS, CELL * ROWS), normals = new OffscreenCanvas(CELL * COLS, CELL * ROWS), cg = colour.getContext('2d'), ng = normals.getContext('2d');
  ng.fillStyle = 'rgb(128,128,255)'; ng.fillRect(0, 0, normals.width, normals.height);
  const cells = [], real = new Map();
  const shoot = (object, turn, name, floor) => {
    const scene = new THREE.Scene(), holder = new THREE.Group(); holder.add(object); holder.rotation.y = turn; scene.add(holder);
    const box = new THREE.Box3().setFromObject(holder), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    if (floor !== undefined) { size.y = box.max.y - floor; box.min.y = floor; }
    const half = Math.max(size.x / 2, size.y / 2) * 1.02, cam = new THREE.OrthographicCamera(-half, half, half * 2 - 0.0, 0, 0.1, 400);
    cam.position.set(mid.x, box.min.y, box.max.z + 20); cam.lookAt(mid.x, box.min.y, 0); cam.updateMatrixWorld();
    const centre = new THREE.Vector3(mid.x, box.min.y + size.y * 0.55, mid.z), n = cells.length, x = (n % COLS) * CELL, y = Math.floor(n / COLS) * CELL;
    for (const pass of [0, 1]) {
      holder.traverse((m) => {
        if (!m.isMesh) return;
        if (!real.has(m)) real.set(m, m.material);
        const old = real.get(m);
        m.material = new THREE.ShaderMaterial({
          side: THREE.DoubleSide, uniforms: { uMap: { value: old.map }, uTint: { value: old.color ?? new THREE.Color(1, 1, 1) }, uPass: { value: pass }, uCentre: { value: centre }, uSize: { value: size } },
          vertexShader: 'varying vec2 vUv; varying vec3 vN, vP; void main() { vUv = uv; vN = mat3(modelMatrix) * normal; vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
          fragmentShader: `varying vec2 vUv; varying vec3 vN, vP; uniform sampler2D uMap; uniform vec3 uTint, uCentre, uSize; uniform float uPass;
            void main() { vec4 t = texture2D(uMap, vUv); if (t.a < 0.42) discard;
              vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec3 q = (vP - uCentre) / (uSize * 0.5);
              // Deep inside and low down there is less light.
              float open = clamp(0.3 + 0.75 * dot(q, q) * 0.6 + 0.3 * q.y + 0.3 * q.z, 0.18, 1.0);
              n = normalize(n * 0.55 + normalize(q + vec3(0.0, 0.15, 0.25)) * 0.9);
              gl_FragColor = uPass < 0.5 ? vec4(pow(t.rgb * uTint, vec3(1.0 / 2.2)), 1.0) : vec4(n.xy * 0.5 + 0.5, open, 1.0); }`,
        });
      });
      r.render(scene, cam);
      const to = pass ? ng : cg; to.imageSmoothingQuality = 'high'; to.save(); to.beginPath(); to.rect(x, y, CELL, CELL); to.clip();
      if (!pass) { for (const blur of [20, 6, 2]) { to.filter = `blur(${blur}px)`; to.drawImage(r.domElement, x, y, CELL, CELL); } to.filter = 'none'; }
      to.drawImage(r.domElement, x, y, CELL, CELL); to.restore();
      if (!pass) {
        // Keep the true coverage; the blur was only for the colour under it.
        const t = new OffscreenCanvas(CELL, CELL), tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(r.domElement, 0, 0, CELL, CELL);
        const a = tg.getImageData(0, 0, CELL, CELL).data, all = cg.getImageData(x, y, CELL, CELL);
        for (let i = 3; i < a.length; i += 4) all.data[i] = Math.max(a[i], all.data[i] > 6 ? 2 : 0);
        cg.putImageData(all, x, y);
      }
    }
    for (const [m, material] of real) m.material = material;
    real.clear();
    cells.push({ name, metres: +(half * 2).toFixed(2), height: +size.y.toFixed(2), foot: +((0 - mid.x) / (half * 2)).toFixed(4) });
  };
  const leaf = new THREE.CanvasTexture(leafCanvas); leaf.colorSpace = THREE.SRGBColorSpace; leaf.wrapT = THREE.RepeatWrapping; leaf.anisotropy = 8;
  for (const p of palms) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p.P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(p.U, 2)); geo.setIndex(p.I);
    shoot(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: leaf })), 0, 'palm');
  }
  const loader = new GLTFLoader();
  const load = async (id) => (await loader.loadAsync(`/${id}/${id}.gltf`)).scene;
  const tree = await load('island_tree_02'), pachira = await load('pachira_aquatica_01'), shrub = await load('shrub_04');
  shoot(tree, 0.4, 'tree'); shoot(tree, 2.0, 'tree');
  /** Copies of the plants of a model, each on its own spot. */
  const bed = (list) => {
    const all = new THREE.Group();
    for (const [plant, x, y, z, size, turn] of list) {
      const box = new THREE.Box3().setFromObject(plant), one = plant.clone(true), holder = new THREE.Group();
      one.position.sub(new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2));
      holder.add(one); holder.position.set(x, y, z); holder.rotation.y = turn; holder.scale.setScalar(size); all.add(holder);
    }
    return all;
  };
  const alone = (scene) => { scene.updateMatrixWorld(true); let n = scene; while (n.children.length === 1) n = n.children[0]; return n.children.length ? [...n.children] : [n]; };
  // Leaves and wood are separate meshes: the leaves are enough for a thicket.
  const P = alone(pachira).filter((n) => { let leaf = false; n.traverse((m) => (leaf ||= /leav/i.test(m.material?.name ?? ''))); return leaf; }), B = alone(shrub);
  console.log('plants', P.length, B.length);
  shoot(bed([[-1.9, 0.1, 0.95], [1.9, 0, 0.9], [0, 0.55, 1.15], [-0.9, -0.1, 0.8, 1.5], [1.1, -0.3, 0.8, 1.6], [0.9, 0.3, 1, -1.2], [-1.1, 0.35, 1, -1.2]].map(([x, y, size, z = 0], i) => [tree, x, y - 1.75, z, size, i * 1.9])), 0, 'canopy', 0);
  shoot(bed(Array.from({ length: 26 }, (_, i) => { const a = i * 2.4, d = 0.3 * Math.sqrt(i); return [P[i % P.length], Math.cos(a) * d * 1.5, -0.25 - 0.12 * d, Math.sin(a) * d, between(0.8, 1.2), a]; })), 0, 'broad bush', 0);
  shoot(bed(Array.from({ length: 34 }, (_, i) => { const a = i * 2.4, d = 0.035 * Math.sqrt(i); return [B[i % B.length], Math.cos(a) * d * 1.3, -0.05 - 0.5 * d * d, Math.sin(a) * d, between(0.8, 1.2), a]; })), 0, 'bush', 0);
  return { palms, cells, leaf: await png(leafCanvas, 0.86), colour: await png(colour, 0.86), normals: await png(normals, 0.86) };
});
await browser.close();

const save = (name, text) => { const b = Buffer.from(text, 'base64'); writeFileSync(new URL(name, out), b); console.log(name, (b.length / 1024).toFixed(0), 'KB'); };
save('palm.webp', result.leaf); save('trees.webp', result.colour); save('trees-normal.webp', result.normals);
const chunks = []; let offset = 0;
const add = (a) => { const b = Buffer.from(a.buffer), at = offset, pad = (4 - (b.length % 4)) % 4; chunks.push(b, Buffer.alloc(pad)); offset += b.length + pad; return [at, a.length]; };
const palms = result.palms.map((p) => ({ height: p.height, reach: p.reach, position: add(Float32Array.from(p.P)), normal: add(Int8Array.from(p.N.flatMap((v, i) => (i % 3 === 2 ? [v * 127, 0] : [v * 127])))), uv: add(Float32Array.from(p.U)), index: add(Uint16Array.from(p.I)), triangles: p.I.length / 3 }));
const head = Buffer.from(JSON.stringify({ palms, cells: result.cells })), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32), size = Buffer.alloc(4);
size.writeUInt32LE(head.length + pad.length);
writeFileSync(new URL('palms.bin', out), Buffer.concat([size, head, pad, ...chunks]));
console.log('palms.bin', palms.map((p) => p.triangles).join(), JSON.stringify(result.cells));
