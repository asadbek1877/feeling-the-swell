import { describe, expect, it } from 'vitest';
import { AutoQuality } from '../../src/quality/auto';
import type { QualityName } from '../../src/quality/presets';

/** Plays `seconds` on a card that needs so many milliseconds for each preset; returns the presets it went through. */
function play(auto: AutoQuality, cost: Record<QualityName, number>, from: QualityName, seconds: number, screen = 0): QualityName[] {
  const seen = [from];
  for (let t = 0; t < seconds * 1000;) {
    const now = seen[seen.length - 1], gpu = cost[now] * auto.scale ** 2, frame = Math.max(gpu, screen);
    t += frame;
    const next = auto.push(frame, gpu, now);
    if (next && next !== now) seen.push(next);
  }
  return seen;
}

describe('automatic quality', () => {
  it('takes the best picture when the card draws it 200 times per second', () => {
    const auto = new AutoQuality();
    auto.aim(false);
    expect(play(auto, { low: 1, medium: 2, high: 3.4, ultra: 4.6 }, 'high', 30)).toEqual(['high', 'ultra']);
  });

  it('stays with the fast picture when the best one would cost the speed', () => {
    const auto = new AutoQuality();
    auto.aim(false);
    expect(play(auto, { low: 1, medium: 2, high: 4.4, ultra: 6 }, 'high', 30)).toEqual(['high']);
  });

  it('gives the best picture up once if it was far heavier than thought', () => {
    const auto = new AutoQuality();
    auto.aim(true);
    expect(play(auto, { low: 1, medium: 2, high: 4, ultra: 11 }, 'high', 60, 6.94)).toEqual(['high', 'ultra', 'high']);
  });

  it('keeps 60 per second on a weak card by drawing fewer pixels, then a cheaper preset', () => {
    const auto = new AutoQuality(true), seen = play(auto, { low: 14, medium: 30, high: 60, ultra: 90 }, 'medium', 40);
    expect(seen.at(-1)).toBe('low');
    expect(14 * auto.scale ** 2).toBeLessThan(16.7);
  });
});
