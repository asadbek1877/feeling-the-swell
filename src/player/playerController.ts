import { CharacterAnimationController, type GrabKind, type Motion } from '../character/characterAnimationController';
import type { BoardTrick } from '../character/boardPath';
import { Ragdoll } from '../character/ragdoll';
import { riderBasis, type Frame, type Joints } from '../character/skeleton';
import { addScaled, clamp, cross, dot, length, lerp, normalize, scale, sub, tangential, v3 } from '../core/vec';
import { type OceanSimulation, type SurfaceSample, type Vec3 } from '../ocean/oceanSimulation';
import type { WaveState } from '../ocean/waveManager';
import type { Wave } from '../ocean/waveSpawner';
import { SIDE_SWELL } from '../ocean/config';
import { nextWave, type WaveReport } from '../ocean/waveWatch';
import type { PlayerConfig } from './config';
import { rotate, SurfPhysics, type Drive } from './surfPhysics';
import type { TrickPart } from '../game/score';
import type { FallReason, LandingQuality, PlayerEvent, PlayerInput, PlayerMode, PlayerPose } from './types';

const TURN = Math.PI * 2;
const nearestTurn = (angle: number, part: number) => Math.round(angle / part) * part;
/** Height of the body's middle above the deck; flips turn about it. */
const MIDDLE = 0.8;
const towards = (v: number, target: number, step: number) => v + clamp(target - v, -step, step);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const flat = (v: Vec3) => v3(v.x, 0, v.z);

/** Solid things in the water, such as rocks. Returns the push out of them, or null. */
export type Collider = (p: Vec3, radius: number) => { normal: Vec3; depth: number } | null;

const clonePose = (p: PlayerPose): PlayerPose => ({
  ...p,
  position: { ...p.position }, forward: { ...p.forward }, normal: { ...p.normal }, velocity: { ...p.velocity },
  offset: { ...p.offset }, slantForward: { ...p.slantForward }, slantNormal: { ...p.slantNormal },
});

/** Where board and rider are drawn: the pose banked into the turn. */
export function bankedFrame(p: PlayerPose): Frame {
  const forward = normalize(addScaled(p.forward, p.slantForward, 1));
  const normal = normalize(tangential(addScaled(p.normal, p.slantNormal, 1), forward));
  return { position: addScaled(p.position, p.offset, 1), forward, normal: rotate(normal, forward, p.lean * 0.5 * (1 - p.air)) };
}

/**
 * The surfer. Lies on the board only when slow; with some speed, or when a wave
 * arrives, stands up and stays on the feet: gliding over open water, riding a
 * wave, flying off its crest and gliding on. Turns input into the forces that
 * SurfPhysics works with and decides when one way of moving becomes another.
 *
 * `mode` 'ride' means standing. `riding` is the wave that carries the board, or
 * null while gliding between waves.
 */
export class PlayerController {
  mode: PlayerMode = 'paddle';
  readonly physics: SurfPhysics;
  readonly events: PlayerEvent[] = [];
  readonly animator: CharacterAnimationController;
  /** Seconds without any command, and how much out of breath the body looks, 0..1; the latter is told from outside. */
  private calm = 0;
  tired = 0;
  pose!: PlayerPose;
  previous!: PlayerPose;

  /** 0 = about to fall, 1 = steady */
  balance = 1;
  crouching = 0;
  /** Direction of the ride along the crest: 1 or -1 in the wave's own coordinates. */
  side: -1 | 1 = 1;
  /** Depth of the board under the surface while diving, metres. */
  depth = 0;
  /** The wave that carries the rider now. */
  riding: Wave | null = null;
  /** The most important wave on its way, looked up a few times a second. */
  coming: WaveReport | null = null;
  private lookAgain = 0;
  /** 0..1: up on the knees, looking back at the wave that is about to arrive. */
  ready = 0;
  /** Seconds of extra drive after a wave was caught. */
  private boost = 0;
  /** Seconds since the last wave, seconds of paddling, seconds of standing still. */
  private offWave = 9;
  private paddled = 0;
  private rested = 0;
  /** A jump asked for a moment too early is still done. */
  private jumpWish = 0;
  popup = 0;

  rideTime = 0;
  rideDistance = 0;
  rideTop = 0;
  barrelTime = 0;
  airTime = 0;
  spin = 0;
  flip = 0;
  falls = 0;
  /** Phase of the paddle or swim stroke, turns. */
  stroke = 0;
  strokePower = 0;
  boardTrick: BoardTrick | null = null;
  boardP = 0;
  ragdoll: Ragdoll | null = null;
  /** The board floats on its leash while the surfer swims. */
  leashBoard: Frame | null = null;
  private leashBefore: Frame | null = null;
  collide: Collider = () => null;

  private kicks = 0;
  private holdTime = 0;
  private grabKind: GrabKind | null = null;
  private lastGrab: GrabKind = 'indy';
  private grabTime = 0;
  /** Seconds until the board meets the water. */
  airLeft = 1;
  private spinShare = 0;
  private flipShare = 0;
  private airUp = v3(0, 1);
  private airForward = v3(0, 0, 1);
  private launchWave: WaveState | null = null;
  private launchAlong = 0;
  private spinReady = false;
  private flipReady = false;
  private grabReady = false;
  /** Over the back of the wave, to meet the next one, instead of back to its face. */
  over = false;
  private revert = 0;
  private push = v3();
  private turn = v3();
  private timer = 0;
  private boardHeld = 0;
  private boardWas = false;
  /** Giving everything: arms and legs pump. */
  sprinting = false;
  /** Extremes of the last climb and drop, for turns that count. */
  private rising = 0;
  private falling = 0;
  private highest = 9;
  /** Seconds in which foam only pushes: nobody is thrown again right after coming up. */
  private sheltered = 0;
  private shaken = 0;
  private actionWas = false;
  /** Radians of the hard turn over open water that is under way, and which way it goes. */
  private carved = 0;
  private carveSide = 0;
  /** Push of the wind on somebody in the air and on the board, m/s²; set from the weather. */
  wind = v3();
  private boardSide = 1;
  private flips = 0;
  private shoves = 0;
  private passedUnder = false;
  private surgeX = 0;
  private surgeZ = 0;
  private frame: { dirX: number; dirZ: number; speed: number } | null = null;
  /** Turning speed and side forces of the last step, for the camera and the effects. */
  load = 0;

  constructor(private readonly sea: OceanSimulation, public config: PlayerConfig, seed = 1) {
    this.animator = new CharacterAnimationController(seed);
    this.physics = new SurfPhysics(sea, config);
    this.spawn();
  }

  // ---- Queries ----

  get surface(): SurfaceSample {
    return this.physics.surface;
  }

  get speed(): number {
    return length(this.pose.velocity);
  }

  /** The trick as far as it has got in the air. */
  trickNow(): TrickPart[] {
    const parts: TrickPart[] = [], flips = Math.floor(Math.abs(this.flip) / (Math.PI * 2) + 0.35), spin = Math.round(Math.abs(this.spin) / Math.PI - 0.15) * 180;
    if (flips) parts.push({ name: this.flip > 0 ? 'frontflip' : 'backflip', n: flips });
    if (spin >= 180) parts.push({ name: 'spin', n: spin });
    if (this.kicks) parts.push({ name: 'boardSpin', n: this.kicks });
    if (this.flips) parts.push({ name: 'boardFlip', n: this.flips });
    if (this.shoves) parts.push({ name: 'shove', n: this.shoves });
    if (this.holdTime > 0.25) parts.push({ name: 'boardHold', n: 1 });
    if (this.grabTime > 0.25) parts.push({ name: this.lastGrab, n: 1 });
    return parts;
  }

  get inBarrel(): boolean {
    const s = this.surface, w = s.wave;
    return this.mode === 'ride' && !!this.riding && !!w && w.wave.variant > 0 && s.height > 1.7 && s.breakDistance < 0.7 && s.breakDistance > -4.6 && s.xi > 0.6 && s.xi < 1.6;
  }

  /** Steepness of the water under the board, 0 = level, 1 = a wall. */
  get slope(): number {
    const y = this.surface.normal.y;
    return Math.sqrt(Math.max(0, 1 - y * y));
  }

  /** Direction and speed of the wave being ridden or flown over; the camera is tied to it. */
  get rideFrame(): { dirX: number; dirZ: number; speed: number } | null {
    if (this.mode === 'ride') this.frame = this.riding;
    return this.mode === 'ride' || this.mode === 'air' ? this.frame : null;
  }

  /** Seconds since the fall, and how long the camera should stay under water. */
  wipeoutAge = 0;
  dunk = 0;
  /** Depth of the body under the surface during a fall. */
  sunk = 0;

  /** The hand that cuts the water. */
  get waterHand(): Vec3 | null {
    const side = this.mode === 'ride' ? this.animator.dragging : null;
    return side && this.figure(this.pose, 1).joints[`tip${side}`];
  }

  // ---- Life cycle ----

  spawn(x = this.config.startX, z = this.config.startZ, heading = v3(0, 0, -1)): void {
    this.physics.place(x, z, heading);
    this.mode = 'paddle';
    this.balance = 1;
    this.crouching = this.depth = this.popup = this.jumpWish = this.ready = this.boost = 0;
    this.paddled = this.rested = this.lookAgain = 0;
    this.offWave = 9;
    this.riding = null;
    this.coming = null;
    this.ragdoll = null;
    this.leashBoard = this.leashBefore = null;
    this.boardTrick = null;
    this.spin = this.flip = this.revert = this.shaken = 0;
    this.surgeX = this.surgeZ = 0;
    this.pose = {
      position: { ...this.physics.position }, forward: { ...this.physics.forward }, normal: { ...this.surface.normal }, velocity: { ...this.physics.velocity },
      lean: 0, air: 0, offset: v3(), slantForward: v3(), slantNormal: v3(),
    };
    this.previous = clonePose(this.pose);
    this.animator.reset('paddle');
    this.events.push({ type: 'spawn' });
  }

  /** Puts the player in front of a wave of a spot, on the move; for tests, demos and the title screen. */
  placeOnWave(w: WaveState, side: -1 | 1, breakDistance = 3, xi = 0.95): void {
    const v = w.wave;
    const peel = side > 0 ? v.peelRight : v.peelLeft;
    const along = v.peak + side * (Math.max(0, peel * w.since) + breakDistance * v.height);
    const r = this.sea.restOn(w, along, xi);
    const dir = v3(v.dirX, 0, v.dirZ), crest = v3(v.dirZ, 0, -v.dirX);
    this.spawn(r.x, r.z, addScaled(dir, crest, side * 0.7));
    this.events.pop();
    this.physics.velocity = addScaled(scale(dir, v.speed * 1.08), crest, side * peel * 0.5);
    this.pose.velocity = { ...this.physics.velocity };
    this.side = side;
    this.stand();
    this.catchWave(w.wave, side);
    this.boost = 0;
    this.popup = 1;
    this.animator.popUpDone();
  }

  /** On the feet and on the move at once: a game starts with speed, not with paddling. */
  go(speed: number): void {
    const p = this.physics;
    p.velocity = addScaled(this.surface.velocity, p.forward, speed);
    this.pose.velocity = { ...p.velocity };
    this.stand();
    this.popup = 1;
    this.animator.popUpDone();
  }

  step(input: PlayerInput, dt: number): void {
    this.previous = clonePose(this.pose);
    this.leashBefore = this.leashBoard;
    const pressed = input.action && !this.actionWas;
    this.actionWas = input.action;
    this.jumpWish = pressed ? 0.28 : Math.max(0, this.jumpWish - dt);
    if ((this.lookAgain -= dt) <= 0) {
      this.lookAgain = 0.12;
      this.coming = nextWave(this.sea, this.pose.position);
    } else if (this.coming) this.coming.eta -= dt;
    this.load = 0;
    this.sheltered = Math.max(0, this.sheltered - dt);
    switch (this.mode) {
      case 'paddle': this.paddle(input, dt); break;
      case 'dive': this.dive(input, dt); break;
      case 'ride': this.ride(input, dt); break;
      case 'air': this.fly(input, dt); break;
      case 'wipeout': this.tumble(dt); break;
      case 'swim': this.swim(input, pressed, dt); break;
      case 'mount': this.climbOn(dt); break;
    }
    if (this.mode !== 'wipeout') this.animate(input, dt);
  }

  // ---- Paddling ----

  private paddle(input: PlayerInput, dt: number): void {
    const c = this.config, p = this.physics;
    const effort = Math.min(1, Math.hypot(input.moveX, input.moveZ));
    const near = this.coming, wave = near && near.eta < 4 && near.height > 1 && !this.seaward(input, near.wave) ? near : null;
    this.ready += ((wave && wave.eta < 3.4 ? 1 : 0) - this.ready) * (1 - Math.exp(-5 * dt));
    let course = effort > 0.1 ? this.course(input.moveX, input.moveZ) : null;
    let top = effort * (input.sprint ? c.sprintSpeed : c.paddleSpeed);
    if (wave && effort < 0.1) {
      // Nobody has to be told to turn round and get going when a wave comes.
      course = this.course(wave.wave.dirX, wave.wave.dirZ);
      top = c.paddleSpeed * smooth(3.6, 2, wave.eta);
    }
    // Paddling the other way round first turns on the spot, then pulls ahead.
    const facing = course ? dot(normalize(flat(course)), normalize(flat(p.forward))) : 1;
    this.moveBoard({
      course, speed: top * clamp(0.35 + 0.65 * facing, 0.15, 1), push: c.paddleAccel, brake: effort > 0.1 ? 1.6 : 1.1,
      turnRate: c.paddleTurn * (1 + 0.7 * (1 - smooth(0.5, 4, p.waterSpeed))), turnAccel: 14, drag: 1.2, grip: 2.4,
    }, dt);
    if (this.mode !== 'paddle') return;
    if (effort < 0.1 && !wave) this.drift(1, dt);
    this.stroking(Math.max(effort, wave ? 0.8 * smooth(3.4, 2.4, wave.eta) : 0), input.sprint ? 1.5 : 1.05, dt);
    this.shaken *= Math.exp(-1.5 * dt);
    this.balance = 1;

    if (input.crouch) return this.goUnder();
    // Under a wave that comes down nobody gets to their feet.
    this.foam(input, dt);
    if (this.mode !== 'paddle') return;
    if (this.surface.normal.y < 0) return this.wipeout('lip');
    // On the feet: with speed, on demand, and above all when a wave takes the board.
    this.paddled = effort > 0.3 && p.waterSpeed > c.paddleSpeed * 0.6 ? this.paddled + dt : Math.max(0, this.paddled - 2 * dt);
    if (this.catches(input) || this.jumpWish > 0 || this.paddled > (input.sprint ? c.standSprint : c.standAfter)) {
      // Asked for from the belly, the jump comes as soon as the feet are on the board.
      const jump = this.jumpWish > 0;
      this.stand();
      if (jump) this.jumpWish = 1;
    }
  }

  /** The player steers against the waves: out to sea, over the crest. */
  private seaward(input: PlayerInput, w: Wave): boolean {
    return input.moveX * w.dirX + input.moveZ * w.dirZ < -0.35;
  }

  /** The wave under the board is there to be ridden. */
  private catches(input: PlayerInput): boolean {
    const s = this.surface, w = s.wave;
    if (!w || s.height < 0.7 || s.xi < 0.1 || s.xi > 2.7) return false;
    if (this.seaward(input, w.wave)) return false;
    // The tube is shut here: nothing left to ride.
    if (w.wave.variant > 0 && s.height > 1.8 && s.breakDistance < 0 && s.breakDistance > -4.5 && s.xi < 1.5) return false;
    return this.slope > this.config.standSlope || (s.white > 0.2 && s.height > 0.7);
  }

  /** Broken water: small foam shoves the board along, a big one throws the rider. */
  private foam(input: PlayerInput, dt: number): void {
    const s = this.surface, w = s.wave;
    if (!w || s.height < 0.6 || this.riding) return;
    const d = s.breakDistance, out = this.seaward(input, w.wave);
    // Whoever lies under the lip when it turns over goes with it.
    if (this.mode === 'paddle' && s.normal.y < 0.1 && s.height > 1.5) return this.wipeout('lip');
    if (s.xi < -0.4 || s.xi > 1.8 || this.sheltered > 0) return;
    // With enough speed the board punches through what is not too big, or flies off its top.
    const punch = this.mode === 'ride' && out ? 5.5 * smooth(5, 12, this.physics.waterSpeed) : 0;
    if (w.wave.variant > 0 && s.height > 2.6 + punch && d < -0.2 && d > -4.3 && s.xi > 0.35 && s.xi < 1.5) return this.wipeout('lip');
    if (s.white < 0.4) return;
    // What is left of a broken wave gets lower the longer it rolls.
    if (s.height * (0.42 + 0.36 * smooth(-16, -6, d)) > (out ? 1.6 + punch : 3.6)) return this.wipeout('whitewater');
    this.shaken = Math.min(1, this.shaken + dt * 2);
    this.surge(v3(w.wave.dirX, 0, w.wave.dirZ), w.wave.speed * (punch ? 0.1 : 0.7), punch ? 0.7 : 2, dt);
  }

  private stand(): void {
    this.mode = 'ride';
    this.popup = 0;
    this.balance = 1;
    this.jumpWish = this.ready = this.paddled = this.rested = this.boost = 0;
    this.riding = null;
    this.rising = this.falling = 0;
    // Pushing off gives the first metres.
    const p = this.physics;
    if (p.waterSpeed < 7) p.velocity = addScaled(p.velocity, p.forward, 7 - p.waterSpeed);
    this.animator.popUpNow();
    this.events.push({ type: 'stand' });
  }

  /** From here on this wave carries the rider. */
  private catchWave(w: Wave, side: -1 | 1 | 0 = 0): void {
    const s = this.surface, v = this.physics.velocity, again = this.offWave < 2 && this.rideDistance > 0;
    this.riding = w;
    this.boost = this.config.boostTime;
    if (!again) {
      this.rideTime = this.rideDistance = this.barrelTime = 0;
      this.rideTop = this.speed;
    }
    this.offWave = 0;
    // Go where the board already runs; when that is straight ahead, towards the open face.
    const along = v.x * w.dirZ - v.z * w.dirX;
    this.side = side || (Math.abs(along) > 3 && s.breakDistance > 3 ? (along > 0 ? 1 : -1) : s.open);
    if (!again) this.events.push({ type: 'takeoff', height: s.height, kind: w.spot.kind });
  }

  private goUnder(): void {
    this.leaveWave(true);
    this.mode = 'dive';
    this.depth = this.timer = this.ready = this.crouching = 0;
    this.passedUnder = false;
    this.events.push({ type: 'dive' });
  }

  private stroking(effort: number, rate: number, dt: number, splash = true): void {
    this.strokePower += (effort - this.strokePower) * (1 - Math.exp(-4 * dt));
    const before = this.stroke;
    this.stroke += rate * (0.35 + 0.65 * this.strokePower) * (this.strokePower > 0.05 ? 1 : 0) * dt;
    // One hand enters the water every half turn.
    if (Math.floor(before * 2) !== Math.floor(this.stroke * 2) && this.strokePower > 0.25 && splash) {
      this.events.push({ type: 'stroke', side: Math.floor(this.stroke * 2) % 2 ? 1 : -1, power: this.strokePower * rate });
    }
  }

  // ---- Diving under a wave ----

  private dive(input: PlayerInput, dt: number): void {
    const c = this.config;
    this.timer += dt;
    const s0 = this.surface, big = s0.wave ? s0.height : this.coming && this.coming.eta < 3 ? this.coming.height : 0;
    const down = (input.crouch && this.timer < c.diveHold) || this.timer < 0.8;
    // The bigger the wave overhead, the deeper it takes.
    const target = down ? c.diveDepth + clamp(big * 0.2, 0, 1.4) : 0;
    this.depth += clamp((target - this.depth) * 3.2, -c.diveRise, c.diveSink) * dt;
    const effort = Math.min(1, Math.hypot(input.moveX, input.moveZ));
    const course = effort > 0.1 ? this.course(input.moveX, input.moveZ) : null;
    const speed = (input.sprint ? c.diveSprint : c.diveSpeed) * (0.55 + 0.45 * effort);
    this.moveBoard({ course, speed, push: 5, brake: 1.4, turnRate: c.paddleTurn, turnAccel: 14, drag: 1.1, grip: 4 }, dt, true);
    this.stroking(0.4 + 0.6 * effort, input.sprint ? 1.5 : 1, dt, false);
    const s = this.surface, w = s.wave;
    if (w && s.height > 0.5) {
      const dir = v3(w.wave.dirX, 0, w.wave.dirZ);
      const danger = Math.max(s.white, w.wave.variant > 0 && s.breakDistance < 0.2 && s.breakDistance > -5 && s.xi > 0.4 && s.xi < 1.8 ? 0.8 : 0) * (s.xi > -0.8 ? 1 : 0);
      if (danger > 0.3) {
        this.passedUnder = true;
        // The turbulence reaches down about as far as the broken wave is high.
        const reach = 0.35 + s.height * 0.24;
        const felt = clamp((reach - this.depth) / reach, 0, 1) * danger;
        this.shaken = Math.max(this.shaken, felt);
        this.surge(dir, w.wave.speed * 0.5 * felt, 1.6 * felt, dt);
        if (felt > 0.8 && s.height > 2.4) return this.wipeout('whitewater');
      } else if (s.xi < 0.4 && s.xi > -0.6 && s.height > 1.2) this.passedUnder = true;
    }
    this.shaken *= Math.exp(-1.2 * dt);
    if (!down && this.depth < 0.12) {
      this.depth = 0;
      this.mode = 'paddle';
      // Coming up with way on, the rider is on the feet again at once.
      this.paddled = effort > 0.3 ? c.standAfter - 0.25 : 0;
      this.events.push({ type: 'surface', passed: this.passedUnder });
    }
  }

  /** Lets moving water carry the board towards `speed` along `dir`. */
  private surge(dir: Vec3, speed: number, rate: number, dt: number): void {
    const v = this.physics.velocity;
    const now = dot(v, dir);
    if (now < speed) this.physics.velocity = addScaled(v, dir, (speed - now) * (1 - Math.exp(-rate * dt)));
  }

  // ---- Riding ----

  private ride(input: PlayerInput, dt: number): void {
    const c = this.config, p = this.physics, s = this.surface;
    this.popup = Math.min(1, this.popup + dt / c.popupTime);
    this.boost = Math.max(0, this.boost - dt);
    const w = s.wave;
    if (this.riding) {
      const same = w?.wave === this.riding;
      // Rolled on without the rider, ran out, or another wave took over.
      if (!same || s.height < 0.5 || s.xi < -0.75 || s.xi > 3.6) this.offWave += dt;
      else this.offWave = 0;
      if (this.offWave > 0.25) this.riding = null;
    } else this.offWave += dt;
    if (!this.riding && this.catches(input)) this.catchWave(w!.wave);
    if (this.offWave > 1.6) this.leaveWave(true);
    const riding = this.riding;
    // In front of a wave it dives, on the wall it tucks.
    if (input.crouch && (!riding || (this.popup >= 1 && this.surface.xi > 1.9))) return this.goUnder();
    this.crouching += ((input.crouch ? 1 : 0) - this.crouching) * (1 - Math.exp(-9 * dt));
    const wish = Math.min(1, Math.hypot(input.moveX, input.moveZ));
    const before = this.pose.position;

    let drive: Drive;
    let climbing = 0;
    if (riding && w) {
      const v = riding;
      const crestX = v.dirZ, crestZ = -v.dirX;
      const now = p.velocity.x * crestX + p.velocity.z * crestZ;
      if (Math.abs(now) > 2.5 && this.boost <= 0 && (now > 0 ? 1 : -1) !== this.side) {
        this.side = now > 0 ? 1 : -1;
        if (this.rideTime > 1) this.events.push({ type: 'turn', kind: 'cutback', power: clamp(p.waterSpeed / 14, 0, 1) });
      }
      const es = input.moveX * crestX + input.moveZ * crestZ, eu = input.moveX * v.dirX + input.moveZ * v.dirZ;
      const d = s.breakDistance, peel = this.side > 0 ? v.peelRight : v.peelLeft;

      // Along the wave: hands off settles just ahead of the breaking part.
      let hold = peel;
      if (this.side === s.open && d < 20) {
        if (d > 4) hold -= clamp((d - 4) * 1.5, 0, 0.55 * peel);
        else if (d < 2.6) hold += clamp((2.6 - d) * 2.4, 0, 6);
        // Deep in the tube the water that rushes out of it takes the board along.
        if (d < -0.8) hold += clamp((-0.8 - d) * 5, 0, 12);
      }
      const tube = v.variant > 0 ? smooth(1.4, 0, d) * smooth(-5, -4, d) : 0;
      hold = Math.max(hold, 5);
      // Slowing down lets the tube catch up, but not further than it can still be left.
      const forwards = Math.max(es * this.side, -1 + tube * smooth(-0.5, -2.1, d));
      let along = this.side * hold;
      if (forwards > 0.12) along = this.side * (hold + forwards * (c.trim + (input.sprint ? c.sprintTrim : 0)));
      else if (forwards < -0.12) along = this.side * (hold + forwards * (hold + 6) * (1 - 0.5 * (v.variant > 0 ? smooth(2.6, 0.6, d) : 0)));
      along *= 0.35 + 0.65 * smooth(0.3, 1, this.popup);

      // Up and down the face. `down` is relative to the wave, + towards the shore.
      const reach = (c.climbBase + c.climbPerSpeed * v.speed) * (input.sprint ? 1.18 : 1);
      let down: number;
      if (eu > 0.14) down = eu * reach * clamp((2.7 - s.xi) / 0.8, 0, 1);
      else if (eu < -0.14) down = eu * reach;
      else down = clamp((c.lineXi + 0.2 * tube - s.xi) * v.height * 2, -0.55 * reach, (0.6 + 0.9 * tube) * reach);
      // Under the lip the wall leans over: the feet keep the board away from its roof.
      if (tube > 0 && s.xi < 0.95) down = Math.max(down, tube * reach * clamp((0.95 - s.xi) / 0.2, 0, 1.6));
      if (this.boost > 0) down = Math.max(down, 0.3 * reach * clamp((1.7 - s.xi) / 0.7, 0, 1));
      // Climbing under a throwing lip leads nowhere.
      if (down < 0 && v.variant > 0 && d < 1.2 && d > -4) down *= clamp((s.xi - 0.95) / 0.4, 0, 1);
      climbing = -down;

      const stretch = Math.max(0.45, length(addScaled(scale(s.tangentX, v.dirX), s.tangentZ, v.dirZ)));
      const ru = v.speed + down / stretch;
      const rx = crestX * along + v.dirX * ru, rz = crestZ * along + v.dirZ * ru;
      const course = addScaled(scale(s.tangentX, rx), s.tangentZ, rz);
      // A wave gives as much as its height and slope hold; the first moment on it always takes along.
      const power = smooth(0.35, 1.6, s.height) * smooth(0.03, 0.22, this.slope), early = smooth(0, 0.35, this.boost);
      drive = {
        course, speed: length(course), push: c.pushMax * (0.4 + 0.6 * power) + (input.sprint ? 1.6 : 0) + c.boostPush * early + 20 * tube * Math.max(smooth(-1, -2.4, d), smooth(0.98, 0.75, s.xi)), brake: c.brakeMax,
        turnRate: c.turnRate * (1 - 0.3 * this.crouching) * (1 + 0.4 * early), turnAccel: c.turnAccel * (1 + 0.5 * early), drag: 1 - 0.18 * this.crouching, grip: c.grip * (1 + early),
      };
    } else {
      // Between the waves the board runs on, wherever the player points it.
      const course = wish > 0.12 ? this.course(input.moveX, input.moveZ) : null;
      const top = wish * (input.sprint ? c.glideSprint : c.glideSpeed);
      const on = wish > 0.12, slow = 1 - smooth(3, 7, p.waterSpeed);
      drive = { course, speed: top, push: on ? c.glidePush : 0, brake: on ? 1.5 : 0.5 + 1.2 * slow, turnRate: c.glideTurn, turnAccel: c.glideCarve, drag: on ? 0.6 : 1.2, grip: 5.5 };
      if (on) p.velocity = addScaled(p.velocity, this.wind, 0.25 * dt);
      this.backwash(dt);
      if (!on) this.drift(slow, dt);
    }

    this.moveBoard(drive, dt);
    if (this.mode !== 'ride') return; // hit something
    const next = this.surface, nw = next.wave;
    if (riding) {
      this.rideTime += dt;
      this.rideDistance += length(sub(this.pose.position, before));
      this.rideTop = Math.max(this.rideTop, this.speed);
      this.turns(climbing, next, dt);
      this.carved = 0;
    } else this.carve(dt);

    // Into the air: on demand anywhere, and by itself off the top of a wave met with speed.
    if (this.popup >= 0.85) {
      const away = !!nw && !riding && this.outbound(nw.wave);
      const crest = !!nw && next.height > 0.9 && next.xi < 0.62 && next.xi > -0.75 && (away || next.breakDistance > 0.9 || nw.wave.variant === 0 || next.breakDistance < -5);
      // Asked for on the way up, the jump waits for the top, where it is worth most.
      // The folded front of a wave that is just breaking cannot be ridden up: it throws the board off at once.
      const burst = away && next.height > 1.6 && nw.wave.variant > 0 && next.breakDistance < 0.4 && next.breakDistance > -8.5 && next.xi < 1.45 && next.xi > -0.3;
      if (burst) {
        this.launch(nw, this.jumpWish > 0, 0, true);
        return;
      }
      if (this.jumpWish > 0 && away && next.height > 1.4 && next.xi >= 0.62 && next.xi < 2.3) this.jumpWish = Math.max(this.jumpWish, 0.12);
      else if (this.jumpWish > 0 || (crest && p.lift > c.launchSpeed && p.velocity.y > 1.5)) {
        const over = !!nw && crest && (away || (input.sprint && this.seaward(input, nw.wave)));
        this.launch(nw && next.height > 0.7 && next.xi > -0.75 && next.xi < 2.4 && (riding || over) ? nw : null, this.jumpWish > 0, Math.max(climbing, 0), over);
        return;
      }
    }

    // --- Balance: forgiving, but broken water and hard slams are felt.
    let stress = 0;
    const crouch = 1 - 0.6 * this.crouching;
    const side = Math.abs(p.turning) * p.waterSpeed;
    this.load = clamp(side / c.turnAccel, 0, 1.5);
    stress += next.white * smooth(1.8, 7, next.height) * 0.7 * crouch;
    if (this.inBarrel) stress += 0.08 * (1 - this.crouching);
    this.shaken += (next.white * smooth(0.6, 2, next.height) - this.shaken) * (1 - Math.exp(-4 * dt));
    if (p.impact > 4) this.balance -= clamp((p.impact - 4) * 0.04 * crouch, 0, 0.2);
    this.balance = clamp(this.balance + ((stress > 0.02 ? 0 : c.balanceRegain + c.balanceCrouch * this.crouching) - stress) * dt, 0, 1);

    if (this.inBarrel) this.barrelTime += dt;
    else this.endBarrel(next.breakDistance > 0);

    if (riding && nw && next.height > 1.2 && nw.wave.variant > 0 && this.boost <= 0) {
      const d = next.breakDistance;
      // The tube shuts, or the board hangs on the lip that throws.
      if (d < -4.4 && d > -6.5 && next.xi > -0.1 && next.xi < 1.6) return this.wipeout('closeout');
      if (d < 0.2 && d > -4.3 && next.xi > -0.3 && next.xi < 0.42) return this.wipeout('falls');
    }
    if (!riding) this.foam(input, dt);
    if (this.mode !== 'ride') return;
    // Nobody stands on the ceiling of a wave that folds over.
    if (!riding && next.normal.y < -0.2) return this.wipeout('lip');
    if (this.balance <= 0) return this.wipeout('balance');

    // Standing still with nothing coming: down on the board again.
    this.rested = !riding && p.waterSpeed < 2.4 && wish < 0.12 ? this.rested + dt : 0;
    if (this.rested > c.restAfter && !(this.coming && this.coming.eta < 5)) this.lieDown();
  }

  /** 0..1: how hard the trough of a big wave drags the board towards it. */
  pull = 0;
  /** Before it breaks a big wave draws the water up its face, and everything that floats on it. */
  private backwash(dt: number): void {
    const next = this.coming;
    const want = next && !this.riding && next.eta > 0 && next.eta < 3 ? (next.wave.spot.kind === SIDE_SWELL ? smooth(2.4, 6, next.height) : smooth(6, 14, next.height)) * smooth(3, 0.8, next.eta) : 0;
    this.pull += (want - this.pull) * (1 - Math.exp(-6 * dt));
    if (!next || this.pull < 0.02) return;
    const p = this.physics;
    p.velocity = addScaled(p.velocity, v3(next.wave.dirX, 0, next.wave.dirZ), -7 * this.pull * dt);
  }

  /** A board that nobody steers goes with wind and water, and turns a little as it likes. */
  private drift(share: number, dt: number): void {
    const p = this.physics, t = this.sea.time;
    p.velocity = addScaled(p.velocity, v3(this.wind.x * 0.1 + 0.5 * Math.sin(t * 0.19), 0, this.wind.z * 0.1 + 0.5), share * dt);
    p.forward = rotate(p.forward, p.surface.normal, share * 0.16 * Math.sin(t * 0.37) * dt);
  }

  /** Already on the way out to sea with some speed. */
  private outbound(w: Wave): boolean {
    const v = this.physics.velocity;
    return v.x * w.dirX + v.z * w.dirZ < -1.5;
  }

  /** A hard turn over open water counts once, when it has really changed the course. */
  private carve(dt: number): void {
    const p = this.physics, side = Math.sign(p.turning);
    this.load = clamp((Math.abs(p.turning) * p.waterSpeed) / this.config.glideCarve, 0, 1.5);
    if (this.load < 0.4 || side !== this.carveSide) {
      this.carved = 0;
      this.carveSide = side;
      return;
    }
    const before = this.carved;
    this.carved += Math.abs(p.turning) * dt;
    if (before < 0.8 && this.carved >= 0.8) this.events.push({ type: 'turn', kind: 'carve', power: clamp(p.waterSpeed / 18, 0.3, 1.2), open: true });
  }

  /** Counts hard changes of direction high on the wave and deep at its foot. */
  private turns(climbing: number, s: SurfaceSample, dt: number): void {
    if (climbing > 2) {
      if (this.falling > 0.35 && s.xi > 1.5 && this.load > 0.5) this.events.push({ type: 'turn', kind: 'bottom', power: this.load });
      this.rising += dt;
      this.falling = 0;
      this.highest = Math.min(this.rising < dt * 2 ? 9 : this.highest, s.xi);
    } else if (climbing < -2) {
      if (this.rising > 0.35 && this.highest < 1.0 && s.height > 1.1) {
        this.events.push({ type: 'turn', kind: this.highest < 0.72 ? 'snap' : 'carve', power: clamp(this.physics.waterSpeed / 14, 0.3, 1) });
      }
      this.falling += dt;
      this.rising = 0;
    }
  }

  private endBarrel(made: boolean): void {
    if (made && this.barrelTime > 0.4) {
      this.events.push({ type: 'barrel', seconds: this.barrelTime });
      if (this.mode === 'ride') this.animator.cheer(this.barrelTime > 2.5);
    }
    this.barrelTime = 0;
  }

  /** The ride is over; what it was worth is told once. */
  private leaveWave(made: boolean): void {
    this.endBarrel(made);
    this.riding = null;
    if (this.rideDistance > 0 && made) this.events.push({ type: 'kickout', seconds: this.rideTime, distance: this.rideDistance, top: this.rideTop });
    this.rideTime = this.rideDistance = this.rideTop = 0;
  }

  private lieDown(): void {
    this.leaveWave(true);
    this.mode = 'paddle';
    this.crouching = this.paddled = this.rested = 0;
    this.animator.lieDown();
  }

  /** Any wanted direction as a course for the board: up and down count as well as along. */
  private course(x: number, z: number): Vec3 {
    const s = this.surface;
    return addScaled(scale(s.tangentX, x), s.tangentZ, z);
  }

  /** One step on (or, when `under`, below) the water, with the shore, rocks and currents. */
  private moveBoard(drive: Drive, dt: number, under = false): void {
    const p = this.physics, pose = this.pose;
    this.currents(dt);
    p.step(drive, dt);
    const s = p.surface, n = s.normal;
    let at = { ...s.position };
    if (under) {
      // Waves are felt less the deeper it gets.
      at = v3(at.x, at.y * Math.exp(-this.depth * 0.22) - this.depth, at.z);
    }
    this.hitGround(at, dt);
    pose.position = at;
    pose.velocity = scale(sub(at, this.previous.position), 1 / dt);
    this.revert = towards(this.revert, 0, 7 * dt);
    const up = under ? normalize(lerp(n, v3(0, 1, 0), smooth(0.2, 1.4, this.depth))) : n;
    const nose = normalize(tangential(rotate(p.forward, n, this.revert), up));
    // Diving points the nose down, coming up lifts it.
    const pitch = under ? clamp((this.previous.position.y - at.y + s.velocity.y * dt * Math.exp(-this.depth * 0.22)) / dt / 5, -0.55, 0.75) : 0;
    this.divePitch += (pitch - this.divePitch) * (1 - Math.exp(-8 * dt));
    const right = cross(up, nose);
    pose.forward = rotate(nose, right, this.divePitch);
    pose.normal = rotate(up, right, this.divePitch);
    // Lean follows the turn and its force. Positive = to the right.
    const wanted = this.mode === 'ride' ? clamp((-p.turning * p.waterSpeed) / 24, -1, 1) : clamp(-p.turning * 0.22, -0.3, 0.3);
    pose.lean += (wanted - pose.lean) * (1 - Math.exp(-9 * dt));
    this.settlePose(dt);
  }
  private divePitch = 0;

  private settlePose(dt: number): void {
    const pose = this.pose, settle = Math.exp(-12 * dt);
    pose.air = Math.max(0, pose.air - 6 * dt);
    pose.offset = scale(pose.offset, settle);
    pose.slantForward = scale(pose.slantForward, settle);
    pose.slantNormal = scale(pose.slantNormal, settle);
  }

  /** The open sea pushes back: the world ends in currents, not in walls. */
  current = 0;
  private currents(dt: number): void {
    const p = this.pose.position;
    const x = smooth(2350, 2900, Math.abs(p.x)) * -Math.sign(p.x), z = smooth(-2350, -2850, p.z);
    this.current = Math.min(1, Math.hypot(x, z));
    if (this.current <= 0) return;
    this.surgeX = x * 9; this.surgeZ = z * 9;
    this.physics.velocity = addScaled(this.physics.velocity, v3(this.surgeX, 0, this.surgeZ), dt);
  }

  private hitGround(at: Vec3, dt: number): void {
    const p = this.physics, map = this.sea.map;
    const rock = this.collide(at, 0.75);
    let normal: Vec3 | null = null, depth = 0;
    if (rock) ({ normal, depth } = rock);
    else {
      const ground = map.height(at.x, at.z);
      if (ground > -0.32) {
        const up = map.slope(at.x, at.z);
        const l = Math.hypot(up.x, up.z) || 1;
        normal = v3(-up.x / l, 0, -up.z / l);
        depth = clamp((ground + 0.32) / Math.max(l, 0.05), 0, 0.6);
      }
    }
    if (!normal) return;
    const hit = -dot(p.velocity, normal);
    const sand = !rock && Math.hypot(map.slope(at.x, at.z).x, map.slope(at.x, at.z).z) < 0.14;
    if (hit > 0) p.velocity = addScaled(scale(p.velocity, Math.exp(-3 * dt)), normal, hit * (sand ? 1 : 1.25));
    // Slide out of the shallows.
    p.x += normal.x * depth * Math.min(1, 6 * dt);
    p.z += normal.z * depth * Math.min(1, 6 * dt);
    if (this.mode === 'ride' && !sand && hit > 5) this.wipeout('rock');
    else if (this.mode === 'ride' && sand && p.waterSpeed < 3) this.lieDown();
  }

  // ---- In the air ----

  /** `w` is the wave to come back to; null for a hop over open water. */
  private launch(w: WaveState | null, jumped: boolean, climb: number, over: boolean): void {
    const c = this.config, p = this.physics, s = this.surface;
    const v = { ...p.velocity };
    let up: number;
    if (w) {
      const q = w.wave, dir = v3(q.dirX, 0, q.dirZ), crest = v3(q.dirZ, 0, -q.dirX);
      const size = smooth(0.8, 6, s.height), lip = smooth(1.35, 0.6, s.xi);
      // The lip throws a rider who meets it with speed; a jump adds to that.
      const thrown = Math.max(v.y, (1.6 + 0.55 * climb) * size * lip);
      up = thrown + (jumped ? c.popSpeed * (0.8 + 0.5 * size * lip) : 0);
      if (over) {
        // Speed against the wave and its height are what throws the board into the sky.
        const meet = q.speed - dot(p.velocity, dir), high = smooth(0.8, 8, s.height), extra = 0.12 * clamp(meet - 12, 0, 18) + 0.22 * clamp(s.height - 8, 0, 9);
        // A better jumper gets more out of the same crest.
        const legs = c.popSpeed / 7.6;
        up = jumped ? (8.2 + 4.4 * high + 1.15 * extra) * legs : 4 + 3.2 * high + 0.7 * extra;
      } else up = Math.min(up, (9 + 5 * size) * (c.popSpeed / 7.6));
      const along = dot(p.velocity, crest);
      this.launchAlong = Math.abs(along);
      const ahead = over ? Math.min(dot(p.velocity, dir), q.speed - 5 - size * 3) : q.speed + (s.breakDistance < 2.8 ? 4 : 2) * size;
      this.pose.velocity = addScaled(addScaled(scale(crest, along), dir, ahead), v3(0, 1, 0), 0);
    } else {
      up = Math.max(v.y, 0) + (jumped ? c.hopSpeed + 0.05 * p.waterSpeed : 0);
      this.pose.velocity = v3(v.x, 0, v.z);
    }
    up = Math.min(up, c.launchMax);
    if (up < 1.4) return;
    this.pose.velocity.y = up;
    this.mode = 'air';
    this.jumpWish = 0;
    this.over = over || !w;
    this.launchWave = w;
    this.riding = null;
    this.frame = w ? w.wave : null;
    this.airTime = this.grabTime = this.spin = this.flip = this.revert = 0;
    this.airUp = { ...this.pose.normal };
    this.airForward = { ...this.pose.forward };
    this.spinReady = this.flipReady = this.grabReady = false;
    this.kicks = this.flips = this.shoves = this.holdTime = this.boardHeld = 0;
    this.boardWas = true;
    this.boardTrick = null;
    this.grabKind = null;
    this.airLeft = (2 * up) / c.airGravity;
    this.endBarrel(true);
    this.events.push({ type: 'launch', speed: up, height: w ? s.height : 0, over });
  }

  private fly(input: PlayerInput, dt: number): void {
    const c = this.config, pose = this.pose;
    this.airTime += dt;
    let lean = clamp(input.right, -1, 1), trim = clamp(input.ahead, -1, 1);
    if (Math.abs(lean) < 0.2) this.spinReady = true;
    if (Math.abs(trim) < 0.2) this.flipReady = true;
    if (!input.grab) this.grabReady = true;

    // The direction that chose the board trick does not turn the rider as well.
    if (this.boardTrick === 'flip') trim = 0;
    else if (this.boardTrick === 'shove') lean = 0;
    const v = pose.velocity;
    v.y -= c.airGravity * dt;
    v.x += this.wind.x * 0.5 * dt;
    v.z += this.wind.z * 0.5 * dt;
    const w = this.launchWave ? this.sea.waves.states.find((s) => s.wave === this.launchWave!.wave) ?? null : null;
    let level = v3(0, 1, 0);
    const back = w && !this.over;
    // Where the water will be when the rider gets there.
    const floor = back ? w.amp * 0.32 : this.sea.heightAt(pose.position.x + v.x * this.airLeft * 0.7, pose.position.z + v.z * this.airLeft * 0.7);
    const left = Math.max(0.12, (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * c.airGravity * Math.max(0.2, pose.position.y - floor)))) / c.airGravity);
    if (back) {
      // Come down on the same face: the wave moves on at a known speed, so aim ahead of its crest.
      const q = w.wave, H = q.height;
      const dx = pose.position.x - w.x, dz = pose.position.z - w.z;
      const s = dx * q.dirZ - dz * q.dirX;
      const u = dx * q.dirX + dz * q.dirZ - q.bend * s * s - q.wobble * Math.sin(s * 0.017 + q.phase);
      const pull = 1 - Math.exp(-(this.airTime < 0.3 ? 1 : 4.5) * dt);
      const wantU = q.speed + clamp((0.58 * H - u) / left, -14, 14);
      const nowU = v.x * q.dirX + v.z * q.dirZ, nowS = v.x * q.dirZ - v.z * q.dirX;
      const peel = this.side > 0 ? q.peelRight : q.peelLeft;
      // Not into the part that is about to break.
      const front = peel * (w.since + left);
      const land = Math.abs(s - q.peak) + this.launchAlong * left;
      const wantS = this.side * (peel + clamp((front + 2.9 * H - land) / Math.max(left, 0.5), -4, 6));
      const du = (wantU - nowU) * pull, ds = (wantS - nowS) * (1 - Math.exp(-1.5 * dt));
      v.x += q.dirX * du + q.dirZ * ds;
      v.z += q.dirZ * du - q.dirX * ds;
      level = normalize(v3(q.dirX * 0.5, 1, q.dirZ * 0.5));
    } else {
      // Free flight can be steered a little until a trick takes over the keys.
      const drift = c.airDrift * dt;
      if (!this.spinReady || !this.flipReady) {
        v.x += clamp(input.moveX * Math.max(8, Math.hypot(v.x, v.z)) - v.x, -drift, drift) * (this.spinReady ? 0.3 : 1);
        v.z += clamp(input.moveZ * Math.max(8, Math.hypot(v.x, v.z)) - v.z, -drift, drift) * (this.spinReady ? 0.3 : 1);
      }
      if (left < 0.45) level = this.sea.sample(pose.position.x + v.x * left, pose.position.z + v.z * left).normal;
    }
    this.airLeft = left;
    pose.position = addScaled(pose.position, v, dt);

    // Tricks. Letting go finishes the rotation at the nearest clean angle.
    // A turn that cannot be finished any more is not started, and one that is under way hurries up.
    const rest = (a: number, part: number, sign: number) => (sign > 0 ? Math.ceil(a / part - 0.02) * part - a : a - Math.floor(a / part + 0.02) * part);
    const spinning = this.spinReady && Math.abs(lean) > 0.2 && (left > 0.42 || rest(this.spin, Math.PI, lean) < c.spinRate * left);
    const flipping = this.flipReady && Math.abs(trim) > 0.2 && (left > 0.9 || (Math.abs(this.flip) > 0.3 && rest(this.flip, TURN, trim) < c.flipRate * left * 1.1));
    const spun = this.spin, flipped = this.flip;
    if (spinning) this.spin += lean * c.spinRate * dt;
    else this.spin = towards(this.spin, nearestTurn(this.spin, Math.PI), this.alignRate(this.spin, Math.PI, left) * dt);
    if (flipping) this.flip += trim * c.flipRate * dt;
    else this.flip = towards(this.flip, nearestTurn(this.flip, TURN), this.alignRate(this.flip, TURN, left) * dt);
    const ease = 1 - Math.exp(-12 * dt);
    this.spinShare += (clamp((this.spin - spun) / (c.spinRate * dt), -1, 1) - this.spinShare) * ease;
    this.flipShare += (clamp((this.flip - flipped) / (c.flipRate * dt), -1, 1) - this.flipShare) * ease;
    this.moveBoardInAir(input, left, dt);
    const grabbing = this.grabReady && input.grab && !this.boardTrick;
    // The direction held when the hand goes down picks the grab.
    if (grabbing && !this.grabKind) {
      this.lastGrab = trim > 0.3 ? 'nose' : trim < -0.3 ? 'tail' : Math.abs(lean) > 0.3 ? 'method' : 'indy';
    }
    this.grabKind = grabbing ? this.lastGrab : null;
    if (grabbing) this.grabTime += dt;
    pose.lean += ((spinning ? lean : 0) - pose.lean) * (1 - Math.exp(-10 * dt));
    pose.air = Math.min(1, pose.air + 7 * dt);

    // Level out first, then line up with the water that is coming.
    const target = left < 0.45 ? level : v3(0, 1, 0);
    this.airUp = normalize(lerp(this.airUp, target, 1 - Math.exp(-(left < 0.45 ? 9 : 4) * dt)));
    const ahead = normalize(v3(v.x, 0, v.z));
    this.airForward = normalize(tangential(lerp(this.airForward, ahead, 1 - Math.exp(-4 * dt)), this.airUp));
    // Positive spin turns the nose to the rider's right.
    const nose = rotate(this.airForward, this.airUp, -this.spin);
    const axis = cross(this.airUp, nose);
    pose.forward = rotate(nose, axis, this.flip);
    pose.normal = rotate(this.airUp, axis, this.flip);
    pose.offset = scale(sub(this.airUp, pose.normal), MIDDLE);
    // What was left of the landing before must be gone at the next one.
    const settle = Math.exp(-12 * dt);
    pose.slantForward = scale(pose.slantForward, settle);
    pose.slantNormal = scale(pose.slantNormal, settle);

    if (this.airTime < 0.1 || v.y > 0) return;
    const gap = this.sea.nearest(pose.position);
    if (gap.distance <= 0.03) this.land(gap.x, gap.z);
  }

  /** Fast enough to be straight when the water comes. */
  private alignRate(angle: number, part: number, left: number): number {
    const c = this.config, missing = Math.abs(angle - nearestTurn(angle, part));
    return clamp(missing / Math.max(0.08, left - 0.12), c.alignRate, c.alignRate * 1.7);
  }

  /** Tricks in which the board leaves the feet. It must be back before the water comes. */
  private moveBoardInAir(input: PlayerInput, left: number, dt: number): void {
    const c = this.config;
    // One key: a tap sends the board round, holding it takes the board in the hand.
    const pressed = input.board && !this.boardWas, released = !input.board && this.boardWas;
    this.boardWas = input.board;
    if (pressed) this.boardHeld = 1e-6;
    if (!this.boardTrick) {
      if (this.boardHeld <= 0) return;
      this.boardHeld += dt;
      const tapped = released || !input.board;
      if (!tapped && this.boardHeld < 0.17) return;
      this.boardHeld = 0;
      if (tapped ? left > c.kickTime + 0.06 : left > 2 * c.holdMove + 0.1) {
        // With a direction: W and S roll the board, A and D turn it flat.
        const roll = Math.abs(input.ahead) > 0.3, turn = Math.abs(input.right) > 0.3;
        this.boardTrick = !tapped ? 'hold' : roll ? 'flip' : turn ? 'shove' : 'spin';
        this.boardSide = tapped && roll ? Math.sign(input.ahead) : tapped && turn ? Math.sign(input.right) : 1;
      } else return;
      this.events.push({ type: 'board', kind: this.boardTrick });
      this.boardP = 0;
    }
    if (this.boardTrick === 'spin' || this.boardTrick === 'flip' || this.boardTrick === 'shove') {
      this.boardP += dt / c.kickTime;
      if (this.boardP < 1) return;
      if (this.boardTrick === 'spin') this.kicks++;
      else if (this.boardTrick === 'flip') this.flips++;
      else this.shoves++;
      this.boardTrick = null;
    } else if (this.boardTrick === 'hold') {
      // Once started it always gets all the way out, so a short press works too.
      const out = (input.board || this.holdTime === 0) && left > c.holdMove + 0.12;
      this.boardP = clamp(this.boardP + (out ? dt : -dt) / c.holdMove, 0, 1);
      if (this.boardP >= 1) this.holdTime += dt;
      if (this.boardP <= 0) this.boardTrick = null;
    }
  }

  private land(x: number, z: number): void {
    const c = this.config, pose = this.pose, p = this.physics;
    const degrees = (a: number) => (Math.abs(a) * 180) / Math.PI;
    const spin = nearestTurn(this.spin, Math.PI), flip = nearestTurn(this.flip, TURN);
    const error = Math.max(degrees(this.spin - spin), degrees(this.flip - flip));
    p.x = x;
    p.z = z;
    p.forward = { ...this.airForward };
    p.settle();
    const s = p.surface;
    const slam = -dot(sub(pose.velocity, s.velocity), s.normal);
    const away = this.boardTrick === 'hold' ? this.boardP > 0.12 : !!this.boardTrick && this.boardP < 0.9;
    if (error > c.sketchyAngle || away || slam > c.slamMax) return this.wipeout('landing');
    const quality: LandingQuality = error < c.perfectAngle && slam < c.slamSoft ? 'perfect' : error < c.cleanAngle ? 'clean' : 'sketchy';
    this.mode = 'ride';
    this.popup = 1;
    this.boardTrick = null;
    this.grabKind = null;
    this.spinShare = this.flipShare = 0;
    this.rising = this.falling = this.rested = 0;
    this.offWave = 0;
    this.frame = null;
    // Back on the same face the ride goes on.
    const face = s.wave;
    if (this.launchWave && face?.wave === this.launchWave.wave && s.xi > -0.4 && s.xi < 3 && !this.over) {
      this.riding = face.wave;
      this.boost = 0.35;
    }
    this.animator.land(slam, quality === 'sketchy' ? 1 : quality === 'clean' ? 0.25 : 0);
    const style = Math.abs(flip) / TURN + Math.abs(spin) / TURN + this.kicks + this.flips + this.shoves + (this.holdTime > 0 ? 1.5 : 0);
    if (quality === 'perfect' && style >= 1) this.animator.cheer(style >= 2);
    this.balance = clamp(this.balance - { perfect: 0, clean: 0.06, sketchy: 0.35 }[quality] - Math.max(0, slam - c.slamSoft) * 0.02, 0.15, 1);
    // What is left of the fall after the water took its part.
    const run = tangential(sub(pose.velocity, s.velocity), s.normal);
    // A good landing turns the fall into speed.
    const boost = { perfect: 3.2, clean: 1.2, sketchy: -3 }[quality], least = { perfect: 12, clean: 9, sketchy: 4 }[quality];
    p.velocity = addScaled(s.velocity, normalize(run), Math.max(least, Math.min(length(run) * 0.96 + boost, c.glideSprint + 4)));
    // An odd number of half turns lands tail first; the board then slides round.
    this.revert = Math.abs(Math.round(spin / Math.PI)) % 2 === 1 ? Math.PI * Math.sign(spin) : 0;
    const { forward, normal } = pose;
    pose.position = { ...s.position };
    pose.normal = { ...s.normal };
    pose.forward = normalize(tangential(rotate(p.forward, s.normal, this.revert), s.normal));
    pose.slantForward = sub(forward, pose.forward);
    pose.slantNormal = sub(normal, pose.normal);
    this.events.push({
      type: 'land', quality, spin: Math.round(degrees(spin)), flip: Math.round(flip / TURN), grab: this.grabTime, grabKind: this.lastGrab,
      kicks: this.kicks, flips: this.flips, shoves: this.shoves, hold: this.holdTime, air: this.airTime, slam, over: this.over && !!this.launchWave,
    });
  }

  // ---- Falls ----

  wipeout(reason: FallReason): void {
    if (this.mode === 'wipeout') return;
    const height = this.surface.height;
    this.endBarrel(false);
    this.leaveWave(false);
    const p = this.pose, flying = this.mode === 'air';
    const right = cross(p.normal, p.forward);
    const spin = addScaled(scale(right, flying ? 4 : 3), p.normal, flying ? 2 : 1);
    const { joints, board } = this.figure(p, 1);
    // The water throws hard, but nobody is shot into the sky.
    const v = scale(p.velocity, Math.min(1, 16 / Math.max(1, length(p.velocity))));
    v.y = Math.min(v.y, 5);
    this.ragdoll = new Ragdoll(joints, board!, v, spin);
    this.boardTrick = null;
    this.grabKind = null;
    this.crouching = this.depth = this.ready = 0;
    p.offset = v3();
    this.mode = 'wipeout';
    this.falls++;
    this.wipeoutAge = 0;
    this.dunk = clamp(0.5 + height * 0.16, 0.6, 1.7);
    this.balance = 0;
    this.timer = this.config.wipeoutTime + clamp(height * 0.09, 0, 1.1);
    this.events.push({ type: 'wipeout', reason, height });
  }

  private tumble(dt: number): void {
    const doll = this.ragdoll!;
    this.wipeoutAge += dt;
    doll.advance(this.sea, dt, this.collide);
    const c = doll.centre;
    const p = this.pose;
    const k = 1 - Math.exp(-9 * dt);
    const next = addScaled(p.position, sub(c, p.position), k);
    p.velocity = lerp(p.velocity, scale(sub(next, p.position), 1 / dt), k);
    p.position = next;
    p.normal = normalize(lerp(p.normal, v3(0, 1, 0), k));
    p.forward = normalize(tangential(p.forward, p.normal));
    p.lean *= 1 - k;
    p.air = Math.max(0, p.air - 4 * dt);
    this.timer -= dt;
    this.sunk = this.sea.heightAt(c.x, c.z) - c.y;
    const near = this.sea.nearest(c), s = this.sea.sample(near.x, near.z);
    // Nobody comes up before the wave has rolled on.
    const inside = !!s.wave && s.height > 1.1 && s.xi > -1 && s.xi < 2.4;
    if (this.timer > 0 || ((!doll.calm || inside) && this.timer > -2.2)) return;
    // Air again: the player swims where the body came up.
    const { joints, board } = doll.figure(0);
    const face = flat(sub(lerp(joints.shoulderL, joints.shoulderR, 0.5), lerp(joints.hipL, joints.hipR, 0.5)));
    this.physics.place(near.x, near.z, length(face) > 0.15 ? face : v3(0, 0, -1));
    this.leashBoard = this.leashBefore = board;
    this.ragdoll = null;
    this.mode = 'swim';
    this.stroke = 0;
    p.slantForward = p.slantNormal = v3();
    this.relocate();
    this.sheltered = 4;
    this.timer = 0;
    this.animator.from(joints);
    this.events.push({ type: 'swim' });
  }

  // ---- In the water without a board ----

  private swim(input: PlayerInput, climb: boolean, dt: number): void {
    const c = this.config, p = this.physics, pose = this.pose;
    const effort = Math.min(1, Math.hypot(input.moveX, input.moveZ));
    const sprint = input.sprint;
    this.timer += dt;
    const speed = effort * (sprint ? c.swimSprint : c.swimSpeed);
    const course = effort > 0.1 ? this.course(input.moveX, input.moveZ) : null;
    this.moveBoard({ course, speed, push: 3, brake: 2, turnRate: c.swimTurn, turnAccel: 20, drag: 3, grip: 3 }, dt);
    this.stroking(effort, sprint ? 1.25 : 0.85, dt);
    // A swimmer stays level instead of lying in the slope of the water.
    pose.normal = normalize(lerp(pose.normal, v3(0, 1, 0), 0.65));
    pose.forward = normalize(tangential(pose.forward, pose.normal));
    this.floatBoard(dt);
    const s = this.surface, w = s.wave;
    if (w && s.white > 0.4 && s.height > 1 && s.xi > -0.3) {
      if (s.height > 3 && this.sheltered === 0) return this.wipeout('whitewater');
      this.surge(v3(w.wave.dirX, 0, w.wave.dirZ), w.wave.speed * 0.6, 2, dt);
    }
    // Back to the board without being asked; Space hurries.
    if (climb || this.timer > c.swimTime) {
      this.mode = 'mount';
      this.timer = 0;
      const b = this.leashBoard!;
      // Turn to face the way the board points, whichever end is nearer to it.
      const nose = normalize(flat(b.forward));
      if (dot(nose, flat(p.forward)) < 0) b.forward = scale(b.forward, -1);
      this.mountFrom = { position: { ...pose.position }, forward: { ...pose.forward }, normal: { ...pose.normal } };
    }
  }

  private mountFrom: Frame = { position: v3(), forward: v3(0, 0, 1), normal: v3(0, 1) };

  /** The loose board drifts with the water and is pulled along by the leash. */
  private floatBoard(dt: number): void {
    const b = this.leashBoard!;
    const me = this.pose.position;
    let at = b.position;
    const away = sub(at, me);
    const far = Math.hypot(away.x, away.z);
    if (far > 1.9) at = addScaled(at, flat(away), (-(far - 1.9) / far) * Math.min(1, 5 * dt));
    if (far < 0.9) at = addScaled(at, normalize(v3(away.x + 0.01, 0, away.z)), (0.9 - far) * Math.min(1, 4 * dt));
    const near = this.sea.nearest(v3(at.x, at.y, at.z));
    const s = this.sea.sample(near.x, near.z);
    at = addScaled(at, v3(s.velocity.x, 0, s.velocity.z), dt * 0.8);
    const y = at.y + (s.position.y - 0.02 - at.y) * (1 - Math.exp(-10 * dt));
    const k = 1 - Math.exp(-5 * dt);
    const normal = normalize(lerp(b.normal, s.normal, k));
    // The leash turns the tail towards the swimmer.
    const pull = far > 1.6 ? normalize(flat(away)) : flat(b.forward);
    const forward = normalize(tangential(lerp(b.forward, pull, k * 0.3), normal));
    this.leashBoard = { position: v3(at.x, y, at.z), forward, normal };
  }

  private climbOn(dt: number): void {
    this.timer += dt / this.config.mountTime;
    const t = smooth(0, 0.75, this.timer), pose = this.pose, p = this.physics;
    this.floatBoard(dt);
    const b = this.leashBoard!, from = this.mountFrom;
    pose.position = lerp(from.position, b.position, t);
    pose.forward = normalize(lerp(from.forward, b.forward, t));
    pose.normal = normalize(tangential(lerp(from.normal, b.normal, t), pose.forward));
    pose.velocity = scale(sub(pose.position, this.previous.position), 1 / dt);
    this.settlePose(dt);
    if (this.timer < 1) return;
    const near = this.sea.nearest(b.position);
    p.place(near.x, near.z, b.forward);
    this.leashBoard = this.leashBefore = null;
    this.mode = 'paddle';
    this.sheltered = Math.max(this.sheltered, 1.5);
    this.relocate();
    this.events.push({ type: 'mounted' });
  }

  /** Continues at the place of the physics; the picture glides there. */
  private relocate(): void {
    const pose = this.pose, at = this.physics.position;
    pose.offset = sub(addScaled(pose.position, pose.offset, 1), at);
    pose.position = { ...at };
    const forward = { ...this.physics.forward }, normal = { ...this.surface.normal };
    pose.slantForward = sub(addScaled(pose.forward, pose.slantForward, 1), forward);
    pose.slantNormal = sub(addScaled(pose.normal, pose.slantNormal, 1), normal);
    pose.forward = forward;
    pose.normal = normal;
    pose.velocity = { ...this.physics.velocity };
    this.previous = clonePose(pose);
  }

  // ---- Animation ----

  private animate(input: PlayerInput, dt: number): void {
    const p = this.pose, before = this.previous;
    const basis = riderBasis(p), old = riderBasis(before);
    const local = (a: Vec3) => v3(dot(a, basis[0]), dot(a, basis[1]), dot(a, basis[2]));
    const k = 1 - Math.exp(-14 * dt);
    this.push = lerp(this.push, local(scale(sub(p.velocity, before.velocity), 1 / dt)), k);
    // Half the sum of the cross products is the rotation between two sets of axes.
    let turn = v3();
    for (let i = 0; i < 3; i++) turn = addScaled(turn, cross(old[i], basis[i]), 0.5 / dt);
    this.turn = lerp(this.turn, local(turn), k);
    const s = this.surface, w = s.wave;
    const c = w ? w.wave.speed : 0;
    const relative = w ? v3(p.velocity.x - w.wave.dirX * c, p.velocity.y, p.velocity.z - w.wave.dirZ * c) : p.velocity;
    const wish = Math.hypot(input.moveX, input.moveZ);
    this.sprinting = input.sprint && wish > 0.12 && (this.mode === 'ride' || this.mode === 'paddle');
    this.calm = wish > 0.12 || input.sprint || input.action || input.crouch || input.grab || input.board ? 0 : this.calm + dt;
    const motion: Motion = {
      mode: this.mode === 'wipeout' ? 'paddle' : this.mode,
      lean: p.lean,
      ready: this.ready,
      crouch: this.crouching,
      speed: this.mode === 'ride' ? this.physics.waterSpeed : this.speed,
      climb: this.mode === 'dive' ? p.velocity.y : this.mode === 'ride' && this.riding ? relative.y : 0,
      barrel: this.inBarrel ? clamp((0.9 - s.breakDistance) / 1.2, 0, 1) : 0,
      // The wall of water is on the toe side when riding with the face on that side.
      wall: w ? Math.sign(dot(basis[2], v3(-w.wave.dirX, 0, -w.wave.dirZ))) : 1,
      balance: this.balance,
      shaken: this.shaken,
      airTime: this.airTime,
      left: this.airLeft,
      spin: this.spinShare,
      flip: this.flipShare,
      grab: this.grabKind,
      board: this.boardTrick,
      boardP: this.boardP,
      boardSide: this.boardSide,
      stroke: this.stroke,
      effort: this.strokePower,
      steer: clamp(-this.physics.turning / 2, -1, 1),
      depth: this.depth,
      mount: this.timer,
      look: input.right,
      sprint: input.sprint && (wish > 0.12 || !!this.riding),
      calm: this.calm,
      still: clamp(this.rested / this.config.restAfter, 0, 1),
      tired: this.tired,
      riding: !!this.riding,
      push: this.push,
      turn: this.turn,
      lacks: null,
    };
    const hand = this.inBarrel ? this.waterHand : null;
    if (hand) {
      // The wall is never where a pose expects it: the fingers go looking for it, and a little way in.
      const n = this.sea.nearest(hand), to = -(n.distance + 0.07), b = riderBasis(bankedFrame(p)), way = v3(n.outX * to, n.outY * to, n.outZ * to);
      motion.lacks = v3(dot(way, b[0]), dot(way, b[1]), dot(way, b[2]));
    }
    this.animator.step(motion, dt);
  }

  /** Everything to draw, `alpha` of the way through the last step. */
  figure(pose: PlayerPose, alpha: number, dt = 0): { joints: Joints; board: Frame } {
    if (this.ragdoll) return this.ragdoll.figure(alpha * dt);
    const figure = this.animator.figure(bankedFrame(pose), alpha);
    if (this.leashBoard) {
      const a = this.leashBefore ?? this.leashBoard, b = this.leashBoard;
      figure.board = {
        position: lerp(a.position, b.position, alpha), forward: normalize(lerp(a.forward, b.forward, alpha)), normal: normalize(lerp(a.normal, b.normal, alpha)),
      };
    }
    return figure;
  }

  /** Pose between the last two steps. After a respawn both are the same. */
  interpolated(alpha: number): PlayerPose {
    const a = this.previous, b = this.pose;
    const mix = (p: number, q: number) => p + (q - p) * alpha;
    return {
      position: lerp(a.position, b.position, alpha),
      forward: normalize(lerp(a.forward, b.forward, alpha)),
      normal: normalize(lerp(a.normal, b.normal, alpha)),
      velocity: lerp(a.velocity, b.velocity, alpha),
      lean: mix(a.lean, b.lean),
      air: mix(a.air, b.air),
      offset: lerp(a.offset, b.offset, alpha),
      slantForward: lerp(a.slantForward, b.slantForward, alpha),
      slantNormal: lerp(a.slantNormal, b.slantNormal, alpha),
    };
  }
}

