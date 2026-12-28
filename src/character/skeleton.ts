import data from '../../data/rider.json';
import { addScaled, cross, dot, length, lerp, normalize, sub, v3 } from '../core/vec';
import type { Vec3 } from '../ocean/oceanSimulation';

/** Points that describe a pose completely; every bone is derived from them. */
export const JOINTS = [
  'head', 'face', 'spine', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR', 'tipL', 'tipR',
  'hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR', 'toeL', 'toeR',
] as const;
export type Joint = (typeof JOINTS)[number];
export type Joints = Record<Joint, Vec3>;

/** Pairs that keep their distance in every pose. */
export const LINKS: [Joint, Joint][] = [
  ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['handL', 'tipL'],
  ['shoulderR', 'elbowR'], ['elbowR', 'handR'], ['handR', 'tipR'],
  ['hipL', 'kneeL'], ['kneeL', 'footL'], ['footL', 'toeL'],
  ['hipR', 'kneeR'], ['kneeR', 'footR'], ['footR', 'toeR'],
  ['hipL', 'hipR'], ['hipL', 'spine'], ['hipR', 'spine'],
  ['shoulderL', 'shoulderR'], ['shoulderL', 'spine'], ['shoulderR', 'spine'], ['head', 'face'],
];

export interface Frame {
  position: Vec3;
  forward: Vec3;
  normal: Vec3;
}

/** The mesh was sculpted in this pose. x = left, y = up, z = front. */
export const BIND = {} as Joints;
for (const [name, p] of Object.entries(data.bind)) {
  BIND[name as Joint] = v3(p[0], p[1], p[2]);
  if (name.endsWith('L')) BIND[(name.slice(0, -1) + 'R') as Joint] = v3(-p[0], p[1], p[2]);
}
const between = (a: Joint, b: Joint) => length(sub(BIND[a], BIND[b]));
export const SIZE = {
  thigh: between('hipL', 'kneeL'), shin: between('kneeL', 'footL'), foot: between('footL', 'toeL'),
  upperArm: between('shoulderL', 'elbowL'), forearm: between('elbowL', 'handL'), hand: between('handL', 'tipL'),
  hipWidth: BIND.hipL.x, shoulderWidth: BIND.shoulderL.x,
  waist: BIND.spine.y - BIND.hipL.y, ribs: BIND.shoulderL.y - BIND.spine.y, neck: BIND.head.y - BIND.shoulderL.y, face: between('head', 'face'),
};

export const BONES = data.bones;
export type Basis = [x: Vec3, y: Vec3, z: Vec3];

const middle = (a: Vec3, b: Vec3) => lerp(a, b, 0.5);
/** Unit axes with `y` kept and `z` as near to `front` as it can be. */
function axes(y: Vec3, front: Vec3): Basis {
  const up = normalize(y);
  const z = normalize(addScaled(front, up, -dot(front, up)));
  return [cross(up, z), up, z];
}
/** Halfway between two bases that are less than a half turn apart. */
function half(a: Basis, b: Basis): Basis {
  return axes(addScaled(a[1], b[1], 1), addScaled(a[2], b[2], 1));
}

/** The upper arm in the bind pose. */
const HANG = normalize(sub(BIND.elbowL, BIND.shoulderL));
const scratch = new Map<string, [Vec3, Basis]>();
/** Origin and axes of every bone for the given joints. */
export function boneFrames(j: Joints): Map<string, [Vec3, Basis]> {
  const out = scratch;
  const hips = middle(j.hipL, j.hipR), neck = middle(j.shoulderL, j.shoulderR);
  const frame = (up: Vec3, left: Vec3) => axes(up, cross(left, up));
  const pelvis = frame(sub(j.spine, hips), sub(j.hipL, j.hipR));
  const chest = frame(sub(neck, j.spine), sub(j.shoulderL, j.shoulderR));
  const head = axes(sub(j.head, neck), sub(j.face, j.head));
  // The face leads: keep its direction exactly and tilt the crown to fit.
  const front = normalize(sub(j.face, j.head));
  const left = normalize(cross(head[1], front));
  const skull: Basis = [left, cross(front, left), front];
  out.set('pelvis', [hips, pelvis]);
  out.set('spine', [j.spine, half(pelvis, chest)]);
  out.set('chest', [j.spine, chest]);
  out.set('neck', [neck, half(chest, skull)]);
  out.set('head', [j.head, skull]);
  for (const s of ['L', 'R'] as const) {
    const sign = s === 'L' ? 1 : -1;
    const shoulder = j[`shoulder${s}`], elbow = j[`elbow${s}`], hand = j[`hand${s}`];
    const u = normalize(sub(elbow, shoulder)), f = normalize(sub(hand, elbow));
    // The tip of the elbow points against the bend; for a straight arm, back and down.
    const rest = addScaled(addScaled(v3(), chest[2], -0.16), chest[1], -0.05);
    const tip = addScaled(rest, sub(u, f), 1);
    const upper = axes(u, tip), fore = axes(f, tip);
    // Shoulder at rest: the arm as it hangs in the bind pose, carried by the chest.
    const hang = addScaled(addScaled(addScaled(v3(), chest[0], HANG.x * sign), chest[1], HANG.y), chest[2], HANG.z);
    const carried = axes(hang, addScaled(v3(), chest[2], -1));
    out.set(`clavicle${s}`, [shoulder, half(carried, upper)]);
    out.set(`upperArm${s}`, [shoulder, upper]);
    out.set(`elbow${s}`, [elbow, half(upper, fore)]);
    out.set(`forearm${s}`, [elbow, fore]);
    out.set(`hand${s}`, [hand, axes(sub(j[`tip${s}`], hand), tip)]);

    const hip = j[`hip${s}`], knee = j[`knee${s}`], foot = j[`foot${s}`];
    const toes = normalize(sub(j[`toe${s}`], foot));
    const t = normalize(sub(knee, hip)), c = normalize(sub(foot, knee));
    const front2 = addScaled(sub(t, c), toes, 0.3);
    const thigh = axes(t, front2), shin = axes(c, front2);
    out.set(`hip${s}`, [hip, half(axes(addScaled(v3(), pelvis[1], -1), pelvis[2]), thigh)]);
    out.set(`thigh${s}`, [hip, thigh]);
    out.set(`knee${s}`, [knee, half(thigh, shin)]);
    out.set(`shin${s}`, [knee, shin]);
    out.set(`foot${s}`, [foot, axes(toes, addScaled(v3(), c, -1))]);
  }
  return out;
}

const REST = BONES.map((name) => {
  const [o, b] = boneFrames(BIND).get(name)!;
  return { o: { ...o }, b: b.map((v) => ({ ...v })) as Basis };
});

/** Column-major 4x4 matrices from the bind pose to the given joints; X is relative to `originX`. */
export function skinMatrices(j: Joints, originX: number, out: Float32Array): void {
  const frames = boneFrames(j);
  BONES.forEach((name, i) => {
    const [o, b] = frames.get(name)!;
    const rest = REST[i];
    // R = B_now * transpose(B_rest)
    const m = (axis: 'x' | 'y' | 'z', from: 'x' | 'y' | 'z') => b[0][axis] * rest.b[0][from] + b[1][axis] * rest.b[1][from] + b[2][axis] * rest.b[2][from];
    const at = i * 16;
    (['x', 'y', 'z'] as const).forEach((from, column) => {
      out[at + column * 4] = m('x', from);
      out[at + column * 4 + 1] = m('y', from);
      out[at + column * 4 + 2] = m('z', from);
      out[at + column * 4 + 3] = 0;
    });
    const moved = (axis: 'x' | 'y' | 'z') => m(axis, 'x') * rest.o.x + m(axis, 'y') * rest.o.y + m(axis, 'z') * rest.o.z;
    out[at + 12] = o.x - originX - moved('x');
    out[at + 13] = o.y - moved('y');
    out[at + 14] = o.z - moved('z');
    out[at + 15] = 1;
  });
}

/**
 * Rider space (x = nose, y = up from the deck, z = toe side) to the world. The
 * rider stands sideways, left foot forward, so the chest faces the toe side.
 */
export function riderBasis(f: Frame): Basis {
  return [f.forward, f.normal, cross(f.forward, f.normal)];
}
export function toWorld(joints: Joints, f: Frame): Joints {
  const b = riderBasis(f);
  const out = {} as Joints;
  for (const j of JOINTS) out[j] = place(joints[j], f.position, b);
  return out;
}
export const place = (p: Vec3, origin: Vec3, b: Basis): Vec3 =>
  addScaled(addScaled(addScaled(origin, b[0], p.x), b[1], p.y), b[2], p.z);
