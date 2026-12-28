import * as THREE from 'three';
import { MAP_HALF, MAP_N, MAP_STEP, type WorldMap } from '../world/worldMap';
import type { OceanSimulation } from './oceanSimulation';
import { D_MAX, D_STEP, NET_I, NET_J, VARIANTS, XI_MIN, XI_STEP } from './profile';
import { MAX_WAVES } from './waveManager';
import { FOAM_LIFE, type Wave } from './waveSpawner';

/** The sea is divided into cells that list the waves (and foam trails) in them. */
export const CELLS = 96;
export const CELL_SIZE = (MAP_HALF * 2) / CELLS;
export const PER_CELL = 12;
/** Four waves to a texel: so many squares of cells lie side by side in the texture. */
const PAGES = PER_CELL / 4;
export const TEXELS = 6;
const NONE = 255;

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
export const AMBIENT = 10;

/** Shared constants, generated so that TS and GLSL cannot drift apart. */
export const SURFACE_DEFINES = [
  `#define AMBIENT ${AMBIENT}`,
  `#define NET_I ${NET_I}`,
  `#define NET_J ${NET_J}`,
  `#define XI_MIN (${f(XI_MIN)})`,
  `#define XI_STEP ${f(XI_STEP)}`,
  `#define D_MAX ${f(D_MAX)}`,
  `#define D_STEP ${f(D_STEP)}`,
  `#define MAP_HALF ${f(MAP_HALF)}`,
  `#define CELLS ${CELLS}`,
  `#define PAGES ${PAGES}`,
  `#define CELL_SIZE ${f(CELL_SIZE)}`,
  `#define FOAM_LIFE ${f(FOAM_LIFE)}`,
  '',
].join('\n');

export interface SurfaceUniforms {
  [name: string]: THREE.IUniform;
  uNet: THREE.IUniform<THREE.DataTexture>;
  /** R = ground height, G = exposure to the swell. */
  uWorld: THREE.IUniform<THREE.DataTexture>;
  uWaves: THREE.IUniform<THREE.DataTexture>;
  uCells: THREE.IUniform<THREE.DataTexture>;
  /** kx, kz, amplitude, phase; long waves have a negative steepness mark in uAmbientB.y */
  uAmbient: THREE.IUniform<THREE.Vector4[]>;
  /** steepness, 1 for long waves */
  uAmbientB: THREE.IUniform<THREE.Vector2[]>;
  uSeaTime: THREE.IUniform<number>;
}

export function createWorldTexture(map: WorldMap): THREE.DataTexture {
  const half = THREE.DataUtils.toHalfFloat;
  const data = new Uint16Array(MAP_N * MAP_N * 2);
  for (let j = 0; j < MAP_N; j++) {
    for (let i = 0; i < MAP_N; i++) {
      const o = j * MAP_N + i;
      data[o * 2] = half(map.heights[o] * 0.05);
      data[o * 2 + 1] = half(map.exposure((i + 0.5) * MAP_STEP - MAP_HALF, (j + 0.5) * MAP_STEP - MAP_HALF));
    }
  }
  const tex = new THREE.DataTexture(data, MAP_N, MAP_N, THREE.RGFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createSurfaceUniforms(sea: OceanSimulation): SurfaceUniforms {
  const net = new THREE.DataTexture(sea.net, NET_I, NET_J * VARIANTS, THREE.RGFormat, THREE.FloatType);
  net.needsUpdate = true;
  const waves = new THREE.DataTexture(new Float32Array(TEXELS * MAX_WAVES * 4), TEXELS, MAX_WAVES, THREE.RGBAFormat, THREE.FloatType);
  const cells = new THREE.DataTexture(new Uint8Array(CELLS * PAGES * CELLS * 4), CELLS * PAGES, CELLS, THREE.RGBAFormat);
  return {
    uNet: { value: net },
    uWorld: { value: createWorldTexture(sea.map) },
    uWaves: { value: waves },
    uCells: { value: cells },
    uAmbient: { value: Array.from({ length: AMBIENT }, () => new THREE.Vector4()) },
    uAmbientB: { value: Array.from({ length: AMBIENT }, () => new THREE.Vector2()) },
    uSeaTime: { value: 0 },
  };
}

const TAU = Math.PI * 2;
const mod = (a: number, n: number) => ((a % n) + n) % n;
const counts = new Uint8Array(CELLS * CELLS);
/** Seconds for which the list of waves in each cell stays good. */
const KEEP = 0.12;
/** Which waves the cells of a set of uniforms were filled with, and when. */
const filled = new WeakMap<SurfaceUniforms, { time: number; waves: Wave[] }>();

/** Uploads the state of the sea at the time set by `sea.setTime`. */
export function updateSurfaceUniforms(u: SurfaceUniforms, sea: OceanSimulation): void {
  const t = sea.time;
  // The lumps of the whitewater use the time itself; keep it small enough for a float.
  u.uSeaTime.value = t;
  sea.ambient.forEach((a, i) => {
    if (i >= AMBIENT) return;
    u.uAmbient.value[i].set(a.kx, a.kz, a.amplitude * sea.rough, mod(a.phase - a.omega * t, TAU));
    u.uAmbientB.value[i].set(a.steep, a.long ? 1 : 0);
  });

  const data = u.uWaves.value.image.data as unknown as Float32Array, { states } = sea.waves;
  for (let i = 0; i < states.length; i++) {
    const s = states[i], w = s.wave;
    let o = i * TEXELS * 4;
    data[o++] = s.x; data[o++] = s.z; data[o++] = w.dirX; data[o++] = w.dirZ;
    // The sign tells the picture that this wave leaves no foam and needs no look.
    data[o++] = w.height; data[o++] = s.amp; data[o++] = w.halfWidth; data[o++] = (Math.abs(w.bend) * w.halfWidth * w.halfWidth + w.wobble + 0.01) * (s.since > 0 && w.reachLeft >= 0 && w.height > 0.6 ? 1 : -1);
    data[o++] = w.peak; data[o++] = s.since; data[o++] = w.peelLeft; data[o++] = w.peelRight;
    data[o++] = w.bend; data[o++] = w.phase; data[o++] = w.reachLeft; data[o++] = w.reachRight;
    data[o++] = w.variant; data[o++] = w.wobble; data[o++] = w.spent - w.breakTime; data[o++] = 0;
    data[o++] = w.speed; data[o++] = 0; data[o++] = 0; data[o] = 0;
  }
  u.uWaves.value.needsUpdate = true;

  const known = filled.get(u);
  if (known && Math.abs(t - known.time) < KEEP && known.waves.length === states.length && states.every((s, i) => s.wave === known.waves[i])) return;
  filled.set(u, { time: t, waves: states.map((s) => s.wave) });
  const cells = u.uCells.value.image.data as unknown as Uint8Array;
  cells.fill(NONE);
  counts.fill(0);
  // Real waves claim their cells first, trails of foam take what is left.
  const mark = (index: number, foam: boolean) => {
    const s = sea.waves.states[index], w = s.wave, H = w.height;
    // It runs on until the cells are filled again.
    const slack = Math.abs(w.bend) * w.halfWidth * w.halfWidth + w.wobble + w.speed * KEEP;
    const front = foam ? -5.9 * H - slack : 3.9 * H + slack;
    const back = foam ? -w.speed * FOAM_LIFE - slack : -5.9 * H - slack;
    if (foam && (s.since < 0 || w.reachLeft < 0)) return;
    const mid = (front + back) / 2, half = (front - back) / 2;
    const pad = (CELL_SIZE / 2) * (Math.abs(w.dirX) + Math.abs(w.dirZ));
    const cx = s.x + w.dirX * mid, cz = s.z + w.dirZ * mid;
    const ex = Math.abs(w.dirX) * half + Math.abs(w.dirZ) * w.halfWidth, ez = Math.abs(w.dirZ) * half + Math.abs(w.dirX) * w.halfWidth;
    const cell = (v: number) => Math.floor((v + MAP_HALF) / CELL_SIZE);
    const i0 = Math.max(0, cell(cx - ex)), i1 = Math.min(CELLS - 1, cell(cx + ex));
    const j0 = Math.max(0, cell(cz - ez)), j1 = Math.min(CELLS - 1, cell(cz + ez));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * CELL_SIZE - MAP_HALF - cx, dz = (j + 0.5) * CELL_SIZE - MAP_HALF - cz;
        if (Math.abs(dx * w.dirX + dz * w.dirZ) > half + pad || Math.abs(dx * w.dirZ - dz * w.dirX) > w.halfWidth + pad) continue;
        const c = j * CELLS + i, n = counts[c];
        if (n >= PER_CELL) continue;
        const o = (j * CELLS * PAGES + (n >> 2) * CELLS + i) * 4;
        let known = false;
        for (let k = 0; k < n; k++) if (cells[(j * CELLS * PAGES + (k >> 2) * CELLS + i) * 4 + (k & 3)] === index) known = true;
        if (known) continue;
        cells[o + (n & 3)] = index;
        counts[c]++;
      }
    }
  };
  const order = sea.waves.states.map((_, i) => i).sort((a, b) => sea.waves.states[b].amp - sea.waves.states[a].amp);
  for (const i of order) if (sea.waves.states[i].amp >= 0.002) mark(i, false);
  for (const i of order.sort((a, b) => sea.waves.states[a].since - sea.waves.states[b].since)) mark(i, true);
  u.uCells.value.needsUpdate = true;
}
