import * as THREE from 'three';
import { SKY_GLSL, type SkyUniforms } from './sky';

// Size of public/world/coast.bin, written by tools/bake/coast.mjs.
const W = 1024;
const D = 512;
const STEP = 6;
const PERIOD = W * STEP;
/** World Z of the front edge of the map; waves have died out before it. */
export const COAST_Z = 330;
const TILES = 3;
/** Small islands out at sea: x within a tile, distance from the coast, radius, height. */
const ISLETS = [[900, -5600, 260, 150], [1750, -6300, 420, 230], [4300, -5200, 200, 105]];

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Shared with the water shader, which draws the surf along the beach. */
export interface CoastUniforms {
  [name: string]: THREE.IUniform;
  /** World Z of the waterline for each column of the map. */
  uShore: THREE.IUniform<THREE.DataTexture>;
  /** Map column (0..1) at the render origin. */
  uShoreX: THREE.IUniform<number>;
}

export function createCoastUniforms(): CoastUniforms {
  const none = new THREE.DataTexture(new Float32Array([1e6]), 1, 1, THREE.RedFormat, THREE.FloatType);
  none.needsUpdate = true;
  return { uShore: { value: none }, uShoreX: { value: 0 } };
}

/** Normal (rg), sunlight that reaches the ground (b) and openness (a) per map sample. */
function bakeLight(h: Float32Array, sun: THREE.Vector3): THREE.DataTexture {
  const data = new Uint8Array(W * D * 4);
  const at = (i: number, j: number) => h[Math.max(0, Math.min(D - 1, j)) * W + (i & (W - 1))];
  const flat = Math.hypot(sun.x, sun.z);
  const sx = sun.x / flat, sz = sun.z / flat, slope = sun.y / flat;
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < W; i++) {
      const y = at(i, j);
      const nx = (at(i - 1, j) - at(i + 1, j)) / (2 * STEP);
      const nz = (at(i, j - 1) - at(i, j + 1)) / (2 * STEP);
      const n = 1 / Math.hypot(nx, 1, nz);
      let light = 1;
      for (let s = 2, k = 0; k < 26 && light > 0; k++, s *= 1.17) {
        const over = y + s * STEP * slope - at(Math.round(i + sx * s), Math.round(j + sz * s));
        light = Math.min(light, 0.5 + over / (s * STEP * 0.12));
      }
      let around = 0;
      for (const r of [3, 8, 18]) around += (at(i + r, j) + at(i - r, j) + at(i, j + r) + at(i, j - r) - 4 * y) / (4 * r * STEP);
      const o = (j * W + i) * 4;
      data[o] = 127.5 + 127.5 * nx * n;
      data[o + 1] = 127.5 + 127.5 * nz * n;
      data[o + 2] = 255 * Math.max(0, Math.min(1, light));
      data[o + 3] = 255 * Math.max(0, Math.min(1, 0.72 - around * 0.42));
    }
  }
  const tex = new THREE.DataTexture(data, W, D, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Mountain coast on the shore side. The map repeats along X, so the coast never
 * ends however far the rider goes.
 */
export class Coast {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private heights: Float32Array | null = null;
  private detail = 0;

  constructor(
    sky: SkyUniforms,
    private readonly shared: CoastUniforms,
    noise: THREE.Texture,
    private readonly sun: THREE.Vector3,
  ) {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...sky, uNoise: { value: noise }, uGround: { value: null }, uEye: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        varying vec2 vMap;
        void main() {
          vMap = vec2(position.x / ${PERIOD.toFixed(1)}, (position.z + 0.5 * ${STEP.toFixed(1)}) / ${(D * STEP).toFixed(1)});
          vPos = (instanceMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        varying vec2 vMap;
        uniform sampler2D uNoise;
        uniform sampler2D uGround;
        uniform vec3 uEye;
        ${SKY_GLSL}
        void main() {
          vec4 g = texture2D(uGround, vMap);
          vec3 N = vec3(g.r * 2.0 - 1.0, 0.0, g.g * 2.0 - 1.0);
          N.y = sqrt(max(0.05, 1.0 - dot(N, N)));
          vec2 m = vMap * vec2(${PERIOD.toFixed(1)}, ${(D * STEP).toFixed(1)});
          vec3 toEye = uEye - vPos;
          float dist = length(toEye);
          // Tree crowns: bumpy normal and dark gaps, on steep walls seen along the slope.
          vec2 uv = m / 61.0 + vec2(vPos.y / 140.0, vPos.y / 170.0);
          vec4 a = texture2D(uNoise, uv);
          vec4 b = texture2D(uNoise, uv * 3.3);
          float near = exp(-dist / 1800.0);
          N = normalize(N + vec3(a.r + b.r - 1.0, 0.0, a.g + b.g - 1.0) * mix(0.6, 1.5, near));
          float steep = 1.0 - smoothstep(0.42, 0.72, N.y);
          float tone = a.b * 0.55 + b.b * 0.45;
          vec3 jungle = mix(vec3(0.012, 0.034, 0.005), vec3(0.07, 0.135, 0.014), smoothstep(0.25, 0.75, tone));
          vec3 grass = mix(vec3(0.055, 0.12, 0.012), vec3(0.17, 0.225, 0.03), tone);
          float high = smoothstep(90.0, 420.0, vPos.y + 160.0 * (texture2D(uNoise, m / 523.0).b - 0.5));
          vec3 albedo = mix(jungle, grass, high * (1.0 - 0.6 * steep));
          albedo = mix(albedo, vec3(0.11, 0.09, 0.06) * (0.5 + tone), steep * steep * 0.5);
          albedo = mix(vec3(0.62, 0.5, 0.34), albedo, smoothstep(2.4, 5.5, vPos.y + 2.0 * (tone - 0.5)));
          albedo = mix(albedo * 0.45, albedo, smoothstep(0.1, 1.2, vPos.y)); // wet sand
          float lit = max(dot(N, uSunDir), 0.0) * g.b;
          vec3 c = albedo * (uSunColor * 3.6 * lit + vec3(0.24, 0.38, 0.56) * (0.5 + 0.5 * N.y) * g.a * g.a);
          // Leaves let some low sun through.
          c += albedo * uSunColor * vec3(0.8, 1.0, 0.3) * pow(max(dot(-toEye / dist, uSunDir), 0.0), 3.0) * g.b * 0.8;
          vec3 V = toEye / dist;
          vec3 haze = skyColor(normalize(vec3(-V.x, 0.05, -V.z)));
          // Thicker air low over the surf.
          float air = 1.0 - exp(-dist / 11000.0 - dist / 7500.0 * exp(-max(vPos.y, 0.0) / 120.0));
          gl_FragColor = vec4(mix(c, haze * vec3(0.8, 0.9, 1.0), air), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), material, TILES);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  async load(url: string): Promise<void> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const raw = new Int16Array(await response.arrayBuffer());
    if (raw.length !== W * D) throw new Error(`${url}: unexpected size`);
    const h = Float32Array.from(raw, (v) => v / 20);
    this.heights = h;
    this.mesh.material.uniforms.uGround.value = bakeLight(h, this.sun);
    const shore = new Float32Array(W);
    for (let i = 0; i < W; i++) {
      let j = 0;
      while (j < D - 1 && h[j * W + i] < 0) j++;
      shore[i] = COAST_Z + j * STEP;
    }
    const tex = new THREE.DataTexture(shore, W, 1, THREE.RedFormat, THREE.FloatType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    this.shared.uShore.value = tex;
    this.build();
    this.mesh.visible = true;
  }

  /** Map samples between vertices: 2 is fine, 6 is coarse. */
  setDetail(samples: number): void {
    if (samples === this.detail) return;
    this.detail = samples;
    if (this.heights) this.build();
  }

  private build(): void {
    const h = this.heights!, s = this.detail;
    const nx = Math.ceil(W / s), nz = Math.floor((D - 1) / s);
    const RINGS = 10, SIDES = 28;
    const islet = (RINGS + 1) * (SIDES + 1);
    const p = new Float32Array(((nx + 1) * (nz + 1) + ISLETS.length * islet) * 3);
    let o = 0;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const gi = Math.min(W, i * s), gj = j * s;
        p[o++] = gi * STEP;
        p[o++] = h[gj * W + (gi & (W - 1))];
        p[o++] = gj * STEP;
      }
    }
    for (const [x, z, radius, height] of ISLETS) {
      for (let r = 0; r <= RINGS; r++) {
        for (let k = 0; k <= SIDES; k++) {
          const a = (k / SIDES) * Math.PI * 2, d = r / RINGS;
          const lumps = 0.8 + 0.2 * Math.sin(a * 3 + x) + 0.12 * Math.sin(a * 7 + z + d * 5);
          p[o++] = x + Math.cos(a) * d * radius * 1.5;
          p[o++] = height * (Math.pow(1 - d, 0.8) * lumps + 0.06 * Math.sin(d * 19 + a * 4) * (1 - d)) - 4 * d;
          p[o++] = z + Math.sin(a) * d * radius;
        }
      }
    }
    const index = new Uint32Array((nx * nz + ISLETS.length * RINGS * SIDES) * 6);
    o = 0;
    const base = (nx + 1) * (nz + 1);
    for (let n = 0; n < ISLETS.length; n++) {
      for (let r = 0; r < RINGS; r++) {
        for (let k = 0; k < SIDES; k++) {
          const a = base + n * islet + r * (SIDES + 1) + k, c = a + SIDES + 1;
          index[o++] = a; index[o++] = a + 1; index[o++] = c;
          index[o++] = a + 1; index[o++] = c + 1; index[o++] = c;
        }
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, c = a + nx + 1;
        index[o++] = a; index[o++] = c; index[o++] = a + 1;
        index[o++] = a + 1; index[o++] = c; index[o++] = c + 1;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  update(originX: number, eye: THREE.Vector3): void {
    const here = mod(originX, PERIOD);
    this.shared.uShoreX.value = here / PERIOD;
    this.mesh.material.uniforms.uEye.value.copy(eye);
    const m = new THREE.Matrix4();
    for (let i = 0; i < TILES; i++) {
      const start = (i - 1) * PERIOD - here;
      this.mesh.setMatrixAt(i, m.makeTranslation(start, 0, COAST_Z));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
