export const FIXED_DT = 1 / 120;
/** Below 1 / (MAX_STEPS * FIXED_DT) = 10 FPS the game slows down instead of stalling. */
const MAX_STEPS = 12;

/**
 * Fixed-step accumulator. Simulation always advances in 1/120 s steps so the
 * result does not depend on the display rate; `alpha` interpolates for render.
 */
export class FixedLoop {
  private accumulator = 0;
  steps = 0;
  paused = false;
  timeScale = 1;

  constructor(private readonly step: (dt: number) => void) {}

  /** Advances by a real frame time in seconds and returns the interpolation factor 0..1. */
  advance(frameSeconds: number): number {
    if (this.paused) return this.alpha;
    this.accumulator += Math.max(0, frameSeconds) * this.timeScale;
    let n = 0;
    while (this.accumulator >= FIXED_DT - 1e-9 && n < MAX_STEPS) {
      this.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
      this.steps++;
      n++;
    }
    // Drop time we cannot simulate instead of spiralling after a long stall.
    if (this.accumulator >= FIXED_DT) this.accumulator = 0;
    this.accumulator = Math.max(0, this.accumulator);
    return this.alpha;
  }

  get alpha(): number {
    return this.accumulator / FIXED_DT;
  }
}
