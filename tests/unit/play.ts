import { readFileSync } from 'node:fs';
import { FIXED_DT } from '../../src/core/loop';
import { createRandom } from '../../src/core/random';
import { defaultOcean, SPOTS } from '../../src/ocean/config';
import { OceanSimulation } from '../../src/ocean/oceanSimulation';
import { WaveSpawner } from '../../src/ocean/waveSpawner';
import { defaultPlayer } from '../../src/player/config';
import { PlayerController } from '../../src/player/playerController';
import { NO_INPUT, type PlayerEvent, type PlayerInput } from '../../src/player/types';
import { WorldMap } from '../../src/world/worldMap';

const file = readFileSync('public/world/world.bin');
const map = new WorldMap(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

export type Keys = (p: PlayerController, t: number) => Partial<PlayerInput>;

/** The whole game without a picture. */
export class Game {
  readonly sea: OceanSimulation;
  readonly player: PlayerController;
  readonly events: PlayerEvent[] = [];
  /** Seconds since the start of the test. */
  t = 0;

  constructor(private time = 60, spots = SPOTS) {
    this.sea = new OceanSimulation(map, defaultOcean(), new WaveSpawner(spots));
    this.player = new PlayerController(this.sea, defaultPlayer());
    this.sea.setTime(time);
  }

  at(x: number, z: number): this {
    this.player.spawn(x, z);
    return this;
  }

  /** Puts the player on the biggest wave of a set, `since` seconds after it began to break. */
  onWave(spot = 'reef', set = 3, since = 3, side: -1 | 1 = 1, distance = 3, xi = 0.95): this {
    const i = SPOTS.findIndex((s) => s.id === spot), best = this.sea.waves.spawner.set(SPOTS[i], i, set).reduce((a, b) => (b.height > a.height ? b : a));
    this.time = best.breakTime + since;
    this.sea.setTime(this.time);
    this.player.placeOnWave(this.sea.waves.states.find((s) => s.wave.id === best.id)!, side, distance, xi);
    this.player.events.length = 0;
    return this;
  }

  play(seconds: number, keys: Keys = () => ({}), each?: (p: PlayerController, t: number) => void): this {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      this.time += FIXED_DT;
      this.t += FIXED_DT;
      this.sea.setTime(this.time);
      this.player.step({ ...NO_INPUT, ...keys(this.player, this.t) }, FIXED_DT);
      each?.(this.player, this.t);
      this.events.push(...this.player.events.splice(0));
    }
    return this;
  }

  has(type: PlayerEvent['type']): boolean {
    return this.events.some((e) => e.type === type);
  }
}

/** Somebody who hits keys at random. */
export function randomKeys(seed: number): Keys {
  const rnd = createRandom(seed);
  let until = 0, held: Partial<PlayerInput> = {};
  return (_, t) => {
    if (t > until) {
      until = t + 0.08 + rnd() * 0.9;
      const right = Math.floor(rnd() * 3) - 1, ahead = Math.floor(rnd() * 3) - 1, l = Math.hypot(right, ahead) || 1;
      held = { right, ahead, moveX: right / l, moveZ: ahead / l, action: rnd() > 0.55, sprint: rnd() > 0.6, crouch: rnd() > 0.85, grab: rnd() > 0.7, board: rnd() > 0.7 };
    }
    return held;
  };
}
