import { clamp, cross, dot, normalize, sub, tangential, v3 } from '../core/vec';
import type { WaveField } from '../ocean/waveField';
import type { RideInput, SurferController } from './controller';

/**
 * Plays the game for tests, demos and benchmarks: stays ahead of the break and
 * draws S-turns between the trough and the upper face.
 */
export function botInput(surfer: SurferController, field: WaveField, t: number): RideInput {
  const c = field.config;
  const s = surfer.surface;
  const n = s.normal;
  const side = Math.sign(Math.sin((2 * Math.PI * (surfer.x - field.wave(s.waveIndex, t).peakX)) / c.peakSpacing)) || -1;
  const weave = 1.15 + 0.4 * Math.sin(t * 1.5);
  const target = v3(
    side * clamp(c.peelSpeed + (3.2 - s.breakDistance) * 5, 2, 24),
    0,
    c.waveSpeed + clamp((weave - s.xi) * c.waveHeight * 1.6, -14, 14),
  );
  // Aim the board where it must point relative to the moving water.
  const want = normalize(tangential(sub(target, v3(0, 0, s.velocity.z * surfer.config.waterCarry)), n));
  const f = surfer.pose.forward;
  const angle = Math.atan2(dot(want, cross(f, n)), dot(want, f));
  return {
    lean: clamp(angle * 2.2, -1, 1),
    trim: s.breakDistance < 3 ? 1 : s.breakDistance > 6 ? -0.4 : 0,
    pump: s.xi > 1.2 && surfer.pose.velocity.y < 2,
  };
}
