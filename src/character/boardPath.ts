import { addScaled, clamp, cross, normalize, v3 } from '../core/vec';
import type { Vec3 } from '../ocean/oceanSimulation';
import { place, type Basis } from './skeleton';

/** What the board does while the feet are off it. */
export type BoardTrick = 'spin' | 'flip' | 'shove' | 'hold';

/** Board relative to the rider: rider-space place and the board's nose, deck and toe-side axes. */
export interface BoardOffset {
  position: Vec3;
  basis: Basis;
}

const ease = (t: number) => t * t * (3 - 2 * t);
export const AT_FEET: BoardOffset = { position: v3(), basis: [v3(1), v3(0, 1), v3(0, 0, 1)] };
/** Where the front hand holds the board, in board space: the toe-side rail, a bit ahead of the middle. */
export const HOLD_GRIP = v3(0.12, 0.075, 0.23);

function turned(yaw: number, pitch: number, roll: number): Basis {
  // Roll about the long axis, then nose up, then turn about the vertical.
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const x = v3(cy * cp, sp, -sy * cp);
  const flat = v3(sy, 0, cy);
  const up = cross(flat, x);
  const z = normalize(addScaled(v3(flat.x * cr, flat.y * cr, flat.z * cr), up, -sr));
  return [x, cross(z, x), z];
}

/** `p` runs 0..1 over the trick; for a hold 0..1 is how far the board is out. `sway` swings the held board. */
export function boardOffset(kind: BoardTrick | null, p: number, turns = 1, sway = 0): BoardOffset {
  if (!kind || p <= 0) return AT_FEET;
  if (kind === 'flip' || kind === 'shove') {
    // Two rolls about the long axis, or two flat turns under the feet.
    const t = ease(clamp(p, 0, 1)), drop = Math.sin(Math.PI * clamp(p, 0, 1)), angle = t * Math.PI * 4 * turns;
    return kind === 'flip'
      ? { position: v3(0, -0.24 * drop, 0.05 * drop), basis: turned(0, 0.1 * drop, angle) }
      : { position: v3(0, -0.16 * drop, 0.03 * drop), basis: turned(-angle, 0.12 * Math.sin(t * Math.PI * 2), 0) };
  }
  if (kind === 'spin') {
    // Kicked away below the feet, a flat turn with one roll in it, and back up.
    const t = ease(clamp(p, 0, 1));
    const drop = Math.sin(Math.PI * clamp(p, 0, 1));
    return {
      position: v3(0.05 * drop, -0.2 * drop, 0.04 * drop),
      basis: turned(t * Math.PI * 2 * turns, 0.22 * Math.sin(t * Math.PI * 2), t * Math.PI * 2),
    };
  }
  // Swung out to the nose side until it stands upright at arm's length.
  const t = ease(clamp(p, 0, 1));
  const basis = turned(0.18 * t + sway * 0.4 * t, (Math.PI / 2 - 0.1) * t + sway * t, -Math.PI / 2 * t);
  const grip = v3(0.68 * t + 0.12 * (1 - t), 0.075 + (1.36 - 0.075) * Math.pow(t, 0.8), 0.23 * (1 - t) + 0.14 * t + 0.34 * Math.sin(Math.PI * t));
  const reach = place(HOLD_GRIP, v3(), basis);
  return { position: addScaled(grip, reach, -1), basis };
}
