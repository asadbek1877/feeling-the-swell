import * as THREE from 'three';
import { createRandom } from '../core/random';

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function lattice(cells: number, rnd: () => number): Float32Array {
  return Float32Array.from({ length: cells * cells }, rnd);
}

function valueNoise(grid: Float32Array, cells: number, u: number, v: number): number {
  const x = u * cells, y = v * cells;
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = fade(x - xi), fy = fade(y - yi);
  const at = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)];
  const top = at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx;
  const bottom = at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx;
  return top * (1 - fy) + bottom * fy;
}

/**
 * Tileable detail texture, generated at start so nothing has to be downloaded.
 * RG = ripple slope, B = soft noise, A = foam lace (cell borders).
 */
export function createNoiseTexture(size = 512, seed = 7): THREE.DataTexture {
  const rnd = createRandom(seed);
  const octaves = [8, 16, 32, 64, 128].map((cells) => ({ cells, grid: lattice(cells, rnd) }));
  const height = new Float32Array(size * size);
  const soft = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let ridge = 0, sum = 0, a = 0.5;
      for (const o of octaves) {
        const n = valueNoise(o.grid, o.cells, x / size, y / size);
        ridge += (1 - Math.abs(n * 2 - 1)) * a;
        sum += n * a;
        a *= 0.52;
      }
      height[y * size + x] = ridge;
      soft[y * size + x] = sum;
    }
  }

  const CELLS = 14;
  const points = Float32Array.from({ length: CELLS * CELLS * 2 }, rnd);
  const lace = (x: number, y: number) => {
    // A little warping keeps the cells from looking like a regular mosaic.
    const warp = soft[y * size + x] * 1.6;
    const u = (x / size) * CELLS + warp, v = (y / size) * CELLS + warp;
    const cu = Math.floor(u), cv = Math.floor(v);
    let d1 = 9, d2 = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = cu + i, gy = cv + j;
        const o = ((((gy % CELLS) + CELLS) % CELLS) * CELLS + (((gx % CELLS) + CELLS) % CELLS)) * 2;
        const d = Math.hypot(gx + points[o] - u, gy + points[o + 1] - v);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
    }
    return 1 - Math.min(1, (d2 - d1) * 1.7);
  };

  const data = new Uint8Array(size * size * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const right = height[y * size + ((x + 1) % size)];
      const down = height[((y + 1) % size) * size + x];
      data[i * 4] = byte(0.5 + (right - height[i]) * 5);
      data[i * 4 + 1] = byte(0.5 + (down - height[i]) * 5);
      data[i * 4 + 2] = byte((soft[i] - 0.25) * 1.45);
      data[i * 4 + 3] = byte(lace(x, y));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
