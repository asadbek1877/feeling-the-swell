import { addScaled, clamp, cross, dot, length, lerp, normalize, scale, sub, tangential, v3 } from '../core/vec';
import type { SurfaceSample, Vec3, WaveField } from '../ocean/waveField';
import type { SurferConfig } from './config';

export interface RideInput {
  /** -1..1, right positive */
  lean: number;
  /** -1 = brake, 1 = trim for speed */
  trim: number;
  /** Held to compress, released to push off the water */
  pump: boolean;
}

export type RideMode = 'ride' | 'recover';
export type RecoverReason = 'closeout' | 'zone' | 'missed' | 'manual';

/** Everything the renderer needs, interpolated between two physics steps. */
export interface SurferPose {
  position: Vec3;
  forward: Vec3;
  normal: Vec3;
  velocity: Vec3;
  lean: number;
  crouch: number;
}

const clonePose = (p: SurferPose): SurferPose => ({
  ...p,
  position: { ...p.position },
  forward: { ...p.forward },
  normal: { ...p.normal },
  velocity: { ...p.velocity },
});

/**
 * Board on the wave.
 *
 * The board lives in rest coordinates (x, q), so its place on the water is
 * always exact, even inside a barrel. Velocity is a world vector: gravity, rail
 * grip and drag act on it, the surface only removes the part that would push
 * the board through the water. Leaving the water is added in M3.
 */
export class SurferController {
  mode: RideMode = 'ride';
  lastRecover: RecoverReason | null = null;
  recoverCount = 0;
  recoverTimer = 0;
  x = 0;
  q = 0;
  /** Pump charge, 0..1 */
  charge = 0;
  lastBoost = 0;
  /** Which way the wave being ridden peels, -1 or 1 along X. */
  side: -1 | 1 = -1;
  surface!: SurfaceSample;
  pose: SurferPose = { position: v3(), forward: v3(-1), normal: v3(0, 1), velocity: v3(), lean: 0, crouch: 0 };
  previous: SurferPose = clonePose(this.pose);
  private cooldown = 0;
  /** Seconds spent off the face, where nothing pushes the board any more. */
  private offWave = 0;

  constructor(
    private readonly field: WaveField,
    public config: SurferConfig,
    t: number,
  ) {
    this.spawn(t);
  }

  get speed(): number {
    return length(this.pose.velocity);
  }

  /** Puts the board on a fresh wave, as near as possible to where it was. */
  spawn(t: number): void {
    const o = this.field.config;
    const c = this.config;
    const wave = this.field.wave(Math.floor((o.waveSpeed * t + 230) / o.waveSpacing), t);
    const offset = wave.front + c.spawnBreakDistance * o.waveHeight;
    const nearest = (side: number) => {
      const base = wave.peakX + side * offset;
      return base + Math.round((this.x - base) / o.peakSpacing) * o.peakSpacing;
    };
    this.x = nearest(this.side);
    this.q = this.field.restZ(this.x, wave.index, c.spawnXi, t);
    this.surface = this.field.sample(this.x, this.q, t);
    const n = this.surface.normal;
    this.pose.normal = { ...n };
    this.pose.forward = normalize(tangential(v3(this.side, -0.4, 0.15), n));
    this.pose.velocity = addScaled(scale(this.surface.velocity, 1), this.pose.forward, 14);
    this.pose.position = { ...this.surface.position };
    this.pose.lean = 0;
    this.pose.crouch = 0;
    this.charge = 0;
    this.cooldown = 0;
    this.offWave = 0;
    this.mode = 'ride';
    this.previous = clonePose(this.pose);
  }

  recover(reason: RecoverReason): void {
    if (this.mode === 'recover') return;
    this.mode = 'recover';
    this.lastRecover = reason;
    this.recoverCount++;
    this.recoverTimer = this.config.recoverTime;
  }

  /** Advances to time `t` (the end of the step). */
  step(input: RideInput, t: number, dt: number): void {
    this.previous = clonePose(this.pose);
    if (this.mode === 'recover') {
      this.recoverTimer -= dt;
      if (this.recoverTimer <= 0) {
        this.spawn(t);
        return;
      }
      this.move(scale(this.pose.velocity, Math.exp(-2 * dt)), t, dt);
      return;
    }
    this.ride(input, t, dt);
    const s = this.surface;
    if (this.q > this.config.zoneShoreZ || this.q < this.config.zoneSeaZ) this.recover('zone');
    else if (s.breakDistance < -4.6 && s.breakDistance > -7 && s.xi > 0.2 && s.xi < 1.3) this.recover('closeout');
    const off = s.xi < -1 || s.xi > 4.5 || s.breakDistance > 13;
    this.offWave = off ? this.offWave + dt : 0;
    if (this.offWave > this.config.missedTime) this.recover('missed');
  }

  private ride(input: RideInput, t: number, dt: number): void {
    const c = this.config;
    const s = this.surface;
    const n = s.normal;
    const pose = this.pose;
    const lean = clamp(input.lean, -1, 1);
    pose.lean += (lean - pose.lean) * (1 - Math.exp(-c.leanRate * dt));

    // Grip and drag act against moving water. Real water races up the face; the
    // board is only partly carried along so that holding a line stays easy.
    const u = s.velocity;
    const flow = addScaled(scale(n, dot(u, n)), tangential(u, n), c.waterCarry);
    let rel = tangential(sub(pose.velocity, flow), n);
    rel = addScaled(rel, tangential(v3(0, -c.gravity, 0), n), dt);

    // Carving: turn the board, then let the rail redirect the motion to it.
    const speedBefore = length(rel);
    let f = normalize(tangential(pose.forward, n));
    let rate = pose.lean * Math.min(c.turnRate, c.turnAccel / Math.max(speedBefore, 1));
    if (Math.abs(lean) < 0.1) rate += this.lineAssist(f, n);
    f = normalize(addScaled(f, cross(f, n), Math.tan(clamp(rate * dt, -0.2, 0.2))));
    const r = cross(f, n);
    let vf = dot(rel, f);
    let vs = dot(rel, r) * Math.exp(-c.grip * dt);
    const kept = Math.sqrt(Math.max(0, vf * vf + dot(rel, r) ** 2 - vs * vs));
    if (vf > 0) vf += (kept - vf) * c.carveKeep;

    // Forward forces.
    const trim = clamp(input.trim, -1, 1);
    const foam = clamp((-4.5 - s.breakDistance) / 2, 0, 1) * (s.xi > -1.5 && s.xi < 2 ? 1 : 0);
    let drag = c.drag * (trim > 0 ? 1 + (c.trimDragFactor - 1) * trim : 1);
    drag += c.leanDrag * pose.lean * pose.lean + c.foamDrag * foam + (trim < 0 ? -trim * c.brakeDrag : 0);
    // Far ahead of the break the wave has little push: the board slows down
    // until the breaking part catches up again.
    drag += c.shoulderDrag * clamp((s.breakDistance - 4) / 5, 0, 1);
    let accel = -drag * vf * Math.abs(vf);
    if (trim > 0) accel += c.trimThrust * trim;
    if (vf < c.cruiseSpeed && trim >= 0) accel += c.cruiseAccel * (1 - vf / c.cruiseSpeed);
    const pocket = clamp(1 - Math.abs(s.breakDistance - 1.6) / 2.4, 0, 1) * (s.xi > 0.3 && s.xi < 1.6 ? 1 : 0);
    accel += c.pocketAccel * pocket;
    vf += accel * dt;

    // Pump: compress low, release while the wave lifts you.
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (input.pump && this.cooldown === 0) {
      this.charge = Math.min(1, this.charge + dt / c.pumpChargeTime);
    } else if (this.charge > 0) {
      const lift = clamp(pose.velocity.y / 5, 0, 1);
      this.lastBoost = c.pumpBoost * this.charge * (0.15 + 0.85 * lift);
      vf += this.lastBoost;
      this.charge = 0;
      this.cooldown = c.pumpCooldown;
    }
    pose.crouch += (Math.max(this.charge, Math.abs(pose.lean) * 0.6) - pose.crouch) * (1 - Math.exp(-12 * dt));

    const size = Math.hypot(vf, vs);
    if (size > c.maxSpeed) {
      vf *= c.maxSpeed / size;
      vs *= c.maxSpeed / size;
    }
    let velocity = addScaled(addScaled(scale(f, vf), r, vs), flow, 1);

    // The lip leans over the rider: it sheds the board back down the face.
    if (s.xi > 0.15 && n.y < c.lipSlope) {
      const down = normalize(tangential(v3(0, -1, 0), n));
      velocity = addScaled(velocity, down, c.lipPush * clamp((c.lipSlope - n.y) / c.lipSlope, 0, 1.5) * dt);
    }
    pose.forward = f;
    this.move(velocity, t, dt);
  }

  /**
   * With hands off, the board settles on a line across the face instead of
   * drifting over the crest. Only while already riding along the wave.
   */
  private lineAssist(f: Vec3, n: Vec3): number {
    const c = this.config;
    const s = this.surface;
    if (s.xi < 0.3 || s.xi > 4.5 || s.breakDistance > 9 || s.breakDistance < -1 || Math.abs(f.x) < 0.5) return 0;
    const shoreward = (this.pose.velocity.z - this.field.config.waveSpeed) / this.field.config.waveHeight;
    const wanted = clamp((c.lineXi - s.xi) * 1.4 - shoreward * 2.2, -1, 1);
    return wanted * c.lineAssist * Math.sign(dot(cross(f, n), s.tangentQ));
  }

  /** Slides along the surface and re-attaches to it at time `t`. */
  private move(velocity: Vec3, t: number, dt: number): void {
    const s = this.surface;
    const w = tangential(sub(velocity, s.velocity), s.normal);
    const dx = w.x;
    const along = dot(addScaled(w, s.tangentX, -dx), s.tangentQ) / Math.max(dot(s.tangentQ, s.tangentQ), 0.05);
    this.x += dx * dt;
    this.q += clamp(along, -60, 60) * dt;
    let next = this.field.sample(this.x, this.q, t);

    // Never climb onto the ceiling: stay at the last part of the face that
    // still faces the sky. Bounded, so a collapsing tube cannot fling the board.
    let blocked = false;
    for (let i = 0; i < 12 && next.normal.y < 0.04 && next.xi > 0.15 && next.xi < 1.8; i++) {
      this.q += 0.04 * this.field.config.waveHeight * 0.25;
      next = this.field.sample(this.x, this.q, t);
      blocked = true;
    }
    const n = next.normal;
    // Keep the tangential motion, follow the water along the normal.
    let v = addScaled(tangential(velocity, n), n, dot(next.velocity, n));
    if (blocked) {
      const up = normalize(tangential(v3(0, 1, 0), n));
      const climb = dot(sub(v, next.velocity), up);
      if (climb > 0) v = addScaled(v, up, -climb);
    }
    this.surface = next;
    this.pose.velocity = v;
    this.pose.normal = { ...n };
    this.pose.forward = normalize(tangential(this.pose.forward, n));
    this.pose.position = { ...next.position };
  }

  /** Pose between the last two steps. After a respawn both are the same. */
  interpolated(alpha: number): SurferPose {
    const a = this.previous;
    const b = this.pose;
    return {
      position: lerp(a.position, b.position, alpha),
      forward: normalize(lerp(a.forward, b.forward, alpha)),
      normal: normalize(lerp(a.normal, b.normal, alpha)),
      velocity: lerp(a.velocity, b.velocity, alpha),
      lean: a.lean + (b.lean - a.lean) * alpha,
      crouch: a.crouch + (b.crouch - a.crouch) * alpha,
    };
  }
}
