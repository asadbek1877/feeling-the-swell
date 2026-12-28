import type { QualityName } from './presets';

const ORDER: QualityName[] = ['low', 'medium', 'high', 'ultra'];
/** Shares of a preset's resolution. The last pass sharpens what is lost, so one step is hard to see. */
const SCALES = [1, 0.92, 0.84, 0.76, 0.7];
/** The lowest preset may go one step further before the picture becomes too soft. */
const LAST = { low: 4, other: 2 };
const WINDOW = 1.2;
/** Frame times to stay under: 60 per second with a little air. */
const LATE = 18.2;
const BUDGET = 12;
/**
 * A strong card is asked for more. The best preset is only taken when the card can
 * draw it in this many milliseconds: 200 pictures per second, or the 144 of a fast
 * screen when vertical sync holds the pictures back anyway. It is given up again
 * when that turns out to be far off.
 */
const SWIFT = { free: 5, synced: 6 };
const FAR_OFF = 1.45;

/** First guess from the name of the graphics card; measuring corrects it later. */
export function guessQuality(gpu: string): QualityName {
  if (/swiftshader|llvmpipe|basic render/i.test(gpu)) return 'low';
  if (/nvidia|geforce|rtx|radeon rx|radeon pro|arc|apple m\d/i.test(gpu)) return 'high';
  return /intel|uhd|iris|mali|adreno|powervr|vega|radeon/i.test(gpu) ? 'low' : 'medium';
}

/**
 * Keeps the game fluid and the picture sharp, in that order. When frames are
 * late it first draws a little fewer pixels, and only then takes a cheaper
 * preset (at its full sharpness). It climbs the same steps back, but only when
 * the time measured on the graphics card leaves plenty of room for the next one.
 */
export class AutoQuality {
  private times: number[] = [];
  private elapsed = 0;
  private wait = 1;
  private step = 0;
  private calm = 0;
  /** A preset that once proved too heavy is not tried again. */
  private ceiling = ORDER.indexOf('ultra');
  /** Milliseconds for the best preset; null on cards that have enough to do with 60 per second. */
  private swift: number | null = null;

  /** Weak cards begin with fewer pixels, so that the first seconds are fluid too. */
  constructor(weak = false) {
    if (weak) this.step = 2;
  }

  /** For strong cards: many pictures per second, not just enough of them. */
  aim(vsync: boolean): void {
    this.swift = vsync ? SWIFT.synced : SWIFT.free;
  }

  /** Share of the preset's resolution to draw. */
  get scale(): number {
    return SCALES[this.step];
  }

  /** Returns the preset to apply (perhaps the same one at another `scale`), or null. `gpuMs` is 0 when unknown. */
  push(frameMs: number, gpuMs: number, current: QualityName): QualityName | null {
    // Hidden or throttled tabs say nothing about the graphics card.
    if (frameMs > 150) return null;
    this.times.push(frameMs);
    this.elapsed += frameMs / 1000;
    if (this.elapsed < WINDOW) return null;
    const sorted = this.times.sort((a, b) => a - b), median = sorted[sorted.length >> 1], slow = sorted[Math.floor(sorted.length * 0.85)];
    this.times = [];
    this.elapsed = 0;
    if (this.wait-- > 0) return null;
    const i = ORDER.indexOf(current);
    // Every seventh frame late is felt as stutter even when the median is fine. Fast screens show it as frames of 20.8 ms among those of 13.9.
    const late = median > LATE || slow > 1.1 * LATE;
    if (late && (gpuMs === 0 || gpuMs > 8)) {
      this.calm = 0;
      const far = median > 1.5 * LATE;
      if (this.step < LAST[i === 0 ? 'low' : 'other'] && !(far && i > 0)) this.step++;
      else if (i > 0) {
        this.step = 0;
        this.wait = 1;
        this.ceiling = Math.min(this.ceiling, i - 1);
        return ORDER[i - 1];
      } else return null;
      this.wait = 1;
      return current;
    }
    if (late || gpuMs === 0) return null;
    const best = i === ORDER.length - 1;
    if (best && this.swift && gpuMs > this.swift * FAR_OFF) {
      this.ceiling = i - 1;
      this.wait = 1;
      return ORDER[i - 1];
    }
    // Cost grows with the number of pixels, and about 1.7 times with the next preset; the last step is a smaller one.
    const last = i === ORDER.length - 2, next = this.step > 0 ? gpuMs * (SCALES[this.step - 1] / SCALES[this.step]) ** 2 : gpuMs * (last ? 1.35 : 1.7);
    if (next > (last && this.step === 0 && this.swift ? this.swift : BUDGET) || (this.step === 0 && i >= this.ceiling)) {
      this.calm = 0;
      return null;
    }
    // Going up may wait: the picture should not breathe with every wave.
    if (++this.calm < 3) return null;
    this.calm = 0;
    this.wait = 1;
    if (this.step > 0) {
      this.step--;
      return current;
    }
    return ORDER[i + 1];
  }
}
