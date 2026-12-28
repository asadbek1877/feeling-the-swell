import { hash01 } from '../core/random';
import { SIDE_SWELL, type Spot } from '../ocean/config';
import type { OceanSimulation } from '../ocean/oceanSimulation';
import { FOAM_LIFE, waveSpeed, type Wave } from '../ocean/waveSpawner';
import type { PlayerController } from '../player/playerController';

/** Seconds from its first ripple until it breaks, and from then until it is where the player will be. */
const APPROACH = 13, LATE = 1.6;
/** While it is still flat it can change its mind about where to break, and along its crest a little longer. */
const FLAT = 3, AIM = 11, TURN = 30;

const PLACE: Spot = {
  id: 'rogue', kind: SIDE_SWELL, x: 0, z: 0, angle: 0, height: [3, 8], set: [1, 1], interval: 1, lull: 0, spread: 0, angleSpread: 0,
  halfWidth: 230, reach: [120, 120], peel: [0.95, 0.95], hollow: 1, approach: APPROACH, roll: 4,
};

/** 0 near the shore, 1 out in the middle of the sea. */
export const openSea = (x: number, z: number) => Math.min(1, Math.max(0, (-z - 380) / 900)) * (Math.abs(x) < 2300 ? 1 : 0);

/**
 * Out in the middle of the sea now and then a wave comes for the player, from
 * the left or from the right across all the others. It can be jumped, dived
 * under or ridden; whoever does nothing goes under.
 */
export class Rogue {
  /** The wave that is on its way. */
  wave: Wave | null = null;
  /** 1 = it comes from the player's right when they look out to sea, -1 = from the left. */
  side: -1 | 1 = 1;
  private wait = 9;
  private count = 0;
  private aimed = 0;

  constructor(private readonly sea: OceanSimulation) {}

  /** Another place, another time: nothing is on its way any more. */
  clear(): void {
    this.sea.waves.spawner.sent.length = 0;
    this.wave = null;
    this.wait = 9;
  }

  /** Returns true at the moment a wave sets out. `storm` 0..1 brings more and larger ones. */
  step(p: PlayerController, storm: number, dt: number): boolean {
    const sent = this.sea.waves.spawner.sent, t = this.sea.time;
    for (let i = sent.length - 1; i >= 0; i--) if (t >= sent[i].end || t < sent[i].start - 1) sent.splice(i, 1);
    if (this.wave) {
      if ((this.aimed += dt) < AIM) this.aim(this.wave, p, dt);
      if (t > this.wave.breakTime + 9) this.wave = null;
      return false;
    }
    const at = p.pose.position, far = openSea(at.x, at.z);
    // Whoever is riding a wave, or has just fallen, is left in peace.
    if (!far || p.riding || (p.mode !== 'ride' && p.mode !== 'paddle' && p.mode !== 'air')) return false;
    this.wait -= dt * (0.7 + 0.5 * far + 0.6 * storm);
    if (this.wait > 0) return false;
    this.send(p, far, storm);
    return true;
  }

  private send(p: PlayerController, far: number, storm: number): void {
    const n = ++this.count, r = (k: number) => hash01(n * 97 + k), t = this.sea.time;
    this.wait = 9 + 11 * r(1);
    this.side = r(2) < 0.5 ? -1 : 1;
    const height = 3.2 + 1.6 * r(3) + 2.6 * far * r(4) + 1.8 * storm, speed = waveSpeed(height);
    // Across the usual swell, sometimes a little from behind, sometimes from ahead.
    const angle = ((-this.side * (66 + 44 * r(5))) * Math.PI) / 180;
    const breakTime = t + APPROACH, reach = 95 + 45 * r(6), spent = breakTime + reach / (0.95 * speed) + 4 + 13;
    const w: Wave = {
      id: -n, spot: PLACE, order: 0, height, speed, dirX: Math.sin(angle), dirZ: Math.cos(angle), breakX: 0, breakZ: 0, breakTime,
      peak: 0, peelLeft: 0.95 * speed, peelRight: 0.95 * speed, reachLeft: reach, reachRight: reach, halfWidth: 230, bend: 0.0002, wobble: 0.2 * height,
      phase: r(7) * 6.283, variant: r(8) < 0.6 ? 1 : 2, start: t, fade: 13, spent, end: spent + FOAM_LIFE,
    };
    this.shift = (r(9) - 0.5) * 110;
    this.wave = w;
    this.aimed = 0;
    this.aim(w, p, 0);
    this.sea.waves.spawner.sent.push(w);
  }
  /** Metres along the crest from where it breaks first to the player. */
  private shift = 0;

  /** Lets it break where the player will be then, as far as anybody can tell. */
  private aim(w: Wave, p: PlayerController, dt: number): void {
    const at = p.pose.position, v = p.pose.velocity, left = w.breakTime + LATE - this.sea.time;
    // Nobody rides quite straight on for that long.
    const run = 0.9 * left;
    const x = at.x + v.x * run - w.dirX * w.speed * LATE + w.dirZ * this.shift, z = at.z + v.z * run - w.dirZ * w.speed * LATE - w.dirX * this.shift;
    if (this.aimed === 0) {
      w.breakX = x;
      w.breakZ = z;
      return;
    }
    // Once it stands it only seems to run a little faster or slower.
    const dx = x - w.breakX, dz = z - w.breakZ, limit = (v: number, most: number) => Math.min(most, Math.max(-most, v));
    const ahead = limit(dx * w.dirX + dz * w.dirZ, (TURN * Math.max(0, 1 - this.aimed / FLAT) + 0.35 * w.speed) * dt), along = limit(dx * w.dirZ - dz * w.dirX, TURN * (1 - this.aimed / AIM) * dt);
    w.breakX += w.dirX * ahead + w.dirZ * along;
    w.breakZ += w.dirZ * ahead - w.dirX * along;
  }
}
