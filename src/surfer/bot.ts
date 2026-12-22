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
      if (pick < 0.4) return { lean: Math.abs(surfer.spin) < (pick < 0.2 ? 5.6 : 2.6) ? 1 : 0, trim: 0, pump: false };
      if (pick < 0.65) return { lean: 0, trim: Math.abs(surfer.flip) < 5.6 ? (pick < 0.5 ? 1 : -1) : 0, pump: false };
      return { lean: 0, trim: 0, pump: t < 1.2 };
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
