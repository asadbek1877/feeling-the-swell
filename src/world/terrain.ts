import * as THREE from 'three';
import { Glance } from './glance';
import { SKY_GLSL, type SkyUniforms } from './sky';
import { MAP_HALF, MAP_N, MAP_STEP, type WorldMap } from './worldMap';

const CELLS = 64; // map samples across a chunk
const CHUNK = CELLS * MAP_STEP;
const CHUNKS = MAP_N / CELLS;
const STEPS = [1, 2, 4, 8];

/** Shading of the ground, shared by the terrain and by rocks that stand on it. */
export const GROUND_GLSL = /* glsl */ `
  uniform sampler2D uNoise;
  uniform sampler2D uGroundLight; // normal (rg), sunlight that gets there (b), openness (a)
  uniform sampler2D uSand;
  uniform sampler2D uRock;
  uniform sampler2D uForest;
  uniform vec3 uEye;
  uniform float uSeaTime;`;

/** Computes normals, shadows and openness of the whole map on the GPU for one position of the sun. */
class GroundLight {
  readonly target: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly scene = new THREE.Scene();
  private readonly sun = new THREE.Vector3(0, -1, 0);

  constructor(private readonly renderer: THREE.WebGLRenderer, world: THREE.Texture) {
    this.target = new THREE.WebGLRenderTarget(MAP_N, MAP_N, {
      depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    this.target.texture.anisotropy = 8;
    const material = new THREE.ShaderMaterial({
      uniforms: { uWorld: { value: world }, uSun: { value: new THREE.Vector3() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform highp sampler2D uWorld;
        uniform vec3 uSun;
        const float PX = 1.0 / ${MAP_N}.0, STEP = ${MAP_STEP}.0;
        float at(vec2 uv) { return textureLod(uWorld, uv, 0.0).r; }
        void main() {
          float y = at(vUv);
          vec3 n = normalize(vec3((at(vUv - vec2(PX, 0.0)) - at(vUv + vec2(PX, 0.0))) / (2.0 * STEP), 1.0, (at(vUv - vec2(0.0, PX)) - at(vUv + vec2(0.0, PX))) / (2.0 * STEP)));
          float light = 1.0, flatness = length(uSun.xz);
          vec2 dir = uSun.xz / flatness;
          float rise = uSun.y / flatness;
          for (float s = 1.5, i = 0.0; i < 30.0; i++, s *= 1.17) {
            float over = y + 1.0 + s * STEP * rise - at(vUv + dir * s * PX);
            light = min(light, 0.5 + over / (s * STEP * 0.1));
          }
          float around = 0.0;
          for (int k = 0; k < 24; k++) {
            float r = k < 8 ? 3.0 : k < 16 ? 8.0 : 20.0, a = float(k) * 0.785398 + float(k / 8) * 0.4;
            around += max(at(vUv + vec2(cos(a), sin(a)) * r * PX) - y, -0.3 * r * STEP) / (r * STEP);
          }
          gl_FragColor = vec4(n.xz * 0.5 + 0.5, clamp(light, 0.0, 1.0), clamp(0.92 - around / 24.0 * 1.25, 0.08, 1.0));
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  update(sun: THREE.Vector3): void {
    if (this.sun.dot(sun) > 0.99999) return;
    this.sun.copy(sun);
    this.quad.material.uniforms.uSun.value.copy(sun);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, new THREE.Camera());
    this.renderer.setRenderTarget(null);
  }
}

/** Grid of one chunk in map samples, with a skirt that hides cracks between levels. */
function chunkGeometry(step: number, capacity: number): THREE.InstancedBufferGeometry {
  const n = CELLS / step, position: number[] = [], index: number[] = [];
  for (let j = -1; j <= n + 1; j++) {
    for (let i = -1; i <= n + 1; i++) {
      const skirt = i < 0 || j < 0 || i > n || j > n;
      position.push(Math.min(n, Math.max(0, i)) * step, skirt ? -1 : 0, Math.min(n, Math.max(0, j)) * step);
    }
  }
  const row = n + 3;
  for (let j = 0; j < row - 1; j++) {
    for (let i = 0; i < row - 1; i++) {
      const a = j * row + i, b = a + row;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.setAttribute('aChunk', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2));
  g.instanceCount = 0;
  return g;
}

/** Islands, mainland and the sea bed from the height map. */
export class Terrain {
  readonly group = new THREE.Group();
  /** The whole map in one coarse mesh, for reflections. */
  readonly far: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly light: GroundLight;
  private readonly levels: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[];
  private readonly boxes: { box: THREE.Box3; x: number; z: number; low: boolean }[] = [];
  readonly glance = new Glance(4, 1.6);
  /** Larger numbers keep fine geometry further away. */
  detail = 1;

  constructor(renderer: THREE.WebGLRenderer, map: WorldMap, world: THREE.Texture, sky: SkyUniforms, noise: THREE.Texture, seaTime: THREE.IUniform<number>) {
    this.light = new GroundLight(renderer, world);
    const plain = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    plain.needsUpdate = true;
    this.uniforms = {
      ...sky, uWorld: { value: world }, uNoise: { value: noise }, uGroundLight: { value: this.light.target.texture }, uEye: { value: new THREE.Vector3() },
      uSand: { value: plain }, uRock: { value: plain }, uForest: { value: plain }, uSeaTime: seaTime,
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec2 aChunk;
        uniform highp sampler2D uWorld;
        varying vec3 vPos;
        void main() {
          vec2 cell = aChunk + position.xz;
          vec2 uv = (cell + 0.5) / ${MAP_N}.0;
          float h = textureLod(uWorld, uv, 0.0).r;
          vPos = vec3((cell.x + 0.5) * ${MAP_STEP}.0 - ${MAP_HALF}.0, h + position.y * 24.0, (cell.y + 0.5) * ${MAP_STEP}.0 - ${MAP_HALF}.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        ${GROUND_GLSL}
        ${SKY_GLSL}
        // Texture projected along the three axes; walls keep their pattern.
        vec3 onWalls(sampler2D map, vec3 p, vec3 n, float size) {
          vec3 w = pow(abs(n), vec3(4.0));
          w /= w.x + w.y + w.z;
          return texture2D(map, p.zy / size).rgb * w.x + texture2D(map, p.xz / size).rgb * w.y + texture2D(map, p.xy / size).rgb * w.z;
        }
        void main() {
          vec2 uv = vPos.xz / ${(MAP_HALF * 2).toFixed(1)} + 0.5;
          vec4 g = texture2D(uGroundLight, uv);
          vec3 N = vec3(g.r * 2.0 - 1.0, 0.0, g.g * 2.0 - 1.0);
          N.y = sqrt(max(0.05, 1.0 - dot(N, N)));
          vec3 N0 = N;
          vec3 toEye = uEye - vPos;
          float dist = length(toEye);
          vec3 V = toEye / dist;
          // Tree crowns: bumpy normal and dark gaps, on steep walls seen along the slope.
          vec2 q = vPos.xz / 61.0 + vec2(vPos.y / 140.0, vPos.y / 170.0);
          vec4 a = texture2D(uNoise, q);
          vec4 b = texture2D(uNoise, q * 3.3);
          float near = exp(-dist / 1800.0);
          float tone = a.b * 0.55 + b.b * 0.45;
          float steep = 1.0 - smoothstep(0.5, 0.76, N0.y + 0.16 * (b.b - 0.5));
          float wide = texture2D(uNoise, vPos.xz / 523.0).b;

          vec3 forest = texture2D(uForest, vPos.xz / 19.0).rgb;
          vec3 jungle = mix(vec3(0.01, 0.028, 0.005), vec3(0.062, 0.118, 0.014), smoothstep(0.25, 0.75, tone)) * mix(vec3(1.0), 0.45 + 1.7 * forest, exp(-dist / 260.0));
          vec3 grass = mix(vec3(0.05, 0.105, 0.012), vec3(0.15, 0.2, 0.03), tone);
          float high = smoothstep(90.0, 420.0, vPos.y + 160.0 * (wide - 0.5));
          vec3 plants = mix(jungle, grass, high);
          vec3 stone = onWalls(uRock, vPos, N0, 23.0) * 0.62 + onWalls(uRock, vPos + 7.0, N0, 91.0) * 0.38;
          // Lava rock: dark, stained brown, layered.
          stone = mix(vec3(dot(stone, vec3(0.3, 0.55, 0.15))), stone, 0.45);
          vec3 rock = stone * mix(vec3(0.36, 0.33, 0.31), vec3(0.74, 0.6, 0.46), smoothstep(0.3, 0.8, wide + 0.3 * sin(vPos.y * 0.21 + 5.0 * a.b)));
          rock = mix(rock, plants * 0.9, smoothstep(0.42, 0.8, tone * 0.6 + 0.4 * wide + 0.3 * N0.y + 0.12 * (forest.g - 0.3)) * smoothstep(5.0, 22.0, vPos.y) * 0.8);
          float isRock = max(steep, smoothstep(9.0, 2.0, vPos.y) * smoothstep(0.985, 0.94, N0.y));
          vec3 albedo = mix(plants, rock, isRock);
          vec3 beach = texture2D(uSand, vPos.xz / 9.0).rgb * 0.6 + texture2D(uSand, vPos.xz / 41.0).rgb * 0.4;
          vec3 sand = vec3(0.68, 0.53, 0.34) * (0.45 + 1.1 * beach);
          float isSand = (1.0 - smoothstep(3.2, 6.2, vPos.y + 3.0 * (tone - 0.5))) * (1.0 - isRock);
          albedo = mix(albedo, sand, isSand);
          // The swash keeps the lowest strip wet and shiny.
          float wet = 1.0 - smoothstep(0.35, 1.5 + 0.8 * (a.b - 0.5) + mix(0.0, 1.4, isRock), vPos.y + 0.22 * sin(uSeaTime * 0.45 + wide * 20.0));
          albedo *= mix(1.0, 0.42, wet);

          float sunk = smoothstep(-0.2, -0.9, vPos.y);
          if (sunk > 0.0) {
            // Sand with dark reef patches, lit by the moving net of light that ripples throw.
            float reef = smoothstep(0.5, 0.66, wide * 0.6 + tone * 0.4 + 0.01 * min(-vPos.y, 12.0));
            vec3 bed = mix(sand * (0.75 + 0.5 * texture2D(uNoise, vPos.xz / 3.1).b), mix(vec3(0.08, 0.075, 0.045), vec3(0.2, 0.15, 0.09), texture2D(uNoise, vPos.xz / 5.3).b), reef);
            vec2 net = vPos.xz / 23.0;
            float c1 = texture2D(uNoise, net + uSeaTime * vec2(0.006, 0.004)).a, c2 = texture2D(uNoise, net * 1.31 - uSeaTime * vec2(0.005, 0.0065)).a;
            float caustic = pow(1.0 - min(1.0, abs(c1 - c2) * 5.5), 5.0);
            bed *= 0.7 + 2.4 * caustic * exp(vPos.y * 0.13);
            // Daylight loses its red on the way down.
            albedo = mix(albedo, bed * exp(vPos.y * vec3(0.2, 0.05, 0.04)), sunk);
          }
          float bump = (1.0 - 0.7 * sunk) * mix(0.55, 1.5, near) * (1.0 - isSand) * (1.0 - 0.45 * isRock);
          N = normalize(N + vec3(a.r + b.r - 1.0, 0.0, a.g + b.g - 1.0) * bump);
          float lit = max(dot(N, uSunDir), 0.0) * g.b;
          vec3 c = albedo * (uSunColor * 3.4 * lit + uSkyLight * 1.25 * (0.5 + 0.5 * N.y) * g.a * g.a);
          // Leaves let some low sun through.
          c += albedo * uSunColor * vec3(0.8, 1.0, 0.3) * pow(max(dot(-V, uSunDir), 0.0), 3.0) * g.b * 0.8 * (1.0 - isRock) * (1.0 - isSand);
          vec3 R = reflect(-V, N0);
          c += wet * (skyColor(vec3(R.x, abs(R.y), R.z)) * (0.03 + 0.5 * pow(1.0 - max(dot(N0, V), 0.0), 4.0)) + uSunColor * 2.0 * pow(max(dot(R, uSunDir), 0.0), 60.0) * g.b) * step(-0.5, vPos.y);
          c = throughAir(c, toEye, vPos.y);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.levels = STEPS.map((step) => {
      const mesh = new THREE.Mesh(chunkGeometry(step, CHUNKS * CHUNKS), material);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    });
    for (let j = 0; j < CHUNKS; j++) {
      for (let i = 0; i < CHUNKS; i++) {
        let low = Infinity, high = -Infinity;
        for (let v = 0; v <= CELLS; v++) {
          for (let u = 0; u <= CELLS; u++) {
            const y = map.heights[Math.min(MAP_N - 1, j * CELLS + v) * MAP_N + Math.min(MAP_N - 1, i * CELLS + u)] * 0.05;
            low = Math.min(low, y);
            high = Math.max(high, y);
          }
        }
        const x = i * CHUNK - MAP_HALF, z = j * CHUNK - MAP_HALF;
        this.boxes.push({ box: new THREE.Box3(new THREE.Vector3(x, low - 24, z), new THREE.Vector3(x + CHUNK + MAP_STEP, high, z + CHUNK + MAP_STEP)), x: i * CELLS, z: j * CELLS, low: high < -0.5 });
      }
    }
    const all = chunkGeometry(8, CHUNKS * CHUNKS);
    const at = all.getAttribute('aChunk') as THREE.InstancedBufferAttribute;
    const land = this.boxes.filter((b) => !b.low);
    land.forEach((b, k) => at.setXY(k, b.x, b.z));
    all.instanceCount = land.length;
    this.far = new THREE.Mesh(all, material);
    this.far.frustumCulled = false;
  }

  /** One picture with sand, rock and forest floor under each other. */
  async load(url: string): Promise<void> {
    const image = await new THREE.ImageLoader().loadAsync(url), side = image.width;
    ['uSand', 'uRock', 'uForest'].forEach((name, k) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = side;
      canvas.getContext('2d')!.drawImage(image, 0, k * side, side, side, 0, 0, side, side);
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      this.uniforms[name].value = t;
    });
  }

  update(camera: THREE.PerspectiveCamera, sun: THREE.Vector3): void {
    this.light.update(sun);
    const eye = camera.position;
    (this.uniforms.uEye.value as THREE.Vector3).copy(eye);
    if (!this.glance.stale(camera)) return;
    const lists: number[][] = STEPS.map(() => []);
    for (const b of this.boxes) {
      // From above, the sea hides its bed; its colour is part of the water shader.
      if ((b.low && (eye.y > 14 || b.box.distanceToPoint(eye) > 500)) || !this.glance.frustum.intersectsBox(b.box)) continue;
      const d = b.box.distanceToPoint(eye) / this.detail;
      const level = d < 520 ? 0 : d < 1300 ? 1 : d < 2600 ? 2 : 3;
      lists[level].push(b.x, b.z);
    }
    this.levels.forEach((mesh, k) => {
      const a = mesh.geometry.getAttribute('aChunk') as THREE.InstancedBufferAttribute;
      a.array.set(lists[k]);
      a.needsUpdate = true;
      mesh.geometry.instanceCount = lists[k].length / 2;
      mesh.visible = lists[k].length > 0;
    });
  }
}
