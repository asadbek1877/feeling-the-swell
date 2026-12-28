import { describe, expect, it } from 'vitest';
import { heard, type Ears } from '../../src/audio/space';
import { v3 } from '../../src/core/vec';

const ears = (e: Partial<Ears> = {}): Ears => ({ position: v3(10, 2, -5), right: v3(1), up: v3(0, 1), ahead: v3(0, 0, -1), submerged: false, ...e });

describe('directions of sound', () => {
  it('tell left from right, and turn with the head', () => {
    const wave = v3(-40, 2, -5);
    expect(heard(wave, ears()).x).toBeCloseTo(-1);
    // Looking back at the shore, the same wave is on the other side.
    expect(heard(wave, ears({ right: v3(-1), ahead: v3(0, 0, 1) })).x).toBeCloseTo(1);
    expect(heard(v3(10, 2, -60), ears()).z).toBeCloseTo(1);
    expect(heard(v3(10, 60, -5), ears()).y).toBeCloseTo(1);
  });

  it('melt together close to the ears and under water', () => {
    expect(Math.abs(heard(v3(10.5, 2, -5), ears()).x)).toBeLessThan(0.3);
    expect(Math.abs(heard(v3(60, 2, -5), ears({ submerged: true })).x)).toBeLessThan(0.3);
  });
});
