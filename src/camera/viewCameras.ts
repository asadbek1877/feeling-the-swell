import { addScaled, clamp, cross, v3 } from '../core/vec';
import type { InputState } from '../core/input';
import type { OceanSimulation } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import type { PlayerPose } from '../player/types';
import { isSubmerged, type CameraView } from './dynamicCamera';

/** The game camera first, then views for development: the debug panel and the address choose them. */
export const WATCH_MODES = ['dynamic', 'close', 'shore', 'above', 'free'] as const;
export type CameraMode = (typeof WATCH_MODES)[number];

/** Fixed ways to look at the player. `turn` walks round, `near` is the distance of the close view. */
export function watch(mode: Exclude<CameraMode, 'dynamic' | 'free'>, player: PlayerController, pose: PlayerPose, sea: OceanSimulation, turn: number, near: number): CameraView {
  const p = addScaled(pose.position, pose.offset, 1);
  const f = pose.forward, side = cross(f, v3(0, 1, 0));
  const target = v3(p.x, p.y + (player.mode === 'ride' || player.mode === 'air' ? 0.85 : 0.2), p.z);
  let position;
  if (mode === 'close') {
    const c = Math.cos(turn), s = Math.sin(turn);
    position = v3(target.x + (side.x * c + f.x * s) * near, target.y + 0.15 * near, target.z + (side.z * c + f.z * s) * near);
  } else if (mode === 'shore') position = v3(p.x + 6, p.y + 3, p.z + 26);
  else position = v3(p.x, p.y + 30, p.z + 14);
  const water = sea.heightAt(position.x, position.z);
  if (position.y > water - 0.3) position.y = Math.max(position.y, water + 0.3);
  return { position, target, fov: mode === 'shore' ? 34 : 45, roll: 0, submerged: isSubmerged(sea, position) };
}

/** WASD fly camera, drag to look, Shift for speed. */
export class FreeCamera {
  yaw = Math.PI;
  pitch = -0.1;
  position = v3(0, 6, 40);

  /** Continue from wherever another camera was. */
  copy(view: CameraView): void {
    this.position = { ...view.position };
    const dx = view.target.x - view.position.x, dy = view.target.y - view.position.y, dz = view.target.z - view.position.z;
    this.yaw = Math.atan2(dx, dz);
    this.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

  update(input: InputState, dt: number, sea: OceanSimulation): CameraView {
    this.yaw -= input.lookX;
    this.pitch = clamp(this.pitch - input.lookY, -1.5, 1.5);
    const f = v3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const speed = (input.sprint ? 90 : 18) * dt;
    this.position.x += (f.x * input.moveY - Math.cos(this.yaw) * input.moveX) * speed;
    this.position.y += f.y * input.moveY * speed;
    this.position.z += (f.z * input.moveY + Math.sin(this.yaw) * input.moveX) * speed;
    const p = this.position;
    return { position: { ...p }, target: addScaled(p, f, 1), fov: 62, roll: 0, submerged: isSubmerged(sea, p) };
  }
}
