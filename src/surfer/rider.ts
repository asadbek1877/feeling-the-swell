import { addScaled, cross, dot, length, lerp, normalize, sub, v3 } from '../core/vec';
import type { Vec3 } from '../ocean/waveField';

export const JOINTS = [
  'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR',
  'hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR',
] as const;
export type Joint = (typeof JOINTS)[number];
export type Joints = Record<Joint, Vec3>;

/** Bones that get a limb drawn and a fixed length in the ragdoll. */
export const BONES: [Joint, Joint][] = [
  ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'],
  ['hipL', 'kneeL'], ['kneeL', 'footL'], ['hipR', 'kneeR'], ['kneeR', 'footR'],
  ['shoulderL', 'hipL'], ['shoulderR', 'hipR'], ['hipL', 'hipR'],
];

export interface PoseInput {
  /** 0 = standing, 1 = fully compressed */
  crouch: number;
  /** -1..1, right positive */
  lean: number;
  /** 0 = on water, 1 = in the air */
  air: number;
  grab: number;
  time: number;
}

/** Middle joint of a two-part limb, bent towards `pole`. */
function bend(a: Vec3, b: Vec3, upper: number, lower: number, pole: Vec3): Vec3 {
  const d = sub(b, a);
  const len = Math.min(length(d), (upper + lower) * 0.999);
  const dir = normalize(d);
  const along = (upper * upper - lower * lower + len * len) / (2 * len);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = normalize(addScaled(pole, dir, -dot(pole, dir)));
  return addScaled(addScaled(a, dir, along), side, out);
}

/**
 * Joint positions in board space (x = left, y = up from the deck, z = nose).
 * The rider stands sideways: left foot forward, chest towards +x.
 */
export function poseRider(i: PoseInput): Joints {
  const crouch = Math.min(1, Math.max(0, 0.42 + i.crouch * 0.5 + i.air * 0.12 + i.grab * 0.35));
  const sway = Math.sin(i.time * 2.1) * 0.02;
  const footL = v3(0.02, 0.09, 0.36);
  const footR = v3(-0.02, 0.09, -0.4);
  const hips = v3(-0.1 - 0.12 * crouch - i.lean * 0.12, 0.86 - 0.4 * crouch, -0.04 + sway);
  const chest = v3(hips.x + 0.12 + 0.22 * crouch - i.lean * 0.14, hips.y + 0.47 - 0.14 * crouch, 0.06 + sway);
  const hipL = addScaled(hips, v3(0, 0, 1), 0.12);
  const hipR = addScaled(hips, v3(0, 0, 1), -0.12);
  const shoulderL = addScaled(chest, v3(0.03, 0, 1), 0.2);
  const shoulderR = addScaled(chest, v3(0.03, 0, 1), -0.2);
  const head = v3(chest.x + 0.07, chest.y + 0.27, 0.12 + sway);
  const flap = Math.sin(i.time * 5) * 0.05 * i.air;
  // Arms out for balance: they counter the lean; the front one reaches ahead.
  let handL = v3(chest.x + 0.18 + i.lean * 0.12, chest.y + 0.04 - i.lean * 0.22 + i.air * 0.2 + flap, 0.72);
  let handR = v3(chest.x + 0.05 - i.lean * 0.1, chest.y + 0.06 + i.lean * 0.22 + i.air * 0.26 - flap, -0.66);
  handL = lerp(handL, v3(chest.x + 0.1, chest.y + 0.45, 0.62), i.grab);
  handR = lerp(handR, v3(0.24, 0.09, 0.02), i.grab);
  return {
    head, shoulderL, shoulderR, hipL, hipR, footL, footR, handL, handR,
    elbowL: bend(shoulderL, handL, 0.29, 0.28, v3(0, -1, 0.2)),
    elbowR: bend(shoulderR, handR, 0.29, 0.28, v3(0, -1, -0.2)),
    kneeL: bend(hipL, footL, 0.44, 0.43, v3(1, 0.1, 0.35)),
    kneeR: bend(hipR, footR, 0.44, 0.43, v3(1, 0.1, -0.35)),
  };
}

export interface Frame {
  position: Vec3;
  forward: Vec3;
  normal: Vec3;
}

/** Board space to world space. */
export function toWorld(joints: Joints, f: Frame): Joints {
  const left = cross(f.normal, f.forward);
  const out = {} as Joints;
  for (const j of JOINTS) {
    const p = joints[j];
    out[j] = addScaled(addScaled(addScaled(f.position, left, p.x), f.normal, p.y), f.forward, p.z);
  }
  return out;
}

/** Limbs follow the pose with a little give instead of snapping to it. */
export function easeJoints(now: Joints, target: Joints, k: number): Joints {
  const out = {} as Joints;
  for (const j of JOINTS) out[j] = addScaled(now[j], sub(target[j], now[j]), k);
  return out;
}

