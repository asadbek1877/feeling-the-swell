import type { QualityName } from './presets';

const ORDER: QualityName[] = ['low', 'medium', 'high'];
const WINDOW = 1.5;

/**
 * Picks a preset that keeps the controls responsive. Steps down when frames are
 * late because of the graphics card, and back up only with a lot of headroom.
 */
export class AutoQuality {
  private times: number[] = [];
  private elapsed = 0;
  private wait = 0;
  /** A preset that once proved too heavy is not tried again. */
  private ceiling = ORDER.length - 1;

  /** Returns the preset to switch to, or null. `gpuMs` is 0 when unknown. */
  push(frameMs: number, gpuMs: number, current: QualityName): QualityName | null {
    // Hidden or throttled tabs say nothing about the graphics card.
    if (frameMs > 150) return null;
    this.times.push(frameMs);
    this.elapsed += frameMs / 1000;
    if (this.elapsed < WINDOW) return null;
    const median = this.times.sort((a, b) => a - b)[this.times.length >> 1];
    this.times = [];
    this.elapsed = 0;
    if (this.wait-- > 0) return null;
    const i = ORDER.indexOf(current);
    if (i < 0) return null;
    if (median > 19 && (gpuMs === 0 || gpuMs > 8) && i > 0) {
      this.ceiling = Math.min(this.ceiling, i - 1);
      this.wait = 1;
      return ORDER[i - 1];
    }
    if (median < 17.5 && gpuMs > 0 && gpuMs < 5 && i < this.ceiling) {
      this.wait = 1;
      return ORDER[i + 1];
    }
    return null;
  }
}
