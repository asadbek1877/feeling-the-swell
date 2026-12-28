import data from '../../data/gardens.json';
import { createRandom } from '../core/random';
import type { RockSpec } from './scatter';

/** Rocks that stand together in open water, with ways between them that are wide enough to ride. */
export interface Garden {
  id: string;
  x: number;
  z: number;
  /** Direction of the way through, degrees from +Z towards +X. */
  angle: number;
  /** One arch; pillars to swing round; many pillars; a row of arches with pillars about it. */
  kind: 'arch' | 'gates' | 'forest' | 'temple';
  /** Half the height of its pillars, metres. */
  size: number;
}
export const GARDENS = data as Garden[];

/** A natural arch: whoever rides under it is told so. */
export interface Arch {
  x: number;
  z: number;
  /** Unit vector of the way through. */
  dirX: number;
  dirZ: number;
  /** Half the width of the opening at the water, and its height. */
  half: number;
  high: number;
}

/** Which scanned rocks still look right when they are as tall as a house. */
const shapes = { tall: [3, 2, 3], foot: [1, 2, 1], block: 1, beam: 2 };

export function buildGardens(gardens: readonly Garden[] = GARDENS): { rocks: RockSpec[]; arches: Arch[] } {
  const rocks: RockSpec[] = [], arches: Arch[] = [];
  gardens.forEach((g, n) => {
    const random = createRandom(7001 + n * 131), a = (g.angle * Math.PI) / 180, dirX = Math.sin(a), dirZ = Math.cos(a);
    /** `ahead` along the way through, `side` to its right. */
    const at = (ahead: number, side: number) => ({ x: g.x + dirX * ahead - dirZ * side, z: g.z + dirZ * ahead + dirX * side });
    const put = (p: { x: number; z: number }, y: number, size: number, shape: number, tilt = 0.5) =>
      rocks.push({ ...p, y, size, shape, yaw: random() * 6.283, tiltX: (random() - 0.5) * tilt, tiltZ: (random() - 0.5) * tilt });
    const pillar = (ahead: number, side: number, size: number) => {
      const p = at(ahead, side), up = 0.05 + 0.2 * random();
      rocks.push({ ...p, y: size * up, size, shape: shapes.tall[Math.floor(random() * 3)], yaw: random() * 6.283, tiltX: (random() < 0.5 ? 1 : -1) * (1.571 + (random() - 0.5) * 0.3), tiltZ: (random() - 0.5) * 0.24 });
      // A second block leans on it, half as high: no two of them have the same outline.
      // On the side away from the way through.
      const out = side < 0 ? -1 : 1, c = Math.atan2(-dirZ * out, dirX * out) + (random() - 0.5) * 1.6, near = 0.42 * size;
      put({ x: p.x + Math.sin(c) * near, z: p.z + Math.cos(c) * near }, size * (0.1 + 0.35 * random()), size * 0.5, shapes.block, 1.2);
      // A broad foot that goes down out of sight, and what has fallen from the top.
      rocks.push({ ...p, y: -0.62 * size, size: 0.78 * size, shape: shapes.foot[Math.floor(random() * 3)], yaw: random() * 6.283, tiltX: 0, tiltZ: 0 });
      const b = random() * 6.283, s = size * (0.16 + 0.1 * random());
      rocks.push({ x: p.x + Math.sin(b) * size * 0.62, z: p.z + Math.cos(b) * size * 0.62, y: -0.3 * s, size: s, shape: Math.floor(random() * 5), yaw: random() * 6.283, tiltX: random() - 0.5, tiltZ: random() - 0.5 });
    };
    const arch = (ahead: number, size: number) => {
      const apart = 0.5 * size + 11.5;
      pillar(ahead, -apart, size);
      pillar(ahead, apart, size);
      const p = at(ahead, 0), high = 1.22 * size;
      // Shoulders that reach in over the water, the bridge between them, and boulders on its back.
      for (const s of [-1, 1]) {
        put(at(ahead + (random() - 0.5) * 4, s * apart * 0.94), 1.12 * size, 0.66 * size, shapes.block, 0.8);
        put(at(ahead + (random() - 0.5) * 6, s * apart * 0.62), 1.5 * size, 0.46 * size, shapes.block, 1.4);
      }
      rocks.push({ ...p, y: high + 0.36 * size, size: apart + 0.12 * size, shape: shapes.beam, yaw: a + Math.PI / 2, tiltX: (random() - 0.5) * 0.16, tiltZ: (random() - 0.5) * 0.5 });
      put(at(ahead + 3, (random() - 0.5) * apart), 1.78 * size, 0.42 * size, shapes.block, 1.4);
      arches.push({ ...p, dirX, dirZ, half: apart, high });
    };
    if (g.kind === 'arch') {
      arch(0, g.size);
      for (const [ahead, side] of [[-62, -34], [-58, 26], [54, 40], [66, -22]]) pillar(ahead + 8 * random(), side + 8 * random(), g.size * (0.55 + 0.25 * random()));
    } else if (g.kind === 'temple') {
      for (const ahead of [-52, 0, 52]) arch(ahead, g.size * (ahead ? 0.86 : 1));
      for (const [ahead, side] of [[-104, 0], [-26, 58], [26, -58], [104, 6]]) pillar(ahead, side, g.size * (0.6 + 0.2 * random()));
    } else if (g.kind === 'gates') {
      for (let i = 0; i < 6; i++) pillar(-95 + i * 38, (i % 2 ? 1 : -1) * (9 + 5 * random()), g.size * (0.8 + 0.4 * random()));
      for (let i = 0; i < 4; i++) pillar(-80 + i * 52, (i % 2 ? -1 : 1) * (48 + 10 * random()), g.size * (0.6 + 0.5 * random()));
    } else {
      const step = 2.05 * g.size + 11;
      for (let row = -2; row <= 2; row++) {
        for (let k = -2; k <= 2; k++) {
          const ahead = row * step * 0.87, side = (k + (row % 2 ? 0.5 : 0)) * step;
          if (Math.hypot(ahead, side) > step * 2.3 || random() < 0.14) continue;
          pillar(ahead + (random() - 0.5) * 7, side + (random() - 0.5) * 7, g.size * (0.65 + 0.45 * random()));
        }
      }
    }
  });
  return { rocks, arches };
}
