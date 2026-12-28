import { clamp, v3 } from '../core/vec';
import type { Vec3 } from '../ocean/oceanSimulation';

/** With headphones the shape of the head is simulated: above, behind and beside can be told apart. */
export type Speakers = 'headphones' | 'speakers';

/** Where the ears are and which way they are turned. */
export interface Ears {
  position: Vec3;
  right: Vec3;
  up: Vec3;
  /** Towards what is looked at. */
  ahead: Vec3;
  submerged: boolean;
}

const along = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Direction from the ears to a point, as the ears feel it: x right, y up, z ahead. Length at most 1. */
export function heard(at: Vec3, e: Ears): Vec3 {
  const d = { x: at.x - e.position.x, y: at.y - e.position.y, z: at.z - e.position.z }, far = Math.hypot(d.x, d.y, d.z);
  // Something that close is all around, not on one side.
  const near = clamp(far / 2.5, 0, 1) / (far || 1);
  // Water carries sound so fast that both ears hear it at once.
  const wide = e.submerged ? 0.2 : 1;
  return v3(along(d, e.right) * near * wide, along(d, e.up) * near * wide, along(d, e.ahead) * near + (1 - Math.min(1, far / 2.5)) + (1 - wide) * 0.5);
}

/** One place a sound comes from. It stays where it is in the world while the head turns. */
export class Spot {
  readonly at = v3();
  /** Metres from the ears. */
  far = 0;
  private fresh = true;
  private readonly felt = v3(0, 0, 1);

  /** `tied` = `at` is not a point of the world but a direction seen from the head: right, up, ahead. */
  constructor(readonly node: PannerNode, readonly tied: boolean) {}

  put(p: Vec3): this {
    this.at.x = p.x;
    this.at.y = p.y;
    this.at.z = p.z;
    return this;
  }

  hear(e: Ears, ease: number, lead: number): void {
    const to = this.tied ? this.at : heard(this.at, e), k = this.fresh ? 1 : ease, f = this.felt;
    this.far = this.tied ? 0 : Math.hypot(this.at.x - e.position.x, this.at.y - e.position.y, this.at.z - e.position.z);
    this.fresh = false;
    f.x += (to.x - f.x) * k;
    f.y += (to.y - f.y) * k;
    f.z += (to.z - f.z) * k;
    this.node.positionX.value = f.x;
    this.node.positionY.value = f.y;
    // The listener of Web Audio looks along -z.
    this.node.positionZ.value = -f.z - lead;
  }
}

/** The room round the head: every sound gets a direction here, loudness is up to whoever plays it. */
export class Space {
  private readonly spots = new Set<Spot>();
  private ears: Ears = { position: v3(), right: v3(1), up: v3(0, 1), ahead: v3(0, 0, -1), submerged: false };
  private model: Speakers = 'headphones';

  constructor(private readonly ctx: BaseAudioContext) {}

  get speakers(): Speakers {
    return this.model;
  }
  set speakers(s: Speakers) {
    this.model = s;
    for (const o of this.spots) o.node.panningModel = this.panning;
  }
  private get panning(): PanningModelType {
    return this.model === 'headphones' ? 'HRTF' : 'equalpower';
  }

  /** A loudspeaker playing all alone sounds like a fault: there everything stays a little in front. */
  private get lead(): number {
    return this.model === 'headphones' ? 0 : 0.45;
  }

  spot(to: AudioNode, at: Vec3, tied = false): Spot {
    const node = this.ctx.createPanner();
    node.panningModel = this.panning;
    node.distanceModel = 'linear';
    node.rolloffFactor = 0;
    node.connect(to);
    const s = new Spot(node, tied).put(at);
    this.spots.add(s);
    s.hear(this.ears, 1, this.lead);
    return s;
  }
  free(s: Spot): void {
    this.spots.delete(s);
    s.node.disconnect();
  }

  /** Every frame: the head has moved. */
  listen(ears: Ears, dt: number): void {
    this.ears = ears;
    const ease = 1 - Math.exp(-14 * dt);
    for (const s of this.spots) s.hear(ears, ease, this.lead);
  }
}
