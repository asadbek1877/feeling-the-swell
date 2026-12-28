import missions from '../../data/missions.json';
import shop from '../../data/shop.json';
import type { PlayerConfig } from '../player/config';
import type { PlayerController } from '../player/playerController';
import type { PlayerEvent } from '../player/types';
import { saved } from './save';
import type { Score } from './score';

export type Goal = 'waves' | 'points' | 'air' | 'edge' | 'tricks' | 'barrel' | 'combo' | 'rival';
export interface MissionPlan {
  id: string;
  goal: Goal;
  /** What one, two and three stars take. Against the rival: points as a share of theirs. */
  need: number[];
  seconds: number;
  /** For each new star. */
  coins: number;
  spot: string;
  /** Hour and weather, see WeatherSystem. */
  hour: number;
  storm?: number;
  /** How much a trick of the rival counts. */
  level?: number;
}
export const MISSIONS: readonly MissionPlan[] = missions as MissionPlan[];

export interface BoardLook {
  id: string;
  price: number;
  pattern: number;
  colours: string[];
}
export type ShortsLook = Omit<BoardLook, 'pattern'>;
export const BOARDS: readonly BoardLook[] = shop.boards;
export const SHORTS: readonly ShortsLook[] = shop.shorts;
export type Ware = 'board' | 'shorts';

/** What the surfer can train: each level changes some values of the player by a share. */
export interface Skill {
  id: 'speed' | 'balance' | 'jump' | 'agility';
  prices: number[];
  gains: Partial<Record<keyof PlayerConfig, number>>;
}
export const SKILLS: readonly Skill[] = shop.skills as Skill[];
export const levelOf = (id: Skill['id']) => Math.min(SKILLS.find((s) => s.id === id)!.prices.length, saved.career.skills[id] ?? 0);
/** Pays for the next level; false when the money does not reach or there is nothing left to learn. */
export function train(id: Skill['id']): boolean {
  const c = saved.career, level = levelOf(id), price = SKILLS.find((s) => s.id === id)!.prices[level];
  if (price === undefined || c.coins < price) return false;
  c.coins -= price;
  c.skills[id] = level + 1;
  return true;
}
/** The values of the player with everything that has been trained. */
export function trained(config: PlayerConfig): PlayerConfig {
  for (const s of SKILLS) for (const [key, gain] of Object.entries(s.gains)) config[key as keyof PlayerConfig] *= 1 + gain * levelOf(s.id);
  return config;
}

export const starsOf = (id: string) => saved.career.stars[id] ?? 0;
/** A mission opens with the first star in the one before it. */
export const isOpen = (i: number) => i === 0 || (!!MISSIONS[i] && starsOf(MISSIONS[i - 1].id) > 0);
export const allStars = () => MISSIONS.reduce((n, m) => n + starsOf(m.id), 0);

/** After a few defeats the rival takes it a little easier each time. */
export const rivalLevel = (m: MissionPlan) => (m.level ?? 0.2) * 0.88 ** Math.min(5, saved.career.losses[m.id] ?? 0);

export interface Outcome {
  stars: number;
  coins: number;
  /** More stars than ever before. */
  better: boolean;
}
/** Enters the result and pays for it. */
export function finish(m: MissionPlan, stars: number, points: number): Outcome {
  const c = saved.career, before = starsOf(m.id), more = Math.max(0, stars - before);
  // Riding a mission again pays as well, but not as much as a new star.
  const coins = Math.round(m.coins * (more + 0.2 * Math.min(stars, before)) + points / 1000);
  c.stars[m.id] = Math.max(before, stars);
  c.coins += coins;
  if (m.goal === 'rival') c.losses[m.id] = stars ? 0 : (c.losses[m.id] ?? 0) + 1;
  return { stars, coins, better: more > 0 };
}

export const owns = (ware: Ware, id: string) => saved.career.owned.includes(`${ware}.${id}`) || (ware === 'board' ? BOARDS : SHORTS)[0].id === id;
/** Puts it on; pays for it first if need be. False when the money does not reach. */
export function take(ware: Ware, id: string): boolean {
  const c = saved.career, item = (ware === 'board' ? BOARDS : SHORTS).find((o) => o.id === id);
  if (!item) return false;
  if (!owns(ware, id)) {
    if (c.coins < item.price) return false;
    c.coins -= item.price;
    c.owned.push(`${ware}.${id}`);
  }
  c[ware] = id;
  return true;
}
export const boardLook = (id = saved.career.board) => BOARDS.find((b) => b.id === id) ?? BOARDS[0];
export const shortsLook = (id = saved.career.shorts) => SHORTS.find((s) => s.id === id) ?? SHORTS[0];

/** One attempt at a mission: watches the ride and knows when it is over. */
export class Attempt {
  left: number;
  /** What the goal asks for, so far. */
  value = 0;
  over = false;
  private wave = 0;
  private lastWave: object | null = null;
  private late = 0;

  constructor(readonly plan: MissionPlan) {
    this.left = plan.seconds;
  }

  get stars(): number {
    return this.plan.need.filter((n) => this.value >= n).length;
  }
  /** What the next star takes. */
  get next(): number {
    return this.plan.need[Math.min(2, this.stars)];
  }

  onEvent(e: PlayerEvent, parts: number): void {
    const g = this.plan.goal;
    if (g === 'waves' && e.type === 'launch' && e.over) this.value++;
    else if (g === 'air' && e.type === 'land') this.value = Math.max(this.value, e.air);
    else if (g === 'tricks' && e.type === 'land' && parts > 0) this.value++;
    else if (g === 'barrel' && e.type === 'barrel') this.value += e.seconds;
  }

  /** `rival` is what the other surfer has. */
  step(p: PlayerController, score: Score, rival: number, dt: number): void {
    if (this.over) return;
    this.left = Math.max(0, this.left - dt);
    switch (this.plan.goal) {
      case 'points': this.value = score.total; break;
      case 'combo': this.value = Math.max(this.value, score.combo); break;
      case 'edge': this.value = score.edgeTotal; break;
      case 'rival': this.value = score.total > 0 ? score.total / Math.max(1, rival) : 0; break;
      case 'waves':
        // A wave counts once, after three seconds on it.
        if (p.riding && p.riding !== this.lastWave && (this.wave += dt) > 3) {
          this.lastWave = p.riding;
          this.wave = 0;
          this.value++;
        }
        break;
    }
    // Whoever is in the air or in the barrel when the time is up may finish that.
    const busy = (p.mode === 'air' || p.inBarrel) && (this.late += this.left ? 0 : dt) < 3;
    if ((this.left === 0 && !busy) || (this.plan.goal !== 'rival' && this.stars === 3 && p.mode !== 'air')) this.over = true;
  }
}
