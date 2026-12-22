import { addScaled, clamp, cross, dot, length, lerp, normalize, scale, sub, tangential, v3 } from '../core/vec';
import type { SurfaceSample, Vec3, WaveField } from '../ocean/waveField';
import type { SurferConfig } from './config';
import { Ragdoll } from './ragdoll';
import { Animator, type Figure, type GrabKind } from './rig/animator';
import type { BoardTrick } from './rig/boardPath';
import { riderBasis, type Frame } from './rig/skeleton';

export interface RideInput {
  /** -1..1, right positive. On water: up or down the face. In the air: spin. */
  lean: number;
  /** -1..1. On water: back towards the barrel or ahead. In the air: flip. */
  trim: number;
  /** On water: hold to compress, release to push off. In the air: grab. */
  pump: boolean;
  /** In the air: kick the board round under the feet. */
  kick?: boolean;
  /** In the air: hold the board out in one hand; let go to bring it back. */
  hold?: boolean;
}

export type RideMode = 'ride' | 'air' | 'wipeout' | 'recover';
export type RecoverReason = 'closeout' | 'landing' | 'zone' | 'missed' | 'manual';
export type LandingQuality = 'perfect' | 'clean' | 'sketchy';

export type SurferEvent =
  | { type: 'launch'; speed: number }
  | { type: 'land'; quality: LandingQuality; spin: number; flip: number; grab: number; grabKind: GrabKind; kicks: number; hold: number; air: number }
  | { type: 'wipeout'; reason: RecoverReason }
  | { type: 'recover'; reason: RecoverReason }
  | { type: 'spawn' }
  | { type: 'board'; kind: BoardTrick }
  | { type: 'pump'; power: number }
  | { type: 'barrel'; seconds: number };

/** Everything the renderer needs, interpolated between two physics steps. */
export interface SurferPose {
  position: Vec3;
  forward: Vec3;
  normal: Vec3;
  velocity: Vec3;
  lean: number;
  crouch: number;
  /** 0 on water, 1 in the air */
  air: number;
  grab: number;
  /** From the ballistic point to the board while the body turns about its middle. */
  offset: Vec3;
  /** What is left of a crooked landing: added to `forward` and `normal`, fades at once. */
  slantForward: Vec3;
  slantNormal: Vec3;
}

const clonePose = (p: SurferPose): SurferPose => ({
  ...p,
  position: { ...p.position },
  forward: { ...p.forward },
  normal: { ...p.normal },
  velocity: { ...p.velocity },
  offset: { ...p.offset },
  slantForward: { ...p.slantForward },
  slantNormal: { ...p.slantNormal },
});

const TURN = Math.PI * 2;
const nearestTurn = (angle: number, part: number) => Math.round(angle / part) * part;
/** Height of the body's middle above the deck; flips turn about it. */
const MIDDLE = 0.8;
const towards = (v: number, target: number, step: number) => v + clamp(target - v, -step, step);

/** Where board and rider are drawn: the pose banked into the turn. */
export function bankedFrame(p: SurferPose): Frame {
  const forward = normalize(addScaled(p.forward, p.slantForward, 1));
  const normal = normalize(tangential(addScaled(p.normal, p.slantNormal, 1), forward));
  return { position: addScaled(p.position, p.offset, 1), forward, normal: rotate(normal, forward, p.lean * 0.5 * (1 - p.air)) };
}

/** Rotates `a` about the unit axis `k`. */
function rotate(a: Vec3, k: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  return addScaled(addScaled(scale(a, c), cross(k, a), s), k, dot(k, a) * (1 - c));
}

/**
 * Board and rider.
 *
 * On water the board lives in rest coordinates (x, q), so its place on the
 * surface is always exact, even inside a barrel. The player does not steer an
 * angle but two speeds relative to the wave: `along` the wave and `climb` up the
 * face. Letting go settles on a line, so the wave cannot be lost by accident.
 *
 * In the air it is a ballistic body with spin and flip, and the shore-ward speed
 * is nudged so that it comes down on the same face. A bad landing or a closing
 * barrel hands rider and board to the ragdoll.
 */
export class SurferController {
  mode: RideMode = 'ride';
  lastRecover: RecoverReason | null = null;
  /** Falls and resets so far. */
  recoverCount = 0;
  x = 0;
  q = 0;
  /** Speed along the crest and up the face, relative to the wave, m/s. */
  along = 0;
  climb = 0;
  /** Extra speed earned by drops, pumps and clean landings, m/s. */
  energy = 0;
  /** Pump charge, 0..1 */
  charge = 0;
  /** Which way the wave being ridden peels, -1 or 1 along X. */
  side: -1 | 1 = -1;
  spin = 0;
  flip = 0;
  airTime = 0;
  barrelTime = 0;
  ragdoll: Ragdoll | null = null;
  readonly events: SurferEvent[] = [];
  surface!: SurfaceSample;
  pose: SurferPose = { position: v3(), forward: v3(-1), normal: v3(0, 1), velocity: v3(), lean: 0, crouch: 0, air: 0, grab: 0, offset: v3(), slantForward: v3(), slantNormal: v3() };
  previous: SurferPose = clonePose(this.pose);
  /** Board trick in progress and how far it is, see `boardOffset`. */
  boardTrick: BoardTrick | null = null;
  boardP = 0;
  private readonly animator = new Animator();
  private kicks = 0;
  private holdTime = 0;
  private grabKind: GrabKind | null = null;
  private lastGrab: GrabKind = 'indy';
  /** Seconds until touch-down */
  private airLeft = 1;
  /** Speed of the rotations as a share of the full trick speed. */
  private spinShare = 0;
  private flipShare = 0;
  private push = v3();
  private turn = v3();
  private timer = 0;
  private cooldown = 0;
  /** Seconds spent off the face, where nothing pushes the board any more. */
  private offWave = 0;
  private grabTime = 0;
  private airUp = v3(0, 1);
  private airForward = v3(-1);
  /** Keys held since before take-off must be let go before they start a trick. */
  private spinReady = false;
  private flipReady = false;
  private grabReady = false;
  private kickReady = false;
  private holdReady = false;
  /** Board turned backwards after an odd half spin; slides back round. */
  private revert = 0;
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

  get inBarrel(): boolean {
    const s = this.surface;
    return this.mode === 'ride' && s.breakDistance < 0.7 && s.breakDistance > -4.6 && s.xi > 0.6 && s.xi < 1.6;
  }

  /** Puts the board on a fresh wave, as near as possible to where it was. */
  spawn(t: number): void {
    const o = this.field.config;
    const c = this.config;
    const wave = this.field.wave(Math.floor((o.waveSpeed * t + 320) / o.waveSpacing), t);
    const base = wave.peakX + this.side * (wave.front + c.spawnBreakDistance * o.waveHeight);
    this.x = base + Math.round((this.x - base) / o.peakSpacing) * o.peakSpacing;
    this.q = this.field.restZ(this.x, wave.index, c.spawnXi, t);
    this.surface = this.field.sample(this.x, this.q, t);
    this.along = o.peelSpeed;
    this.climb = 0;
    this.energy = 0;
    this.charge = 0;
    this.cooldown = 0;
    this.offWave = 0;
    this.barrelTime = 0;
    this.revert = 0;
    this.spin = 0;
    this.flip = 0;
    this.ragdoll = null;
    this.mode = 'ride';
    const n = this.surface.normal;
    this.pose = {
      position: { ...this.surface.position },
      normal: { ...n },
      forward: normalize(tangential(v3(this.side, 0, 0.4), n)),
      velocity: v3(this.side * this.along, 0, o.waveSpeed),
      lean: 0, crouch: 0, air: 0, grab: 0, offset: v3(), slantForward: v3(), slantNormal: v3(),
    };
    this.boardTrick = null;
    this.push = v3();
    this.turn = v3();
    this.animator.start();
    this.previous = clonePose(this.pose);
    this.events.push({ type: 'spawn' });
  }

  /** Fades out and starts again; for leaving the wave, not for falling. */
  recover(reason: RecoverReason): void {
    if (this.mode === 'recover') return;
    this.endBarrel(false);
    this.mode = 'recover';
    this.lastRecover = reason;
    this.recoverCount++;
    this.timer = this.config.recoverTime;
    this.events.push({ type: 'recover', reason });
  }

  wipeout(reason: RecoverReason): void {
    if (this.mode === 'wipeout' || this.mode === 'recover') return;
    this.endBarrel(false);
    const p = this.pose;
    const right = cross(p.normal, p.forward);
    const spin = addScaled(scale(right, this.mode === 'air' ? 4 : 3), p.normal, this.mode === 'air' ? 2 : 1);
    const { joints, board } = this.figure(p, 1);
    this.ragdoll = new Ragdoll(joints, board, p.velocity, spin);
    this.boardTrick = null;
    p.offset = v3();
    this.mode = 'wipeout';
    this.lastRecover = reason;
    this.recoverCount++;
    this.timer = this.config.wipeoutTime;
    this.events.push({ type: 'wipeout', reason });
  }

  /** Advances to time `t` (the end of the step). */
  step(input: RideInput, t: number, dt: number): void {
    this.previous = clonePose(this.pose);
    switch (this.mode) {
      case 'ride': this.ride(input, t, dt); break;
      case 'air': this.fly(input, t, dt); break;
      case 'wipeout': this.tumble(t, dt); break;
      case 'recover':
        this.timer -= dt;
        if (this.timer <= 0) this.spawn(t);
        else if (this.ragdoll) this.tumble(t, dt);
        else this.slide(t, dt);
    }
    if (this.mode === 'ride' || this.mode === 'air') {
      this.animate(dt);
    }
  }

  private animate(dt: number): void {
    const p = this.pose, before = this.previous;
    const basis = riderBasis(p), old = riderBasis(before);
    const local = (a: Vec3) => v3(dot(a, basis[0]), dot(a, basis[1]), dot(a, basis[2]));
    const k = 1 - Math.exp(-14 * dt);
    this.push = lerp(this.push, local(scale(sub(p.velocity, before.velocity), 1 / dt)), k);
    // Half the sum of the cross products is the rotation between two sets of axes.
    let turn = v3();
    for (let i = 0; i < 3; i++) turn = addScaled(turn, cross(old[i], basis[i]), 0.5 / dt);
    this.turn = lerp(this.turn, local(turn), k);
    const s = this.surface;
    this.animator.step({
      air: this.mode === 'air',
      lean: p.lean * -this.side,
      charge: this.charge,
      speed: this.speed,
      climb: this.climb,
      barrel: this.inBarrel ? clamp((0.9 - s.breakDistance) / 1.2, 0, 1) : 0,
      airTime: this.airTime,
      left: this.airLeft,
      spin: this.spinShare,
      flip: this.flipShare,
      grab: this.grabKind,
      board: this.boardTrick,
      boardP: this.boardP,
      push: this.push,
      turn: this.turn,
    }, dt);
  }

  /** The rear hand, while it cuts the water. */
  get waterHand(): Vec3 | null {
    return this.mode === 'ride' && this.animator.dragging ? this.figure(this.pose, 1).joints.tipR : null;
  }

  /** Everything to draw, `alpha` of the way through the last step. */
  figure(pose: SurferPose, alpha: number, dt = 0): Figure {
    return this.ragdoll ? this.ragdoll.figure(alpha * dt) : this.animator.figure(bankedFrame(pose), alpha);
  }

  // ---- On the water ----

  private ride(input: RideInput, t: number, dt: number): void {
    const c = this.config;
    const o = this.field.config;
    const s = this.surface;
    const pose = this.pose;
    const lean = clamp(input.lean, -1, 1);
    const trim = clamp(input.trim, -1, 1);
    const d = s.breakDistance;
    pose.lean += (lean - pose.lean) * (1 - Math.exp(-c.leanRate * dt));
    // The face is on the rider's right when the wave peels towards -X.
    const steer = pose.lean * -this.side;

    // Along the wave: hands off returns to the sweet spot just ahead of the break.
    let along = o.peelSpeed;
    if (trim > 0.05) along += trim * c.trimForward * clamp((9 - d) / 4, 0, 1);
    else if (trim < -0.05) along += trim * c.trimBack * clamp((d + 3.5) / 2, 0, 1);
    else if (d > 4) along -= clamp((d - 4) * 2, 0, 5);
    else if (d < 2.6 && d > 0.7) along += 2.5;
    else if (d <= 0.7) along -= 0.5; // inside the tube it slowly closes in on you
    // Climbing under a throwing lip leads nowhere: slip out towards the shoulder.
    const canLaunch = d > c.launchDistance;
    if (steer > 0.3 && !canLaunch && d > 0) along = Math.max(along, o.peelSpeed + 5);
    this.along += clamp((along + this.energy * 0.12 - this.along) * c.alongGain, -c.alongAccel, c.alongAccel) * dt;

    // Up and down the face.
    let climb: number;
    if (steer > 0.05) {
      climb = steer * (c.climbSpeed + this.energy);
      if (!canLaunch) climb *= clamp((s.xi - 0.95) / 0.4, 0, 1);
    } else if (steer < -0.05) {
      climb = steer * (c.dropSpeed + this.energy * 0.5) * clamp((2.5 - s.xi) / 0.7, 0, 1);
    } else {
      climb = clamp((s.xi - c.lineXi) * c.lineGain, -5, 7);
    }
    const slope = Math.sqrt(Math.max(0, 1 - s.normal.y * s.normal.y));
    this.climb += clamp((climb - this.climb) * c.climbGain, -c.climbAccel, c.climbAccel) * dt;
    this.climb -= c.slopeGravity * slope * dt;

    // A drop turns height into speed; the speed bleeds off again.
    if (this.climb < 0) this.energy += -this.climb * slope * c.energyDrop * dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (input.pump && this.cooldown === 0) {
      this.charge = Math.min(1, this.charge + dt / c.pumpChargeTime);
    } else if (this.charge > 0 && !input.pump) {
      const power = this.charge * (this.climb > 1.5 ? 1 : 0.35);
      this.energy += c.pumpEnergy * power;
      this.climb += this.climb > 0 ? 1.5 * power : 0;
      this.events.push({ type: 'pump', power });
      this.charge = 0;
      this.cooldown = c.pumpCooldown;
    }
    this.energy = clamp(this.energy * Math.exp(-c.energyDecay * dt), 0, c.energyMax);
    pose.crouch += (Math.max(this.charge, Math.abs(pose.lean) * 0.55) - pose.crouch) * (1 - Math.exp(-12 * dt));

    this.slide(t, dt);
    const next = this.surface;
    const atLip = next.xi < c.launchXi || (next.normal.y < 0.22 && next.xi < 0.85);
    if (canLaunch && atLip && next.xi > -0.4 && this.climb > c.launchClimb && steer > 0.2) {
      this.launch();
      return;
    }
    // On top of a lip that starts to throw there is no water left to stand on:
    // the board goes over it and drops down the front.
    if (!canLaunch && next.xi < 0.62 && next.xi > -0.6 && d > -0.5) {
      this.climb = 0;
      this.launch();
      return;
    }

    if (this.inBarrel) this.barrelTime += dt;
    else this.endBarrel(next.breakDistance > 0);
    if (this.q > c.zoneShoreZ || this.q < c.zoneSeaZ) this.recover('zone');
    else if (next.breakDistance < -4.4 && next.xi > -0.5 && next.xi < 2.2) this.wipeout('closeout');
    this.offWave = next.xi < -0.6 || next.xi > 4 || next.breakDistance > 12 || next.breakDistance < -6 ? this.offWave + dt : 0;
    if (this.offWave > c.missedTime) this.recover('missed');
  }

  private endBarrel(made: boolean): void {
    if (made && this.barrelTime > 0.4) {
      this.events.push({ type: 'barrel', seconds: this.barrelTime });
      if (this.mode === 'ride') this.animator.cheer(this.barrelTime > 2.5);
    }
    this.barrelTime = 0;
  }

  /** Moves over the surface by `along` and `climb` and re-attaches at time `t`. */
  private slide(t: number, dt: number): void {
    const o = this.field.config;
    const s = this.surface;
    const stretch = Math.max(0.4, length(s.tangentQ));
    this.x += this.side * this.along * dt;
    this.q += (o.waveSpeed - this.climb / stretch) * dt;
    let next = this.field.sample(this.x, this.q, t);
    // Never climb onto the ceiling: stay on the last part of the face that still
    // faces the sky. Bounded, so a collapsing tube cannot fling the board.
    for (let i = 0; i < 12 && next.normal.y < 0.04 && next.xi > 0.15 && next.xi < 1.8; i++) {
      this.q += 0.01 * o.waveHeight;
      this.climb = Math.min(this.climb, 0);
      next = this.field.sample(this.x, this.q, t);
    }
    const n = next.normal;
    const pose = this.pose;
    pose.velocity = scale(sub(next.position, pose.position), 1 / dt);

    // The nose points where the board runs over the water, turned a little more
    // up the face than it really is so that steering reads clearly.
    const run = addScaled(
      scale(next.tangentX, this.side * this.along),
      next.tangentQ,
      o.waveSpeed * this.config.headingShoreward - this.climb / stretch,
    );
    this.revert = towards(this.revert, 0, 7 * dt);
    const wanted = rotate(normalize(tangential(run, n)), n, this.revert);
    // Turn on the surface by the angle between them, which also works for a U-turn.
    const nose = normalize(tangential(pose.forward, n));
    const angle = Math.atan2(dot(cross(nose, wanted), n), dot(nose, wanted));
    const turn = clamp(angle * (1 - Math.exp(-this.config.headingRate * dt)), -9 * dt, 9 * dt);
    pose.forward = normalize(tangential(rotate(nose, n, turn), n));
    pose.normal = { ...n };
    pose.position = { ...next.position };
    pose.air = Math.max(0, pose.air - 6 * dt);
    pose.grab = Math.max(0, pose.grab - 8 * dt);
    const settle = Math.exp(-14 * dt);
    pose.offset = scale(pose.offset, settle);
    pose.slantForward = scale(pose.slantForward, settle);
    pose.slantNormal = scale(pose.slantNormal, settle);
    this.surface = next;
  }

  // ---- In the air ----

  private launch(): void {
    const c = this.config;
    const o = this.field.config;
    const up = c.launchBase + c.launchPerClimb * this.climb + c.popSpeed * this.charge;
    // Under a pitching lip the board has to clear it first.
    const out = this.surface.breakDistance < 2.8 ? 5 : 2.5;
    this.pose.velocity = v3(this.side * this.along, up, o.waveSpeed + out);
    this.mode = 'air';
    this.airTime = 0;
    this.grabTime = 0;
    this.spin = 0;
    this.flip = 0;
    this.revert = 0;
    this.charge = 0;
    this.offWave = 0;
    this.airUp = { ...this.pose.normal };
    this.airForward = { ...this.pose.forward };
    this.spinReady = false;
    this.flipReady = false;
    this.grabReady = false;
    this.kickReady = false;
    this.holdReady = false;
    this.kicks = 0;
    this.holdTime = 0;
    this.boardTrick = null;
    this.grabKind = null;
    this.airLeft = 2;
    this.endBarrel(true);
    this.events.push({ type: 'launch', speed: up });
  }

  private fly(input: RideInput, t: number, dt: number): void {
    const c = this.config;
    const o = this.field.config;
    const pose = this.pose;
    this.airTime += dt;
    const lean = clamp(input.lean, -1, 1);
    const trim = clamp(input.trim, -1, 1);
    if (Math.abs(lean) < 0.2) this.spinReady = true;
    if (Math.abs(trim) < 0.2) this.flipReady = true;
    if (!input.pump) this.grabReady = true;
    if (!input.kick) this.kickReady = true;
    if (!input.hold) this.holdReady = true;

    const v = pose.velocity;
    v.y -= c.airGravity * dt;
    // Where and when it comes down if nothing changes.
    const wave = this.field.wave(this.surface.waveIndex, t);
    const height = Math.max(0.2, pose.position.y - 2.8);
    const left = Math.max(0.12, (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * c.airGravity * height))) / c.airGravity);
    this.airLeft = left;
    const landX = pose.position.x + v.x * left;
    const spot = this.field.sample(landX, this.field.restZ(landX, wave.index, c.landXi, t + left), t + left);
    const pull = 1 - Math.exp(-(this.airTime < 0.3 ? 1 : 5) * dt);
    v.z += clamp((spot.position.z - pose.position.z) / left - v.z, -25, 25) * pull;
    // Do not come down in the part that is about to break.
    const wantX = o.peelSpeed + clamp((2.8 - spot.breakDistance) * o.waveHeight / Math.max(left, 0.5), -3, 6);
    v.x += (this.side * wantX - v.x) * (1 - Math.exp(-1.5 * dt));
    pose.position = addScaled(pose.position, v, dt);

    // Tricks. Letting go finishes the rotation at the nearest clean angle.
    const spinning = this.spinReady && Math.abs(lean) > 0.2;
    const flipping = this.flipReady && Math.abs(trim) > 0.2;
    const spun = this.spin, flipped = this.flip;
    if (spinning) this.spin += lean * c.spinRate * dt;
    else this.spin = towards(this.spin, nearestTurn(this.spin, Math.PI), c.alignRate * dt);
    if (flipping) this.flip += trim * c.flipRate * dt;
    else this.flip = towards(this.flip, nearestTurn(this.flip, TURN), c.alignRate * dt);
    const ease = 1 - Math.exp(-12 * dt);
    this.spinShare += (clamp((this.spin - spun) / (c.spinRate * dt), -1, 1) - this.spinShare) * ease;
    this.flipShare += (clamp((this.flip - flipped) / (c.flipRate * dt), -1, 1) - this.flipShare) * ease;
    this.moveBoard(input, left, dt);
    const grabbing = this.grabReady && input.pump && !this.boardTrick;
    // The direction held when the hand goes down picks the grab.
    if (grabbing && !this.grabKind) {
      this.lastGrab = trim > 0.3 ? 'nose' : trim < -0.3 ? 'tail' : Math.abs(lean) > 0.3 ? 'method' : 'indy';
    }
    this.grabKind = grabbing ? this.lastGrab : null;
    if (grabbing) this.grabTime += dt;
    pose.grab += ((grabbing ? 1 : 0) - pose.grab) * (1 - Math.exp(-14 * dt));
    pose.lean += ((spinning ? lean : 0) - pose.lean) * (1 - Math.exp(-10 * dt));
    pose.crouch += ((spinning || flipping ? 0.7 : 0.25) - pose.crouch) * (1 - Math.exp(-10 * dt));
    pose.air = Math.min(1, pose.air + 7 * dt);

    // Level out first, then line up with the water that is coming.
    const level = left < 0.45 ? spot.normal : v3(0, 1, 0);
    this.airUp = normalize(lerp(this.airUp, level, 1 - Math.exp(-(left < 0.45 ? 9 : 4) * dt)));
    const ahead = normalize(v3(this.side, 0, 0.45));
    this.airForward = normalize(tangential(lerp(this.airForward, ahead, 1 - Math.exp(-4 * dt)), this.airUp));
    // Positive spin turns the nose to the rider's right.
    const nose = rotate(this.airForward, this.airUp, -this.spin);
    const axis = cross(this.airUp, nose);
    pose.forward = rotate(nose, axis, this.flip);
    pose.normal = rotate(this.airUp, axis, this.flip);
    pose.offset = scale(sub(this.airUp, pose.normal), MIDDLE);

    if (this.airTime < 0.35 || v.y > 0) return;
    const gap = this.field.clearance(pose.position.x, pose.position.y, pose.position.z, t);
    if (gap.distance <= 0.03) this.land(gap.q, t);
  }

  /** Tricks in which the board leaves the feet. It must be back before the water comes. */
  private moveBoard(input: RideInput, left: number, dt: number): void {
    const c = this.config;
    if (!this.boardTrick && this.airTime > 0.12) {
      if (input.kick && this.kickReady && left > c.kickTime + 0.08) this.boardTrick = 'spin';
      else if (input.hold && this.holdReady && left > 2 * c.holdMove + 0.1) this.boardTrick = 'hold';
      else return;
      this.events.push({ type: 'board', kind: this.boardTrick });
      this.boardP = 0;
      this.kickReady = this.holdReady = false;
    }
    if (this.boardTrick === 'spin') {
      this.boardP += dt / c.kickTime;
      if (this.boardP < 1) return;
      this.kicks++;
      this.boardTrick = null;
    } else if (this.boardTrick === 'hold') {
      // Once started it always gets all the way out, so a short press works too.
      const out = (input.hold === true || this.holdTime === 0) && this.boardP < 1.01;
      this.boardP = clamp(this.boardP + (out ? dt : -dt) / c.holdMove, 0, 1);
      if (this.boardP >= 1) this.holdTime += dt;
      if (this.boardP <= 0) this.boardTrick = null;
    }
  }

  private land(q: number, t: number): void {
    const c = this.config;
    const o = this.field.config;
    const p = this.pose;
    const degrees = (a: number) => (Math.abs(a) * 180) / Math.PI;
    const spin = nearestTurn(this.spin, Math.PI);
    const flip = nearestTurn(this.flip, TURN);
    const error = Math.max(degrees(this.spin - spin), degrees(this.flip - flip));

    // Rest coordinates of the touch-down point; ripples shift x slightly.
    this.q = q;
    this.x = p.position.x;
    for (let i = 0; i < 3; i++) this.x += p.position.x - this.field.sample(this.x, this.q, t).position.x;
    this.surface = this.field.sample(this.x, this.q, t);
    const away = this.boardTrick === 'spin' ? this.boardP < 0.93 : this.boardTrick === 'hold' && this.boardP > 0.12;
    if (error > c.sketchyAngle || away) {
      this.wipeout('landing');
      return;
    }
    const quality: LandingQuality = error < c.perfectAngle ? 'perfect' : error < c.cleanAngle ? 'clean' : 'sketchy';
    this.mode = 'ride';
    this.boardTrick = null;
    this.grabKind = null;
    this.spinShare = this.flipShare = 0;
    this.animator.land(length(sub(p.velocity, this.surface.velocity)), quality === 'sketchy' ? 1 : quality === 'clean' ? 0.25 : 0);
    const style = Math.abs(flip) / TURN + Math.abs(spin) / TURN + this.kicks + (this.holdTime > 0 ? 1.5 : 0);
    if (quality === 'perfect' && style >= 1) this.animator.cheer(style >= 2);
    this.along = clamp(this.side * p.velocity.x, 4, 18);
    const shoreward = p.velocity.z - o.waveSpeed;
    this.climb = clamp(-shoreward - 0.35 * Math.abs(p.velocity.y), -7, 2);
    this.energy = clamp(this.energy + { perfect: 2.5, clean: 1, sketchy: -3 }[quality], 0, c.energyMax);
    // An odd number of half turns lands tail first; the board then slides round.
    this.revert = Math.abs(Math.round(spin / Math.PI)) % 2 === 1 ? Math.PI * Math.sign(spin) : 0;
    p.position = { ...this.surface.position };
    const { forward, normal } = p;
    p.normal = { ...this.surface.normal };
    p.forward = normalize(tangential(p.forward, p.normal));
    p.slantForward = sub(forward, p.forward);
    p.slantNormal = sub(normal, p.normal);
    p.crouch = 1;
    this.events.push({ type: 'land', quality, spin: Math.round(degrees(spin)), flip: Math.round(flip / TURN), grab: this.grabTime, grabKind: this.lastGrab, kicks: this.kicks, hold: this.holdTime, air: this.airTime });
  }

  // ---- After a fall ----

  private tumble(t: number, dt: number): void {
    const doll = this.ragdoll!;
    doll.advance(this.field, t, dt);
    let c = doll.centre;
    const p = this.pose;
    // Watch the place on the surface above the body, not a point under water.
    const gap = this.field.clearance(c.x, c.y, c.z, t);
    if (gap.distance < 0.3) c = addScaled(c, v3(0, gap.outY, gap.outZ), 0.3 - gap.distance);
    // The camera target trails the body, which hides the tumbling.
    const k = 1 - Math.exp(-9 * dt);
    const next = addScaled(p.position, sub(c, p.position), k);
    p.velocity = lerp(p.velocity, scale(sub(next, p.position), 1 / dt), k);
    p.position = next;
    p.normal = normalize(lerp(p.normal, v3(0, 1, 0), k));
    p.forward = normalize(tangential(p.forward, p.normal));
    p.lean *= 1 - k;
    if (this.mode !== 'wipeout') return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.mode = 'recover';
      this.timer = this.config.recoverTime;
    }
  }

  /** Pose between the last two steps. After a respawn both are the same. */
  interpolated(alpha: number): SurferPose {
    const a = this.previous;
    const b = this.pose;
    const mix = (p: number, q: number) => p + (q - p) * alpha;
    return {
      position: lerp(a.position, b.position, alpha),
      forward: normalize(lerp(a.forward, b.forward, alpha)),
      normal: normalize(lerp(a.normal, b.normal, alpha)),
      velocity: lerp(a.velocity, b.velocity, alpha),
      lean: mix(a.lean, b.lean),
      crouch: mix(a.crouch, b.crouch),
      air: mix(a.air, b.air),
      grab: mix(a.grab, b.grab),
      offset: lerp(a.offset, b.offset, alpha),
      slantForward: lerp(a.slantForward, b.slantForward, alpha),
      slantNormal: lerp(a.slantNormal, b.slantNormal, alpha),
    };
  }
}
