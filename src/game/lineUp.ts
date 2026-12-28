import { SIDE_SWELL } from '../ocean/config';
import type { OceanSimulation } from '../ocean/oceanSimulation';
import type { Wave } from '../ocean/waveSpawner';

export interface LineUp {
  x: number;
  z: number;
  /** Direction to look: out to sea, at the wave. */
  dirX: number;
  dirZ: number;
  wave: Wave;
}

/** Another wave that matters comes through here before the player is ready for it. */
function crossed(sea: OceanSimulation, x: number, z: number, mine: Wave): boolean {
  return sea.waves.states.some(({ wave: w, x: mx, z: mz }) => {
    if (w === mine || w.height < 2) return false;
    const dx = x - mx, dz = z - mz, seconds = (dx * w.dirX + dz * w.dirZ) / w.speed;
    return seconds > -1.5 && seconds < 6 && Math.abs(dx * w.dirZ - dz * w.dirX) < w.halfWidth;
  });
}

/**
 * The best place to wait for a wave: on the unbroken shoulder of the next good
 * one, `lead` seconds before it arrives. Looks round `near`, and prefers waves
 * that are large enough to be exciting and small enough to learn on.
 */
export function findLineUp(sea: OceanSimulation, near: { x: number; z: number }, lead = 8): LineUp | null {
  let best: LineUp | null = null, least = Infinity;
  for (const s of sea.waves.states) {
    const w = s.wave;
    if (w.reachLeft <= 0 || w.spot.kind === SIDE_SWELL || w.height < 2.6 || w.height > 8.5) continue;
    // The place on the crest line where the wall stands open when the wave begins to break.
    const wait = -s.since;
    if (wait < lead - 3 || wait > lead + 9) continue;
    for (const side of [1, -1]) {
      const along = w.peak + side * 6 * w.height, run = w.speed * wait;
      const x = s.x + w.dirX * run + w.dirZ * along, z = s.z + w.dirZ * run - w.dirX * along;
      if (sea.map.height(x, z) > -4) continue;
      const cost = Math.hypot(x - near.x, z - near.z) / 40 + Math.abs(w.height - 5) * 2 + Math.abs(wait - lead) * 1.5 + Math.abs(w.dirX) * 4 + (crossed(sea, x, z, w) ? 200 : 0);
      if (cost < least) {
        least = cost;
        best = { x, z, dirX: -w.dirX, dirZ: -w.dirZ, wave: w };
      }
    }
  }
  return best;
}
