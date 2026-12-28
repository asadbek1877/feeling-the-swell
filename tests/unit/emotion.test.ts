import { describe, expect, it } from 'vitest';
import voices from '../../data/voices.json';
import { FIXED_DT } from '../../src/core/loop';
import { Bot } from '../../src/game/bot';
import { Emotion, type Voiced } from '../../src/game/emotion';
import type { PlayerEvent } from '../../src/player/types';
import { Game } from './play';

const landed = (o: Partial<Extract<PlayerEvent, { type: 'land' }>>): PlayerEvent => ({ type: 'land', quality: 'perfect', spin: 0, flip: 0, grab: 0, grabKind: 'indy', kicks: 0, hold: 0, air: 1, slam: 8, ...o });

/** Lets time pass on calm water and collects what is said. */
function wait(e: Emotion, seconds: number, storm = 0, g = new Game()): Voiced[] {
  const said: Voiced[] = [];
  g.player.coming = null;
  for (let t = 0; t < seconds; t += FIXED_DT) {
    const v = e.step(g.player, storm, FIXED_DT);
    if (v) said.push(v);
  }
  return said;
}

describe('emotion', () => {
  it('cheers after a good trick and cries out in a fall', () => {
    const e = new Emotion(() => 0.4);
    e.onEvent(landed({ flip: 2, spin: 360 }));
    expect(wait(e, 1).map((v) => v.cry)).toEqual(['joy']);
    e.onEvent({ type: 'wipeout', reason: 'lip', height: 9 });
    expect(['no', 'scream']).toContain(wait(e, 0.1)[0].cry);
    expect(e.tension).toBeGreaterThan(0.3);
    e.onEvent({ type: 'swim' });
    expect(wait(e, 2).map((v) => v.cry)).toEqual(['gasp', 'cough']);
  });

  it('trembles after a storm, not on a calm day, and calms down again', () => {
    const e = new Emotion(() => 0.4);
    wait(e, 5);
    expect(e.tremor).toBeLessThan(0.05);
    wait(e, 6, 1);
    const said = wait(e, 1.5, 0);
    expect(said.map((v) => v.cry)).toContain('sigh');
    expect(e.tremor).toBeGreaterThan(0.4);
    wait(e, 20);
    expect(e.tremor).toBeLessThan(0.05);
    expect(e.effort).toBeLessThan(0.5);
  });

  it('a minute of riding is full of life but never a babble', () => {
    const e = new Emotion(), g = new Game().onWave(), bot = new Bot(g.sea), said: { at: number; cry: string }[] = [];
    let seen = 0;
    g.play(60, (p) => bot.input(p, FIXED_DT), (p, t) => {
      for (; seen < g.events.length; seen++) e.onEvent(g.events[seen]);
      const v = e.step(p, 0, FIXED_DT);
      if (v) said.push({ at: t, cry: v.cry });
      for (const k of [e.fear, e.joy, e.effort, e.shock, e.tension, e.tremor, e.pulse]) if (!(k >= 0 && k <= 1)) throw new Error(`out of range: ${k}`);
    });
    expect(said.length).toBeGreaterThan(5);
    expect(said.length).toBeLessThan(45);
    for (const s of said) expect(voices.shots).toHaveProperty(s.cry);
  });
});
