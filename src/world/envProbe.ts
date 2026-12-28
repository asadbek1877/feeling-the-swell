import * as THREE from 'three';

/** What the water mirrors: sky, clouds and land around the camera, one cube side per frame. */
export class EnvProbe {
  readonly uniform: THREE.IUniform<THREE.Texture | null>;
  private readonly target: THREE.WebGLCubeRenderTarget;
  private readonly cameras: THREE.PerspectiveCamera[] = [];
  private readonly scene = new THREE.Scene();
  private side = 0;
  private full = true;

  constructor(private readonly renderer: THREE.WebGLRenderer, size = 256) {
    this.target = new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    this.uniform = { value: this.target.texture };
    // Same order and handedness as THREE.CubeCamera.
    const looks: [number[], number[]][] = [
      [[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, -1]], [[0, -1, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]],
    ];
    for (const [to, up] of looks) {
      const c = new THREE.PerspectiveCamera(-90, 1, 1, 12000);
      c.up.fromArray(up);
      c.lookAt(new THREE.Vector3().fromArray(to));
      this.cameras.push(c);
    }
  }

  add(...objects: THREE.Object3D[]): void {
    this.scene.add(...objects);
  }

  update(eye: THREE.Vector3): void {
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = true;
    const draw = (side: number, mips: boolean) => {
      const c = this.cameras[side];
      c.position.set(eye.x, Math.max(2, Math.min(eye.y, 6)), eye.z);
      this.target.texture.generateMipmaps = mips;
      this.renderer.setRenderTarget(this.target, side);
      this.renderer.render(this.scene, c);
    };
    if (this.full) {
      for (let i = 0; i < 6; i++) draw(i, i === 5);
      this.full = false;
    } else {
      // Nothing is mirrored from straight below.
      if (++this.side % 6 === 3) this.side++;
      draw(this.side % 6, this.side % 6 === 5 || this.side % 2 === 0);
    }
    this.renderer.setRenderTarget(null);
    this.renderer.autoClear = auto;
  }

  /** Draw all sides at the next update, after a jump of the camera or the light. */
  refresh(): void {
    this.full = true;
  }
}
