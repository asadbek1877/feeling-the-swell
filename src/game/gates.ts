import type { Vec3 } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import type { Arch } from '../world/gardens';

/** Closer than this to a rock at speed is a risk that pays, metres. */
const CLOSE = 4.6;

/** Watches the player among the rocks: under an arch, or past a cliff by a hair. */
export class Gates {
  private readonly before = { x: 0, y: 0, z: 0 };
  private least = 99;
  private quiet = 0;

  constructor(private readonly arches: readonly Arch[], private readonly clearance: (p: Vec3, most?: number) => number) {}

  step(p: PlayerController, dt: number): 'arch' | 'thread' | null {
    const at = p.pose.position, old = { ...this.before };
    Object.assign(this.before, { x: at.x, y: at.y, z: at.z });
    this.quiet = Math.max(0, this.quiet - dt);
    if (p.mode !== 'ride' && p.mode !== 'air') {
      this.least = 99;
      return null;
    }
    for (const a of this.arches) {
      const now = (at.x - a.x) * a.dirX + (at.z - a.z) * a.dirZ;
      if (Math.abs(now) > 20) continue;
      const was = (old.x - a.x) * a.dirX + (old.z - a.z) * a.dirZ, side = Math.abs((at.x - a.x) * a.dirZ - (at.z - a.z) * a.dirX);
      if (now < 0 !== was < 0 && Math.abs(now - was) < 3 && side < a.half && at.y < a.high) {
        this.least = 99;
        this.quiet = 4;
        return 'arch';
      }
    }
    if (p.speed < 11) return null;
    const d = this.clearance(at);
    if (d < CLOSE) this.least = Math.min(this.least, d);
    else if (this.least < CLOSE && d > CLOSE + 2.5) {
      this.least = 99;
      if (this.quiet > 0) return null;
      this.quiet = 1.5;
      return 'thread';
    }
    return null;
  }
}
