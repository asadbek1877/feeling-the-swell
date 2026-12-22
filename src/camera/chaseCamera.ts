import { addScaled, clamp, cross, dot, length, lerp, normalize, v3 } from '../core/vec';
import type { Vec3, WaveField } from '../ocean/waveField';
import type { SurferPose } from '../surfer/controller';
import type { Pose } from './debugCameras';

export const chaseConfig = {
  distance: 7.2,
  height: 2,
  /** In the air the camera comes closer and round to the shore side, to show the trick. */
  airDistance: 5.6,
  airTurn: 0.6,
  lookAhead: 7,
  lookUp: 1.6,
  turnLag: 3.2,
  tiltLag: 2.5,
  fov: 60,
  fovPerSpeed: 0.75,
  roll: 0.07,
  /** Smallest allowed gap to the water, metres. */
  clearance: 1.1,
  /** The arm snaps shorter when the lens is closer to the water than this. */
  minGap: 0.5,
};

/**
 * Follows behind the board with a lag. Only directions are smoothed, never the
 * distance to the board, so speed changes cannot make the rider jitter.
 */
export class ChaseCamera {
  private direction = v3(-1);
  private up = v3(0, 1);
  private pitch = 0;
  private swing = 0;
  private reach = 1;
  private fov = chaseConfig.fov;
  private roll = 0;
  private orbit = 0;
  /** 0 on the water, 1 in the middle of a jump */
  private show = 0;
  private ready = false;

  reset(): void {
    this.ready = false;
  }

  /** `side`: which way along X the wave is ridden, -1 or 1. */
  update(surfer: SurferPose, side: number, field: WaveField, t: number, dt: number, lookX = 0): Pose & { roll: number } {
    const c = chaseConfig;
    const speed = length(surfer.velocity);
    const ease = (rate: number) => (this.ready ? 1 - Math.exp(-rate * dt) : 1);

    // The view is tied to the wave, not to the nose of the board: left and right
    // on the screen always mean the same thing, however hard the rider turns.
    const drift = clamp((surfer.velocity.z - field.config.waveSpeed) / field.config.waveSpeed, -0.8, 0.8);
    const wanted = v3(side, clamp(surfer.velocity.y * 0.012, -0.12, 0.12), 0.12 + 0.3 * drift * (1 - surfer.air));
    this.direction = turnTowards(this.direction, normalize(wanted), ease(c.turnLag));
    const tilt = 0.3 * (1 - surfer.air);
    this.up = normalize(lerp(this.up, normalize(lerp(v3(0, 1, 0), surfer.normal, tilt)), ease(c.tiltLag)));
    this.orbit = clamp(this.orbit * Math.exp(-1.5 * dt) - lookX, -1.4, 1.4);

    const focus = addScaled(surfer.position, this.up, 0.9);
    this.show += (surfer.air - this.show) * ease(surfer.air > this.show ? 2.2 : 3.2);
    const base = turned(this.direction, this.orbit + c.airTurn * this.show);
    this.chooseArm(focus, base, field, t, ease);
    const view = turned(base, this.swing);

    // Shorten the arm where the water still closes in on it.
    let reach = 1;
    while (reach > 0.3 && this.armGap(focus, view, this.pitch, reach, field, t) < -0.3) reach -= 0.07;
    this.reach += (reach - this.reach) * ease(reach < this.reach ? 10 : 2);
    // A falling lip can still catch the lens: then the arm snaps in at once and
    // only grows back slowly, so it cannot flicker between both sides of it.
    let position = this.arm(focus, view, this.pitch, this.reach);
    while (this.reach > 0.1 && field.clearance(position.x, position.y, position.z, t).distance < c.minGap) {
      this.reach -= 0.04;
      position = this.arm(focus, view, this.pitch, this.reach);
    }

    this.fov += (c.fov + c.fovPerSpeed * clamp(speed - 10, 0, 18) + 6 * surfer.air - this.fov) * ease(2.5);
    this.roll += (surfer.lean * c.roll * (1 - surfer.air) - this.roll) * ease(4);
    this.ready = true;
    const target = addScaled(addScaled(focus, view, c.lookAhead), v3(0, 1, 0), c.lookUp);
    return { position, target, fov: this.fov, roll: this.roll };
  }

  /**
   * Picks how far to swing towards the shore and how high to rise so that the
   * rider is seen over open air. Out on the face that is straight behind; inside
   * a barrel the only open side is the shore.
   */
  private chooseArm(focus: Vec3, base: Vec3, field: WaveField, t: number, ease: (rate: number) => number): void {
    // Angle that would put the camera exactly on the shore side of the rider.
    let open = -Math.PI / 2 - Math.atan2(base.z, base.x);
    open = Math.atan2(Math.sin(open), Math.cos(open));
    // Heading for the shore both ways round are equal: keep the current one.
    if (Math.abs(open) > 2.4 && open * this.swing < 0) open -= Math.sign(open) * 2 * Math.PI;
    let best = Infinity, swing = 0, pitch = 0;
    for (const amount of [0, 0.3, 0.6, 0.9]) {
      const s = Math.sign(open) * Math.min(Math.abs(open), amount);
      const view = turned(base, s);
      for (const p of [0, 0.2, 0.45, 0.75]) {
        // Changing the shot costs a little, so it does not flip back and forth.
        const change = Math.abs(s - this.swing) * 0.3 + Math.abs(p - this.pitch) * 0.3;
        const cost = Math.abs(s) + p * 1.3 + change;
        if (cost >= best) continue;
        const total = cost + 4 * Math.max(0, -this.armGap(focus, view, p, 1, field, t));
        if (total < best) {
          best = total;
          swing = s;
          pitch = p;
        }
      }
    }
    this.swing += (swing - this.swing) * ease(Math.abs(swing) > Math.abs(this.swing) ? 5 : 1.6);
    this.pitch += (pitch - this.pitch) * ease(pitch > this.pitch ? 6 : 1.6);
  }

  private arm(focus: Vec3, view: Vec3, pitch: number, reach: number): Vec3 {
    const c = chaseConfig;
    const distance = c.distance + (c.airDistance - c.distance) * this.show;
    const back = addScaled(focus, view, -distance * Math.cos(pitch) * reach);
    return addScaled(back, this.up, (distance * Math.sin(pitch) + c.height * (1 - 0.45 * this.show)) * reach);
  }

  /** Smallest gap between the arm and the water beyond the required clearance. */
  private armGap(focus: Vec3, view: Vec3, pitch: number, reach: number, field: WaveField, t: number): number {
    let worst = Infinity;
    for (const s of [1, 0.7, 0.4]) {
      const p = this.arm(focus, view, pitch, reach * s);
      const need = 0.5 + (chaseConfig.clearance - 0.5) * s;
      worst = Math.min(worst, field.clearance(p.x, p.y, p.z, t).distance - need);
      if (worst < -3) break;
    }
    return worst;
  }
}

/** Turns a direction about the vertical axis. */
function turned(d: Vec3, angle: number): Vec3 {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return v3(d.x * cos - d.z * sin, d.y, d.x * sin + d.z * cos);
}

/** Blends directions; a U-turn swings round the side instead of through zero. */
function turnTowards(from: Vec3, to: Vec3, k: number): Vec3 {
  if (dot(from, to) < -0.9) {
    const sideways = cross(from, v3(0, 1, 0));
    return normalize(addScaled(from, normalize(sideways), k));
  }
  return normalize(lerp(from, to, k));
}
