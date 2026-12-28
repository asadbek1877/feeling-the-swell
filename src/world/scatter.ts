import { createRandom } from '../core/random';
import { SIDE_SWELL, SPOTS } from '../ocean/config';
import type { WorldMap } from './worldMap';

export interface RockSpec {
  x: number;
  y: number;
  z: number;
  /** Longest half side, metres. */
  size: number;
  shape: number;
  yaw: number;
  tiltX: number;
  tiltZ: number;
}

export interface PlantSpec {
  x: number;
  y: number;
  z: number;
  size: number;
  /** Cell of the picture sheet; 0..2 are palms, which also have a mesh. */
  kind: number;
  yaw: number;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Slow, cheap noise for clearings and groves, 0..1. */
const patches = (x: number, z: number, size: number) =>
  0.5 + 0.25 * Math.sin(x / size + 1.7 * Math.sin(z / (size * 1.3))) + 0.25 * Math.sin(z / (size * 0.8) + 1.9 * Math.sin(x / (size * 1.1) + 2));

/** Rideable water stays free of rocks. */
export function inSurf(x: number, z: number): boolean {
  return SPOTS.some((s) => {
    if (!s.reach[0] || s.kind === SIDE_SWELL) return false;
    const a = (s.angle * Math.PI) / 180, dx = x - s.x, dz = z - s.z;
    const ahead = dx * Math.sin(a) + dz * Math.cos(a), along = Math.abs(dx * Math.cos(a) - dz * Math.sin(a));
    return ahead > -150 && ahead < 260 && along < Math.max(...s.reach) + s.spread + 35;
  });
}

/** Boulders along the shore, more and larger ones where the coast is steep, and stacks that stand in the sea. */
export function scatterRocks(map: WorldMap): RockSpec[] {
  const random = createRandom(909), rocks: RockSpec[] = [], step = 9, half = 2950;
  const add = (x: number, z: number, size: number, shape: number, sink: number, tilt = 0.5) =>
    rocks.push({ x, z, y: map.height(x, z) - size * sink, size, shape, yaw: random() * 6.283, tiltX: (random() - 0.5) * tilt, tiltZ: (random() - 0.5) * tilt });
  for (let gz = -half; gz < half; gz += step) {
    for (let gx = -half; gx < half; gx += step) {
      const x = gx + random() * step, z = gz + random() * step, roll = random(), size = random(), kind = random();
      const h = map.height(x, z);
      if (h < -13 || h > 9) continue;
      const g = map.slope(x, z), steep = Math.hypot(g.x, g.z), shape = Math.floor(kind * 5);
      const cliff = smooth(0.14, 0.5, steep), group = smooth(0.35, 0.8, patches(x, z, 110));
      if (h > -4 && roll < 0.016 * group * (h < 4 ? 1 : 0) + 0.9 * cliff * (0.45 + 0.55 * group)) {
        // Many small ones, a few as big as a house.
        const s = 0.8 + 1.6 * size + (2.6 * size + 7.5 * size ** 4) * cliff;
        if (!inSurf(x, z) || h > -0.4) add(x, z, s, shape, 0.1);
      } else if (h <= -1.6 && roll < 0.11 * smooth(0.08, 0.28, steep) * group + 0.005 * smooth(0.55, 0.9, patches(x, z, 210)) && !inSurf(x, z)) {
        // Stacks: tall enough to stand out of the water, with smaller ones at their feet.
        const s = (-h + 1.5 + 9 * size * size) / 1.05, tall = kind < 0.5 ? 1 : 0;
        if (s < 15) {
          add(x, z, s, tall, 0.05, 0.3);
          for (let k = 0; k < 4; k++) add(x + (random() - 0.5) * s * 3.4, z + (random() - 0.5) * s * 3.4, s * (0.2 + 0.35 * random()), Math.floor(random() * 5), 0);
        }
      }
    }
  }
  return rocks;
}

/** Palms behind the beaches, trees up the hills, thickets at their feet. */
export function scatterPlants(map: WorldMap): PlantSpec[] {
  const random = createRandom(4711), plants: PlantSpec[] = [], step = 13, half = 3000;
  for (let gz = -half; gz < half; gz += step) {
    for (let gx = -half; gx < half; gx += step) {
      const x = gx + random() * step, z = gz + random() * step, roll = random(), size = random(), kind = random();
      const h = map.height(x, z);
      if (h < 2.6 || h > 330) continue;
      const g = map.slope(x, z), steep = Math.hypot(g.x, g.z);
      if (steep > 0.95) continue;
      const grove = patches(x, z, 74), low = 1 - smooth(9, 26, h), flat = 1 - smooth(0.25, 0.6, steep);
      const put = (k: number, s: number, dx = 0, dz = 0) => {
        const px = x + dx, pz = z + dz, y = map.height(px, pz);
        if (y > 2) plants.push({ x: px, z: pz, y: y - 0.12 * s, size: s, kind: k, yaw: random() * 6.283 });
      };
      const palms = low * flat * (0.1 + 0.75 * smooth(0.45, 0.8, grove));
      if (h < 9 && low > 0 && size > 0.35) put(kind < 0.62 ? 6 : 7, kind < 0.62 ? 0.9 + 0.7 * size : 2.4 + 1.6 * size, 5 * kind, -4 * size);
      if (roll < palms) {
        put(kind < 0.4 ? 0 : kind < 0.75 ? 1 : 2, 0.8 + 0.4 * size);
        if (size > 0.4) put(Math.floor(kind * 3), 0.7 + 0.4 * kind, 4 + 3 * size, 5 * kind - 2);
        if (h > 3.6) put(kind < 0.6 ? 6 : 7, kind < 0.6 ? 0.9 + 0.5 * size : 2.2 + size, -3, 2);
      } else if (h > 5 && roll < palms + 0.62 * (1 - smooth(0.5, 0.95, steep)) * (0.35 + 0.65 * smooth(0.25, 0.5, grove))) {
        if (h < 60 && kind < 0.12) put(Math.floor(size * 3), 0.85 + 0.3 * size);
        else if (kind < 0.45) put(5, 1.35 + 0.75 * size);
        else put(kind < 0.75 ? 3 : 4, 1.9 + 1.5 * size);
      } else if (h > 3.4 && roll > 0.55 && low > 0) put(kind < 0.5 ? 6 : 7, kind < 0.5 ? 0.8 + 0.5 * size : 2 + 1.4 * size);
    }
  }
  return plants;
}
