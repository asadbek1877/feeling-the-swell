import * as THREE from 'three';

const COUNT = 180;

/**
 * Water on the lens. It comes from one side in a sheet that sweeps across the
 * glass and tears into drops. The wind of the ride tears at every drop: small
 * ones dry in a moment, big ones let go and shoot outwards in long streaks. The
 * faster the ride, the sooner the glass is clear again. Everything is drawn
 * small into a texture that says how far each drop bends the picture behind it:
 * red and green = bend, blue = distance from its middle, alpha = cover.
 */
export class LensWater {
  readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  /** A film of water right after a big splash, 0..1. */
  film = 0;
  /** The sheet: way it sweeps (x, y), how far it has come (0..2) and how thick it is. */
  readonly sheet = new THREE.Vector4(1, 0, 2, 0);
  /** Whether there is anything on the lens now. */
  wet = false;
  private readonly x = new Float32Array(COUNT);
  private readonly y = new Float32Array(COUNT);
  private readonly vx = new Float32Array(COUNT);
  private readonly vy = new Float32Array(COUNT);
  private readonly size = new Float32Array(COUNT);
  private readonly wait = new Float32Array(COUNT);
  private readonly age = new Float32Array(COUNT).fill(1);
  private readonly life = new Float32Array(COUNT).fill(1);
  private next = 0;
  private aspect = 16 / 9;
  private readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly camera = new THREE.Camera();
  private dirty = true;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aDrop', new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aRun', new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true,
      uniforms: { uAspect: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aDrop; // place 0..1, radius as a share of the height, seed
        attribute vec3 aRun; // direction it runs in, length of its tail in radii
        uniform float uAspect;
        varying vec2 vAt;
        varying vec2 vTurn;
        varying float vSeed;
        varying float vTail;
        void main() {
          vAt = position.xy;
          vSeed = aDrop.w * 1.7;
          vTail = aRun.z;
          vTurn = aRun.xy;
          // x runs along the way of the drop; the tail hangs back.
          vec2 p = vec2(position.x < 0.0 ? -1.0 - aRun.z : 1.0, position.y);
          vAt.x = p.x;
          p = p.x * aRun.xy + p.y * vec2(-aRun.y, aRun.x);
          gl_Position = vec4((aDrop.xy + p * aDrop.z * vec2(1.0 / uAspect, 1.0)) * 2.0 - 1.0, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        varying vec2 vTurn;
        varying float vSeed;
        varying float vTail;
        void main() {
          vec2 q = vAt;
          // Behind the head the drop thins out into a wavering streak.
          float back = q.x < 0.0 ? -q.x / (1.0 + vTail) : 0.0;
          float slim = mix(1.0, 0.24, smoothstep(0.0, 1.0, back * min(vTail, 1.5)));
          q.y = (q.y + 0.22 * sin(vAt.x * 1.7 + vSeed) * back) / slim;
          if (q.x < 0.0) q.x /= 1.0 + vTail;
          float around = atan(q.y, q.x);
          // Never quite round.
          float edge = 0.86 + 0.09 * sin(around * 2.0 + vSeed) + 0.05 * sin(around * 3.0 - vSeed * 2.3);
          float r = length(q) / edge;
          float cover = smoothstep(1.0, 0.8, r) * (1.0 - 0.45 * back);
          if (cover < 0.01) discard;
          // A drop is a small strong lens: it shows the picture upside down, most at its rim.
          vec2 bend = q * (0.35 + 0.65 * r * r);
          bend = bend.x * vTurn + bend.y * vec2(-vTurn.y, vTurn.x);
          gl_FragColor = vec4(bend * 0.5 + 0.5, r, cover);
        }`,
    }));
    this.mesh.frustumCulled = false;
  }

  resize(width: number, height: number): void {
    this.aspect = width / height;
    this.target.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    this.dirty = true;
  }

  /**
   * `amount` 0..1: a few specks to a whole wave in the face. `side` -1..1: where
   * the water comes from, left to right; 0 = from the front and below.
   */
  splash(amount: number, side = 0): void {
    const n = Math.round(4 + 78 * amount * amount + 18 * amount), from = side === 0 ? 0 : Math.sign(side);
    for (let i = 0; i < n; i++) {
      const k = this.next;
      this.next = (this.next + 1) % COUNT;
      // Denser on the side it comes from.
      let x = Math.random(), y = Math.random();
      if (from) x = 0.5 + from * (0.55 - 0.95 * Math.random() ** (1 + Math.abs(side)));
      else if (Math.random() < 0.5) y = Math.random() ** 1.7;
      const middle = Math.hypot((x - 0.5) * 1.5, y - 0.5) < 0.24, big = Math.random() ** 3;
      this.x[k] = x;
      this.y[k] = y;
      this.size[k] = 0.0045 + 0.01 * Math.random() + (middle ? 0.25 : 1) * 0.036 * big * (0.35 + 0.65 * amount);
      // It arrives with the push of the water that threw it.
      const throwing = (0.12 + 0.5 * amount) * (0.4 + Math.random());
      this.vx[k] = from ? -from * throwing : (x - 0.5) * throwing;
      this.vy[k] = (from ? 0.15 : 0.45) * throwing * (Math.random() - (from ? 0.5 : 0.2));
      this.age[k] = 0;
      // The sheet reaches one side of the glass before the other.
      this.wait[k] = amount > 0.45 ? (from ? (0.5 - from * (x - 0.5)) : y) * 0.22 : 0;
      this.life[k] = (0.35 + 0.75 * Math.random() + 0.55 * big * amount) * (middle ? 0.6 : 1);
    }
    if (amount > 0.45) {
      const l = Math.hypot(from || 0.001, from ? 0.35 : 1);
      this.sheet.set(from ? -from / l : 0, (from ? 0.35 : 1) / l, 0, Math.max(this.sheet.w * 0.5, Math.min(1, (amount - 0.3) * 1.5)));
      this.film = Math.max(this.film, (amount - 0.35) * 1.4);
    }
  }

  clear(): void {
    this.age.fill(1);
    this.life.fill(1);
    this.film = this.sheet.w = 0;
    this.sheet.z = 2;
  }

  /** `rush` 0..1: how strongly the wind of the ride drives the drops outwards. */
  update(dt: number, rush: number, draw: (o: THREE.Object3D, c: THREE.Camera, t: THREE.WebGLRenderTarget) => void): void {
    this.film = Math.max(0, this.film - dt * (1.6 + 1.6 * rush));
    if (this.sheet.w > 0) {
      this.sheet.z += dt * (2.6 + 2.2 * rush);
      if (this.sheet.z > 2) this.sheet.w = 0;
    }
    const a = this.mesh.geometry.attributes.aDrop as THREE.InstancedBufferAttribute, b = this.mesh.geometry.attributes.aRun as THREE.InstancedBufferAttribute;
    // Speed shortens every life.
    const haste = 1 + 0.9 * rush, pull = 0.5 + 5.5 * rush * rush;
    let n = 0;
    for (let i = 0; i < COUNT; i++) {
      if (this.age[i] >= this.life[i]) continue;
      if (this.wait[i] > 0) {
        this.wait[i] -= dt;
        continue;
      }
      this.age[i] += dt * haste;
      const k = this.age[i] / this.life[i], heavy = Math.min(1, Math.max(0, this.size[i] - 0.007) * 45);
      // The wind meets the glass in the middle and leaves it over the edges.
      const ox = this.x[i] - 0.5, oy = this.y[i] - 0.5, stick = Math.exp(-(7 - 5.2 * heavy) * dt);
      this.vx[i] = this.vx[i] * stick + ox * pull * heavy * dt;
      this.vy[i] = this.vy[i] * stick + (oy * pull - 0.9 * (1 - rush)) * heavy * dt;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      const speed = Math.hypot(this.vx[i] * this.aspect, this.vy[i]);
      const size = this.size[i] * Math.min(1, this.age[i] * 22 + 0.3) * (1 - Math.max(0, k - 0.45) / 0.55) ** 0.7;
      if (!(size > 0.0012) || this.x[i] < -0.1 || this.x[i] > 1.1 || this.y[i] < -0.1 || this.y[i] > 1.1) continue;
      a.setXYZW(n, this.x[i], this.y[i], size, i);
      if (speed > 0.01) b.setXYZ(n, (this.vx[i] * this.aspect) / speed, this.vy[i] / speed, Math.min(6, (speed * 0.11) / size));
      else b.setXYZ(n, 1, 0, 0);
      n++;
    }
    this.mesh.geometry.instanceCount = n;
    this.wet = n > 0 || this.sheet.w > 0;
    if (!n && !this.dirty) return;
    a.needsUpdate = b.needsUpdate = true;
    this.mesh.material.uniforms.uAspect.value = this.aspect;
    const r = this.renderer, alpha = r.getClearAlpha();
    r.setRenderTarget(this.target);
    r.setClearAlpha(0);
    r.clear();
    r.setClearAlpha(alpha);
    if (n) draw(this.mesh, this.camera, this.target);
    this.dirty = n > 0;
  }
}
