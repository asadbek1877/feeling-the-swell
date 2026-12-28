import { clamp } from '../core/vec';
import type { PlayerController } from '../player/playerController';
import type { PlayerEvent } from '../player/types';

/** What the rider lets out. Recordings: data/voices.json. */
export type Cry = 'joy' | 'laugh' | 'no' | 'scream' | 'effort' | 'hurt' | 'gasp' | 'pant' | 'breath' | 'cough' | 'sigh';
export interface Voiced {
  cry: Cry;
  /** 0..1. */
  level: number;
}
interface Planned extends Voiced {
  at: number;
  /** A louder feeling cuts off a smaller one. */
  weight: number;
}

const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * What goes on inside the surfer. Events and the sea around raise fear, joy,
 * effort and shock; all of them fade again by themselves. From these come the
 * voice, the trembling of the camera and the pulse at the edge of the picture,
 * so that what is heard and what is seen always tell the same story.
 */
export class Emotion {
  /** All 0..1. */
  fear = 0;
  joy = 0;
  /** Out of breath. */
  effort = 0;
  /** Right after something terrible is over. */
  shock = 0;
  private time = 0;
  private beat = 0;
  /** Nobody shouts without a pause. */
  private quiet = 0;
  private last: Cry | null = null;
  private plans: Planned[] = [];
  private storm = 0;
  private stormy = false;
  private fresh = true;
  private feared: object | null = null;
  private highCry = false;
  private flipCry = false;
  /** Seconds until somebody who just glides along lets out a shout. */
  private lone = 15;
  private flight = 0;
  private used = 0;

  constructor(private readonly random: () => number = Math.random) {}

  reset(): void {
    this.fear = this.joy = this.effort = this.shock = this.quiet = this.flight = this.used = 0;
    this.plans = [];
    this.feared = null;
    this.fresh = true;
  }

  /** How much the hands shake, 0..1. */
  get tension(): number {
    return clamp(0.55 * this.fear + 0.75 * this.shock + 0.3 * this.effort, 0, 1);
  }
  /** Tremble of the whole picture, 0..1. */
  get tremor(): number {
    return clamp(this.shock * 0.9 + Math.max(0, this.fear - 0.55) * 0.8, 0, 1);
  }
  /** The pulse as it is seen: two knocks, then a pause, 0..1. */
  get pulse(): number {
    const p = this.beat % 1, knock = Math.exp(-((p - 0.12) ** 2) / 0.003) + 0.6 * Math.exp(-((p - 0.34) ** 2) / 0.004);
    return clamp(Math.max(this.fear * 0.8, this.shock, this.effort * 0.6 - 0.1), 0, 1) * (0.45 + 0.55 * knock);
  }

  private say(cry: Cry, level: number, weight: number, delay = 0): void {
    this.plans.push({ cry, level: clamp(level, 0, 1), weight, at: this.time + delay });
  }
  /**
   * A shout of joy, `size` from 1 (nice) to 5 (never seen before). The same
   * thing again leaves one cooler: it has to be bigger, or some time must pass.
   */
  private cheer(cry: Cry, size: number, weight: number, delay: number): void {
    if (size < this.used) {
      if (this.chance(0.3)) this.say('effort', 0.45, 1, delay);
      return;
    }
    this.used = size * 1.9;
    this.say(cry, 0.6 + 0.09 * size, weight, delay);
  }
  private chance(p: number): boolean {
    return this.random() < p;
  }
  private feel(what: 'fear' | 'joy' | 'effort' | 'shock', amount: number): void {
    this[what] = clamp(this[what] + amount, 0, 1);
  }

  /** Past a cliff by a hair, or right under an arch. */
  brave(arch: boolean): void {
    this.feel(arch ? 'joy' : 'fear', arch ? 0.4 : 0.15);
    if (arch) this.cheer('joy', 3, 4, 0.3);
    else if (this.chance(0.5)) this.say('gasp', 0.6, 2, 0.1);
  }

  onEvent(e: PlayerEvent): void {
    switch (e.type) {
      case 'spawn':
        this.reset();
        break;
      case 'takeoff':
        this.feel('fear', 0.05 * Math.max(0, e.height - 5));
        if (e.height > 5 && this.chance(0.45)) this.cheer('joy', 0.2 * e.height, 2, 0.6);
        break;
      case 'launch':
        this.highCry = this.flipCry = false;
        this.flight = e.speed;
        this.feel('effort', 0.05);
        if (e.speed > 6) this.say('effort', 0.35 + 0.03 * e.speed, 1);
        break;
      case 'land': {
        const slam = e.slam ?? 8, tricks = Math.abs(e.spin) / 360 + Math.abs(e.flip) + e.kicks + (e.flips ?? 0) + (e.shoves ?? 0) + (e.hold > 0.3 ? 1 : 0);
        this.feel('effort', 0.04 + 0.05 * tricks);
        if (e.quality === 'sketchy') {
          this.feel('shock', 0.35);
          this.say(this.chance(0.5) ? 'gasp' : 'hurt', 0.8, 4, 0.05);
        } else if (tricks >= 1 || e.air > 2.4) {
          this.feel('joy', 0.25 + 0.12 * tricks);
          this.cheer(tricks >= 3 && this.chance(0.35) ? 'laugh' : 'joy', 0.7 * tricks + 0.5 * e.air, 4, 0.35);
        } else if (slam > 15) this.say('hurt', 0.5 + slam / 50, 3, 0.02);
        this.fear *= 0.4;
        break;
      }
      case 'barrel':
        this.feel('joy', 0.4 + 0.1 * e.seconds);
        this.cheer(e.seconds > 2.5 && this.chance(0.4) ? 'laugh' : 'joy', 2.5 + 0.4 * e.seconds, 5, 0.25);
        break;
      case 'turn':
        if (e.power > 0.75 && this.chance(0.3)) this.say('effort', 0.4 * e.power, 1);
        break;
      case 'wipeout':
        this.feel('fear', 0.5 + 0.05 * e.height);
        this.joy = 0;
        this.plans = [];
        this.say(e.reason === 'rock' || (e.reason === 'landing' && this.chance(0.4)) ? 'hurt' : e.height > 4 || this.flight > 11 ? (this.chance(0.5) ? 'no' : 'scream') : this.chance(0.5) ? 'no' : 'hurt', 1, 9);
        break;
      case 'swim':
        this.feel('shock', 0.7);
        this.effort = Math.max(this.effort, 0.95);
        this.say('gasp', 1, 8);
        this.say('cough', 0.75, 6, 0.75);
        break;
      case 'dive':
        this.say('gasp', 0.6, 5);
        break;
      case 'surface':
        this.feel('effort', e.passed ? 0.45 : 0.25);
        if (e.passed) this.feel('shock', 0.25);
        this.say('gasp', 0.85, 7);
        if (e.passed) this.say('sigh', 0.6, 3, 1.1);
        break;
    }
  }

  /** `storm` 0..1. Returns what is to be heard now. */
  step(p: PlayerController, storm: number, dt: number): Voiced | null {
    this.time += dt;
    this.quiet -= dt;
    const fade = (seconds: number) => Math.exp(-dt / seconds);
    // --- The next wave: the higher and nearer it is, the harder the heart beats.
    const next = p.coming, towers = next && next.eta > 0 && next.eta < 5 && !p.rideFrame && p.mode !== 'wipeout' ? smooth(6.5, 15, next.height) * smooth(5, 1, next.eta) : 0;
    const deep = p.inBarrel ? smooth(0, -2, p.surface.breakDistance) * smooth(3, 8, p.surface.height) : 0;
    const dread = Math.max(towers, 0.7 * deep, 0.3 * storm, p.mode === 'wipeout' ? 0.95 : 0);
    this.fear += (dread - this.fear) * (1 - fade(dread > this.fear ? 0.5 : 1.8));
    if (next && towers > 0.45 && this.feared !== next.wave) {
      this.feared = next.wave;
      // Sometimes a gasp, sometimes a word; before a real giant always something.
      if (towers > 0.6 || this.chance(0.6)) this.say(towers > 0.75 && this.chance(0.5) ? 'no' : 'gasp', 0.55 + 0.4 * towers, 4);
    }
    // --- High up, at the moment the fall begins.
    if (p.mode === 'air' && !this.highCry && p.airTime > 0.35 && p.pose.velocity.y < 2) {
      this.highCry = true;
      if (p.airTime + p.airLeft > 2.2) {
        this.feel('joy', 0.3);
        if (this.flight > 13 && this.chance(0.25)) this.say('scream', 0.8, 3);
        else if (this.chance(0.5)) this.cheer('joy', 0.17 * this.flight, 3, 0);
      }
    }
    // --- Upside down, in the middle of it.
    if (p.mode === 'air' && !this.flipCry && Math.abs(p.flip) > 1.9 && p.airLeft > 0.35) {
      this.flipCry = true;
      if (this.chance(0.6)) this.cheer('joy', 1.4 + 0.1 * this.flight, 3, 0);
    }
    // --- Alone with the sea: every now and then it has to come out.
    if (p.mode === 'air' || p.mode === 'wipeout' || p.mode === 'swim' || p.mode === 'dive' || this.fear > 0.3) this.lone = Math.max(this.lone, 9);
    else if ((this.lone -= dt) <= 0) {
      this.lone = 16 + 18 * this.random();
      this.feel('joy', 0.25);
      this.say(this.chance(0.7) ? 'joy' : 'laugh', 0.7, 2);
    }
    // --- Out of the storm: it only sinks in now.
    if (this.fresh) {
      this.storm = storm;
      this.stormy = storm > 0.6;
      this.fresh = false;
    }
    this.storm += (storm - this.storm) * (1 - fade(0.6));
    if (this.storm > 0.6 && !this.stormy) {
      this.stormy = true;
      this.say('gasp', 0.8, 3);
    } else if (this.storm < 0.35 && this.stormy) {
      this.stormy = false;
      this.shock = 1;
      this.effort = Math.max(this.effort, 0.75);
      this.say('sigh', 1, 6);
      this.say('laugh', 0.85, 5, 2.4);
    }
    // --- Breath.
    const work = p.mode === 'ride' ? 0.012 + 0.05 * Math.min(1, p.load) + 0.02 * smooth(14, 26, p.speed) + (p.sprinting ? 0.035 : 0) : p.mode === 'paddle' ? (p.sprinting ? 0.06 : 0.03) : p.mode === 'swim' ? 0.05 : 0;
    this.effort = clamp(this.effort + work * dt, 0, 1) * fade(p.mode === 'dive' || p.mode === 'wipeout' ? 60 : 13);
    this.used *= fade(13);
    this.joy *= fade(5);
    this.shock *= fade(2.6);
    this.beat += dt * (1.25 + 1.15 * Math.max(this.fear, this.shock, 0.7 * this.effort));

    const due = this.plans.filter((o) => o.at <= this.time).sort((a, b) => b.weight - a.weight)[0];
    this.plans = this.plans.filter((o) => o.at > this.time);
    const under = p.mode === 'dive' || (p.mode === 'wipeout' && p.wipeoutAge > 0.45);
    if (due) {
      const must = due.weight >= 6;
      if (under || (this.quiet > 0 && !must) || (due.cry === this.last && due.weight < 4 && this.chance(0.5))) return null;
      this.last = due.cry;
      this.quiet = due.cry === 'effort' ? 0.5 : must ? 0.6 : 1.7;
      return { cry: due.cry, level: due.level };
    }
    return null;
  }
}
