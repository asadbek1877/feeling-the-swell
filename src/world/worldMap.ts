import { readBinary } from '../core/files';
/** Terrain of the island world: heights, water depth and shelter from the swell. */

export const MAP_N = 1024;
export const MAP_STEP = 6;
export const EXPOSURE_N = 256;
/** Half of the map's side, metres. The world spans -MAP_HALF..MAP_HALF. */
export const MAP_HALF = (MAP_N * MAP_STEP) / 2;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class WorldMap {
  readonly heights: Int16Array;
  readonly exposures: Uint8Array;

  constructor(data: ArrayBuffer) {
    this.heights = new Int16Array(data, 0, MAP_N * MAP_N);
    this.exposures = new Uint8Array(data, MAP_N * MAP_N * 2, EXPOSURE_N * EXPOSURE_N);
  }

  /** Height of the ground above the mean sea level; negative under water. */
  height(x: number, z: number): number {
    const u = clamp((x + MAP_HALF) / MAP_STEP - 0.5, 0, MAP_N - 1.001);
    const v = clamp((z + MAP_HALF) / MAP_STEP - 0.5, 0, MAP_N - 1.001);
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const h = this.heights, o = j * MAP_N + i;
    return 0.05 * ((h[o] * (1 - fu) + h[o + 1] * fu) * (1 - fv) + (h[o + MAP_N] * (1 - fu) + h[o + MAP_N + 1] * fu) * fv);
  }

  /** Share of the open-sea swell that gets here, 0..1. */
  exposure(x: number, z: number): number {
    const size = (MAP_HALF * 2) / EXPOSURE_N;
    const u = clamp((x + MAP_HALF) / size - 0.5, 0, EXPOSURE_N - 1.001);
    const v = clamp((z + MAP_HALF) / size - 0.5, 0, EXPOSURE_N - 1.001);
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const e = this.exposures, o = j * EXPOSURE_N + i;
    return ((e[o] * (1 - fu) + e[o + 1] * fu) * (1 - fv) + (e[o + EXPOSURE_N] * (1 - fu) + e[o + EXPOSURE_N + 1] * fu) * fv) / 255;
  }

  /** Uphill direction and steepness of the ground. */
  slope(x: number, z: number): { x: number; z: number } {
    const e = 6;
    return {
      x: (this.height(x + e, z) - this.height(x - e, z)) / (2 * e),
      z: (this.height(x, z + e) - this.height(x, z - e)) / (2 * e),
    };
  }
}

export async function loadWorldMap(url: string): Promise<WorldMap> {
  return new WorldMap(await readBinary(url));
}
