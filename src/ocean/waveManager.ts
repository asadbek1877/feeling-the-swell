import type { Wave, WaveSpawner } from './waveSpawner';

/** Waves the ocean can show at the same time (rows of the shader's table). */
export const MAX_WAVES = 250;

/** Where a wave is and how big it is at one moment. */
export interface WaveState {
  wave: Wave;
  /** World position of the crest's middle. */
  x: number;
  z: number;
  /** Seconds since it started to break; negative before. */
  since: number;
  /** Height in metres at the middle right now. */
  amp: number;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export type LifeStage = 'approaching' | 'breaking' | 'rolling' | 'foam';

export function lifeStage(s: WaveState): LifeStage {
  const w = s.wave, t = s.since;
  if (t < 0 || w.reachLeft < 0) return t > w.spent - w.breakTime - w.fade ? 'rolling' : 'approaching';
  if (w.breakTime + t > w.spent) return 'foam';
  return t < Math.max(w.reachLeft / w.peelLeft, w.reachRight / w.peelRight) ? 'breaking' : 'rolling';
}

/** Every wave that exists at time `t`, large and small. */
export class WaveManager {
  states: WaveState[] = [];
  private readonly found: Wave[] = [];

  constructor(readonly spawner: WaveSpawner) {}

  stateOf(wave: Wave, t: number): WaveState {
    const since = t - wave.breakTime;
    const run = wave.speed * since;
    const rise = 0.74 * smooth(wave.start, wave.start + 0.36 * (wave.breakTime - wave.start), t) + 0.26 * smooth(Math.max(-26, wave.start - wave.breakTime), -4, since);
    const fall = 1 - smooth(wave.spent - wave.fade, wave.spent, t);
    return { wave, x: wave.breakX + wave.dirX * run, z: wave.breakZ + wave.dirZ * run, since, amp: wave.height * rise * fall };
  }

  update(t: number): WaveState[] {
    this.spawner.active(t, this.found);
    const all = this.found.map((w) => this.stateOf(w, t));
    if (all.length > MAX_WAVES) {
      all.sort((a, b) => b.amp - a.amp);
      all.length = MAX_WAVES;
    }
    this.states = all;
    return all;
  }
}
