import * as THREE from 'three';

/** Half the side of the box around the rider that is drawn, metres: a board and stretched arms. */
const REACH = 1.55;

const samplesFor = (side: number) => (side > 600 ? 4 : 2);

/**
 * The rider once more, drawn alone at the full sharpness of the screen. The rest
 * of the scene is drawn in fewer pixels and put together over several frames;
 * the player's eye rests on the rider, so that is where the pixels are worth it.
 * Only the part of the screen the rider fills is drawn, with smoothed edges.
 */
export class Portrait {
  readonly target: THREE.WebGLRenderTarget;
  /** Place on the screen: left, bottom, width, height, 0..1. Width 0 = nothing drawn. */
  readonly rect = new THREE.Vector4();
  /** Part of the texture in use. */
  readonly part = new THREE.Vector2(1, 1);
  /** Read by the materials of the rider: what hides them is in the depth of the scene. */
  readonly shared = { uPortrait: { value: 0 }, uSceneDepth: { value: null as THREE.Texture | null }, uWhole: { value: new THREE.Matrix4() }, uClip: { value: new THREE.Vector2(0.1, 12000) } };
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly at = new THREE.Vector3();

  constructor(side: number) {
    this.target = new THREE.WebGLRenderTarget(side, side, { type: THREE.HalfFloatType, samples: samplesFor(side) });
  }

  /** Side of the texture. All of it is smoothed every frame, whatever the rider fills, so weak cards want it small. */
  get side(): number {
    return this.target.width;
  }
  set side(n: number) {
    if (n === this.target.width) return;
    this.target.samples = samplesFor(n);
    this.target.setSize(n, n);
  }

  /** `size`: pixels of the finished picture. */
  render(renderer: THREE.WebGLRenderer, body: THREE.Object3D, camera: THREE.PerspectiveCamera, rider: THREE.Vector3, size: THREE.Vector2, depth: THREE.Texture | null): void {
    this.rect.z = 0;
    const at = this.at.copy(rider).applyMatrix4(camera.matrixWorldInverse), far = -at.z;
    if (far < 0.4 || far > 60) return;
    const tall = Math.tan((camera.fov * Math.PI) / 360), half = (REACH / Math.max(far - 0.5, 0.5) / tall) * 0.5;
    const x = (at.x / far / tall / camera.aspect) * 0.5 + 0.5, y = (at.y / far / tall) * 0.5 + 0.5, wide = half / camera.aspect;
    const left = Math.max(0, x - wide), right = Math.min(1, x + wide), low = Math.max(0, y - half), high = Math.min(1, y + half);
    if (right - left < 0.01 || high - low < 0.01) return;
    // A little finer than the screen, as far as the texture reaches.
    const dense = Math.min(1.25, this.side / ((right - left) * size.x), this.side / ((high - low) * size.y));
    const w = Math.max(1, Math.floor((right - left) * size.x * dense)), h = Math.max(1, Math.floor((high - low) * size.y * dense));
    this.rect.set(left, low, right - left, high - low);
    this.part.set(w / this.side, h / this.side);

    const c = this.camera;
    c.copy(camera, false);
    c.setViewOffset(camera.aspect, 1, left * camera.aspect, 1 - high, (right - left) * camera.aspect, high - low);
    c.matrixWorldInverse.copy(camera.matrixWorldInverse);
    c.matrixWorldAutoUpdate = false;
    this.shared.uPortrait.value = 1;
    this.shared.uSceneDepth.value = depth;
    this.shared.uWhole.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.shared.uClip.value.set(camera.near, camera.far);
    const old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
    this.target.viewport.set(0, 0, w, h);
    this.target.scissor.set(0, 0, w, h);
    this.target.scissorTest = true;
    renderer.setRenderTarget(this.target);
    renderer.setClearAlpha(0);
    renderer.autoClear = false;
    renderer.clear();
    // Drawn on its own: the scene around it need not be gone through again.
    renderer.render(body, c);
    renderer.setClearAlpha(alpha);
    renderer.autoClear = auto;
    renderer.setRenderTarget(old);
    this.shared.uPortrait.value = 0;
    this.shared.uSceneDepth.value = null;
  }

  dispose(): void {
    this.target.dispose();
  }
}
