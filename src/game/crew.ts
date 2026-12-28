import { hash01 } from '../core/random';
import { addScaled, scale, v3 } from '../core/vec';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import { defaultPlayer } from '../player/config';
import { PlayerController, type Collider } from '../player/playerController';
import { NO_INPUT, type PlayerEvent, type PlayerInput } from '../player/types';
import { Bot } from './bot';
import { ontoWaveNear } from './rival';

/** Farther than this from the player somebody comes back, unseen; and never from farther than that. */
const LOST = 145, GONE = 380;
const TAU = Math.PI * 2;

/** Where everybody would like to be: round the player, some near, some far. */
const ring = (i: number, t: number) => ({ angle: i * 2.4 + t * 0.05 * (i % 2 ? 1 : -1), radius: 15 + ((i * 17) % 44) + 7 * Math.sin(t * 0.11 + i * 1.9) });

/** One of the other surfers: the same body and physics as the player, and a head of its own. */
export class Mate {
  readonly player: PlayerController;
  private readonly bot: Bot;
  private t = 0;
  private nextHop = 0;
  private hops = 0;
  private pressed = false;
  /** Seconds on this wave, and how long this ride shall be. */
  private onWave = 0;

  /** `taste` 0..1 decides which tricks this one likes. */
  constructor(private readonly sea: OceanSimulation, readonly index: number, taste: number) {
    this.player = new PlayerController(sea, defaultPlayer(), index + 3);
    this.player.events.length = 0;
    this.bot = new Bot(sea, 'reef', 1000 * index + Math.round(taste * 997));
    this.nextHop = 1 + 3 * hash01(index + 71);
    this.t = index * 13;
  }

  input(leader: PlayerController, dt: number): PlayerInput {
    const p = this.player, at = p.pose.position, to = leader.pose.position;
    this.t += dt;
    this.nextHop -= dt;
    if (p.mode === 'air') return this.bot.input(p, dt);
    if (p.mode !== 'ride' && p.mode !== 'paddle') return NO_INPUT;
    const far = Math.hypot(to.x - at.x, to.z - at.z), w = p.riding;
    this.onWave = w ? this.onWave + dt : 0;
    if (w) {
      const together = leader.riding === w, stay = together ? 40 : 5 + 9 * hash01(Math.round(w.breakTime * 3) + this.index);
      if (this.onWave < stay && far < 120) return this.bot.input(p, dt);
      // Enough of this one: up the face and off over its back.
      return { ...NO_INPUT, moveX: -w.dirX, moveZ: -w.dirZ, sprint: true, action: p.surface.xi < 0.74 && this.press() };
    }
    this.bot.rest(dt);
    const v = leader.pose.velocity, speed = Math.hypot(v.x, v.z), { angle, radius } = ring(this.index, this.t);
    let x: number, z: number;
    if (speed > 5) {
      // Along with the player, each at a place of their own.
      x = v.x + 0.55 * (to.x + v.x * 1.1 + Math.sin(angle) * radius - at.x);
      z = v.z + 0.55 * (to.z + v.z * 1.1 + Math.cos(angle) * radius - at.z);
    } else {
      // The player rests: circles round them.
      const out = far || 1, rx = (at.x - to.x) / out, rz = (at.z - to.z) / out, turn = this.index % 2 ? 1 : -1, keep = (Math.max(17, radius) - far) * 0.6;
      x = rz * turn * 11 + rx * keep;
      z = -rx * turn * 11 + rz * keep;
    }
    let sprint = Math.hypot(x, z) > 17, action = false;
    const next = p.coming;
    if (next && next.height > 1.5 && next.eta < 3.4 && next.eta > -0.4 && hash01(Math.round(next.wave.breakTime * 7) + this.index) < 0.8) {
      // Straight at the next crest, and into the sky.
      const q = next.wave;
      x = -q.dirX * 20 + x * 0.25;
      z = -q.dirZ * 20 + z * 0.25;
      sprint = true;
      action = p.surface.wave?.wave === q && p.surface.xi < 0.6 && p.surface.xi > -0.3 && this.press();
    } else if (this.nextHop < 0 && p.mode === 'ride' && p.physics.waterSpeed > 9 && far < 130) {
      action = this.press();
      if (action) this.nextHop = 2.6 + 6 * hash01(++this.hops * 31 + this.index);
    }
    // Round whatever stands in the way.
    for (const ahead of [0.5, 1.1, 1.8]) {
      const q = addScaled(at, p.pose.velocity, ahead), rock = p.collide(q, 5);
      if (rock) {
        const k = 26 / (0.5 + ahead);
        x += rock.normal.x * k;
        z += rock.normal.z * k;
        action = false;
      } else if (this.sea.map.height(q.x, q.z) > -2.2) {
        const up = this.sea.map.slope(q.x, q.z), l = Math.hypot(up.x, up.z) || 1;
        x -= (up.x / l) * 30;
        z -= (up.z / l) * 30;
        action = false;
      }
    }
    const l = Math.hypot(x, z) || 1;
    return { ...NO_INPUT, moveX: x / l, moveZ: z / l, sprint, action };
  }

  private press(): boolean {
    this.pressed = !this.pressed;
    return this.pressed;
  }

  /** Comes riding in from somewhere near the player that nobody looks at. */
  appear(leader: PlayerController, seen: (p: Vec3) => boolean, turn: number): boolean {
    const p = this.player, to = leader.pose.position, v = leader.pose.velocity, map = this.sea.map;
    // Now and then onto the wave the player is on.
    if (leader.riding && leader.riding.reachLeft > 0 && this.index % 3 === turn % 3 && !this.taken?.(leader.riding)) {
      if (ontoWaveNear(this.sea, p, to, leader, turn, 4.5 + 3.5 * (this.index % 3))) return this.arrived();
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.atan2(-v.x, -v.z) + (hash01(turn * 53 + i * 7 + this.index * 131) - 0.5) * (i < 7 ? 3 : TAU), r = 30 + 65 * hash01(turn * 17 + i + this.index * 41);
      const x = to.x + Math.sin(a) * r, z = to.z + Math.cos(a) * r, y = this.sea.heightAt(x, z), at = v3(x, y, z);
      if (map.height(x, z) > -3 || p.collide(v3(x, 0, z), 7) || seen(at)) continue;
      const near = this.sea.sample(x, z);
      if (near.white > 0.2 || (near.wave && near.height > 2 && near.xi > -0.5 && near.xi < 2.5)) continue;
      p.spawn(x, z, Math.hypot(v.x, v.z) > 3 ? v3(v.x, 0, v.z) : v3(to.x - x, 0, to.z - z));
      p.go(Math.max(10, 0.9 * Math.hypot(v.x, v.z)));
      return this.arrived();
    }
    return false;
  }
  private arrived(): true {
    this.player.events.length = 0;
    this.nextHop = 0.8 + 3 * hash01(++this.hops * 13 + this.index);
    return true;
  }
  /** Set by the crew: whether a wave has enough people on it. */
  taken: ((wave: object) => boolean) | null = null;
}

export interface CrewEvent {
  mate: Mate;
  event: PlayerEvent | { type: 'cheer'; big: boolean };
}

/** Everybody else on the water. They stay round the player, never in the way, and never change the game. */
export class Crew {
  readonly mates: Mate[];
  /** How many of them are out today. */
  size: number;
  private count = 0;
  private turns = 0;
  private readonly cheers: { mate: Mate; wait: number; big: boolean }[] = [];
  private readonly out: CrewEvent[] = [];

  constructor(sea: OceanSimulation, tastes: number[], collide: Collider) {
    this.mates = tastes.map((t, i) => new Mate(sea, i, t));
    this.size = tastes.length;
    for (const m of this.mates) {
      m.player.collide = collide;
      m.taken = (wave) => this.present.filter((o) => o.player.riding === wave).length > 1;
    }
  }

  get present(): Mate[] {
    return this.mates.slice(0, this.size);
  }

  /** The player is somewhere else now: so are the others, or those from number `first` on. */
  gather(leader: PlayerController, first = 0): void {
    this.cheers.length = 0;
    for (const m of this.present.slice(first)) if (!m.appear(leader, () => false, ++this.turns)) m.appear(leader, () => false, ++this.turns);
  }

  /** One physics step of the game. Each of them moves in every second one, twice as far. */
  step(leader: PlayerController, eye: Vec3, seen: (p: Vec3) => boolean, dt: number): CrewEvent[] {
    this.out.length = 0;
    this.count++;
    for (let i = this.count % 2; i < this.size; i += 2) {
      const m = this.mates[i], p = m.player, at = p.pose.position, to = leader.pose.position;
      const far = Math.hypot(at.x - to.x, at.z - to.z);
      if ((far > LOST && !seen(at)) || far > GONE) m.appear(leader, seen, ++this.turns);
      this.giveWay(m, leader, eye, 2 * dt);
      p.step(m.input(leader, 2 * dt), 2 * dt);
      for (const event of p.events.splice(0)) this.out.push({ mate: m, event });
    }
    for (let k = this.cheers.length - 1; k >= 0; k--) {
      const c = this.cheers[k];
      if ((c.wait -= dt) > 0) continue;
      this.cheers.splice(k, 1);
      if (c.mate.player.mode === 'ride') c.mate.player.animator.cheer(c.big);
      this.out.push({ mate: c.mate, event: { type: 'cheer', big: c.big } });
    }
    return this.out;
  }
  /** How far the pose of a mate is through its last (double) step. */
  alpha(m: Mate, alpha: number): number {
    return (((this.count - m.index) % 2 === 0 ? 0 : 1) + alpha) / 2;
  }

  /** Whoever saw that shouts and throws an arm up, one after the other. */
  admire(leader: PlayerController, big: boolean): void {
    const at = leader.pose.position;
    const near = this.present.map((mate) => ({ mate, far: Math.hypot(mate.player.pose.position.x - at.x, mate.player.pose.position.z - at.z) })).filter((o) => o.far < 75).sort((a, b) => a.far - b.far).slice(0, big ? 3 : 1);
    near.forEach(({ mate, far }, i) => this.cheers.push({ mate, wait: 0.25 + far / 340 + i * 0.22, big }));
  }

  /** Keeps a board's length away from the player and from each other. */
  private giveWay(m: Mate, leader: PlayerController, eye: Vec3, dt: number): void {
    const p = m.player, a = p.pose.position, flying = p.mode === 'air';
    if (p.mode !== 'ride' && !flying) return;
    const from = (b: Vec3, room: number, high = 2.5) => {
      const x = a.x - b.x, z = a.z - b.z, far = Math.hypot(x, z);
      if (far > room || far < 1e-3 || Math.abs(a.y - b.y) > high) return;
      const push = scale(v3(x, 0, z), (70 * (1 - far / room) * dt) / far);
      if (flying) p.pose.velocity = addScaled(p.pose.velocity, push, 1);
      else p.physics.velocity = addScaled(p.physics.velocity, push, 1);
    };
    // Nobody shall fill the view, nor stand between the camera and the player.
    from(leader.pose.position, 7);
    from(eye, 11, 6);
    const b = leader.pose.position;
    from(v3((b.x + eye.x) / 2, (b.y + eye.y) / 2, (b.z + eye.z) / 2), 7.5, 5);
    for (const o of this.present) if (o !== m) from(o.player.pose.position, 4);
  }
}
