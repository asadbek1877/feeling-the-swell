import data from '../../data/tricks.json';
import type { GrabKind } from '../character/characterAnimationController';
import type { PlayerController } from '../player/playerController';
import type { LandingQuality, PlayerEvent, TurnKind } from '../player/types';

export type TrickName = 'air' | 'bigAir' | 'over' | 'spin' | 'frontflip' | 'backflip' | 'boardSpin' | 'boardFlip' | 'shove' | 'boardHold' | 'barrel' | 'edge' | 'ride' | 'arch' | 'thread' | Exclude<TurnKind, 'bottom'> | GrabKind;
/** One move of a trick; `n` is degrees, metres, or how often. */
export interface TrickPart {
  name: TrickName;
  n: number;
}
export interface TrickResult {
  parts: TrickPart[];
  points: number;
  quality: LandingQuality | 'barrel' | 'edge' | 'ride' | 'turn' | 'rocks';
  combo: number;
}

/** Moves on a bigger wave are worth more: 1 up to three metres, 2 at eleven. */
export const waveBonus = (height: number) => 1 + Math.min(1.5, Math.max(0, height - 3) / 8);

/** Points and combo. Knows nothing about the scene, only the rider's events. */
export class Score {
  total = 0;
  best = 0;
  combo = 1;
  /** Seconds left before the combo ends. */
  comboLeft = 0;
  /** Seconds close to the breaking part: right now, and all that were paid. */
  edge = 0;
  edgeTotal = 0;
  private away = 0;
  private lastName = '';
  /** Height of the wave the last jump came off. */
  private from = 0;

  step(dt: number): void {
    this.comboLeft = Math.max(0, this.comboLeft - dt);
    if (this.comboLeft === 0) this.combo = 1;
  }

  /** Riding close to the breaking part is the risk that pays. Returns the reward once it is over. */
  follow(p: PlayerController, dt: number): TrickResult | null {
    const s = p.surface, close = p.mode === 'ride' && !!p.riding && p.popup >= 1 && !p.inBarrel && p.speed > 7 && s.breakDistance > 0 && s.breakDistance < data.edgeWithin;
    if (close) {
      this.edge += dt;
      this.away = 0;
      return null;
    }
    if (!this.edge || (this.away += dt) < 0.3) return null;
    const seconds = this.edge;
    this.edge = 0;
    if (seconds < data.edgeFrom) return null;
    this.edgeTotal += seconds;
    return this.add([{ name: 'edge', n: seconds }], data.edgePerSecond * seconds ** 1.3 * waveBonus(s.height), 'edge', true);
  }

  /** Under an arch, or past a cliff by a hair. */
  rocks(what: 'arch' | 'thread'): TrickResult {
    return this.add([{ name: what, n: 1 }], data[what], 'rocks', true);
  }

  reset(): void {
    this.total = this.edgeTotal = 0;
    this.drop();
  }

  /** `height` of the wave under the board right now, metres. */
  onEvent(e: PlayerEvent, height = 0): TrickResult | null {
    if (e.type === 'wipeout' || e.type === 'spawn') this.drop();
    if (e.type === 'launch') this.from = e.height;
    if (e.type === 'barrel') return this.add([{ name: 'barrel', n: 1 }], data.barrelPerSecond * e.seconds * waveBonus(height), 'barrel', true);
    // The ride itself counts too: longer and on a bigger wave is better.
    if (e.type === 'kickout') return e.distance < 30 ? null : this.add([{ name: 'ride', n: Math.round(e.distance) }], data.ridePerMetre * e.distance * Math.sqrt(Math.max(1, e.top)), 'ride', false);
    if (e.type === 'turn') return e.kind === 'bottom' ? null : this.add([{ name: e.kind, n: 1 }], data.turn[e.kind] * e.power * (e.open ? 0.5 : waveBonus(height)), 'turn', false);
    if (e.type !== 'land') return null;
    const parts: TrickPart[] = [];
    let base = data.air + data.airPerSecond * Math.max(0, e.air - 1);
    if (e.over) base += data.over;
    const add = (name: TrickName, n: number, points: number) => {
      parts.push({ name, n });
      base += points;
    };
    if (e.flip) add(e.flip > 0 ? 'frontflip' : 'backflip', Math.abs(e.flip), data.flip * Math.abs(e.flip));
    if (e.spin) add('spin', e.spin, (data.spinPerHalf * e.spin) / 180);
    if (e.kicks) add('boardSpin', e.kicks, data.boardSpin * e.kicks);
    if (e.flips) add('boardFlip', e.flips, data.boardFlip * e.flips);
    if (e.shoves) add('shove', e.shoves, data.shove * e.shoves);
    if (e.hold > 0) add('boardHold', 1, data.boardHold + data.holdPerSecond * e.hold);
    if (e.grab > 0.25) add(e.grabKind, 1, data.grabPerSecond * e.grab);
    if (e.air > data.bigAirFrom) add('bigAir', 1, data.bigAir);
    const trick = parts.length > 0;
    // A plain hop is a way to move, not a trick.
    if (!trick && e.air < 1.2) return null;
    if (e.over) parts.unshift({ name: 'over', n: 1 });
    return this.add(trick || e.over ? parts : [{ name: 'air', n: 1 }], base * data.quality[e.quality] * waveBonus(this.from), e.quality, trick || !!e.over);
  }

  private add(parts: TrickPart[], base: number, quality: TrickResult['quality'], trick: boolean): TrickResult {
    const name = parts.map((p) => (p.name === 'edge' ? p.name : `${p.name}${p.n}`)).join();
    const repeated = trick && name === this.lastName ? data.repeatFactor : 1;
    const combo = this.combo;
    const points = Math.round((base * repeated * combo) / 10) * 10;
    this.total += points;
    this.best = Math.max(this.best, this.total);
    if (trick) this.lastName = name;
    this.comboLeft = data.comboTime;
    if (trick) this.combo = Math.min(data.comboMax, this.combo + 1);
    return { parts, points, quality, combo };
  }

  private drop(): void {
    this.edge = 0;
    this.combo = 1;
    this.comboLeft = 0;
    this.lastName = '';
  }
}

export const COMBO_TIME = data.comboTime;
