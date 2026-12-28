import { addScaled, clamp, cross, dot, length, normalize, scale, sub, tangential, v3 } from '../core/vec';
import { GRAVITY, type OceanSimulation, type SurfaceSample, type Vec3 } from '../ocean/oceanSimulation';
import type { PlayerConfig } from './config';

/** Rotates `a` about the unit axis `k`. */
export function rotate(a: Vec3, k: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  return addScaled(addScaled(scale(a, c), cross(k, a), s), k, dot(k, a) * (1 - c));
}

/** Direction and speed the board should get relative to the water, and how hard it may work for it. */
export interface Drive {
  /** Wanted course over the water; need not lie in the surface. Null = keep the course. */
  course: Vec3 | null;
  /** Wanted speed through the water, m/s. */
  speed: number;
  /** Largest acceleration by the rider's own work and by braking, m/s². */
  push: number;
  brake: number;
  /** Turning: rad/s, and the sideways acceleration the rail can hold. */
  turnRate: number;
  turnAccel: number;
  drag: number;
  grip: number;
}

/**
 * A board on the moving sea.
 *
 * It is a point with a world velocity that is pulled down by gravity, carried by
 * the surface under it and slowed by the water it runs over. Its place is kept
 * in rest coordinates, so it is always exactly on the surface, even inside a
 * barrel. Everything that surfing needs follows from that: a wave lifts a board
 * that is too slow and rolls on, and takes along one that is fast enough.
 */
export class SurfPhysics {
  /** Rest coordinates of the board. */
  x = 0;
  z = 0;
  velocity: Vec3 = v3();
  forward: Vec3 = v3(0, 0, 1);
  surface!: SurfaceSample;
  /** Speed through the water. */
  waterSpeed = 0;
  /** Turning speed of the last step, rad/s, positive to the left seen from above. */
  turning = 0;
  /** Speed at which the surface came up against the board, m/s: slams and landings. */
  impact = 0;
  /** Speed with which the board would leave the water, m/s; positive when it flies off. */
  lift = 0;

  constructor(private readonly sea: OceanSimulation, private readonly config: PlayerConfig) {}

  place(x: number, z: number, forward: Vec3): void {
    this.x = x;
    this.z = z;
    this.surface = this.sea.sample(x, z);
    this.velocity = { ...this.surface.velocity };
    this.forward = normalize(tangential(forward, this.surface.normal));
  }

  get position(): Vec3 {
    return this.surface.position;
  }

  /** Moves the board by `dt`. The sea must already be at the new time. */
  step(drive: Drive, dt: number): void {
    const before = this.surface;
    // Free fall first; the water then gives back what it does not let through.
    let v = addScaled(this.velocity, v3(0, -GRAVITY, 0), dt);
    this.advance(sub(this.velocity, before.velocity), dt);
    const s = this.surface, n = s.normal;
    const gap = dot(sub(v, s.velocity), n);
    this.lift = gap;
    this.impact = Math.max(0, -gap - GRAVITY * dt * 1.5) / 1;
    v = addScaled(v, n, -gap);

    // Motion relative to the water, in the plane of the surface.
    let run = tangential(sub(v, s.velocity), n);
    let nose = normalize(tangential(this.forward, n));
    let speed = length(run);

    // Steering turns the nose; the rail then turns the motion after it.
    const old = nose;
    if (drive.course) {
      const want = tangential(drive.course, n);
      if (length(want) > 1e-3) {
        const w = normalize(want);
        const angle = Math.atan2(dot(cross(nose, w), n), dot(nose, w));
        const most = Math.min(drive.turnRate, drive.turnAccel / Math.max(speed, 1)) * dt;
        nose = rotate(nose, n, clamp(angle * (1 - Math.exp(-9 * dt)) * 1.6, -most, most));
      }
    }
    this.turning = Math.atan2(dot(cross(old, nose), n), dot(old, nose)) / dt;

    let ahead = dot(run, nose);
    let side = addScaled(run, nose, -ahead);
    const slip = length(side);
    const kept = Math.exp(-drive.grip * dt);
    // What the rail takes from the sideways motion goes into the new course, minus a loss.
    const total = Math.hypot(ahead, slip);
    side = scale(side, kept);
    const rest = Math.sqrt(Math.max(0, total * total - (slip * kept) ** 2));
    ahead = ahead < 0 && slip < Math.abs(ahead) ? ahead * Math.exp(-2.5 * dt) : rest - (rest - Math.max(ahead, 0)) * this.config.carveLoss * 2;

    // Drag, then the rider's own work towards the wanted speed.
    ahead -= clamp((this.config.dragLinear * ahead + this.config.dragSquare * ahead * Math.abs(ahead)) * drive.drag, -40, 40) * dt;
    ahead += clamp((drive.speed - ahead) * 2.2, -drive.brake, drive.push) * dt;
    run = addScaled(side, nose, ahead);
    speed = length(run);
    this.waterSpeed = speed;
    this.forward = nose;
    this.velocity = addScaled(s.velocity, run, 1);
  }

  /** Moves the rest coordinates by a velocity relative to the water. */
  private advance(run: Vec3, dt: number): void {
    const a = this.surface.tangentX, b = this.surface.tangentZ;
    const aa = dot(a, a), bb = dot(b, b), ab = dot(a, b), ra = dot(run, a), rb = dot(run, b);
    const det = Math.max(aa * bb - ab * ab, 0.02);
    const limit = 40;
    this.x += clamp((ra * bb - rb * ab) / det, -limit, limit) * dt;
    this.z += clamp((rb * aa - ra * ab) / det, -limit, limit) * dt;
    this.surface = this.sea.sample(this.x, this.z);
  }

  /** Re-reads the surface without moving, after the rest coordinates were changed. */
  settle(): void {
    this.surface = this.sea.sample(this.x, this.z);
    this.forward = normalize(tangential(this.forward, this.surface.normal));
  }
}
