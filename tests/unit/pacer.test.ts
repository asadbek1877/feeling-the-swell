import { describe, expect, it } from 'vitest';
import { Pacer } from '../../src/core/pacer';

/** A graphics card that finishes pictures only when told to. */
function card() {
  const done = new Set<object>();
  const gl = {
    SIGNALED: 1, SYNC_STATUS: 2, SYNC_GPU_COMMANDS_COMPLETE: 3,
    fenceSync: () => ({}), deleteSync: () => undefined, flush: () => undefined,
    getSyncParameter: (s: object) => (done.has(s) ? 1 : 0),
  };
  return { gl: gl as unknown as WebGL2RenderingContext, done };
}

describe('pace of the pictures', () => {
  it('waits while the card has enough to do, but not forever', () => {
    const p = new Pacer(card().gl);
    let drawn = 0;
    for (let t = 0; t < 40; t++) {
      if (!p.ready(t)) continue;
      p.sent();
      drawn++;
    }
    expect(drawn).toBe(6);
    expect(p.ready(100)).toBe(true);
  });

  it('hands out uneven times evenly and loses none', () => {
    const p = new Pacer(card().gl), steps: number[] = [];
    let real = 0;
    for (let i = 0; i < 1200; i++) {
      const gap = i % 6 ? 2.6 : 15;
      real += gap;
      steps.push(p.even(gap));
    }
    const late = steps.slice(300);
    expect(Math.max(...late) / Math.min(...late)).toBeLessThan(1.35);
    expect(Math.abs(steps.reduce((a, b) => a + b, 0) - real)).toBeLessThan(20);
    expect(p.even(900)).toBe(900);
  });
});
