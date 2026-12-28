import type { Vec3 } from '../ocean/oceanSimulation';

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
/** a + b * s */
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const sub = (a: Vec3, b: Vec3): Vec3 => addScaled(a, b, -1);
export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => addScaled(a, sub(b, a), t);
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (length(a) || 1));
/** Part of `a` lying in the plane with unit normal `n`. */
export const tangential = (a: Vec3, n: Vec3): Vec3 => addScaled(a, n, -dot(a, n));
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
