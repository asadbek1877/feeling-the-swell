import { hash01 } from '../core/random';
import type { RideInput, SurferController } from './controller';

/**
 * Plays the game for tests, demos and benchmarks: drops, pumps, takes off and
 * does a trick, using only what a player can press.
 */
export class Bot {
  private jumps = 0;
  private climbing = false;
  private lastMode = 'ride';

  constructor(private readonly tricks = true) {}

  input(surfer: SurferController): RideInput {
    const s = surfer.surface;
    if (surfer.mode === 'air') {
      if (this.lastMode !== 'air') this.jumps++;
      this.lastMode = 'air';
      const t = surfer.airTime;
      const pick = hash01(this.jumps);
      if (!this.tricks || t < 0.12) return { lean: 0, trim: 0, pump: false };
      if (pick < 0.12) return { lean: 0, trim: 0, pump: false, kick: t < 0.3 };
      if (pick < 0.24) return { lean: 0, trim: 0, pump: false, hold: t > 0.2 && t < 1.05 };
      if (pick < 0.46) return { lean: Math.abs(surfer.spin) < (pick < 0.35 ? 5.6 : 2.6) ? 1 : 0, trim: 0, pump: false };
      if (pick < 0.7) return { lean: 0, trim: Math.abs(surfer.flip) < 5.6 ? (pick < 0.58 ? 1 : -1) : 0, pump: false };
      // The first press picks the grab, then the stick goes back to neutral.
      const tap = t < 0.16 ? 1 : 0;
      return { lean: pick > 0.92 ? tap : 0, trim: pick < 0.77 ? tap : pick < 0.84 ? -tap : 0, pump: t < 1.2 };
    }
    if (this.lastMode === 'air') this.climbing = false;
    this.lastMode = surfer.mode;
    if (s.xi > 1.75) this.climbing = true;
    return {
      lean: (this.climbing ? 1 : -1) * -surfer.side,
      trim: s.breakDistance < 2.4 ? 1 : s.breakDistance > 5 ? -0.5 : 0,
      pump: this.climbing && s.xi > 1.15,
    };
  }
}
