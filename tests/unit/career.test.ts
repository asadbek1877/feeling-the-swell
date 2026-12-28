import { beforeEach, describe, expect, it } from 'vitest';
import { Bot } from '../../src/game/bot';
import { Attempt, BOARDS, finish, isOpen, levelOf, MISSIONS, rivalLevel, SKILLS, take, train, trained, type MissionPlan } from '../../src/game/career';
import { Rival } from '../../src/game/rival';
import { saved } from '../../src/game/save';
import { Score } from '../../src/game/score';
import { FIXED_DT } from '../../src/core/loop';
import { defaultPlayer } from '../../src/player/config';
import { NO_INPUT, type PlayerInput } from '../../src/player/types';
import type { PlayerController } from '../../src/player/playerController';
import { Game } from './play';

/** Plays a mission as the game does, to its end. */
function attempt(m: MissionPlan, set: number, keys?: (p: PlayerController, bot: Bot) => Partial<PlayerInput>) {
  const g = new Game().onWave(m.spot, set, 1.8, set % 2 ? 1 : -1, 4), bot = new Bot(g.sea, m.spot), score = new Score(), a = new Attempt(m);
  const rival = m.goal === 'rival' ? new Rival(g.sea, m.spot) : null;
  if (rival) {
    rival.level = rivalLevel(m);
    rival.join(g.player);
  }
  let nearest = Infinity, rode = 0, steps = 0;
  while (!a.over && steps < 200 * 120) {
    g.play(FIXED_DT, (p) => (keys ? { ...NO_INPUT, ...keys(p, bot) } : bot.input(p, FIXED_DT)), (p) => {
      score.step(FIXED_DT);
      score.follow(p, FIXED_DT);
      for (const e of p.events) a.onEvent(e, score.onEvent(e, p.surface.height)?.parts.filter((o) => !['over', 'air', 'bigAir'].includes(o.name)).length ?? 0);
      if (rival) {
        rival.step(p, () => false, FIXED_DT);
        const r = rival.player.pose.position, b = p.pose.position;
        if (p.mode === 'ride' && rival.player.mode === 'ride') nearest = Math.min(nearest, Math.hypot(r.x - b.x, r.y - b.y, r.z - b.z));
        if (rival.player.riding || rival.player.mode === 'air') rode++;
      }
      a.step(p, score, rival?.points ?? 0, FIXED_DT);
    });
    steps++;
  }
  return { stars: a.stars, value: a.value, seconds: steps * FIXED_DT, points: score.total, rival: rival?.points ?? 0, nearest, rode: rode / steps };
}

beforeEach(() => {
  saved.career = { coins: 0, stars: {}, losses: {}, owned: [], board: '', shorts: '', skills: {} };
});

describe('missions', () => {
  for (const m of MISSIONS.filter((o) => !['barrel', 'edge'].includes(o.goal))) {
    it(`${m.id} can be won by riding well`, () => {
      const tries = [3, 6].map((set) => attempt(m, set));
      if (process.env.SHOW) process.stderr.write(`${m.id} ${JSON.stringify(tries)}\n`);
      expect(Math.max(...tries.map((r) => r.stars))).toBeGreaterThanOrEqual(1);
      for (const r of tries) expect(r.seconds).toBeLessThanOrEqual(m.seconds + 3.1);
      if (m.goal === 'rival') for (const r of tries) {
        expect(r.rival).toBeGreaterThan(500);
        expect(r.rode).toBeGreaterThan(0.6);
      }
    });
  }
  // The barrel and the edge want somebody who slows down and stays there.
  for (const m of MISSIONS.filter((o) => ['barrel', 'edge'].includes(o.goal))) {
    it(`${m.id} can be won by staying close to the lip`, () => {
      const tries = [3, 6, 9].map((set) => attempt(m, set, (p, bot) => {
        const f = p.rideFrame, s = p.surface, want = m.goal === 'edge' ? 0.7 : 0.1;
        if (!f || p.mode !== 'ride' || p.popup < 1) return bot.input(p, FIXED_DT);
        if (p.inBarrel && p.barrelTime < 1.6) return {};
        const k = p.inBarrel || s.breakDistance < want ? 1 : s.breakDistance > want + 0.4 ? -1 : 0;
        return { moveX: f.dirZ * p.side * k, moveZ: -f.dirX * p.side * k, ahead: k };
      }));
      if (process.env.SHOW) process.stderr.write(`${m.id} ${JSON.stringify(tries)}\n`);
      expect(Math.max(...tries.map((r) => r.stars))).toBeGreaterThanOrEqual(1);
    });
  }

  it('are not won by doing nothing, except perhaps the first', () => {
    for (const m of MISSIONS.slice(1)) {
      const r = attempt(m, 4, () => ({}));
      if (process.env.SHOW) process.stderr.write(`idle ${m.id} ${JSON.stringify(r)}\n`);
      expect(r.stars, m.id).toBe(0);
    }
  }, 30000);

  it('open one after the other, and pay most for new stars', () => {
    expect([isOpen(0), isOpen(1), isOpen(MISSIONS.length)]).toEqual([true, false, false]);
    const first = finish(MISSIONS[0], 2, 5000), again = finish(MISSIONS[0], 1, 5000);
    expect(isOpen(1)).toBe(true);
    expect(first).toEqual({ stars: 2, coins: 125, better: true });
    expect(again.better).toBe(false);
    expect(again.coins).toBeLessThan(first.coins / 3);
    expect(saved.career.stars[MISSIONS[0].id]).toBe(2);
    expect(saved.career.coins).toBe(first.coins + again.coins);
  });

  it('make the rival gentler after defeats, until the player wins', () => {
    const m = MISSIONS.find((o) => o.goal === 'rival')!, full = rivalLevel(m);
    finish(m, 0, 0);
    finish(m, 0, 0);
    expect(rivalLevel(m)).toBeLessThan(full * 0.8);
    finish(m, 1, 0);
    expect(rivalLevel(m)).toBe(full);
  });
});

describe('shop', () => {
  it('sells once, keeps what was bought, and never lends money', () => {
    const b = BOARDS[1];
    saved.career.coins = b.price - 1;
    expect(take('board', b.id)).toBe(false);
    expect([saved.career.board, saved.career.coins]).toEqual(['', b.price - 1]);
    saved.career.coins = b.price + 10;
    expect(take('board', b.id)).toBe(true);
    expect(take('board', BOARDS[0].id)).toBe(true);
    expect(take('board', b.id)).toBe(true);
    expect(saved.career).toMatchObject({ coins: 10, board: b.id });
    expect(take('shorts', 'nothing')).toBe(false);
  });

  it('trains the surfer level by level, and each level is felt', () => {
    const plain = defaultPlayer();
    for (const s of SKILLS) {
      saved.career.coins = 0;
      expect(train(s.id)).toBe(false);
      for (const [i, price] of s.prices.entries()) {
        saved.career.coins = price;
        expect(train(s.id)).toBe(true);
        expect([levelOf(s.id), saved.career.coins]).toEqual([i + 1, 0]);
      }
      saved.career.coins = 1e6;
      expect(train(s.id)).toBe(false);
      expect(saved.career.coins).toBe(1e6);
    }
    const best = trained(defaultPlayer());
    expect(best.glideSprint).toBeGreaterThan(plain.glideSprint * 1.15);
    expect(best.popSpeed).toBeGreaterThan(plain.popSpeed * 1.15);
    expect(best.spinRate).toBeGreaterThan(plain.spinRate * 1.15);
    expect(best.balanceRegain).toBeGreaterThan(plain.balanceRegain);
    // Falling and climbing back must stay possible.
    expect(best.wipeoutTime).toBeGreaterThan(0.4);
    for (const v of Object.values(best)) expect(Number.isFinite(v)).toBe(true);
  });

  it('a surfer with every skill still plays within the rules', () => {
    for (const s of SKILLS) saved.career.skills[s.id] = s.prices.length;
    const g = new Game().onWave('reef', 3, 2), bot = new Bot(g.sea);
    Object.assign(g.player.config, trained(defaultPlayer()));
    let fastest = 0;
    g.play(40, (p) => bot.input(p, FIXED_DT), (p) => (fastest = Math.max(fastest, p.speed)));
    expect(fastest).toBeLessThan(48);
    expect(g.has('land')).toBe(true);
  });
});
