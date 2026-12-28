import { hash01 } from '../core/random';
import type { OceanSimulation } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import { NO_INPUT, type PlayerInput } from '../player/types';

/**
 * Plays the game for the main menu, tests and benchmarks: glides to a spot,
 * catches a wave, turns, jumps and does tricks, with nothing but player input.
 */
export class Bot {
  private jumps = 0;
  private waves = 0;
  private climbing = false;
  private last = '';
  private pressed = false;
  private t = 0;

  /** Two bots with another `seed` like other tricks. */
  constructor(private readonly sea: OceanSimulation, private readonly spot = 'reef', private readonly seed = 0) {}

  /** Time goes by without a wave. */
  rest(dt: number): void {
    this.t += dt;
    this.last = 'ride';
    this.climbing = false;
  }

  input(p: PlayerController, dt: number): PlayerInput {
    this.t += dt;
    const mode = p.mode;
    if (mode === 'air' && this.last !== 'air') this.jumps++;
    if (mode !== 'air' && this.last === 'air') this.climbing = false;
    this.last = mode;
    if (mode === 'air') return this.trick(p);
    if (mode === 'ride' && p.riding) return this.ride(p);
    if (mode === 'paddle' || mode === 'ride') return this.wait(p);
    return NO_INPUT;
  }

  /** Between waves: back to the line-up, and now and then straight over the next crest. */
  private wait(p: PlayerController): PlayerInput {
    const at = p.pose.position, next = p.coming;
    const place = this.sea.waves.spawner.spots.find((s) => s.id === this.spot)!;
    if (next && next.eta < 9 && next.height > 1.4 && Math.hypot(place.x - at.x, place.z - at.z) < 330) {
      const w = next.wave, state = this.sea.waves.states.find((s) => s.wave === w)!;
      const along = (at.x - state.x) * w.dirZ - (at.z - state.z) * w.dirX - w.peak, side = along > 0 ? 1 : -1;
      // How far ahead of the breaking part this place will be when the wave arrives, in wave heights.
      const peel = side > 0 ? w.peelRight : w.peelLeft;
      const free = (Math.abs(along) - Math.max(0, peel * (state.since + next.eta))) / w.height;
      const over = free > 2 && hash01(Math.round(w.breakTime * 7)) < 0.3;
      if (over && next.eta < 4) return { ...NO_INPUT, moveX: -w.dirX, moveZ: -w.dirZ, sprint: true, action: p.surface.wave?.wave === w && p.surface.xi < 0.55 && p.surface.xi > -0.3 && this.press() };
      const step = (k: number, out = 0) => ({ ...NO_INPUT, moveX: w.dirZ * side * k - w.dirX * out, moveZ: -w.dirX * side * k - w.dirZ * out, sprint: Math.abs(k) > 0.9 });
      if (free < 2.2) return step(1);
      if (free > 9) return step(-1);
      return next.eta > 2.4 ? step(0, 0.4) : NO_INPUT;
    }
    const dx = place.x + 40 - at.x, dz = place.z + 7 - at.z, l = Math.hypot(dx, dz);
    return l > 12 ? { ...NO_INPUT, moveX: dx / l, moveZ: dz / l, sprint: l > 60 } : NO_INPUT;
  }

  private press(): boolean {
    this.pressed = !this.pressed;
    return this.pressed;
  }

  private ride(p: PlayerController): PlayerInput {
    const f = p.rideFrame, s = p.surface;
    if (!f || p.popup < 1) return NO_INPUT;
    if (s.xi > 1.42) this.climbing = true;
    const ahead = s.breakDistance < 1.7 ? 0.9 : s.breakDistance > 4.5 ? -0.3 : 0.2;
    const down = this.climbing ? -1 : 0.8;
    const l = Math.hypot(ahead, down);
    const x = (f.dirZ * p.side * ahead + f.dirX * down) / l, z = (-f.dirX * p.side * ahead + f.dirZ * down) / l;
    // Every third climb ends in a turn off the lip instead of a jump.
    if (this.climbing && s.xi < 0.72 && this.waves++ % 3 === 2) this.climbing = false;
    return { ...NO_INPUT, moveX: x, moveZ: z, action: this.climbing && s.xi < 0.74 && this.press() };
  }

  private trick(p: PlayerController): PlayerInput {
    const t = p.airTime, pick = hash01(this.jumps + this.seed), left = p.airLeft;
    const none = NO_INPUT;
    if (t < 0.1) return none;
    if (pick < 0.14) return { ...none, board: t < 0.2 };
    if (pick < 0.28) return { ...none, board: left > 0.6 };
    if (pick < 0.52) return { ...none, right: Math.abs(p.spin) < (left + t > 1.5 ? 5.8 : 2.7) ? 1 : 0 };
    if (pick < 0.7 && left + t > 1.35) return { ...none, ahead: Math.abs(p.flip) < 5.6 ? (pick < 0.6 ? 1 : -1) : 0 };
    // The first press picks the grab, then the stick goes back to neutral.
    const tap = t < 0.14 ? 1 : 0;
    return { ...none, right: pick > 0.92 ? tap : 0, ahead: pick < 0.77 ? tap : pick < 0.84 ? -tap : 0, grab: left > 0.35 };
  }
}
