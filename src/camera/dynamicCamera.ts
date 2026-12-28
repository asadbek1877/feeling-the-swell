import { addScaled, clamp, length, lerp, normalize, scale, sub, v3 } from '../core/vec';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import type { PlayerInput, PlayerPose } from '../player/types';
import type { InputState } from '../core/input';
import type { Collider } from '../player/playerController';
import { Operator } from './operator';

export const cameraConfig = {
  fov: 57,
  /** Extra degrees at full speed. */
  fovSpeed: 15,
  shake: 1,
  /** 0 = the lens is bolted to its place, 1 = somebody holds it. */
  body: 1,
  /** Smallest gap to the water, metres. */
  clearance: 0.55,
};

export interface CameraView {
  position: Vec3;
  target: Vec3;
  fov: number;
  roll: number;
  /** The lens is under water. */
  submerged: boolean;
}

const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Smooth noise in -1..1, mostly between 2 and 9 cycles while `t` grows by 10. */
const noise = (t: number, s: number) => (Math.sin(t * 1.7 + s) + Math.sin(t * 2.9 + s * 2.3) + Math.sin(t * 4.7 + s * 4.1)) / 3;

/** Whether a point is in the water. Under the roof of a barrel there is air. */
export function isSubmerged(sea: OceanSimulation, p: Vec3): boolean {
  if (p.y > sea.heightAt(p.x, p.z)) return false;
  const near = sea.nearest(p), s = sea.sample(near.x, near.z);
  const throwing = !!s.wave && s.wave.wave.variant > 0 && s.height > 1.2;
  // At both ends of the tube only what is clearly in the open counts as air.
  return !throwing || near.distance < (s.breakDistance > -4.4 && s.breakDistance < 1.5 && s.xi > -0.2 && s.xi < 2.2 ? 0 : 0.25);
}

/**
 * The one camera of the game: third person, and it finds its own picture. On
 * open water it follows from behind; when a wave comes it swings round until
 * rider and wave are both in view; on the wave it looks along the wall from the
 * open side; in the air it steps back to show the flight. The player never has
 * to touch it, and it never changes what the keys mean while one is held:
 * `steer` turns stick input into the world so that "right" is right on screen.
 */
export class DynamicCamera {
  /** Direction of view: yaw from +Z towards +X; pitch + looks down. */
  yaw = Math.PI;
  pitch = 0.16;
  private distance = 6;
  private lift = 0.7;
  private focus: Vec3 = v3();
  /** The camera has weight: it keeps the speed it had for a moment when the board turns away. */
  private glide: Vec3 = v3();
  private spin = 0;
  /** How far the player may get away from the middle, metres. */
  private leash = 2;
  /** How far the water pushed the lens aside; it goes back slowly when a flight leaves the wave behind. */
  private pushed = v3();
  /** Springs that a hit sets swinging: up and down, and tilt. */
  private jolt = { y: 0, vy: 0, roll: 0, vroll: 0, x: 0, vx: 0, zoom: 0, vzoom: 0 };
  /** Vertical speed of the board as the water lets it feel it; what is left over are the bumps. */
  private ride = 0;
  private rumble = 0;
  private fov = cameraConfig.fov;
  private roll = 0;
  /** Rocks the lens must stay out of. */
  collide: Collider = () => null;
  private trauma = 0;
  private time = 0;
  private ready = false;
  /** The view without the swing towards a wave: this is what steering is tied to. */
  private base = Math.PI;
  private lastBase = Math.PI;
  /** Swing that brings an approaching wave into the picture. */
  private aside = 0;
  private held = 0;
  private swing = 0;
  private rise = 0;
  private reach = 1;
  private show = 0;
  private dip = 0;
  private floor = 0;
  private onWave = 0;
  private frameYaw = 0;
  private readonly operator = new Operator();
  /** 0..1: fright and exhaustion of the rider; the hands that hold the camera feel it too. */
  tension = 0;
  /** 0..1: the whole picture trembles, right after something terrible. */
  tremor = 0;
  private stick = v3();
  /** Direction the arm rises in: away from the wall when the rider is on one. */
  private up = v3(0, 1);
  private tube = 0;
  private approach = 0;
  /** 1 = the next wave is straight ahead in the picture, -1 = behind. */
  private before = 0;

  reset(yaw?: number): void {
    this.ready = false;
    this.aside = this.held = this.swing = this.rise = this.show = this.dip = this.trauma = this.spin = this.rumble = this.roll = 0;
    this.jolt = { y: 0, vy: 0, roll: 0, vroll: 0, x: 0, vx: 0, zoom: 0, vzoom: 0 };
    this.ride = 0;
    this.operator.reset();
    this.pushed = v3();
    this.reach = 1;
    if (yaw !== undefined) this.yaw = this.frameYaw = this.base = this.lastBase = yaw;
  }

  /** Shakes the picture, 0..1. */
  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** A single blow, m/s: the lens is thrown down (below 0) or up and swings back. */
  knock(up: number, tilt = 0): void {
    this.jolt.vy += up * cameraConfig.shake;
    this.jolt.vroll += tilt * cameraConfig.shake;
    this.jolt.vx += 1.6 * tilt * cameraConfig.shake;
  }

  /** A burst of speed: the picture is pulled wide for a moment, degrees per second. */
  surge(amount: number): void {
    this.jolt.vzoom += amount * cameraConfig.shake;
  }

  /** The wave the view is tied to. A flight over the back leaves the wave behind. */
  private tied(player: PlayerController): { dirX: number; dirZ: number; speed: number } | null {
    return player.mode === 'air' && player.over ? null : player.rideFrame;
  }

  /** Wanted direction in the world for the stick; `dt` is the time since the last call. */
  steer(c: InputState, player: PlayerController, dt: number): PlayerInput {
    const amount = Math.min(1, Math.hypot(c.moveX, c.moveY));
    const f = this.tied(player), riding = !!f;
    this.held = amount;
    // On a wave the keys are tied to the wave itself: along the wall, up and down.
    const view = f ? Math.atan2(f.dirZ * player.side, -f.dirX * player.side) : this.yaw;
    // A fresh press counts from the view of this moment.
    const turned = Math.hypot(this.stick.x, this.stick.z) < 0.1 || this.stick.x * c.moveX + this.stick.z * c.moveY < 0.82 * Math.hypot(this.stick.x, this.stick.z) * amount;
    const off = wrap(view - this.frameYaw);
    // A key held through a cutback keeps its meaning while the camera swings round.
    const moved = wrap(this.base - this.lastBase);
    this.lastBase = this.base;
    if (amount < 0.1 || turned) this.frameYaw = view;
    // Off the wave a held key turns with the board, except the one that means "turn back".
    else if (!riding) this.frameYaw = wrap(this.frameYaw + (c.moveY < -0.5 ? 0 : moved));
    else if (Math.abs(off) < 1.4) this.frameYaw = wrap(this.frameYaw + off * (1 - Math.exp(-3 * dt)));
    this.stick = v3(c.moveX, 0, c.moveY);
    const k = amount > 0.01 ? amount / Math.hypot(c.moveX, c.moveY) : 0;
    const sin = Math.sin(this.frameYaw), cos = Math.cos(this.frameYaw);
    return {
      moveX: (sin * c.moveY - cos * c.moveX) * k,
      moveZ: (cos * c.moveY + sin * c.moveX) * k,
      right: c.moveX, ahead: c.moveY,
      sprint: c.sprint, action: c.action, crouch: c.crouch, grab: c.grab, board: c.board,
    };
  }

  update(player: PlayerController, pose: PlayerPose, sea: OceanSimulation, dt: number): CameraView {
    const c = cameraConfig;
    const ease = (rate: number) => (this.ready ? 1 - Math.exp(-rate * dt) : 1);
    this.time += dt;
    const mode = player.mode, standing = mode === 'ride' || mode === 'air', frame = this.tied(player), riding = standing && !!frame;
    const speed = length(pose.velocity);
    const wave = player.surface.wave, height = player.surface.height;
    this.onWave += ((riding ? 1 : 0) - this.onWave) * ease(riding ? 2.4 : 1.4);
    this.show += ((mode === 'air' ? 1 : 0) - this.show) * ease(mode === 'air' ? 2.4 : 3);

    // --- What to look at. Chop is filtered out, the rise of a big wave is not.
    const at = addScaled(pose.position, pose.offset, 1);
    const up = { paddle: 0.55, dive: 0.45, ride: 1, air: 0.95, wipeout: 0.4, swim: 0.3, mount: 0.45 }[mode];
    const goal = v3(at.x, at.y + up, at.z);
    if (!this.ready || length(v3(goal.x - this.focus.x, 0, goal.z - this.focus.z)) > 14) {
      this.focus = goal;
      this.glide = v3(pose.velocity.x, 0, pose.velocity.z);
    } else {
      // It runs on with the speed it has and is pulled back to the player: hard turns, launches
      // and landings carry the player off the middle before the camera catches up.
      const loose = standing ? (1 - 0.55 * this.tube) * (riding && mode === 'ride' ? 0.55 : 1) : 0.35;
      this.glide = lerp(this.glide, v3(pose.velocity.x, 0, pose.velocity.z), ease(16 - 11.5 * loose));
      const flat = ease(12 - 6.5 * loose), high = mode === 'air' ? 3.1 + 4 * smooth(-3, -12, pose.velocity.y) : standing ? 13 - 7.5 * loose : 5 + Math.abs(goal.y - this.focus.y) * 4;
      const x = this.focus.x + this.glide.x * dt, z = this.focus.z + this.glide.z * dt;
      this.focus = v3(x + (goal.x - x) * flat, this.focus.y + (goal.y - this.focus.y) * ease(high), z + (goal.z - z) * flat);
      // The player must not run out of the picture.
      const lag = v3(goal.x - this.focus.x, goal.y - this.focus.y, goal.z - this.focus.z), l = length(lag);
      this.leash += (1.2 + (mode === 'air' ? 3.2 : 2) * loose - this.leash) * ease(4);
      const most = this.leash;
      if (l > most) this.focus = addScaled(goal, lag, -most / l);
    }

    const n = player.surface.normal, wall = riding && mode === 'ride' ? smooth(0.3, 0.85, player.slope) * 0.85 : 0;
    this.up = normalize(lerp(this.up, normalize(lerp(v3(0, 1, 0), n, wall)), ease(5)));
    const hollow = mode === 'ride' && !!wave && wave.wave.variant > 0 && height > 1.6;
    this.tube += ((hollow ? smooth(1.5, 0.2, player.surface.breakDistance) : 0) - this.tube) * ease(3.5);

    // --- Direction.
    if (riding && frame) {
      const { dirX, dirZ } = frame, side = player.side;
      const drift = clamp((pose.velocity.x * dirX + pose.velocity.z * dirZ - frame.speed) / frame.speed, -0.8, 0.8);
      const shore = (0.14 + 0.3 * drift * (1 - this.show)) * (1 - this.tube) + 0.05 * this.tube;
      const along = v3(dirZ * side, 0, -dirX * side);
      const base = normalize(addScaled(along, v3(dirX, 0, dirZ), shore));
      // Round to the shore side in the air, to show the trick.
      const auto = wrap(Math.atan2(base.x, base.z) + side * 0.6 * this.show);
      this.findShot(sea, player, auto, ease);
      this.yaw = wrap(this.yaw + wrap(auto + this.swing - this.yaw) * ease(4.4));
      this.base = this.yaw;
      this.aside = this.spin = 0;
      const pitch = 0.17 * (1 - 0.8 * this.tube) + 0.06 * this.show + this.rise;
      this.pitch += (pitch - this.pitch) * ease(6);
    } else {
      this.swing *= 1 - ease(2);
      this.rise *= 1 - ease(2);
      // Behind the way the board really runs, so spins do not turn the picture.
      const v = pose.velocity, moving = Math.hypot(v.x, v.z);
      const heading = standing && moving > 2 ? Math.atan2(v.x, v.z) : Math.atan2(pose.forward.x, pose.forward.z);
      // The board turns first; the view starts late, hurries after it and settles.
      if (mode !== 'wipeout' && mode !== 'mount' && dt > 0) {
        const w = 6.2 * smooth(0.4, 4, moving), steps = Math.ceil(dt / 0.02), h = dt / steps;
        for (let i = 0; i < steps; i++) {
          this.spin = clamp(this.spin + (clamp(wrap(heading - this.base), -1.7, 1.7) * w * w - 1.6 * w * this.spin) * h, -5.2, 5.2);
          this.base = wrap(this.base + this.spin * h);
        }
      } else this.spin = 0;
      const wave = this.incoming(player);
      this.aside += (wrap(wave - this.base) * (wave === this.base ? 0 : 1) - this.aside) * ease(1.7);
      this.yaw = wrap(this.base + this.aside);
      // From low down a big wave ahead towers over the picture, and a flight stands against the sky.
      const falling = mode === 'air' ? smooth(3, -9, pose.velocity.y) : 0;
      const facing = Math.max(0, this.approach * this.before);
      const pitch = mode === 'air' ? 0.03 + 0.2 * falling : 0.15 - 0.09 * facing + (mode === 'wipeout' ? 0.16 : 0);
      this.pitch += (pitch - this.pitch) * ease(mode === 'air' ? 3.2 : 2.4);
    }
    // A fall in a large wave is watched from the shore side, clear of the white water.
    const churned = mode === 'wipeout' && !!wave && height > 1.4;
    if (churned) {
      const { dirX, dirZ } = wave.wave, sea = Math.atan2(-dirX, -dirZ), off = wrap(this.yaw - sea);
      this.yaw = this.base = wrap(sea + clamp(off, -0.7, 0.7) + (off - clamp(off, -0.7, 0.7)) * (1 - ease(3.5)));
      this.aside = 0;
    }

    // --- How far away.
    this.approach += (this.threat(player, sea) - this.approach) * ease(1.2);
    const next = player.coming?.wave;
    this.before = next ? -(Math.sin(this.yaw) * next.dirX + Math.cos(this.yaw) * next.dirZ) : 0;
    const far = {
      paddle: 4.4 + 1.8 * this.approach, dive: 5, ride: riding ? 4 + 0.15 * Math.min(height, 16) + 0.04 * clamp(speed - 8, 0, 18) : 3.9 + 0.05 * clamp(speed - 5, 0, 20) + 0.8 * this.approach,
      air: 4.6 + 1 * clamp(player.airLeft + player.airTime - 0.8, 0, 2), wipeout: churned ? 8.5 + 0.35 * height : 6.8, swim: 5, mount: 5.2,
    }[mode];
    // Inside the barrel the camera sits close behind and looks out of it.
    const wanted = far + (2.5 + 0.13 * Math.min(height, 12) - far) * this.tube;
    this.distance += (wanted - this.distance) * ease(riding ? 2.8 : 1.6);
    const lift = { paddle: 0.5 + 0.7 * this.approach, dive: 0.15, ride: riding ? 0.9 : 0.75 + (this.before > 0.3 ? -0.25 : 0.6) * this.approach, air: 0.5, wipeout: 0.7, swim: 0.35, mount: 0.4 }[mode];
    this.lift += (lift - this.lift) * ease(2);

    // --- The lens goes under for a moment when the player falls in or dives.
    const under = mode === 'dive' ? smooth(0.35, 0.9, player.depth) : mode === 'wipeout' && player.wipeoutAge > 0.35 && !churned && player.sunk > 0.8 ? 1 : 0;
    this.dip += (under - this.dip) * ease(under > this.dip ? 5 : 3.2);

    const calm = mode === 'dive' || mode === 'mount' || mode === 'swim' ? 0.4 : 1;
    this.operator.carry(pose.velocity, mode === 'air' ? pose.velocity : pose.forward, c.body * calm * (1 - 0.75 * this.tube), dt);
    const look = this.yaw + this.operator.shoulder;
    let position = this.arm(look, this.pitch, 1);
    if (this.onWave > 0.5 && riding) {
      // Shorten the arm where the water still closes in on it.
      let reach = 1;
      while (reach > 0.45 && sea.nearest(this.arm(look, this.pitch, reach)).distance < 0.6) reach -= 0.075;
      // Not at once: a drop that flies past must not make the picture jump.
      this.reach += Math.max((reach - this.reach) * ease(reach < this.reach ? 11 : 2), this.ready ? -1.8 * dt : -1);
      position = this.arm(look, this.pitch, this.reach);
      const free = position;
      // A falling lip can still catch the lens: then it is pushed out into the open.
      for (let i = 0; i < 6; i++) {
        const gap = sea.nearest(position);
        if (gap.distance > 0.42) break;
        position = addScaled(position, v3(gap.outX, gap.outY, gap.outZ), 0.45 - gap.distance);
      }
      // The way out may flip from one side of the lip to the other: glide there while the lens stays dry.
      const change = sub(sub(position, free), this.pushed), l = length(change), most = 14 * dt;
      if (this.ready && l > most) {
        const glided = addScaled(addScaled(free, this.pushed, 1), change, most / l);
        if (sea.nearest(glided).distance > 0.2) position = glided;
      }
      this.pushed = sub(position, free);
      this.floor = position.y;
    } else {
      // Rocks and hillsides behind the player bring the lens closer.
      let reach = 1;
      while (reach > 0.3 && this.blocked(sea, this.arm(look, this.pitch, reach))) reach -= 0.1;
      this.reach += (reach - this.reach) * ease(reach < this.reach ? 14 : 1.5);
      this.pushed = scale(this.pushed, 1 - ease(3));
      position = addScaled(this.arm(look, this.pitch, this.reach), this.pushed, 1);
      const water = sea.heightAt(position.x, position.z), ground = sea.map.height(position.x, position.z);
      const deep = water - 0.75 - 0.35 * Math.max(0, player.depth - 1);
      const lowest = Math.max(water + c.clearance + (mode === 'wipeout' ? 1.5 : 0), ground + 0.7);
      const wanted = Math.max(position.y, lowest);
      // Rises quickly before a wave, sinks slowly after it.
      if (!this.ready || Math.abs(wanted - this.floor) > 9) this.floor = wanted;
      this.floor += (wanted - this.floor) * ease(wanted > this.floor ? 9 : 7);
      this.floor = Math.max(this.floor, water + 0.22);
      position.y = this.floor + (Math.max(Math.min(deep, position.y), ground + 0.5) - this.floor) * this.dip;
    }

    // On the board the lens stays dry, whatever the water does.
    if (standing && this.dip < 0.05) for (let i = 0; i < 12 && isSubmerged(sea, position); i++) position = v3(position.x, position.y + 0.3, position.z);

    // --- Lens.
    const fast = smooth(8, 25, Math.hypot(pose.velocity.x, pose.velocity.z));
    this.fov += (c.fov + c.fovSpeed * fast + 6 * this.show * smooth(0.5, 1.2, player.airTime + player.airLeft * 0.4) + 7 * this.dip + 9 * this.tube - this.fov) * ease(2.5);
    // The horizon tips into the turn, a little after the board does.
    const bank = standing ? pose.lean * (riding ? 0.12 : 0.24) * (1 - pose.air) * (1 - 0.6 * this.tube) + (mode === 'air' ? clamp(this.spin * 0.05, -0.08, 0.08) : 0) : pose.lean * 0.05;
    this.roll += (bank + (mode === 'wipeout' ? 0.12 * noise(this.time * 1.4, 2) : 0) - this.roll) * ease(3.4);
    this.trauma = Math.max(0, this.trauma - 1.25 * dt);
    // What the water does to the board all the time: a tremble at speed, more in a hard turn,
    // in the tube, in white water and in front of something huge. Nothing in the air.
    const load = mode === 'ride' ? Math.min(1, player.load) : 0;
    const near = player.coming && player.coming.eta < 4 ? smooth(6, 15, player.coming.height) * smooth(4, 0.5, player.coming.eta) : 0;
    const wanting = mode === 'air' || !standing ? 0 : 0.012 * fast * fast + 0.05 * load * fast + 0.045 * this.tube + 0.11 * player.surface.white * smooth(0.8, 4, height) + 0.035 * near;
    this.rumble += (wanting - this.rumble) * ease(wanting > this.rumble ? 7 : 3.5);
    // Every ripple the board runs over goes through the feet into the lens.
    if (mode === 'ride' && dt > 0) {
      const v = pose.velocity.y, bump = v - this.ride;
      this.ride += bump * (1 - Math.exp(-10 * dt));
      this.jolt.vy -= clamp(bump, -2.2, 2.2) * 13 * dt * c.shake * (0.35 + 0.65 * fast) * (1 - 0.5 * this.tube);
      this.jolt.vroll += clamp(bump, -2, 2) * 0.9 * dt * c.shake * fast * noise(this.time * 5, 21) * 3;
    } else this.ride = pose.velocity.y;
    for (let left = dt; left > 0; left -= 0.016) {
      const h = Math.min(left, 0.016), j = this.jolt;
      j.vy += (-j.y * 190 - j.vy * 11) * h;
      j.y += j.vy * h;
      j.vroll += (-j.roll * 150 - j.vroll * 9) * h;
      j.roll += j.vroll * h;
      j.vx += (-j.x * 230 - j.vx * 12) * h;
      j.x += j.vx * h;
      j.vzoom += (-j.zoom * 60 - j.vzoom * 10) * h;
      j.zoom += j.vzoom * h;
    }
    const shake = c.shake * (this.trauma ** 2 + this.rumble + 0.075 * this.tremor * (0.7 + 0.3 * Math.sin(this.time * 5.3)));
    this.ready = true;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), t = this.time * 13;
    // A hit rattles: fast at first, and gone before it gets in the way.
    const rattle = c.shake * this.trauma ** 3 * 0.42, fine = this.time * 43;
    const reachOut = 7 + (riding ? 1 : 0) - 3 * this.tube;
    const down = this.pitch - (standing ? 0.16 : 0.07) - 0.12 * this.approach;
    const target = v3(this.focus.x + sin * reachOut * Math.cos(down), this.focus.y - Math.sin(down) * reachOut + (standing ? 0.35 : 0.1) + this.jolt.y, this.focus.z + cos * reachOut * Math.cos(down));
    // Looking at the player matters more than looking ahead when the arm is short or under water.
    const centre = Math.max(1 - this.reach, this.dip * 0.8);
    const ideal = lerp(target, this.focus, centre * 0.7), held = this.operator.look(position, ideal, fast, this.tension, dt);
    // First the middle of the shot, then the rider in person: a body must never be cut off.
    // In the barrel both come further in: the crouch and the hand in the wall are the show.
    const aim = this.keepInFrame(position, this.keepInFrame(position, lerp(ideal, held, c.body), this.focus, 0.6 - 0.28 * this.tube), goal, 0.8 - 0.38 * this.tube);
    return {
      position,
      target: v3(
        aim.x + shake * noise(t, 1) * 0.8 + cos * (rattle * noise(fine, 2) - this.jolt.x),
        aim.y + shake * noise(t, 5) * 0.8 + rattle * noise(fine, 6),
        aim.z + shake * noise(t, 9) * 0.8 - sin * (rattle * noise(fine, 2) - this.jolt.x),
      ),
      fov: this.fov + clamp(this.jolt.zoom, -6, 12),
      roll: this.roll + this.operator.tilt * c.body + this.jolt.roll + shake * noise(t, 13) * 0.07,
      submerged: isSubmerged(sea, position),
    };
  }

  /** Turns the lens just far enough that `what` stays within `share` of the way to the edge. */
  private keepInFrame(from: Vec3, aim: Vec3, what: Vec3, share: number): Vec3 {
    const a = sub(aim, from), b = sub(what, from);
    const far = length(a), u = normalize(a), w = normalize(b);
    const angle = Math.acos(clamp(u.x * w.x + u.y * w.y + u.z * w.z, -1, 1)), most = (this.fov * Math.PI) / 360 * share;
    if (angle <= most) return aim;
    // Along the great circle between the two directions.
    const s = Math.sin(angle), p = Math.sin(most) / s, q = Math.sin(angle - most) / s;
    return v3(from.x + (u.x * p + w.x * q) * far, from.y + (u.y * p + w.y * q) * far, from.z + (u.z * p + w.z * q) * far);
  }

  /** The view that shows both the rider and the wave on its way; the plain view when there is none. */
  private incoming(player: PlayerController): number {
    const w = player.coming;
    if (!w || w.height < 1.2 || w.eta > 6 || w.eta < -0.5 || player.mode === 'air' || player.mode === 'wipeout') return this.base;
    const { dirX, dirZ } = w.wave;
    const seen = Math.atan2(-dirX, -dirZ), off = wrap(seen - this.base);
    // Already in the picture.
    if (Math.abs(off) < 0.5) return this.base;
    // Along the crest, a little out to sea, on the side the view is turned to anyway.
    const shot = seen - Math.sign(off) * 1.05;
    const amount = smooth(6, 3, w.eta) * smooth(1.2, 2.4, w.height) * (this.held > 0.1 ? 0.5 : 1);
    return this.base + wrap(shot - this.base) * amount;
  }

  /** 0..1: how much a large wave coming at the player should be brought into the picture. */
  private threat(player: PlayerController, sea: OceanSimulation): number {
    if (player.rideFrame || player.mode === 'air' || player.mode === 'wipeout') return 0;
    const p = player.pose.position;
    let most = 0;
    for (const s of sea.waves.states) {
      const w = s.wave;
      if (s.amp < 1.6) continue;
      const dx = p.x - s.x, dz = p.z - s.z;
      if (Math.abs(dx * w.dirZ - dz * w.dirX) > w.halfWidth) continue;
      const eta = (dx * w.dirX + dz * w.dirZ) / w.speed;
      if (eta > -0.5 && eta < 9) most = Math.max(most, smooth(1.4, 6, s.amp) * smooth(9, 3, eta));
    }
    return most;
  }

  private blocked(sea: OceanSimulation, p: Vec3): boolean {
    return sea.map.height(p.x, p.z) > p.y + 1.2 || !!this.collide(p, 0.45);
  }

  private arm(yaw: number, pitch: number, reach: number): Vec3 {
    const d = this.distance * reach;
    const cos = Math.cos(pitch);
    const back = v3(this.focus.x - Math.sin(yaw) * cos * d, this.focus.y, this.focus.z - Math.cos(yaw) * cos * d);
    return addScaled(addScaled(back, this.up, (Math.sin(pitch) * this.distance + this.lift) * reach), this.operator.drag, reach);
  }

  /**
   * Picks how far to swing towards the shore and how high to rise so that the
   * rider is seen over open air. Out on the face that is straight behind; inside
   * a barrel the only open side is the shore.
   */
  private findShot(sea: OceanSimulation, player: PlayerController, auto: number, ease: (rate: number) => number): void {
    const f = player.rideFrame!;
    // Turn that puts the camera exactly on the shore side of the rider, looking out to sea.
    let open = wrap(Math.atan2(-f.dirX, -f.dirZ) - auto);
    if (Math.abs(open) > 2.4 && open * this.swing < 0) open -= Math.sign(open) * 2 * Math.PI;
    let best = Infinity, swing = 0, rise = 0;
    for (const amount of this.tube > 0.4 ? [0, 0.2] : [0, 0.35, 0.75]) {
      const s = Math.sign(open) * Math.min(Math.abs(open), amount);
      for (const r of [0, 0.22, 0.5]) {
        // Changing the shot costs a little, so it does not flip back and forth.
        const cost = Math.abs(s) + r * 1.3 + Math.abs(s - this.swing) * 0.3 + Math.abs(r - this.rise) * 0.3;
        if (cost >= best) continue;
        let gap = Infinity;
        for (const k of [1, 0.55]) gap = Math.min(gap, sea.nearest(this.arm(auto + s, 0.17 + r, k)).distance - (0.45 + 0.6 * k));
        const total = cost + 4 * Math.max(0, -gap);
        if (total < best) {
          best = total;
          swing = s;
          rise = r;
        }
      }
    }
    const hidden = sea.nearest(this.arm(this.yaw, this.pitch, 0.5 * this.reach)).distance < 0.15;
    this.swing += (swing - this.swing) * ease(Math.abs(swing) > Math.abs(this.swing) ? (hidden ? 12 : 5) : 1.6);
    this.rise += (rise - this.rise) * ease(rise > this.rise ? 6 : 1.6);
  }
}
