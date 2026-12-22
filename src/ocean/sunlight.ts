import type { Vec3, WaveField } from './waveField';

/**
 * Share of direct sun (0..1) at a point: marches towards the sun and checks
 * whether a wave is in the way. Water near its edge counts as half shadow.
 */
export function sunAt(field: WaveField, p: Vec3, t: number, sun: Vec3): number {
  let open = 1;
  for (let s = 1.2, i = 0; i < 9; i++, s *= 1.4) {
    const gap = field.clearance(p.x + sun.x * s, p.y + 0.8 + sun.y * s, p.z + sun.z * s, t).distance;
    open = Math.min(open, Math.max(0, Math.min(1, 0.5 + gap / (0.4 + 0.12 * s))));
    if (open === 0) break;
  }
  return open;
}
