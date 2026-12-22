import * as THREE from 'three';
import { addScaled, cross, scale, v3 } from '../core/vec';
import { createRandom } from '../core/random';
import type { Vec3 } from '../ocean/waveField';
import type { SurferController, SurferEvent } from './controller';

const COUNT = 2400;
const GRAVITY = 9.81;

/** Water thrown up by the board, landings and falls. Ballistic with air drag. */
export class Spray {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly x = new Float64Array(COUNT);
  private readonly y = new Float32Array(COUNT);
  private readonly z = new Float32Array(COUNT);
  private readonly v = new Float32Array(COUNT * 3);
  private readonly age = new Float32Array(COUNT).fill(1);
  private readonly life = new Float32Array(COUNT).fill(1);
  private readonly size = new Float32Array(COUNT);
  private next = 0;
  private owed = 0;
  private readonly random = createRandom(77);

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    g.setAttribute('aLook', new THREE.BufferAttribute(new Float32Array(COUNT * 2), 2));
    const material = new THREE.ShaderMaterial({
      uniforms: { uHeight: { value: 1000 } },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec2 aLook; // size in metres, opacity
        uniform float uHeight;
        varying float vAlpha;
        void main() {
          vec4 p = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_PointSize = min(aLook.x * uHeight * projectionMatrix[1][1] * 0.5 / max(-p.z, 0.1), 90.0);
          vAlpha = aLook.y * smoothstep(0.6, 2.5, -p.z);
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = vAlpha * smoothstep(1.0, 0.1, r);
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.95, 0.98, 1.0), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  private emit(p: Vec3, v: Vec3, spread: number, size: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % COUNT;
    const r = () => (this.random() + this.random() - 1) * spread;
    this.x[i] = p.x + r() * 0.05;
    this.y[i] = p.y + Math.abs(r()) * 0.03;
    this.z[i] = p.z + r() * 0.05;
    this.v[i * 3] = v.x + r();
    this.v[i * 3 + 1] = v.y + r() * 0.8;
    this.v[i * 3 + 2] = v.z + r();
    this.size[i] = size * (0.5 + this.random());
    this.life[i] = life * (0.6 + 0.8 * this.random());
    this.age[i] = 0;
  }

  burst(p: Vec3, base: Vec3, count: number, power: number): void {
    for (let i = 0; i < count; i++) {
      const angle = this.random() * Math.PI * 2;
      const out = power * (0.25 + 0.75 * this.random());
      this.emit(
        v3(p.x + Math.cos(angle) * 0.5, p.y + 0.1, p.z + Math.sin(angle) * 0.5),
        v3(base.x + Math.cos(angle) * out * 0.6, base.y + out, base.z + Math.sin(angle) * out * 0.6),
        1.5, 0.22, 0.9,
      );
    }
  }

  onEvent(e: SurferEvent, s: SurferController): void {
    const p = s.pose.position;
    const base = scale(s.pose.velocity, 0.55);
    if (e.type === 'land') this.burst(p, base, e.quality === 'sketchy' ? 260 : 170, 5);
    else if (e.type === 'wipeout') this.burst(p, base, 420, 7);
    else if (e.type === 'launch') this.burst(p, scale(s.pose.velocity, 0.7), 90, 2.5);
  }

  /** Rail spray; call once per physics step. */
  step(s: SurferController, dt: number): void {
    if (s.mode === 'ride') {
      const lean = s.pose.lean;
      this.owed += (12 + 260 * Math.abs(lean) ** 1.5) * Math.min(1, s.speed / 14) * dt;
      const right = cross(s.pose.forward, s.pose.normal);
      while (this.owed >= 1) {
        this.owed--;
        // Leaning right digs the right rail and throws water out to the left.
        const from = addScaled(addScaled(s.pose.position, s.pose.forward, -0.7 + this.random() * 0.7), right, 0.2 * Math.sign(lean));
        const power = 1.5 + 5 * Math.abs(lean);
        const v = addScaled(addScaled(scale(s.pose.velocity, 0.5), right, -Math.sign(lean) * power * 0.7), s.pose.normal, power * 0.75);
        this.emit(from, v, 1.2, 0.13, 0.6);
      }
    }
    if (s.ragdoll) {
      // White water boiling around a fallen rider.
      this.owed += 420 * dt;
      while (this.owed >= 1) {
        this.owed--;
        const p = s.pose.position;
        const v = v3(s.pose.velocity.x * 0.8, s.pose.velocity.y * 0.8 + 2.5, s.pose.velocity.z * 0.8);
        this.emit(v3(p.x + (this.random() - 0.5) * 2.6, p.y, p.z + (this.random() - 0.5) * 2), v, 2.2, 0.42, 0.8);
      }
    }
    for (let i = 0; i < COUNT; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      const drag = 1 - 0.9 * dt;
      this.v[i * 3] *= drag;
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * drag - GRAVITY * dt;
      this.v[i * 3 + 2] *= drag;
      this.x[i] += this.v[i * 3] * dt;
      this.y[i] += this.v[i * 3 + 1] * dt;
      this.z[i] += this.v[i * 3 + 2] * dt;
    }
  }

  update(originX: number, pixelHeight: number): void {
    this.points.material.uniforms.uHeight.value = pixelHeight;
    const position = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const look = this.points.geometry.attributes.aLook as THREE.BufferAttribute;
    for (let i = 0; i < COUNT; i++) {
      const k = this.age[i] / this.life[i];
      if (k >= 1) {
        look.setXY(i, 0, 0);
        continue;
      }
      position.setXYZ(i, this.x[i] - originX, this.y[i], this.z[i]);
      look.setXY(i, this.size[i] * (1 + k * 1.8), 0.75 * (1 - k) ** 1.3);
    }
    position.needsUpdate = true;
    look.needsUpdate = true;
  }
}
