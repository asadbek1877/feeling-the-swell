import * as THREE from 'three';
import { D_MAX, D_STEP, NET_I, NET_J, XI_MIN, XI_STEP } from './profile';
import { GRAVITY, type WaveField, type WaveState } from './waveField';

/** Waves the mesh covers at once, sea side to shore side. */
export const BLOCKS = 9;
export const RIPPLES = 6;

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** Shared constants, generated so that TS and GLSL cannot drift apart. */
export const SURFACE_DEFINES = [
  `#define BLOCKS ${BLOCKS}`,
  `#define RIPPLES ${RIPPLES}`,
  `#define NET_I ${NET_I}`,
  `#define NET_J ${NET_J}`,
  `#define XI_MIN (${f(XI_MIN)})`,
  `#define XI_STEP ${f(XI_STEP)}`,
  `#define D_MAX ${f(D_MAX)}`,
  `#define D_STEP ${f(D_STEP)}`,
  '',
].join('\n');

const TAU = Math.PI * 2;
const mod = (a: number, n: number) => ((a % n) + n) % n;

export interface SurfaceUniforms {
  [name: string]: THREE.IUniform;
  uNet: THREE.IUniform<THREE.DataTexture>;
  uWaveHeight: THREE.IUniform<number>;
  uCrestVariation: THREE.IUniform<number>;
  uCrestWobble: THREE.IUniform<number>;
  uPeakK: THREE.IUniform<number>;
  uWaveA: THREE.IUniform<THREE.Vector4[]>;
  uWaveB: THREE.IUniform<THREE.Vector4[]>;
  uRipple: THREE.IUniform<THREE.Vector4[]>;
}

export function createSurfaceUniforms(field: WaveField): SurfaceUniforms {
  const net = new THREE.DataTexture(field.net, NET_I, NET_J, THREE.RGFormat, THREE.FloatType);
  net.needsUpdate = true;
  const vectors = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
  return {
    uNet: { value: net },
    uWaveHeight: { value: 1 },
    uCrestVariation: { value: 0 },
    uCrestWobble: { value: 0 },
    uPeakK: { value: 1 },
    uWaveA: { value: vectors(BLOCKS) },
    uWaveB: { value: vectors(BLOCKS) },
    uRipple: { value: vectors(RIPPLES) },
  };
}

const wave = {} as WaveState;

/** Fills uniforms so block i shows wave `firstWave - i` (sea side first). */
export function updateSurfaceUniforms(
  u: SurfaceUniforms,
  field: WaveField,
  t: number,
  originX: number,
  firstWave: number,
): void {
  const c = field.config;
  u.uWaveHeight.value = c.waveHeight;
  u.uCrestVariation.value = c.crestVariation;
  u.uCrestWobble.value = c.crestWobble;
  u.uPeakK.value = TAU / c.peakSpacing;
  for (let i = 0; i < BLOCKS; i++) {
    field.wave(firstWave - i, t, wave);
    u.uWaveA.value[i].set(wave.z, mod(wave.peakX - originX, c.peakSpacing), wave.front, wave.growth);
    u.uWaveB.value[i].set(
      mod(originX * 0.017 + wave.crestPhase, TAU),
      mod(originX * 0.043 + wave.crestPhase * 2, TAU),
      0,
      0,
    );
  }
  for (let i = 0; i < RIPPLES; i++) {
    const r = c.ripples[i];
    const k = TAU / r.length;
    const kx = Math.sin(r.angle) * k;
    const kz = Math.cos(r.angle) * k;
    const phase = mod(kx * originX - Math.sqrt(GRAVITY * k) * t + r.phase, TAU);
    u.uRipple.value[i].set(kx, kz, r.amplitude * c.rippleScale, phase);
  }
}
