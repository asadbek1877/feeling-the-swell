import * as THREE from 'three';
import { createRandom } from '../core/random';

const SIZE = 256;
const COUNT = 40;
/** Tile sizes in metres; unrelated numbers, so that the pattern never lines up. */
export const RIPPLE_TILES = [61.3, 17.1, 4.7] as const;

/**
 * Small waves as three tiling textures, summed from many sines on the GPU every
 * frame. RG = slope, B = height, A = slope squared: after mipmapping its
 * difference to RG squared tells how rough the water is below pixel size.
 */
export class Ripples {
  readonly textures: THREE.Texture[];
  private readonly targets: THREE.WebGLRenderTarget[];
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly waves: THREE.Vector4[][];
  private readonly omega: number[][];
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private turn = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.targets = RIPPLE_TILES.map(() => {
      const t = new THREE.WebGLRenderTarget(SIZE, SIZE, {
        type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      });
      t.texture.anisotropy = 4;
      return t;
    });
    this.textures = this.targets.map((t) => t.texture);
    const rnd = createRandom(11);
    this.waves = [];
    this.omega = [];
    for (const tile of RIPPLE_TILES) {
      const list: THREE.Vector4[] = [], omega: number[] = [];
      const seen = new Set<string>();
      while (list.length < COUNT) {
        // Whole numbers of waves across the tile keep it seamless.
        const n = 2 + 13 * Math.pow(rnd(), 1.5);
        const angle = 0.35 + (rnd() + rnd() + rnd() - 1.5) * 2.1;
        const i = Math.round(Math.sin(angle) * n), j = Math.round(Math.cos(angle) * n);
        const m = Math.hypot(i, j);
        if (m < 2 || seen.has(`${i},${j}`)) continue;
        seen.add(`${i},${j}`);
        const k = (Math.PI * 2 * m) / tile;
        // Slope per wave falls slowly with frequency, as on wind-blown water.
        const slope = 0.062 * Math.pow(m / 2, -0.35) * (0.6 + 0.8 * rnd());
        list.push(new THREE.Vector4(i, j, slope / k, rnd() * Math.PI * 2));
        omega.push(Math.sqrt(9.81 * k + 7.4e-5 * k * k * k));
      }
      this.waves.push(list);
      this.omega.push(omega);
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { uWave: { value: this.waves[0].map((w) => w.clone()) }, uTile: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform vec4 uWave[${COUNT}]; uniform float uTile;
        void main() {
          vec3 sum = vec3(0.0);
          for (int i = 0; i < ${COUNT}; i++) {
            vec4 w = uWave[i];
            float a = 6.2831853 * dot(w.xy, vUv) + w.w;
            float s = sin(a), e = exp(s - 0.6); // peaked crests, flat troughs
            sum.z += w.z * e;
            sum.xy += w.xy * (6.2831853 / uTile) * w.z * e * cos(a);
          }
          gl_FragColor = vec4(sum, dot(sum.xy, sum.xy));
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.quad.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Weak cards read the slanted water with fewer samples. */
  setSharpness(samples: number): void {
    for (const t of this.targets) {
      if (t.texture.anisotropy === samples) continue;
      t.texture.anisotropy = samples;
      t.dispose();
    }
  }

  /** `all` draws every texture; otherwise the largest one, which changes slowly, every other time. */
  update(time: number, all = true): void {
    const u = this.quad.material.uniforms;
    this.turn++;
    this.targets.forEach((target, c) => {
      if (!all && c === 0 && this.turn % 2) return;
      const waves = u.uWave.value as THREE.Vector4[];
      this.waves[c].forEach((w, i) => waves[i].set(w.x, w.y, w.z, (w.w - this.omega[c][i] * time) % (Math.PI * 2)));
      u.uTile.value = RIPPLE_TILES[c];
      this.renderer.setRenderTarget(target);
      this.renderer.render(this.scene, this.camera);
    });
    this.renderer.setRenderTarget(null);
  }
}
