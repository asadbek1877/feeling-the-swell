import { readBinary } from '../core/files';
import * as THREE from 'three';
import { Glance } from './glance';
import { openPack } from './rocks';
import type { PlantSpec } from './scatter';
import { SKY_GLSL } from './sky';
import { MAP_HALF } from './worldMap';

interface Header {
  palms: { height: number; reach: number; position: [number, number]; normal: [number, number]; uv: [number, number]; index: [number, number] }[];
  cells: { name: string; metres: number; height: number; foot: number }[];
}
interface Tile {
  box: THREE.Box3;
  plants: PlantSpec[];
}

const TILE = 128;
const CAPACITY = 9000, PALMS = 260;
/** Palms are meshes up to here and pictures beyond; between the two they fade over. */
const NEAR = 130, FADE = 24;

const LIGHT = /* glsl */ `
  uniform sampler2D uGroundLight;
  uniform float uHard; // 1 = no multisampling: edges are cut instead of covered in part
  ${SKY_GLSL}
  // Leaves: light wraps round the crown and shines through against the sun.
  vec3 leafLight(vec3 albedo, vec3 N, vec3 V, vec3 at, float open, float leaf) {
    vec4 g = texture2D(uGroundLight, at.xz / ${(MAP_HALF * 2).toFixed(1)} + 0.5);
    float ndl = dot(N, uSunDir), wrap = mix(max(ndl, 0.0), max(ndl * 0.62 + 0.38, 0.0), leaf);
    vec3 c = albedo * (uSunColor * 3.1 * wrap * g.b * mix(1.0, open, 0.6) + uSkyLight * 1.3 * (0.55 + 0.45 * N.y) * open);
    return c + albedo * vec3(1.1, 1.25, 0.35) * uSunColor * 1.7 * pow(max(dot(-V, uSunDir), 0.0), 3.0) * g.b * leaf * open;
  }
  float cover(float a, float fade) {
    // Screen-door pattern for things that fade in or out.
    float d = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (fade < 1.0 && d > fade) discard;
    if (uHard > 0.5) { if (a < 0.45) discard; return 1.0; }
    a = clamp((a - 0.42) / max(fwidth(a), 0.001) + 0.5, 0.0, 1.0);
    if (a < 0.03) discard;
    return a;
  }`;

/** Coconut palms, trees and thickets. */
export class Plants {
  readonly group = new THREE.Group();
  detail = 1;
  private readonly tiles: Tile[] = [];
  private cells: Header['cells'] = [];
  private pictures: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> | null = null;
  private palms: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly uniforms: Record<string, THREE.IUniform>;
  readonly glance = new Glance(3, 3);

  constructor(specs: PlantSpec[], ground: Record<string, THREE.IUniform>) {
    this.uniforms = { ...ground, uHard: { value: 0 }, uWindPower: { value: 0.5 } };
    const map = new Map<number, Tile>();
    for (const p of specs) {
      const i = Math.floor((p.x + MAP_HALF) / TILE), j = Math.floor((p.z + MAP_HALF) / TILE), k = i * 1000 + j;
      let t = map.get(k);
      if (!t) map.set(k, (t = { box: new THREE.Box3(), plants: [] }));
      t.plants.push(p);
      t.box.expandByPoint(new THREE.Vector3(p.x - 6, p.y - 1, p.z - 6)).expandByPoint(new THREE.Vector3(p.x + 6, p.y + 16, p.z + 6));
    }
    this.tiles.push(...map.values());
  }

  async load(folder: string): Promise<void> {
    const texture = async (name: string, color: boolean) => {
      const t = await new THREE.TextureLoader().loadAsync(`${folder}/${name}.webp`);
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const [data, leaf, sheet, bumps] = await Promise.all([
      readBinary(`${folder}/palms.bin`),
      texture('palm', true), texture('trees', true), texture('trees-normal', false),
    ]);
    leaf.wrapT = THREE.RepeatWrapping;
    const { head, at } = openPack<Header>(data);
    this.cells = head.cells;

    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    quad.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage));
    quad.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage));
    quad.instanceCount = 0;
    const pictures = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uSheet: { value: sheet }, uBumps: { value: bumps } },
      vertexShader: /* glsl */ `
        attribute vec4 aAt;   // foot of the plant, width in metres (negative = mirrored)
        attribute vec4 aLook; // cell of the sheet, place of the foot, tone, share that is shown
        uniform vec3 uEye;
        uniform float uSeaTime, uWindPower;
        varying vec2 vUv;
        varying vec3 vPos;
        varying float vTone, vFade, vLeaf;
        flat varying vec3 vRight, vToward;
        void main() {
          vec3 to = uEye - aAt.xyz;
          vec2 flatTo = normalize(to.xz);
          vec3 right = vec3(flatTo.y, 0.0, -flatTo.x);
          float width = abs(aAt.w), side = sign(aAt.w);
          float sway = sin(uSeaTime * 1.3 + aAt.x * 0.11 + aAt.z * 0.07) * 0.012 * uWindPower * position.y * position.y;
          vPos = aAt.xyz + right * (side * (position.x - aLook.y) + sway) * width + vec3(0.0, position.y * width, 0.0);
          vRight = right * side;
          vToward = normalize(vec3(to.x, 0.0, to.z));
          float cell = aLook.x;
          vUv = (vec2(mod(cell, 4.0), 1.0 - floor(cell / 4.0)) + 0.002 + 0.996 * vec2(position.x + 0.5, position.y)) / vec2(4.0, 2.0);
          vTone = aLook.z;
          vFade = aLook.w;
          vLeaf = 1.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vPos;
        varying float vTone, vFade, vLeaf;
        flat varying vec3 vRight, vToward;
        uniform sampler2D uSheet, uBumps;
        uniform vec3 uEye;
        ${LIGHT}
        void main() {
          vec4 t = texture2D(uSheet, vUv);
          float a = cover(t.a * 1.25, vFade);
          vec3 b = texture2D(uBumps, vUv).rgb, toEye = uEye - vPos, V = normalize(toEye);
          vec2 q = b.xy * 2.0 - 1.0;
          vec3 N = normalize(vRight * q.x + vec3(0.0, q.y, 0.0) + vToward * sqrt(max(0.04, 1.0 - dot(q, q))));
          float leaf = smoothstep(0.02, 0.1, t.g - max(t.r * 0.93, t.b));
          // One jungle: the scanned trees are yellower than the palms.
          vec3 albedo = t.rgb * mix(vec3(1.0), vec3(0.36, 0.7, 0.3), leaf * step(0.001, 1.0 - step(vUv.x, 0.75) * step(0.5, vUv.y))) * vTone;
          vec3 c = throughAir(leafLight(albedo, N, V, vPos, b.b, leaf), toEye, vPos.y);
          gl_FragColor = vec4(c, a);
        }`,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
    });
    this.pictures = new THREE.Mesh(quad, pictures);
    this.pictures.frustumCulled = false;

    const palm = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uSheet: { value: leaf } },
      vertexShader: /* glsl */ `
        attribute vec4 aAt;   // foot, size
        attribute vec4 aLook; // cos and sin of the turn, tone, share that is shown
        uniform float uSeaTime, uWindPower;
        varying vec2 vUv;
        varying vec3 vPos, vNormal;
        varying float vTone, vFade;
        void main() {
          vec3 p = position * aAt.w, n = normal;
          float leaf = step(uv.x, 0.76), phase = uSeaTime * 1.4 + aAt.x * 0.11 + aAt.z * 0.07;
          float high = p.y / 14.0;
          p.x += (sin(phase) * 0.22 + 0.16) * uWindPower * high * high;
          // Leaves nod and flutter, more towards their tips.
          p.y += leaf * uv.y * uv.y * (sin(phase * 1.9 + position.x * 2.1 + position.z * 1.7) * 0.2 + sin(phase * 5.3 + position.x * 5.0) * 0.05) * uWindPower * 1.4;
          mat2 turn = mat2(aLook.x, aLook.y, -aLook.y, aLook.x);
          p.xz = turn * p.xz;
          n.xz = turn * n.xz;
          vPos = p + aAt.xyz;
          vNormal = n;
          vUv = uv;
          vTone = aLook.z;
          vFade = aLook.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vPos, vNormal;
        varying float vTone, vFade;
        uniform sampler2D uSheet;
        uniform vec3 uEye;
        ${LIGHT}
        void main() {
          vec4 t = texture2D(uSheet, vUv);
          float leaf = step(vUv.x, 0.755), a = cover(mix(1.0, t.a * 1.2, leaf), vFade);
          vec3 toEye = uEye - vPos, V = normalize(toEye), N = normalize(vNormal);
          float open = mix(0.85, 0.42 + 0.58 * smoothstep(0.0, 0.45, vUv.y), leaf);
          vec3 c = throughAir(leafLight(t.rgb * vTone, N, V, vPos, open, leaf), toEye, vPos.y);
          gl_FragColor = vec4(c, a);
        }`,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
    });
    this.palms = head.palms.map((p) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data, at + p.position[0], p.position[1]), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(data, at + p.normal[0], p.normal[1]), 4, true));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(data, at + p.uv[0], p.uv[1]), 2));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at + p.index[0], p.index[1]), 1));
      for (const name of ['aAt', 'aLook']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(PALMS * 4), 4).setUsage(THREE.DynamicDrawUsage));
      g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, palm);
      mesh.frustumCulled = false;
      return mesh;
    });
    this.group.add(this.pictures, ...this.palms);
  }

  /** `samples` of the scene buffer: without any, leaves get hard edges. */
  setSamples(samples: number): void {
    this.uniforms.uHard.value = samples > 0 ? 0 : 1;
  }

  update(camera: THREE.PerspectiveCamera, wind: number): void {
    this.uniforms.uWindPower.value = 0.4 + wind;
    if (!this.pictures) return;
    if (!this.glance.stale(camera)) return;

    const eye = camera.position, limit = 1250 * this.detail, bush = 330 * this.detail, near = NEAR * Math.min(1.2, this.detail);
    const at = this.pictures.geometry.getAttribute('aAt') as THREE.InstancedBufferAttribute, look = this.pictures.geometry.getAttribute('aLook') as THREE.InstancedBufferAttribute;
    let n = 0;
    const count = [0, 0, 0];
    // Near tiles first: if there are too many plants, the far ones are left out.
    const seen = this.tiles.map((t) => ({ t, d: t.box.distanceToPoint(eye) })).filter((e) => e.d < limit && this.glance.frustum.intersectsBox(e.t.box)).sort((a, b) => a.d - b.d);
    for (const { t, d: tile } of seen) {
      for (const p of t.plants) {
        const palm = p.kind < 3, small = p.kind > 5;
        if (small && tile > bush) continue;
        const d = Math.hypot(p.x - eye.x, p.z - eye.z), end = small ? bush : limit;
        if (d > end) continue;
        const grow = Math.min(1, (end - d) / (end * 0.12)), tone = 0.8 + 0.4 * ((p.yaw * 7.3) % 1);
        if (palm && d < near + FADE && count[p.kind] < PALMS) {
          const g = this.palms[p.kind].geometry, k = count[p.kind]++;
          (g.getAttribute('aAt') as THREE.InstancedBufferAttribute).setXYZW(k, p.x, p.y, p.z, p.size);
          (g.getAttribute('aLook') as THREE.InstancedBufferAttribute).setXYZW(k, Math.cos(p.yaw), Math.sin(p.yaw), tone, Math.min(1, (near + FADE - d) / FADE));
          if (d < near) continue;
        }
        if (n >= CAPACITY) continue;
        const cell = this.cells[p.kind], mirrored = p.yaw > Math.PI ? -1 : 1;
        at.setXYZW(n, p.x, p.y, p.z, cell.metres * p.size * grow * mirrored);
        look.setXYZW(n++, p.kind, cell.foot, tone, palm ? Math.min(1, (d - near) / FADE) : 1);
      }
    }
    this.pictures.geometry.instanceCount = n;
    this.pictures.visible = n > 0;
    at.needsUpdate = look.needsUpdate = true;
    this.palms.forEach((m, i) => {
      m.geometry.instanceCount = count[i];
      m.visible = count[i] > 0;
      for (const name of ['aAt', 'aLook']) (m.geometry.getAttribute(name) as THREE.InstancedBufferAttribute).needsUpdate = true;
    });
  }
}
