import { clamp } from '../core/vec';
import type { OceanSimulation, Vec3 } from './oceanSimulation';
import type { Wave } from './waveSpawner';

/** The wave that matters most to somebody at a point of the sea. */
export interface WaveReport {
  wave: Wave;
  /** Metres from the middle of the crest to the trough, now. */
  height: number;
  /** Seconds until it gets there; below 0 when it has just passed. */
  eta: number;
  distance: number;
  /** World direction from the point to the nearest part of the crest, radians from +Z towards +X. */
  bearing: number;
  breaking: boolean;
  /** How strong it is, 0..1. */
  intensity: number;
}

export function nextWave(sea: OceanSimulation, p: Vec3): WaveReport | null {
  let best: WaveReport | null = null, most = 0;
  for (const s of sea.waves.states) {
    if (s.amp < 0.8) continue;
    const w = s.wave, dx = p.x - s.x, dz = p.z - s.z;
    const ahead = dx * w.dirX + dz * w.dirZ, along = dx * w.dirZ - dz * w.dirX;
    if (ahead < -3 || Math.abs(along) > w.halfWidth * 0.95) continue;
    const eta = ahead / w.speed;
    if (eta > 45) continue;
    // A large one far off beats a ripple close by.
    const worth = s.amp / (4 + eta);
    if (worth <= most) continue;
    most = worth;
    const x = s.x + w.dirZ * along, z = s.z - w.dirX * along;
    best = {
      wave: w, height: s.amp, eta, distance: Math.abs(ahead), bearing: Math.atan2(x - p.x || -w.dirX, z - p.z || -w.dirZ),
      breaking: s.since > 0 && w.reachLeft > 0, intensity: clamp(s.amp / 9, 0, 1),
    };
  }
  return best;
}
