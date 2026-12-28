import { readBinary } from '../core/files';
import * as THREE from 'three';
import { addScaled, normalize, scale, v3 } from '../core/vec';
import type { Vec3 } from '../ocean/oceanSimulation';
import { SOLID_LAYER } from '../post/post';
import { Glance } from './glance';
import type { RockSpec } from './scatter';
import { SKY_GLSL } from './sky';
import { MAP_HALF } from './worldMap';

interface Level {
  position: [number, number];
  normal: [number, number];
  uv: [number, number];
  index: [number, number];
}
interface Header {
  rays: [number, number];
  models: { id: string; half: number[]; levels: Level[]; radius: [number, number] }[];
}
interface Rock extends RockSpec {
  /** Columns of the rotation, row by row. */
  turn: number[];
  /** Radius of the part at the surface of the sea, 0 = all of it is above or below. */
  waterline: number;
}

const CELL = 48;
const key = (i: number, j: number) => i * 4096 + j;
/** Size on the screen (half size / distance) from which each level of detail is used; smaller rocks vanish. */
const LEVELS = [0.06, 0.016, 0.0035];
const RING_SIZE = 512, RING_METRES = 320;

/** One file with a JSON head and binary parts. */
export function openPack<T>(data: ArrayBuffer): { head: T; at: number } {
  const size = new DataView(data).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))) as T, at: 4 + size };
}

/** Photo-scanned rocks on the shore and in the sea: picture, collisions and the foam around them. */
export class Rocks {
  readonly group = new THREE.Group();
  readonly list: Rock[];
  /** Foam around rocks near the camera: how close the next rock is. For the water. */
  readonly ring = new THREE.WebGLRenderTarget(RING_SIZE, RING_SIZE, { format: THREE.RedFormat, depthBuffer: false });
  /** Middle x, z and side of the square that `ring` covers. */
  readonly ringPlace = new THREE.Vector4(0, 0, RING_METRES, 0);
  detail = 1;
  private readonly cells = new Map<number, Rock[]>();
  private meshes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[][] = [];
  private radius: Float32Array[] = [];
  private rays: [number, number] = [32, 16];
  readonly glance = new Glance(1.2, 1.6);
  private readonly sphere = new THREE.Sphere();
  private readonly discs: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly discScene = new THREE.Scene();
  private readonly discCamera = new THREE.Camera();

  constructor(private readonly renderer: THREE.WebGLRenderer, specs: RockSpec[], private readonly ground: Record<string, THREE.IUniform>) {
    this.list = specs.map((s) => {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(s.tiltX, s.yaw, s.tiltZ, 'YXZ')).elements;
      return { ...s, turn: [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]], waterline: 0 };
    });
    for (const r of this.list) {
      const k = key(Math.floor((r.x + MAP_HALF) / CELL), Math.floor((r.z + MAP_HALF) / CELL));
      this.cells.set(k, [...(this.cells.get(k) ?? []), r]);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aDisc', new THREE.InstancedBufferAttribute(new Float32Array(400 * 3), 3));
    this.discs = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uPlace: { value: this.ringPlace } },
      vertexShader: /* glsl */ `
        attribute vec3 aDisc;
        uniform vec4 uPlace;
        varying vec2 vMetres;
        varying float vRadius;
        void main() {
          vRadius = aDisc.z;
          vMetres = position.xy * (aDisc.z + 5.0);
          gl_Position = vec4((aDisc.xy + vMetres - uPlace.xy) / (uPlace.z * 0.5), 0.0, 1.0);
        }`,
      // 1 at the rock, 0 five metres away from it.
      fragmentShader: 'varying vec2 vMetres; varying float vRadius; void main() { gl_FragColor = vec4(clamp(1.0 - (length(vMetres) - vRadius) / 5.0, 0.0, 1.0)); }',
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false,
    }));
    this.discs.frustumCulled = false;
    this.discScene.add(this.discs);
  }

  async load(folder: string, side: number): Promise<void> {
    const [data, color, normal] = await Promise.all([
      readBinary(`${folder}/nature.bin`),
      this.layers(`${folder}/rocks-color.webp`, side, true),
      this.layers(`${folder}/rocks-normal.webp`, side, false),
    ]);
    const { head, at } = openPack<Header>(data);
    this.rays = head.rays;
    this.radius = head.models.map((m) => new Float32Array(data, at + m.radius[0], m.radius[1]));
    for (const r of this.list) r.waterline = this.sliceAtSea(r);
    const materials = head.models.map((_, layer) => this.material(color, normal, layer));
    this.meshes = head.models.map((model, layer) =>
      model.levels.map((l, level) => {
        const g = new THREE.InstancedBufferGeometry(), count = this.list.filter((r) => r.shape === layer).length || 1;
        g.setAttribute('position', new THREE.BufferAttribute(new Int16Array(data, at + l.position[0], l.position[1]), 4, true));
        g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(data, at + l.normal[0], l.normal[1]), 4, true));
        g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(data, at + l.uv[0], l.uv[1]), 2, true));
        g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at + l.index[0], l.index[1]), 1));
        for (const name of ['aRow0', 'aRow1', 'aRow2']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage));
        g.instanceCount = 0;
        const mesh = new THREE.Mesh(g, materials[layer]);
        mesh.frustumCulled = false;
        // The nearest ones are also seen through the water.
        if (level < 2) mesh.layers.enable(SOLID_LAYER);
        this.group.add(mesh);
        return mesh;
      }));
  }

  /** The sheet holds one square picture per rock, one under the other. */
  private async layers(url: string, side: number, color: boolean): Promise<THREE.DataArrayTexture> {
    const image = await new THREE.ImageLoader().loadAsync(url), count = image.height / image.width;
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side * count;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0, side, side * count);
    const t = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, side, side * count).data.buffer), side, side, count);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  }

  private material(color: THREE.Texture, normal: THREE.Texture, layer: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.ground, uColor: { value: color }, uBumps: { value: normal }, uLayer: { value: layer } },
      vertexShader: /* glsl */ `
        attribute vec4 aRow0, aRow1, aRow2;
        varying vec3 vPos, vNormal;
        varying vec2 vUv;
        void main() {
          vec4 p = vec4(position, 1.0);
          vPos = vec3(dot(aRow0, p), dot(aRow1, p), dot(aRow2, p));
          vNormal = vec3(dot(aRow0.xyz, normal), dot(aRow1.xyz, normal), dot(aRow2.xyz, normal));
          vUv = uv;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp sampler2DArray;
        varying vec3 vPos, vNormal;
        varying vec2 vUv;
        uniform sampler2DArray uColor, uBumps;
        uniform sampler2D uNoise, uGroundLight, uRock;
        uniform float uLayer, uSeaTime;
        uniform vec3 uEye;
        ${SKY_GLSL}
        void main() {
          vec3 toEye = uEye - vPos;
          float dist = length(toEye);
          vec3 V = toEye / dist, N0 = normalize(vNormal);
          vec3 albedo = texture(uColor, vec3(vUv, uLayer)).rgb;
          vec3 b = texture(uBumps, vec3(vUv, uLayer)).rgb * 2.0 - 1.0;
          // Tangent frame from the picture's own layout on the surface.
          vec3 q0 = dFdx(vPos), q1 = dFdy(vPos);
          vec2 s0 = dFdx(vUv), s1 = dFdy(vUv);
          vec3 T = cross(q1, N0) * s0.x + cross(N0, q0) * s1.x, B = cross(q1, N0) * s0.y + cross(N0, q0) * s1.y;
          float big = max(dot(T, T), dot(B, B));
          vec3 N = big > 0.0 ? normalize((T * b.x + B * b.y) / sqrt(big) * 1.2 + N0 * b.z) : N0;
          // Finer grain for large rocks seen from close by.
          vec3 w = pow(abs(N0), vec3(4.0));
          w /= w.x + w.y + w.z;
          vec3 grain = texture2D(uRock, vPos.zy / 3.7).rgb * w.x + texture2D(uRock, vPos.xz / 3.7).rgb * w.y + texture2D(uRock, vPos.xy / 3.7).rgb * w.z;
          float wide = texture2D(uNoise, vPos.xz / 37.0 + vPos.y / 61.0).b;
          albedo = mix(albedo, albedo * (0.35 + 2.1 * grain), exp(-dist / 45.0));
          // Volcanic coast: darker and browner than the desert the rocks were scanned in.
          float grey = dot(albedo, vec3(0.3, 0.55, 0.15));
          albedo = mix(vec3(grey), albedo, 0.55) * mix(vec3(0.42, 0.37, 0.33), vec3(0.72, 0.62, 0.5), wide);
          // Moss and grass on top of the ones that stand dry.
          float moss = smoothstep(0.55, 0.85, N0.y + 0.5 * (wide - 0.5)) * smoothstep(3.0, 7.0, vPos.y);
          vec4 turf = texture2D(uNoise, vPos.xz / 2.7 + vPos.y / 9.0);
          moss *= smoothstep(0.1, 0.45, turf.b + 0.35 * moss);
          albedo = mix(albedo, mix(vec3(0.028, 0.062, 0.012), vec3(0.11, 0.15, 0.035), turf.b) * (0.75 + grey * 2.0), moss * 0.88);
          // Tide marks: weed below, a dark wet band that the swell keeps refreshing above.
          float line = vPos.y + 0.9 * (wide - 0.5);
          float weed = smoothstep(0.5, -0.5, line);
          albedo = mix(albedo, vec3(0.045, 0.055, 0.02) * (0.5 + 2.0 * grey), weed * 0.75);
          float wet = 1.0 - smoothstep(0.7, 2.6, line + 0.45 * sin(uSeaTime * 0.7 + wide * 25.0));
          albedo *= mix(1.0, 0.42, wet);
          vec2 uv = vPos.xz / ${(MAP_HALF * 2).toFixed(1)} + 0.5;
          vec4 g = texture2D(uGroundLight, uv);
          float sun = mix(g.b, 1.0, smoothstep(1.0, 6.0, vPos.y)), open = g.a * (0.62 + 0.38 * N0.y);
          float lit = max(dot(N, uSunDir), 0.0) * smoothstep(-0.1, 0.25, dot(N0, uSunDir)) * sun;
          vec3 c = albedo * (uSunColor * 3.4 * lit + uSkyLight * 1.35 * (0.62 + 0.38 * N.y) * open + (uSunColor * 0.22 + uSkyLight * vec3(0.35, 0.75, 0.8)) * (0.5 - 0.5 * N.y) * sun);
          vec3 H = normalize(V + uSunDir), R = reflect(-V, N);
          float nv = max(dot(N, V), 0.0);
          c += wet * (uSunColor * 0.42 * pow(max(dot(normalize(mix(N0, N, 0.6)), H), 0.0), 55.0) * lit + skyColor(vec3(R.x, abs(R.y), R.z)) * (0.025 + 0.4 * pow(1.0 - nv, 5.0)) * open);
          c = mix(c, c * exp(vPos.y * vec3(0.2, 0.05, 0.04)), step(vPos.y, 0.0));
          c = throughAir(c, toEye, vPos.y);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
  }

  update(camera: THREE.PerspectiveCamera): void {
    if (!this.meshes.length || !this.glance.stale(camera)) return;
    const eye = camera.position, fit = Math.tan((camera.fov * Math.PI) / 360) * 1.6;
    for (const levels of this.meshes) for (const m of levels) m.geometry.instanceCount = 0;
    for (const r of this.list) {
      const far = Math.hypot(r.x - eye.x, r.y - eye.y, r.z - eye.z), share = (r.size * this.detail) / (Math.max(0.1, far - r.size) * fit);
      if (share < LEVELS[2]) continue;
      this.sphere.center.set(r.x, r.y, r.z);
      this.sphere.radius = r.size * 1.3 + 1.5;
      if (!this.glance.frustum.intersectsSphere(this.sphere)) continue;
      const g = this.meshes[r.shape][share > LEVELS[0] ? 0 : share > LEVELS[1] ? 1 : 2].geometry, k = g.instanceCount++, t = r.turn, s = r.size;
      const row = (name: string) => g.getAttribute(name) as THREE.InstancedBufferAttribute;
      row('aRow0').setXYZW(k, t[0] * s, t[1] * s, t[2] * s, r.x);
      row('aRow1').setXYZW(k, t[3] * s, t[4] * s, t[5] * s, r.y);
      row('aRow2').setXYZW(k, t[6] * s, t[7] * s, t[8] * s, r.z);
    }
    for (const levels of this.meshes) {
      for (const m of levels) {
        m.visible = m.geometry.instanceCount > 0;
        if (m.visible) for (const n of ['aRow0', 'aRow1', 'aRow2']) (m.geometry.getAttribute(n) as THREE.InstancedBufferAttribute).needsUpdate = true;
      }
    }
    this.drawRing(eye.x, eye.z);
  }

  /** Redraws the map of foam when the camera has moved on. */
  private drawRing(x: number, z: number): void {
    const p = this.ringPlace;
    if (p.w && Math.hypot(x - p.x, z - p.y) < 24) return;
    p.set(Math.round(x), Math.round(z), RING_METRES, 1);
    const disc = this.discs.geometry.getAttribute('aDisc') as THREE.InstancedBufferAttribute;
    let n = 0;
    for (const r of this.near(x, z, RING_METRES * 0.7)) if (r.waterline > 0 && n < disc.count) disc.setXYZ(n++, r.x, r.z, r.waterline);
    this.discs.geometry.instanceCount = n;
    disc.needsUpdate = true;
    const old = this.renderer.getRenderTarget(), color = this.renderer.getClearColor(new THREE.Color()), alpha = this.renderer.getClearAlpha();
    this.renderer.setRenderTarget(this.ring);
    this.renderer.setClearColor(0, 0);
    this.renderer.clear();
    this.renderer.render(this.discScene, this.discCamera);
    this.renderer.setRenderTarget(old);
    this.renderer.setClearColor(color, alpha);
  }

  *near(x: number, z: number, reach: number): Generator<Rock> {
    const c = (v: number) => Math.floor((v + MAP_HALF) / CELL);
    for (let i = c(x - reach); i <= c(x + reach); i++) for (let j = c(z - reach); j <= c(z + reach); j++) yield* this.cells.get(key(i, j)) ?? [];
  }

  /** The rock whose foot in the sea is nearest, within `reach` metres. */
  nearest(x: number, z: number, reach: number): Rock | null {
    let best: Rock | null = null, least = reach;
    for (const r of this.near(x, z, reach)) {
      const d = Math.hypot(r.x - x, r.z - z) - r.waterline;
      if (r.waterline > 0.8 && d < least) {
        least = d;
        best = r;
      }
    }
    return best;
  }

  /** Distance from the middle of a rock to its surface in one direction (in the rock's own frame), in half sizes. */
  private reach(shape: number, x: number, y: number, z: number): number {
    const [n, m] = this.rays, t = this.radius[shape];
    if (!t) return 0;
    const u = ((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * n - 0.5, v = (Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI + 0.5) * m - 0.5;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const at = (a: number, b: number) => t[Math.max(0, Math.min(m - 1, b)) * n + ((a + n) % n)];
    return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
  }

  private distance(r: Rock, x: number, y: number, z: number): number {
    const t = r.turn, dx = x - r.x, dy = y - r.y, dz = z - r.z, d = Math.hypot(dx, dy, dz) || 1e-3;
    const lx = (t[0] * dx + t[3] * dy + t[6] * dz) / d, ly = (t[1] * dx + t[4] * dy + t[7] * dz) / d, lz = (t[2] * dx + t[5] * dy + t[8] * dz) / d;
    return d - this.reach(r.shape, lx, ly, lz) * r.size;
  }

  /** Metres to the nearest rock, or `most` when there is none that close. */
  clearance(p: Vec3, most = 12): number {
    let d = most;
    for (const r of this.near(p.x, p.z, 34)) if (Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z) < r.size * 1.45 + most) d = Math.min(d, this.distance(r, p.x, p.y, p.z));
    return d;
  }

  /** Average radius where the sea cuts the rock. */
  private sliceAtSea(r: Rock): number {
    if (Math.abs(r.y) > r.size * 1.05) return 0;
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      let lo = 0, hi = r.size * 1.4;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (this.distance(r, r.x + Math.cos(a) * mid, 0, r.z + Math.sin(a) * mid) < 0) lo = mid;
        else hi = mid;
      }
      sum += lo;
    }
    return sum / 8;
  }

  /** Pushes a ball out of the rock it touches. */
  readonly collide = (p: Vec3, radius: number): { normal: Vec3; depth: number } | null => {
    let best: Rock | null = null, depth = 0;
    for (const r of this.near(p.x, p.z, 34)) {
      if (Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z) > r.size * 1.45 + radius) continue;
      const d = radius - this.distance(r, p.x, p.y, p.z);
      if (d > depth) {
        depth = d;
        best = r;
      }
    }
    if (!best) return null;
    const e = 0.15, r = best, at = (x: number, y: number, z: number) => this.distance(r, p.x + x, p.y + y, p.z + z);
    const n = v3(at(e, 0, 0) - at(-e, 0, 0), at(0, e, 0) - at(0, -e, 0), at(0, 0, e) - at(0, 0, -e));
    const out = v3(p.x - r.x, 0, p.z - r.z);
    // A board slides along a rock instead of climbing it.
    const level = normalize(addScaled(scale(v3(n.x, 0, n.z), 1), normalize(out), 0.25));
    return { normal: level, depth };
  };
}
