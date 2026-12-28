import { hash01 } from '../core/random';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import { defaultPlayer } from '../player/config';
import { PlayerController } from '../player/playerController';
import type { PlayerEvent } from '../player/types';
import { Bot } from './bot';
import { Score } from './score';

/** Seconds off the wave before the rival looks for another one, and after which they do it in full view. */
const REST = 2.5, PATIENCE = 9;

/** Puts `who` on the wave that `other` rides, further out on its shoulder, or on the next good one near `at`. */
export function ontoWaveNear(sea: OceanSimulation, who: PlayerController, at: Vec3, other?: PlayerController, turn = 0, room = 2.4): boolean {
  let best = null, least = 260;
  for (const s of sea.waves.states) {
    const w = s.wave;
    if (w.reachLeft <= 0 || w.height < 2.6 || s.since < 0.5 || s.since > 9) continue;
    const cost = Math.hypot(s.x - at.x, s.z - at.z) - (w === other?.riding ? 300 : 0);
    if (cost < least) {
      least = cost;
      best = s;
    }
  }
  if (!best) return false;
  const together = !!other && best.wave === other.riding;
  who.placeOnWave(best, together ? other.side : hash01(turn) < 0.5 ? -1 : 1, together ? Math.min(room > 3 ? 13 : 6, Math.max(3, other.surface.breakDistance + room)) : 3.5);
  return true;
}

/**
 * The other surfer. Rides by the same physics and rules as the player, falls as
 * well, and earns points with the same tricks, of which `level` counts.
 */
export class Rival {
  readonly player: PlayerController;
  readonly score = new Score();
  level = 0.3;
  points = 0;
  private readonly bot: Bot;
  private off = 0;
  private turns = 0;

  constructor(private readonly sea: OceanSimulation, spot: string) {
    this.player = new PlayerController(sea, defaultPlayer(), 2);
    this.bot = new Bot(sea, spot);
  }

  /** `other` is the player; `seen` tells whether a place is in the picture. Returns what happened. */
  step(other: PlayerController, seen: (p: Vec3) => boolean, dt: number): PlayerEvent[] {
    const p = this.player;
    this.giveWay(other, dt);
    p.step(this.bot.input(p, dt), dt);
    this.score.step(dt);
    const paid = this.score.total;
    this.score.follow(p, dt);
    const events = p.events.splice(0);
    for (const e of events) this.score.onEvent(e, p.surface.height);
    this.points += (this.score.total - paid) * this.level;
    this.off = p.riding || p.mode === 'air' ? 0 : this.off + dt;
    if (this.off > PATIENCE || (this.off > REST && !seen(p.pose.position))) this.join(other);
    return events;
  }

  /** Back onto a wave, best the one the player is on. */
  join(other: PlayerController): void {
    if (ontoWaveNear(this.sea, this.player, other.pose.position, other, ++this.turns)) this.off = 0;
  }

  /** Keeps a board's length away from the player. */
  private giveWay(other: PlayerController, dt: number): void {
    const a = this.player.pose.position, b = other.pose.position, x = a.x - b.x, z = a.z - b.z, far = Math.hypot(x, z);
    if (far > 4 || far < 1e-3 || Math.abs(a.y - b.y) > 2 || this.player.mode !== 'ride') return;
    const push = (60 * (1 - far / 4) * dt) / far, v = this.player.physics.velocity;
    v.x += x * push;
    v.z += z * push;
  }
}
