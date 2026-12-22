import { describe, expect, it } from 'vitest';
import { applyDeadzone } from '../../src/core/input';
import { FIXED_DT, FixedLoop } from '../../src/core/loop';
import { createRandom, hash01 } from '../../src/core/random';

describe('FixedLoop', () => {
  it.each([30, 60, 144, 240])('simulates the same time at %i FPS', (fps) => {
    let time = 0;
    const loop = new FixedLoop((dt) => (time += dt));
    for (let i = 0; i < fps * 4; i++) loop.advance(1 / fps);
    expect(time + loop.alpha * FIXED_DT).toBeCloseTo(4, 5);
  });

  it('drops time after a long stall instead of catching up', () => {
    let steps = 0;
    const loop = new FixedLoop(() => steps++);
    loop.advance(10);
    expect(steps).toBe(12);
    expect(loop.alpha).toBeLessThan(1);
  });

  it('stands still while paused', () => {
    let steps = 0;
    const loop = new FixedLoop(() => steps++);
    loop.paused = true;
    loop.advance(1);
    expect(steps).toBe(0);
  });
});

describe('random', () => {
  it('repeats for the same seed', () => {
    const a = createRandom(5), b = createRandom(5);
    for (let i = 0; i < 50; i++) expect(a()).toBe(b());
    expect(hash01(3)).toBe(hash01(3));
    expect(hash01(3)).not.toBe(hash01(4));
  });
});

describe('applyDeadzone', () => {
  it('ignores drift and keeps full range', () => {
    expect(applyDeadzone(0.1)).toBe(0);
    expect(applyDeadzone(1)).toBe(1);
    expect(applyDeadzone(-1)).toBe(-1);
  });
});
