import * as THREE from 'three';
import type { InputState } from '../core/input';
import type { WaveField } from '../ocean/waveField';

export const CAMERA_MODES = ['chase', 'barrel', 'sunface', 'side', 'above', 'rider', 'free'] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

/** World-space camera pose. X is a double so it stays precise far from zero. */
export interface Pose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
}

/** Seconds after the break starts at which a wave is picked for the views. */
const PICK_FROM = 13;

/** The wave whose break is currently most photogenic. */
export function heroWave(field: WaveField, t: number): number {
  const c = field.config;
  return Math.floor((c.waveSpeed * (t - PICK_FROM) - c.breakStartZ) / c.waveSpacing);
}

/** World X at a given distance from the break, on the side peeling towards -X. */
export function xAtBreak(field: WaveField, waveIndex: number, t: number, d: number, side = -1): number {
  const w = field.wave(waveIndex, t);
  return w.peakX + side * (w.front + d * field.config.waveHeight);
}

export function posePreset(mode: Exclude<CameraMode, 'free' | 'chase' | 'rider'>, field: WaveField, t: number): Pose {
  const k = heroWave(field, t);
  const H = field.config.waveHeight;
  const z = field.wave(k, t).z;
  const at = (d: number, xi: number, y: number, side = -1) => ({ x: xAtBreak(field, k, t, d, side), y, z: z + xi * H });
  switch (mode) {
    case 'barrel': // reference 17.0 s: along the wall into the opening barrel
      return { position: at(3.4, 1.7, 0.5 * H), target: at(-1.2, 0.95, 0.5 * H), fov: 66 };
    case 'sunface': // reference 0.0-1.5 s: wall on the right, against the sun
      return { position: at(4.2, 2.2, 0.45 * H, 1), target: at(-1, 0.4, 0.6 * H, 1), fov: 68 };
    case 'side':
      return { position: at(-9, 2.6, 0.5 * H), target: at(0, 0.3, 0.45 * H), fov: 45 };
    case 'above':
      return { position: at(3, 6, 4.5 * H), target: at(-2, 0, 0), fov: 60 };
  }
}

/** WASD + QE fly camera, mouse drag to look, Shift for speed. */
export class FreeCamera {
  yaw = Math.PI;
  pitch = -0.1;
  position = { x: 0, y: 6, z: 40 };

  /** Continue from wherever another camera was. */
  copy(pose: Pose): void {
    this.position = { ...pose.position };
    const dx = pose.target.x - pose.position.x;
    const dy = pose.target.y - pose.position.y;
    const dz = pose.target.z - pose.position.z;
    this.yaw = Math.atan2(dx, dz);
    this.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

  update(input: InputState, dt: number): Pose {
    this.yaw -= input.lookX;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.lookY, -1.5, 1.5);
    const f = {
      x: Math.sin(this.yaw) * Math.cos(this.pitch),
      y: Math.sin(this.pitch),
      z: Math.cos(this.yaw) * Math.cos(this.pitch),
    };
    const speed = (input.boost ? 60 : 15) * dt;
    this.position.x += (f.x * input.moveY - Math.cos(this.yaw) * input.moveX) * speed;
    this.position.y += (f.y * input.moveY + input.up) * speed;
    this.position.z += (f.z * input.moveY + Math.sin(this.yaw) * input.moveX) * speed;
    const p = this.position;
    return { position: { ...p }, target: { x: p.x + f.x, y: p.y + f.y, z: p.z + f.z }, fov: 65 };
  }
}
