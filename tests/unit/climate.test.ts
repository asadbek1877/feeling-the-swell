import { describe, expect, it } from 'vitest';
import { DAY, hourAt, moonAcross, moonHeight, stormAt, sunAcross, sunHeight } from '../../src/world/climate';

describe('the day', () => {
  const seconds = (from: number, to: number, when: (phase: number) => boolean) => {
    let n = 0;
    for (let t = from; t < to; t++) if (when(hourAt(t).phase)) n++;
    return n;
  };
  it('stays light for at least fourteen minutes from the start of a game', () => {
    let t = 0.05 * DAY;
    while (sunHeight(hourAt(t).phase) > 0) t++;
    expect(t - 0.05 * DAY).toBeGreaterThan(14 * 60);
    expect(stormAt(0.3 * DAY)).toBe(0);
  });
  it('has minutes of low light at both ends, and a shorter night than day', () => {
    const low = (p: number) => sunHeight(p) > 0 && sunHeight(p) < 12;
    expect(seconds(0, DAY, (p) => p < 0.33 && low(p))).toBeGreaterThan(120);
    expect(seconds(0, DAY, (p) => p > 0.33 && low(p))).toBeGreaterThan(150);
    expect(seconds(0, DAY, (p) => sunHeight(p) < -4)).toBeLessThan(DAY * 0.35);
  });
  it('moves the light without a jump', () => {
    for (let p = 0.001; p < 1; p += 0.001) {
      expect(Math.abs(sunHeight(p) - sunHeight(p - 0.001))).toBeLessThan(0.6);
      if (p < 0.85) expect(Math.abs(sunAcross(p) - sunAcross(p - 0.001)), String(p)).toBeLessThan(0.15);
      if (sunHeight(p) < -4) expect(moonHeight(p)).toBeGreaterThan(5);
    }
    // At dawn the sun comes up where the moon was.
    expect(Math.abs(moonAcross(0.98) - sunAcross(0.98))).toBeLessThan(0.05);
    expect(Math.abs(sunHeight(0.9999) - sunHeight(0))).toBeLessThan(0.1);
  });
});
