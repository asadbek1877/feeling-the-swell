import * as THREE from 'three';

/**
 * Remembers what the camera could see. Lists of rocks, plants and hills are only
 * made anew when it has moved or turned; they are made for a view that is a
 * little wider than the camera's, so that nothing is missing until then.
 */
export class Glance {
  readonly frustum = new THREE.Frustum();
  private readonly wide = new THREE.PerspectiveCamera();
  private readonly matrix = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3(1e9);
  private readonly look = new THREE.Vector3();
  private readonly now = new THREE.Vector3();
  private fov = 0;

  /** `metres` it may move and degrees it may turn before the list is out of date. */
  constructor(private readonly metres: number, private readonly degrees: number) {}

  /** The next question is answered with yes. */
  forget(): void {
    this.eye.set(1e9, 0, 0);
  }

  /** Whether the list has to be made again; `frustum` then holds the wider view. */
  stale(camera: THREE.PerspectiveCamera): boolean {
    camera.getWorldDirection(this.now);
    if (this.eye.distanceTo(camera.position) < this.metres && this.look.dot(this.now) > Math.cos((this.degrees * Math.PI) / 180) && Math.abs(this.fov - camera.fov) < this.degrees) return false;
    this.eye.copy(camera.position);
    this.look.copy(this.now);
    this.fov = camera.fov;
    const { wide } = this;
    wide.copy(camera, false);
    // Turned, widened and rolled by the most that goes unnoticed.
    wide.fov = Math.min(120, camera.fov + 4.5 * this.degrees);
    wide.updateProjectionMatrix();
    wide.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(wide.projectionMatrix, wide.matrixWorldInverse));
    return true;
  }
}
