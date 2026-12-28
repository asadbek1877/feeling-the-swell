import { MAP_HALF, type WorldMap } from '../world/worldMap';
import type { OceanConfig } from './config';
import { buildProfileNet, evalProfile } from './profile';
import { WaveManager, type WaveState } from './waveManager';
import type { WaveSpawner } from './waveSpawner';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SurfaceSample {
  position: Vec3;
  normal: Vec3;
  /** Change of position per metre of rest x and rest z. */
  tangentX: Vec3;
  tangentZ: Vec3;
  /** Velocity of the surface at this material point. */
  velocity: Vec3;
  /** The wave that rules here, if any, and where on it the point is. */
  wave: WaveState | null;
  /** Rest position across the wave in wave heights: negative at the back, 1 on the face. */
  xi: number;
  /** Distance to the breaking front along the crest, in wave heights; negative = broken. */
  breakDistance: number;
  /** Position along the crest, metres from its middle. */
  along: number;
  /** -1 or 1: the direction along the crest in which the unbroken face lies. */
  open: -1 | 1;
  /** Local height of the wave, metres. */
  height: number;
  /** Whitewater, 0..1 */
  white: number;
}

export const GRAVITY = 9.81;
const TAU = Math.PI * 2;

export interface AmbientWave {
  kx: number;
  kz: number;
  amplitude: number;
  omega: number;
  phase: number;
  /** Horizontal share of the motion; makes crests sharper than troughs. */
  steep: number;
  /** The same as a vector in the direction of travel. */
  steepX: number;
  steepZ: number;
  long: boolean;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function ambientWaves(c: OceanConfig): AmbientWave[] {
  return c.components.map((s, i) => {
    const k = TAU / s.length, a = (s.angle * Math.PI) / 180;
    const long = s.length > 20;
    return {
      kx: Math.sin(a) * k,
      kz: Math.cos(a) * k,
      amplitude: s.amplitude * (long ? c.swellScale : c.chopScale),
      omega: Math.sqrt(GRAVITY * k),
      phase: i * 2.39996,
      steep: 0.75,
      steepX: Math.sin(a) * 0.75,
      steepZ: Math.cos(a) * 0.75,
      long,
    };
  });
}

/** Waves lose their height where the water gets shallow, and end on the beach. */
export const depthMask = (ground: number) => smooth(0.05, -2.6, ground);

const EMPTY = { x: 0, y: 0, z: 0 };
/** Side of the squares that remember which waves reach into them, metres. */
const AREA = 96;
const AREAS = Math.ceil((MAP_HALF * 2) / AREA) + 2;

/**
 * The sea surface as a function of rest coordinates (x, z) and time.
 *
 * Rest coordinates name a material point on the still sea. The surface may fold
 * over itself in world space (inside a barrel) yet stays single-valued here, so
 * physics never has to guess which layer of water it is on. The surface is the
 * sum of the open-sea swell and of the separate waves from the WaveManager.
 *
 * `shaders/surface.glsl` mirrors `evaluate`; keep both in step (parity test).
 */
export class OceanSimulation {
  readonly net = buildProfileNet();
  readonly waves: WaveManager;
  ambient: AmbientWave[];
  time = 0;
  /** Height of the open sea between the waves: 1 on a usual day, more in a storm. */
  rough = 1;
  private readonly f = new Float64Array(6);
  /** Position, d/dx, d/dz, d/dt; three numbers each. */
  private readonly r = new Float64Array(12);
  private hit = { wave: null as WaveState | null, xi: 0, d: 99, s: 0, height: 0, white: 0, open: 1 as -1 | 1 };

  constructor(
    readonly map: WorldMap,
    public config: OceanConfig,
    spawner: WaveSpawner,
    private readonly roughAt: (t: number) => number = () => 1,
  ) {
    this.waves = new WaveManager(spawner);
    this.ambient = ambientWaves(config);
  }

  /** Call after a change of `config`. */
  refresh(): void {
    this.ambient = ambientWaves(this.config);
  }

  /** Moves the whole sea to time `t`. */
  setTime(t: number): void {
    this.time = t;
    this.rough = this.roughAt(t);
    this.waves.update(t);
    this.moment++;
  }

  private moment = 1;
  private readonly areaMoment = new Uint32Array(AREAS * AREAS);
  private readonly areaWaves: WaveState[][] = [];

  /** Waves that can lift the water near a rest point; worked out once per moment for each square of the sea. */
  private wavesAt(x: number, z: number): WaveState[] {
    const i = Math.min(AREAS - 1, Math.max(0, Math.floor((x + MAP_HALF) / AREA) + 1)), j = Math.min(AREAS - 1, Math.max(0, Math.floor((z + MAP_HALF) / AREA) + 1)), k = j * AREAS + i;
    const list = (this.areaWaves[k] ??= []);
    if (this.areaMoment[k] === this.moment) return list;
    this.areaMoment[k] = this.moment;
    list.length = 0;
    const cx = (i - 0.5) * AREA - MAP_HALF, cz = (j - 0.5) * AREA - MAP_HALF;
    // Points beyond the map share the squares of its edge.
    const pad = i === 0 || j === 0 || i === AREAS - 1 || j === AREAS - 1 ? 1e4 : AREA * 0.71;
    for (const w of this.waves.states) {
      if (w.amp < 0.002) continue;
      const v = w.wave, dx = cx - w.x, dz = cz - w.z;
      if (Math.abs(dx * v.dirZ - dz * v.dirX) > v.halfWidth + pad) continue;
      const u = dx * v.dirX + dz * v.dirZ, slack = Math.abs(v.bend) * v.halfWidth * v.halfWidth + v.wobble + pad;
      if (u > -5.9 * v.height - slack && u < 3.9 * v.height + slack) list.push(w);
    }
    return list;
  }

  /** Fills `r` and `hit` for one rest point. */
  private evaluate(x: number, z: number, full: boolean): void {
    const r = this.r, hit = this.hit, t = this.time;
    r[0] = x; r[1] = 0; r[2] = z;
    r[3] = 1; r[4] = 0; r[5] = 0;
    r[6] = 0; r[7] = 0; r[8] = 1;
    r[9] = 0; r[10] = 0; r[11] = 0;
    hit.wave = null; hit.xi = 9; hit.d = 99; hit.s = 0; hit.height = 0; hit.white = 0;
    const mask = depthMask(this.map.height(x, z));
    const open = this.map.exposure(x, z);
    const swell = this.rough * mask * (0.12 + 0.88 * open), chop = this.rough * mask * (0.45 + 0.55 * open);
    for (const a of this.ambient) {
      const A = a.amplitude * (a.long ? swell : chop);
      const p = a.kx * x + a.kz * z - a.omega * t + a.phase;
      const sin = Math.sin(p) * A, cos = Math.cos(p) * A;
      const hx = a.steepX, hz = a.steepZ;
      r[0] += hx * cos; r[1] += sin; r[2] += hz * cos;
      if (!full) continue;
      r[3] -= hx * sin * a.kx; r[4] += cos * a.kx; r[5] -= hz * sin * a.kx;
      r[6] -= hx * sin * a.kz; r[7] += cos * a.kz; r[8] -= hz * sin * a.kz;
      r[9] += hx * sin * a.omega; r[10] -= cos * a.omega; r[11] += hz * sin * a.omega;
    }
    let best = 0;
    for (const w of this.wavesAt(x, z)) {
      const v = w.wave, H = v.height;
      const dx = x - w.x, dz = z - w.z;
      const s = dx * v.dirZ - dz * v.dirX;
      const along = Math.abs(s) / v.halfWidth;
      if (along >= 1) continue;
      const angle = s * 0.017 + v.phase;
      const u = dx * v.dirX + dz * v.dirZ - v.bend * s * s - v.wobble * Math.sin(angle);
      const xi = u / H;
      if (xi < -5.9 || xi > 3.9) continue;
      const xiS = -(2 * v.bend * s + 0.017 * v.wobble * Math.cos(angle)) / H;

      // Distance to the break, see the notes in surface.glsl.
      const a = s - v.peak, round = 1.2 * H;
      const R = Math.sqrt(a * a + round * round);
      const e = Math.min(1, Math.max(0, a / (4 * H) + 0.5));
      const side = e * e * (3 - 2 * e), sideS = (6 * e * (1 - e)) / (4 * H);
      const peel = v.peelLeft + (v.peelRight - v.peelLeft) * side;
      const d1 = (R - round - peel * w.since) / H;
      const d2 = (R - round - v.reachLeft - (v.reachRight - v.reachLeft) * side) / H;
      const m = Math.min(1, Math.max(0, 0.5 + (0.5 * (d1 - d2)) / 1.2));
      const d = d2 + (d1 - d2) * m + 1.2 * m * (1 - m);
      const dS = (a / R - ((v.peelRight - v.peelLeft) * w.since * m + (v.reachRight - v.reachLeft) * (1 - m)) * sideS) / H;
      const dT = (-peel * m) / H;

      const n = Math.min(1, Math.max(0, (1 - along) / 0.45));
      const env = n * n * (3 - 2 * n);
      const envS = (-Math.sign(s) * 6 * n * (1 - n)) / (0.45 * v.halfWidth);
      const vary = 1 + 0.08 * Math.sin(s * 0.043 + v.phase * 2);
      const A = w.amp * mask * env * vary;
      const AS = w.amp * mask * (envS * vary + env * 0.08 * 0.043 * Math.cos(s * 0.043 + v.phase * 2));
      const f = this.f;
      evalProfile(this.net, v.variant, xi, d, f);

      // Whitewater boils: lumps that move through the foam.
      const white = smooth(-2.6, -6.5, d) * smooth(-1.6, -0.2, xi) * (1 - smooth(1.4, 2.2, xi));
      const lump = white * Math.min(A, 3.5) * 0.07 * (Math.sin(s * 1.9 + u * 0.8 + t * 3.1) * Math.sin(u * 2.3 - t * 4.3) + 0.6 * Math.sin(s * 0.83 - t * 1.7) * Math.sin(u * 1.1 + s * 0.4));

      r[0] += v.dirX * f[0] * A; r[1] += f[1] * A + lump; r[2] += v.dirZ * f[0] * A;
      if (full) {
        const hu = (f[2] * A) / H, yu = (f[3] * A) / H;
        const hs = (f[2] * xiS + f[4] * dS) * A + f[0] * AS, ys = (f[3] * xiS + f[5] * dS) * A + f[1] * AS;
        // u grows by dir and s by (dirZ, -dirX) per metre of rest x and z.
        const hx = hu * v.dirX + hs * v.dirZ, hz = hu * v.dirZ - hs * v.dirX;
        r[3] += v.dirX * hx; r[4] += yu * v.dirX + ys * v.dirZ; r[5] += v.dirZ * hx;
        r[6] += v.dirX * hz; r[7] += yu * v.dirZ - ys * v.dirX; r[8] += v.dirZ * hz;
        const ht = -v.speed * hu + f[4] * dT * A;
        r[9] += v.dirX * ht; r[10] += -v.speed * yu + f[5] * dT * A; r[11] += v.dirZ * ht;
      }
      // The wave whose slope is felt most here is the one being ridden.
      const pull = A * (1 - smooth(1.2, 5, Math.abs(xi - 0.4)));
      if (pull > best) {
        best = pull;
        hit.wave = w; hit.xi = xi; hit.d = d; hit.s = s; hit.height = A; hit.open = a < 0 ? -1 : 1;
      }
      hit.white = Math.max(hit.white, white * Math.min(1, A / 0.5));
    }
  }

  /** Only the position; faster than `sample`. */
  displace(x: number, z: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    this.evaluate(x, z, false);
    out.x = this.r[0]; out.y = this.r[1]; out.z = this.r[2];
    return out;
  }

  sample(x: number, z: number): SurfaceSample {
    this.evaluate(x, z, true);
    const r = this.r, h = this.hit;
    // d/dz x d/dx points out of the water.
    const nx = r[7] * r[5] - r[8] * r[4], ny = r[8] * r[3] - r[6] * r[5], nz = r[6] * r[4] - r[7] * r[3];
    const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    return {
      position: { x: r[0], y: r[1], z: r[2] },
      normal: { x: nx * l, y: ny * l, z: nz * l },
      tangentX: { x: r[3], y: r[4], z: r[5] },
      tangentZ: { x: r[6], y: r[7], z: r[8] },
      velocity: { x: r[9], y: r[10], z: r[11] },
      wave: h.wave,
      xi: h.xi,
      breakDistance: h.d,
      along: h.s,
      open: h.open,
      height: h.height,
      white: h.white,
    };
  }

  /** Rest point of a place on a wave: `along` the crest (metres) and `xi` across it. */
  restOn(w: WaveState, along: number, xi: number): { x: number; z: number } {
    const v = w.wave;
    const u = xi * v.height + v.bend * along * along + v.wobble * Math.sin(along * 0.017 + v.phase);
    return { x: w.x + v.dirX * u + v.dirZ * along, z: w.z + v.dirZ * u - v.dirX * along };
  }

  /**
   * Rest point of the water nearest to a world point. `near` may name a rest
   * point close to it (from the step before), which makes the search local.
   */
  nearest(p: Vec3, near?: { x: number; z: number }): { x: number; z: number; distance: number; outX: number; outY: number; outZ: number } {
    // Where a wave may fold over, look along its direction of travel.
    let lead: WaveState | null = null, other: WaveState | null = null, most = 0, second = 0, dirX = 0, dirZ = 1, reach = 0;
    for (const w of this.wavesAt(p.x, p.z)) {
      const v = w.wave;
      const dx = p.x - w.x, dz = p.z - w.z;
      const s = dx * v.dirZ - dz * v.dirX;
      const u = dx * v.dirX + dz * v.dirZ;
      if (Math.abs(s) >= v.halfWidth || Math.abs(u) >= 5 * v.height + 20 || w.amp <= 0.3) continue;
      // Where waves cross, the one that stands here counts, not a higher one farther off.
      const felt = w.amp / (1 + (u / v.height) ** 2);
      if (felt > most) {
        other = lead;
        second = most;
        lead = w;
        most = felt;
      } else if (felt > second) {
        other = w;
        second = felt;
      }
    }
    const q = this.scratch;
    let bx = p.x, bz = p.z;
    if (lead) {
      dirX = lead.wave.dirX; dirZ = lead.wave.dirZ;
      reach = near ? 1.2 : lead.amp * 1.9;
      if (near) { bx = near.x; bz = near.z; }
      const coarse = near ? 0.3 : Math.max(0.35, lead.amp * 0.09);
      const ox = bx, oz = bz;
      let best = Infinity;
      const along = (ax: number, az: number) => {
        for (let r = -reach; r <= reach; r += coarse) {
          this.displace(ox + ax * r, oz + az * r, q);
          const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2;
          if (d < best) { best = d; bx = ox + ax * r; bz = oz + az * r; }
        }
      };
      along(dirX, dirZ);
      // Two waves at once push the water both ways.
      if (other && !near && second > 0.12 * most) {
        const v = other.wave, x = bx - ox, z = bz - oz;
        reach = Math.max(reach, other.amp * 1.9);
        along(v.dirX, v.dirZ);
        for (const r of [-0.7, 0.7, -1.5, 1.5]) {
          this.displace(ox + x + v.dirX * r * other.amp, oz + z + v.dirZ * r * other.amp, q);
          const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2;
          if (d < best) { best = d; bx = ox + x + v.dirX * r * other.amp; bz = oz + z + v.dirZ * r * other.amp; }
        }
      }
    }
    // Gauss-Newton: walk along the surface to the foot of the perpendicular.
    const out = { x: bx, z: bz, distance: Infinity, outX: 0, outY: 1, outZ: 0 };
    const limit = lead ? 0.6 : 3;
    let mx = 0, mz = 0;
    for (let i = 0; i < 7; i++) {
      this.evaluate(bx, bz, true);
      const r = this.r;
      const ex = p.x - r[0], ey = p.y - r[1], ez = p.z - r[2];
      const gap = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (gap > Math.abs(out.distance)) {
        // Overshot a bend of the surface: try half the way.
        mx /= 2; mz /= 2;
        bx = out.x + mx; bz = out.z + mz;
        if (Math.abs(mx) + Math.abs(mz) < 0.004) break;
        continue;
      }
      let nx = r[7] * r[5] - r[8] * r[4], ny = r[8] * r[3] - r[6] * r[5], nz = r[6] * r[4] - r[7] * r[3];
      const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      nx *= l; ny *= l; nz *= l;
      out.x = bx; out.z = bz; out.outX = nx; out.outY = ny; out.outZ = nz;
      out.distance = gap * Math.sign(ex * nx + ey * ny + ez * nz || 1);
      const aa = r[3] * r[3] + r[4] * r[4] + r[5] * r[5], bb = r[6] * r[6] + r[7] * r[7] + r[8] * r[8];
      const ab = r[3] * r[6] + r[4] * r[7] + r[5] * r[8];
      const ea = ex * r[3] + ey * r[4] + ez * r[5], eb = ex * r[6] + ey * r[7] + ez * r[8];
      const det = aa * bb - ab * ab;
      if (det < 1e-4) break;
      mx = Math.min(limit, Math.max(-limit, (ea * bb - eb * ab) / det));
      mz = Math.min(limit, Math.max(-limit, (eb * aa - ea * ab) / det));
      if (Math.abs(mx) + Math.abs(mz) < 0.004) break;
      bx += mx; bz += mz;
    }
    return out;
  }

  /** Height of the topmost water at a world position. */
  heightAt(x: number, z: number): number {
    let top = -Infinity;
    const q = this.scratch;
    // Start from both sides, since a pitching lip hides the face under it.
    for (const start of [0, 1]) {
      let rx = x, rz = z;
      if (start) {
        const w = this.hitAt(x, z);
        if (!w) break;
        rx -= w.wave.dirX * w.amp * 0.8;
        rz -= w.wave.dirZ * w.amp * 0.8;
      }
      for (let i = 0; i < 6; i++) {
        this.displace(rx, rz, q);
        rx += (x - q.x) * 0.8;
        rz += (z - q.z) * 0.8;
      }
      if (Math.hypot(q.x - x, q.z - z) < 1.5 || !start) top = Math.max(top, q.y);
    }
    return top;
  }

  private hitAt(x: number, z: number): WaveState | null {
    this.evaluate(x, z, false);
    return this.hit.wave;
  }

  private readonly scratch: Vec3 = { ...EMPTY };
}
