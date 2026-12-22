import { hash01 } from '../core/random';
import type { OceanConfig } from './config';
import { buildProfileNet, evalProfile } from './profile';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** State of one travelling wave at a moment in time. */
export interface WaveState {
  index: number;
  /** World Z of the rest centre. */
  z: number;
  /** World X of its nearest peak, 0..peakSpacing. */
  peakX: number;
  /** How far the break has run from the peak, metres. Negative = not started. */
  front: number;
  /** Height multiplier from shoaling, 0..~1.1. */
  growth: number;
  /** Phase of the variation along the crest. */
  crestPhase: number;
}

export interface SurfaceSample {
  position: Vec3;
  normal: Vec3;
  /** Surface tangents: change of position per metre of rest x and rest q. */
  tangentX: Vec3;
  tangentQ: Vec3;
  /** Velocity of the water at this material point. */
  velocity: Vec3;
  /** Distance to the breaking front, wave heights. */
  breakDistance: number;
  /** Rest position across the wave, wave heights. */
  xi: number;
  waveIndex: number;
}

export interface Clearance {
  distance: number;
  outY: number;
  outZ: number;
  /** Rest coordinate of the nearest water. */
  q: number;
}

export const GRAVITY = 9.81;
export const NORMAL_EPS = 0.1;
/** Shift of a wave block so the longer back slope fits. Fraction of spacing. */
export const BLOCK_SHIFT = 0.07;
const PEAK_ROUNDING = 0.995;

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The ocean surface as a function of rest coordinates (x, q) and time.
 *
 * Rest coordinates name a material point on the still sea. The surface may fold
 * over itself in world space (inside a barrel) yet stays single-valued here, so
 * physics never has to guess which layer of water it is on.
 *
 * `shaders/surface.glsl` mirrors `displace`; keep both in step (parity test).
 */
export class WaveField {
  readonly net = buildProfileNet();
  private readonly tmp: [number, number] = [0, 0];

  constructor(public config: OceanConfig) {}

  waveIndexAt(q: number, t: number): number {
    const { waveSpacing: s, waveSpeed: c } = this.config;
    // Block k covers w in [-s*(0.5+shift), s*(0.5-shift)) around its centre.
    return Math.floor((c * t - q) / s + 0.5 - BLOCK_SHIFT);
  }

  wave(index: number, t: number, out: WaveState = {} as WaveState): WaveState {
    const c = this.config;
    const z = c.waveSpeed * t - index * c.waveSpacing;
    out.index = index;
    out.z = z;
    out.peakX = hash01(index + 101) * c.peakSpacing;
    out.front = ((z - c.breakStartZ) / c.waveSpeed) * c.peelSpeed;
    const build = 0.25 + 0.75 * smoothstep(-700, c.breakStartZ, z);
    const fade = 1 - smoothstep(c.shoreZ - 130, c.shoreZ, z);
    out.growth = build * fade * (0.92 + 0.16 * hash01(index + 977));
    out.crestPhase = hash01(index + 31) * Math.PI * 2;
    return out;
  }

  /** Distance to the breaking front in wave heights. */
  breakDistance(x: number, w: WaveState): number {
    const c = this.config;
    const k = (2 * Math.PI) / c.peakSpacing;
    const dist = Math.acos(PEAK_ROUNDING * Math.cos(k * (x - w.peakX))) / k;
    return (dist - w.front) / c.waveHeight;
  }

  crestOffset(x: number, w: WaveState): number {
    return this.config.crestWobble * Math.sin(x * 0.017 + w.crestPhase);
  }

  displace(x: number, q: number, t: number, w: WaveState, out: Vec3): Vec3 {
    const c = this.config;
    const H = c.waveHeight;
    const amp = H * w.growth * (1 + c.crestVariation * Math.sin(x * 0.043 + w.crestPhase * 2));
    const xi = (q - w.z - this.crestOffset(x, w)) / H;
    evalProfile(this.net, xi, this.breakDistance(x, w), this.tmp);
    out.x = x;
    out.y = this.tmp[1] * amp;
    out.z = q + this.tmp[0] * amp;
    for (const r of c.ripples) {
      const k = (2 * Math.PI) / r.length;
      const a = r.amplitude * c.rippleScale;
      const kx = Math.sin(r.angle) * k;
      const kz = Math.cos(r.angle) * k;
      out.y += a * Math.sin(kx * x + kz * q - Math.sqrt(GRAVITY * k) * t + r.phase);
    }
    return out;
  }

  sample(x: number, q: number, t: number): SurfaceSample {
    const w = this.wave(this.waveIndexAt(q, t), t);
    const p = this.displace(x, q, t, w, { x: 0, y: 0, z: 0 });
    const px = this.displace(x + NORMAL_EPS, q, t, w, { x: 0, y: 0, z: 0 });
    const pq = this.displace(x, q + NORMAL_EPS, t, w, { x: 0, y: 0, z: 0 });
    const ax = px.x - p.x, ay = px.y - p.y, az = px.z - p.z;
    const bx = pq.x - p.x, by = pq.y - p.y, bz = pq.z - p.z;
    // d/dq x d/dx points out of the water.
    const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
    const l = 1 / Math.hypot(nx, ny, nz);
    const dt = 1 / 240;
    const later = this.displace(x, q, t + dt, this.wave(w.index, t + dt), { x: 0, y: 0, z: 0 });
    return {
      position: p,
      normal: { x: nx * l, y: ny * l, z: nz * l },
      tangentX: { x: ax / NORMAL_EPS, y: ay / NORMAL_EPS, z: az / NORMAL_EPS },
      tangentQ: { x: bx / NORMAL_EPS, y: by / NORMAL_EPS, z: bz / NORMAL_EPS },
      velocity: { x: (later.x - p.x) / dt, y: (later.y - p.y) / dt, z: (later.z - p.z) / dt },
      breakDistance: this.breakDistance(x, w),
      xi: (q - w.z - this.crestOffset(x, w)) / this.config.waveHeight,
      waveIndex: w.index,
    };
  }

  /** Rest coordinate q for a given place on a wave. */
  restZ(x: number, waveIndex: number, xi: number, t: number): number {
    const w = this.wave(waveIndex, t);
    return w.z + this.crestOffset(x, w) + xi * this.config.waveHeight;
  }

  /**
   * Signed distance from a world point to the water, positive in the air, with
   * the direction that leads out of the water. Searches the slice at `x`, which
   * is accurate because waves change slowly along the crest.
   */
  clearance(x: number, y: number, z: number, t: number): Clearance {
    const p = { x: 0, y: 0, z: 0 };
    const w = {} as WaveState;
    const reach = this.config.waveHeight * 2;
    const at = (q: number) => {
      this.wave(this.waveIndexAt(q, t), t, w);
      this.displace(x, q, t, w, p);
      return (p.y - y) ** 2 + (p.z - z) ** 2;
    };
    let best = z, bestD = Infinity;
    const scan = (from: number, to: number, step: number) => {
      for (let q = from; q <= to; q += step) {
        const d = at(q);
        if (d < bestD) { bestD = d; best = q; }
      }
    };
    scan(z - reach, z + reach, 1);
    scan(best - 0.9, best + 0.9, 0.15);
    at(best - 0.05);
    const ay = p.y, az = p.z;
    at(best + 0.05);
    const len = Math.hypot(p.y - ay, p.z - az) || 1;
    // Outward normal of the slice: tangent (towards shore) turned to the air side.
    const outY = (p.z - az) / len, outZ = -(p.y - ay) / len;
    at(best);
    const side = (y - p.y) * outY + (z - p.z) * outZ;
    return { distance: Math.sqrt(bestD) * Math.sign(side || 1), outY, outZ, q: best };
  }
}
