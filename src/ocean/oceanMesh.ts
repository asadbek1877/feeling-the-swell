import * as THREE from 'three';
import { COAST_Z, type CoastUniforms } from '../world/coast';
import type { SkyUniforms } from '../world/sky';
import { SKY_GLSL } from '../world/sky';
import fragment from './shaders/water.frag.glsl?raw';
import surface from './shaders/surface.glsl?raw';
import vertex from './shaders/water.vert.glsl?raw';
import {
  BLOCKS,
  SURFACE_DEFINES,
  createSurfaceUniforms,
  updateSurfaceUniforms,
  type SurfaceUniforms,
} from './surfaceUniforms';
import { BLOCK_SHIFT, type WaveField } from './waveField';

/** Blocks on the sea side of the one the camera is in. */
const SEA_BLOCKS = 5;
const UV_WRAP = 192; // common multiple of the detail texture tile sizes
const FAR = 9000;

/** Rest positions (metres from the wave centre) of the rows of one block. */
export function blockRows(spacing: number, height: number, density: number): number[] {
  const start = -spacing * (0.5 + BLOCK_SHIFT);
  const end = spacing * (0.5 - BLOCK_SHIFT);
  const rows: number[] = [start];
  while (rows[rows.length - 1] < end) {
    const w = rows[rows.length - 1];
    const xi = w / height;
    // Crest, lip and face carry nearly all the curvature.
    const step = xi > -1.1 && xi < 1.9 ? 0.045 : xi > -4 && xi < 3.4 ? 0.13 : 0.35;
    rows.push(Math.min(end, w + (step * height) / density));
  }
  return rows;
}

export class OceanMesh {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly uniforms: SurfaceUniforms;
  private density = 0;

  constructor(
    private readonly field: WaveField,
    sky: SkyUniforms,
    coast: CoastUniforms,
    noise: THREE.Texture,
    density = 1,
  ) {
    this.uniforms = createSurfaceUniforms(field);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.uniforms,
        ...sky,
        ...coast,
        uNoise: { value: noise },
        uTime: { value: 0 },
        uEye: { value: new THREE.Vector3() },
        uUvOrigin: { value: new THREE.Vector2() },
        uCaster: { value: Array.from({ length: 4 }, () => new THREE.Vector3(0, -1e4, 0)) },
        uSpread: { value: 13.5 },
        uSpreadPower: { value: 6.4 },
        uSpacing: { value: field.config.waveSpacing },
        uTrailRate: { value: 1 },
      },
      vertexShader: SURFACE_DEFINES + surface + vertex,
      fragmentShader: `#define COAST_Z ${COAST_Z.toFixed(1)}\n` + SKY_GLSL + fragment,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false; // positions exist only on the GPU
    this.setDensity(density);
  }

  get triangles(): number {
    return (this.mesh.geometry.index?.count ?? 0) / 3;
  }

  setDensity(density: number): void {
    if (density === this.density) return;
    this.density = density;
    this.rebuild();
  }

  /** Needed after wave height or spacing change. */
  rebuild(): void {
    const { waveSpacing, waveHeight } = this.field.config;
    const columns = Math.round(440 * Math.sqrt(this.density));
    const rows: Array<[w: number, block: number]> = [];
    for (let b = 0; b < BLOCKS; b++) {
      const near = Math.abs(b - SEA_BLOCKS) <= 1;
      const list = blockRows(waveSpacing, waveHeight, Math.sqrt(this.density) * (near ? 1 : 0.4));
      if (b === 0) for (let w = -FAR; w < list[0] - 8; w *= 0.72) rows.push([w, b]);
      for (const w of list) rows.push([w, b]);
      if (b === BLOCKS - 1) for (let w = list[list.length - 1] + 20; w < FAR; w *= 1.4) rows.push([w, b]);
    }
    const grid = new Float32Array(rows.length * (columns + 1) * 3);
    let o = 0;
    for (const [w, b] of rows) {
      for (let i = 0; i <= columns; i++) {
        grid[o++] = (i / columns) * 2 - 1;
        grid[o++] = w;
        grid[o++] = b;
      }
    }
    const index = new Uint32Array((rows.length - 1) * columns * 6);
    o = 0;
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < columns; i++) {
        const a = r * (columns + 1) + i;
        const c = a + columns + 1;
        index[o++] = a; index[o++] = c; index[o++] = a + 1;
        index[o++] = a + 1; index[o++] = c; index[o++] = c + 1;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('aGrid', new THREE.BufferAttribute(grid, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
  }

  /** Ends of the board and of the body, for their shadow on the water. */
  get casters(): THREE.Vector3[] {
    return this.mesh.material.uniforms.uCaster.value as THREE.Vector3[];
  }

  /** `originX` is the world X that the render scene treats as zero. */
  update(t: number, originX: number, eye: THREE.Vector3): void {
    const c = this.field.config;
    const u = this.mesh.material.uniforms;
    updateSurfaceUniforms(this.uniforms, this.field, t, originX, this.field.waveIndexAt(eye.z, t) + SEA_BLOCKS);
    u.uTime.value = t % 6000;
    u.uEye.value.copy(eye);
    u.uUvOrigin.value.set(((originX % UV_WRAP) + UV_WRAP) % UV_WRAP, 0);
    u.uSpacing.value = c.waveSpacing;
    u.uTrailRate.value = c.peelSpeed / c.waveSpeed;
  }
}
