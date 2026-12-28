import { expect, it } from 'vitest';
import { FIXED_DT } from '../../src/core/loop';
import { Bot } from '../../src/game/bot';
import { Game } from './play';

/** Every breaking spot by itself, from open water, with nothing but player input. */
it.each(['beach', 'inside', 'reef', 'point', 'west', 'outer'])('three minutes at %s: waves are caught and nobody gets stuck', (id) => {
  const g = new Game(), spot = g.sea.waves.spawner.spots.find((s) => s.id === id)!, bot = new Bot(g.sea, id);
  g.at(spot.x + 20, spot.z + 20);
  let still = 0, longest = 0, last = '';
  g.play(180, (p) => bot.input(p, FIXED_DT), (p) => {
    still = p.mode === last && ['dive', 'wipeout', 'mount', 'air'].includes(p.mode) ? still + FIXED_DT : 0;
    last = p.mode;
    longest = Math.max(longest, still);
  });
  const rides = g.events.filter((e) => e.type === 'takeoff').length;
  expect(rides).toBeGreaterThan(0);
  expect(longest).toBeLessThan(14);
});
