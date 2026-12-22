import data from '../../data/tricks.json';
import type { GrabKind } from '../surfer/rig/animator';
import type { LandingQuality, SurferEvent } from '../surfer/controller';

export interface TrickResult {
  name: string;
  points: number;
  quality: LandingQuality | 'barrel';
  combo: number;
}

const QUALITY_NAMES: Record<TrickResult['quality'], string> = {
  perfect: 'MUKAMMAL',
  clean: 'TOZA',
  sketchy: "ZO'RG'A",
  barrel: 'BARREL',
};
const GRAB_NAMES: Record<GrabKind, string> = { indy: 'Indy', method: 'Method', nose: 'Nose Grab', tail: 'Tail Grab' };
export const qualityName = (q: TrickResult['quality']) => QUALITY_NAMES[q];

/** Points and combo. Knows nothing about the scene, only the rider's events. */
export class Score {
  total = 0;
  best = 0;
  combo = 1;
  /** Seconds left before the combo ends. */
  comboLeft = 0;
  private lastName = '';

  step(dt: number): void {
    this.comboLeft = Math.max(0, this.comboLeft - dt);
    if (this.comboLeft === 0) this.combo = 1;
  }

  reset(): void {
    this.total = 0;
    this.drop();
  }

  onEvent(e: SurferEvent): TrickResult | null {
    if (e.type === 'wipeout' || e.type === 'recover') this.drop();
    if (e.type === 'barrel') return this.add('Barrel', data.barrelPerSecond * e.seconds, 'barrel', true);
    if (e.type !== 'land') return null;
    const parts: string[] = [];
    let base = data.air;
    if (e.flip) {
      parts.push(`${Math.abs(e.flip) > 1 ? 'Double ' : ''}${e.flip > 0 ? 'Frontflip' : 'Backflip'}`);
      base += data.flip * Math.abs(e.flip);
    }
    if (e.spin) {
      parts.push(String(e.spin));
      base += (data.spinPerHalf * e.spin) / 180;
    }
    if (e.kicks) {
      parts.push(`${e.kicks > 1 ? 'Double ' : ''}Board Spin`);
      base += data.boardSpin * e.kicks;
    }
    if (e.hold > 0) {
      parts.push('Board Hold');
      base += data.boardHold + data.holdPerSecond * e.hold;
    }
    if (e.grab > 0.25) {
      parts.push(GRAB_NAMES[e.grabKind]);
      base += data.grabPerSecond * e.grab;
    }
    return this.add(parts.join(' + ') || 'Air', base * data.quality[e.quality], e.quality, parts.length > 0);
  }

  private add(name: string, base: number, quality: TrickResult['quality'], trick: boolean): TrickResult {
    const repeated = trick && name === this.lastName ? data.repeatFactor : 1;
    const combo = this.combo;
    const points = Math.round((base * repeated * combo) / 10) * 10;
    this.total += points;
    this.best = Math.max(this.best, this.total);
    this.lastName = name;
    this.comboLeft = data.comboTime;
    if (trick) this.combo = Math.min(data.comboMax, this.combo + 1);
    return { name, points, quality, combo };
  }

  private drop(): void {
    this.combo = 1;
    this.comboLeft = 0;
    this.lastName = '';
  }
}

export const COMBO_TIME = data.comboTime;
