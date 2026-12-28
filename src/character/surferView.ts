import * as THREE from 'three';
import type { BoardLook, ShortsLook } from '../game/career';
import type { OceanSimulation } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import { Wake } from '../vfx/wake';
import type { EnvironmentManager } from '../world/environmentManager';
import { CharacterModel, type Look } from './characterModel';

/** Beyond this distance somebody is a dot, and is not drawn. */
const FAR = 420;
/** Trails are lost in the glitter of the sea long before that. */
const TRAIL = 190;

/** One of the other surfers in the picture: body, board and trail. */
export class SurferView {
  readonly group = new THREE.Group();
  readonly wake: Wake;
  readonly place = new THREE.Vector3(0, -1e5, 0);
  private readonly model: CharacterModel;
  private readonly casters = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 2.6);
  private loading: Promise<void> | null = null;
  private sun = 1;
  private frames = 0;
  /** Seconds since the body was last put into its pose. */
  private stale = 1;

  constructor(private readonly environment: EnvironmentManager, board: BoardLook, shorts: ShortsLook, look?: Look) {
    const { sky, noise, ocean } = environment;
    // No shadow map of its own: from where it is seen nobody would notice.
    this.model = new CharacterModel(sky, noise, { uShadowMap: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() }, uShadowSize: { value: 0 } }, { uPortrait: { value: 0 }, uSceneDepth: { value: null }, uWhole: { value: new THREE.Matrix4() }, uClip: { value: new THREE.Vector2() } }, look);
    this.model.moving = true;
    this.model.wear(board, shorts);
    this.wake = new Wake(ocean, sky);
    this.group.add(this.model.group, this.wake.mesh);
    this.group.visible = false;
  }

  load(folder: string): Promise<void> {
    return (this.loading ??= this.model.load(folder).then(() => {
      this.model.solid = true;
    }));
  }
  hide(): void {
    this.group.visible = false;
    this.place.y = -1e5;
  }
  setHair(layers: number): void {
    this.model.setHair(layers);
  }

  record(player: PlayerController, sea: OceanSimulation): void {
    this.wake.record(player, sea.time);
  }

  /** `late`: how many seconds the pose lies behind the picture. */
  update(p: PlayerController, alpha: number, step: number, late: number, time: number, dt: number, camera: THREE.Camera, frustum: THREE.Frustum): void {
    const pose = p.interpolated(alpha), at = pose.position, v = pose.velocity, eye = camera.position;
    if (late) {
      at.x += v.x * late;
      at.y += v.y * late;
      at.z += v.z * late;
    }
    const far = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
    this.group.visible = far < FAR;
    if (!this.group.visible) {
      this.hide();
      return;
    }
    this.place.set(at.x, at.y + 0.7, at.z);
    // Shade of the waves changes slowly enough to be looked up now and then.
    if (this.frames++ % 5 === 0) this.sun += (this.environment.sunlightAt(at) - this.sun) * 0.5;
    this.wake.update(time, this.sun);
    this.wake.mesh.visible &&= far < TRAIL;
    this.sphere.center.set(at.x, at.y + 0.8, at.z);
    this.model.group.visible = frustum.intersectsSphere(this.sphere);
    this.stale += dt;
    if (!this.model.group.visible) {
      this.stale = 1;
      return;
    }
    // Far away a hundredth of a second is less than a pixel.
    if (this.stale < Math.min(0.03, far / 9000)) return;
    this.model.setDistance(far);
    this.model.wet = p.mode === 'ride' || p.mode === 'air' ? 0.5 : 0.9;
    this.model.update(p.figure(pose, alpha, step), time, Math.min(0.1, this.stale), this.sun, Math.min(1, p.speed / 24), p.speed, eye as THREE.Vector3, this.casters);
    this.stale = 0;
  }
}
