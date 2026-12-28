import * as THREE from 'three';
import looks from '../../data/crew.json';
import { BOARDS, SHORTS } from '../game/career';
import type { Crew } from '../game/crew';
import type { Rival } from '../game/rival';
import type { OceanSimulation } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import type { PlayerEvent } from '../player/types';
import { Spray } from '../vfx/spray';
import type { EnvironmentManager } from '../world/environmentManager';
import type { Look } from './characterModel';
import { SurferView } from './surferView';

export const LOOKS = looks;
export const TASTES = looks.map((l) => l.taste);
/** Beyond this distance from the camera nobody's spray can be told from the mist. */
const SPRAY = 130;

/** Everybody but the player in the picture. */
export class CrewView {
  readonly group = new THREE.Group();
  private readonly mates: SurferView[];
  private readonly rival: SurferView;
  private readonly spray: Spray;
  /** The middle of everybody, far below when out of sight. */
  readonly places: THREE.Vector3[];
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();

  constructor(private readonly environment: EnvironmentManager) {
    this.mates = looks.map((l) => new SurferView(environment, { id: '', price: 0, ...l.board }, { id: '', price: 0, colours: l.shorts }, l as unknown as Look));
    this.rival = new SurferView(environment, BOARDS[3], SHORTS[1]);
    this.places = [...this.mates, this.rival].map((m) => m.place);
    // One cloud of drops for all of them; none of them is close to the lens.
    this.spray = new Spray(environment.sky, environment.noise, { value: new THREE.Vector3(0, -1e5, 0) }, 4200);
    this.group.add(...this.mates.map((m) => m.group), this.rival.group, this.spray.mesh);
  }

  async load(folder: string): Promise<void> {
    await Promise.all(this.mates.map((m) => m.load(folder)));
  }
  loadRival(folder: string): Promise<void> {
    return this.rival.load(folder);
  }
  setHair(layers: number): void {
    for (const m of [...this.mates, this.rival]) m.setHair(layers);
  }

  private near(p: PlayerController): boolean {
    const at = p.pose.position;
    return Math.hypot(at.x - this.eye.x, at.z - this.eye.z) < SPRAY;
  }

  /** Once per physics step. */
  step(crew: Crew, rival: Rival | null, sea: OceanSimulation, share: number, dt: number): void {
    const w = this.environment.weather, s = this.spray;
    s.share = Math.min(0.28, share * 0.26);
    s.windX = Math.sin(w.windAngle) * w.wind * 5;
    s.windZ = Math.cos(w.windAngle) * w.wind * 5;
    crew.present.forEach((m, i) => {
      if (this.near(m.player)) s.throwUp(m.player, sea, dt);
      this.mates[i].record(m.player, sea);
    });
    if (rival) {
      if (this.near(rival.player)) s.throwUp(rival.player, sea, dt);
      this.rival.record(rival.player, sea);
    }
    s.advance(dt);
  }

  onEvent(e: PlayerEvent, player: PlayerController): void {
    if (e.type !== 'spawn' && this.near(player)) this.spray.onEvent(e, player);
  }
  clearRival(): void {
    this.rival.wake.clear();
  }

  update(crew: Crew, rival: Rival | null, alpha: number, step: number, time: number, dt: number, camera: THREE.Camera): void {
    this.eye.copy(camera.position);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.mates.forEach((view, i) => {
      const m = crew.mates[i];
      if (i >= crew.size) view.hide();
      else view.update(m.player, crew.alpha(m, alpha), 2 * step, step, time, dt, camera, this.frustum);
    });
    if (rival) this.rival.update(rival.player, alpha, step, 0, time, dt, camera, this.frustum);
    else this.rival.hide();
    this.spray.update(1, this.water);
  }
  /** No plane of water to sink into: that is only for the board next to the camera. */
  private readonly water = { position: { x: 0, y: -1e5, z: 0 }, normal: { x: 0, y: 1, z: 0 } };
}
