import { hash01 } from '../core/random';
import type { Spot } from './config';

/** One wave of a set, fixed for its whole life. Everything about it follows from its id. */
export interface Wave {
  id: number;
  spot: Spot;
  /** Second of the set it came in, for "the third wave of the set is the biggest". */
  order: number;
  height: number;
  speed: number;
  /** Unit direction of travel. */
  dirX: number;
  dirZ: number;
  /** World position of the crest's middle at the moment the wave starts to break. */
  breakX: number;
  breakZ: number;
  breakTime: number;
  /** Along the crest: where it breaks first, how fast the break runs and how far. */
  peak: number;
  peelLeft: number;
  peelRight: number;
  reachLeft: number;
  reachRight: number;
  halfWidth: number;
  bend: number;
  wobble: number;
  phase: number;
  variant: number;
  start: number;
  /** Seconds in which it dies down. */
  fade: number;
  /** The wave has died down; only its foam is left until `end`. */
  spent: number;
  end: number;
}

export const FOAM_LIFE = 11;
/** Wave speed over shallow water for a wave of this height, m/s. */
export const waveSpeed = (height: number) => 3.6 * Math.sqrt(height);

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Decides when and where waves appear. A pure function of the time and the
 * seed, so sets can be predicted, tested and replayed.
 */
export class WaveSpawner {
  private readonly cache = new Map<number, Wave[]>();
  /** Waves that were sent to somebody, see game/rogue.ts. They are not part of any set. */
  readonly sent: Wave[] = [];

  constructor(
    readonly spots: readonly Spot[],
    private readonly seed = 1,
    /** Height of the waves that break at a time, compared with a usual day. */
    private readonly swell: (t: number) => number = () => 1,
  ) {}

  /** Seconds from one set of a spot to the next. */
  period(spot: Spot): number {
    return (spot.set[1] - 1) * spot.interval + spot.interval + spot.lull;
  }

  /** Waves that exist at some moment of the few seconds around the last question. */
  private readonly soon: Wave[] = [];
  private soonFrom = 1;
  private soonTo = 0;

  /** All waves that exist (or still leave foam) at time `t`. */
  active(t: number, out: Wave[] = []): Wave[] {
    out.length = 0;
    if (t < this.soonFrom || t >= this.soonTo) {
      const a = (this.soonFrom = t - 1), b = (this.soonTo = t + 3);
      this.soon.length = 0;
      this.spots.forEach((spot, s) => {
        const period = this.period(spot);
        const from = Math.floor((a - 140) / period), to = Math.floor((b + spot.approach + 20) / period) + 1;
        for (let k = from; k <= to; k++) {
          for (const w of this.set(spot, s, k)) if (b >= w.start && a < w.end) this.soon.push(w);
        }
      });
    }
    for (const w of this.soon) if (t >= w.start && t < w.end) out.push(w);
    for (const w of this.sent) if (t >= w.start && t < w.end) out.push(w);
    return out;
  }

  /** The waves of one set. */
  set(spot: Spot, spotIndex: number, k: number): Wave[] {
    const key = spotIndex * 1e6 + k + 5e5;
    const known = this.cache.get(key);
    if (known) return known;
    const rnd = (n: number) => hash01(((this.seed * 7919 + spotIndex) * 104729 + k) * 4099 + n);
    const count = Math.round(mix(spot.set[0], spot.set[1], rnd(1)));
    // Some sets are simply bigger than others.
    const power = rnd(2);
    const first = k * this.period(spot) + rnd(3) * spot.lull * 0.7;
    const waves: Wave[] = [], breaks = spot.reach[0] > 0;
    for (let i = 0; i < count; i++) {
      const r = (n: number) => rnd(20 + i * 20 + n);
      // The middle waves of a set are the largest.
      const place = count > 1 ? i / (count - 1) : 0.5;
      const size = 0.08 + 0.42 * Math.sin(Math.PI * (0.15 + 0.6 * place)) * power + 0.6 * r(1) ** 1.3;
      const breakTime = first + i * spot.interval + (r(4) - 0.5) * spot.interval * 0.3;
      const usual = mix(spot.height[0], spot.height[1], Math.min(1, size)), height = Math.max(usual, Math.min(23, usual * this.swell(breakTime)));
      const speed = waveSpeed(height);
      // Not every wave of a reef throws a clean tube, and a soft beach has its steep ones.
      const variant = breaks ? Math.min(2, Math.max(0, spot.hollow + (r(15) < 0.22 ? (spot.hollow === 2 ? -1 : 1) : 0))) : 0;
      const angle = ((spot.angle + (r(2) * 2 - 1) * spot.angleSpread) * Math.PI) / 180;
      const dirX = Math.sin(angle), dirZ = Math.cos(angle);
      const shift = (r(3) * 2 - 1) * spot.spread;
      const reachLeft = breaks ? spot.reach[0] * mix(0.8, 1.15, r(5)) : -5 * height;
      const reachRight = breaks ? spot.reach[1] * mix(0.8, 1.15, r(6)) : -5 * height;
      const peelLeft = speed * spot.peel[0] * mix(0.9, 1.1, r(7));
      const peelRight = speed * spot.peel[1] * mix(0.9, 1.1, r(8));
      const run = breaks ? Math.max(reachLeft / peelLeft, reachRight / peelRight) : 0;
      // Bigger waves break further out, where the water is deeper.
      const out = (height - mix(spot.height[0], spot.height[1], 0.5)) * 9;
      // A giant needs longer to lie down again.
      const fade = Math.max(14, height * 0.85), spent = breakTime + run + spot.roll + fade;
      waves.push({
        id: key * 16 + i,
        spot,
        order: i,
        height,
        speed,
        dirX,
        dirZ,
        breakX: spot.x + dirZ * shift - dirX * out,
        breakZ: spot.z - dirX * shift - dirZ * out,
        breakTime,
        peak: (r(9) * 2 - 1) * spot.halfWidth * 0.08,
        peelLeft,
        peelRight,
        reachLeft,
        reachRight,
        halfWidth: spot.halfWidth * mix(0.85, 1.12, r(10)),
        bend: mix(-0.00012, 0.0003, r(11)) * (200 / spot.halfWidth),
        wobble: height * mix(0.12, 0.34, r(12)),
        phase: r(13) * Math.PI * 2,
        variant,
        start: breakTime - spot.approach * mix(0.9, 1.1, r(14)),
        fade,
        spent,
        end: spent + (breaks ? FOAM_LIFE : 0),
      });
    }
    if (this.cache.size > 900) this.cache.clear();
    this.cache.set(key, waves);
    return waves;
  }
}
