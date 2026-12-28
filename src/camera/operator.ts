import { addScaled, clamp, length, scale, sub, v3 } from '../core/vec';
import type { Vec3 } from '../ocean/oceanSimulation';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Slow, never repeating sway in -1..1. */
const sway = (t: number, s: number) => (Math.sin(t * 2.1 + s) + 0.7 * Math.sin(t * 3.7 + s * 2.7) + 0.4 * Math.sin(t * 7.3 + s * 5.1)) / 2.1;

/**
 * The person who holds the camera. A real lens has weight and a pair of eyes
 * behind it: it is left behind when the board shoots off, runs on when it
 * brakes, turns a fifth of a second after what it follows and swings a little
 * too far before it settles. Nothing here decides where to look; it only makes
 * the ideal view arrive the way a hand would bring it.
 */
export class Operator {
  /** How far the lens is behind (or ahead of) its place, metres. */
  readonly drag: Vec3 = v3();
  /** Angle by which it trails round the rider in a turn. */
  shoulder = 0;
  /** Tilt that comes from the late swing. */
  tilt = 0;
  private readonly speed: Vec3 = v3();
  private readonly before: Vec3 = v3();
  private readonly push: Vec3 = v3();
  private yaw = 0;
  private pitch = 0;
  private yawRate = 0;
  private pitchRate = 0;
  private course = 0;
  private turn = 0;
  private time = 0;
  private fresh = true;

  reset(): void {
    this.fresh = true;
    this.shoulder = this.tilt = this.turn = this.yawRate = this.pitchRate = 0;
    Object.assign(this.drag, v3());
    Object.assign(this.speed, v3());
    Object.assign(this.push, v3());
  }

  /** How the lens is carried. `loose` 0..1: 0 inside a barrel, 1 in the open. */
  carry(velocity: Vec3, forward: Vec3, loose: number, dt: number): void {
    const course = Math.atan2(forward.x, forward.z);
    if (this.fresh) {
      Object.assign(this.before, velocity);
      this.course = course;
    }
    if (dt <= 0) return;
    const pull = scale(sub(velocity, this.before), 1 / dt), l = length(pull), most = 55;
    Object.assign(this.before, velocity);
    const take = 1 - Math.exp(-14 * dt);
    Object.assign(this.push, addScaled(this.push, sub(scale(pull, l > most ? most / l : 1), this.push), take));
    this.turn += (clamp(wrap(course - this.course) / dt, -4, 4) - this.turn) * (1 - Math.exp(-6 * dt));
    this.course = course;

    const w = 4.3, gain = 1.02 * loose;
    for (let left = dt; left > 1e-6; left -= 0.01) {
      const h = Math.min(left, 0.01);
      for (const k of ['x', 'y', 'z'] as const) {
        this.speed[k] += (-this.push[k] * gain * (k === 'y' ? 0.6 : 1) - w * w * this.drag[k] - 1.15 * w * this.speed[k]) * h;
        this.drag[k] += this.speed[k] * h;
      }
    }
    // An arm gives way only so fast and so far.
    const rate = length(this.speed), far = length(this.drag), reach = 0.25 + 1.35 * loose;
    if (rate > 9) Object.assign(this.speed, scale(this.speed, 9 / rate));
    if (far > reach) {
      Object.assign(this.drag, scale(this.drag, reach / far));
      Object.assign(this.speed, scale(this.speed, 0.5));
    }
    // Below there is water: the lens may sink only a little.
    if (this.drag.y < -0.25) {
      this.drag.y = -0.25;
      this.speed.y = Math.max(0, this.speed.y);
    }
    this.shoulder += (clamp(-0.25 * this.turn, -0.6, 0.6) * loose - this.shoulder) * (1 - Math.exp(-4.6 * dt));
  }

  /**
   * Turns the view from `from` to `aim` as late as a hand would. `lively` 0..1
   * is how fast things are, `tension` 0..1 how frightened the person is.
   */
  look(from: Vec3, aim: Vec3, lively: number, tension: number, dt: number): Vec3 {
    const d = sub(aim, from), far = length(d) || 1;
    const yaw = Math.atan2(d.x, d.z), pitch = Math.asin(clamp(d.y / far, -1, 1));
    if (this.fresh || Math.abs(wrap(yaw - this.yaw)) > 1.6) {
      this.yaw = yaw;
      this.pitch = pitch;
      this.yawRate = this.pitchRate = 0;
      this.fresh = false;
    }
    const w = 9.6;
    for (let left = dt; left > 1e-6; left -= 0.01) {
      const h = Math.min(left, 0.01);
      this.yawRate += (wrap(yaw - this.yaw) * w * w - 1.12 * w * this.yawRate) * h;
      this.pitchRate += ((pitch - this.pitch) * w * w * 1.3 - 1.5 * w * this.pitchRate) * h;
      this.yaw = wrap(this.yaw + this.yawRate * h);
      this.pitch += this.pitchRate * h;
    }
    this.tilt += (clamp(-this.yawRate * 0.055, -0.13, 0.13) - this.tilt) * (1 - Math.exp(-5 * dt));
    // Hands are never still, less so when the heart beats.
    this.time += dt * (1 + 0.8 * lively + 1.2 * tension);
    const size = 0.0035 + 0.0045 * lively + 0.013 * tension;
    const a = this.yaw + size * sway(this.time, 1), b = clamp(this.pitch + size * 0.8 * sway(this.time, 4) + 0.007 * tension * Math.sin(this.time * 4.4), -1.5, 1.5);
    return v3(from.x + Math.sin(a) * Math.cos(b) * far, from.y + Math.sin(b) * far, from.z + Math.cos(a) * Math.cos(b) * far);
  }
}
