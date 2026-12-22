import * as THREE from 'three';
import { addScaled, cross, scale, v3 } from '../core/vec';
import { createRandom } from '../core/random';
import type { Vec3 } from '../ocean/waveField';
import { SPRITE_FRAGMENT, SPRITE_GLSL, spriteGeometry } from '../vfx/sprite';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';
import type { SurferController, SurferEvent } from './controller';

const COUNT = 3000;
const GRAVITY = 9.81;
/** Sprites larger than this (metres) are clouds of mist: they hang and spread. */
const MIST = 0.2;

/** Water thrown up by the board, landings and falls. Ballistic with air drag. */
export class Spray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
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

  constructor(sky: SkyUniforms, noise: THREE.Texture) {
    const g = spriteGeometry();
    g.setAttribute('aPlace', new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4));
    g.setAttribute('aMove', new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4));
    const material = new THREE.ShaderMaterial({
      uniforms: { ...sky, uNoise: { value: noise }, uSunShare: { value: 1 } },
      transparent: true,
      depthWrite: false,
      vertexShader: SPRITE_GLSL + /* glsl */ `
        attribute vec4 aPlace; // position, size in metres
        attribute vec4 aMove;  // velocity, opacity
        uniform float uSunShare;
        void main() {
          vec4 p = viewMatrix * vec4(aPlace.xyz, 1.0);
          float size = aPlace.w;
          // Drops leave a short streak, clouds of mist do not.
          vec2 streak = (viewMatrix * vec4(aMove.xyz, 0.0)).xy * 0.011 * smoothstep(0.35, 0.12, size);
          float len = length(streak);
          vec2 along = len > 1e-4 ? streak / len : vec2(0.0, 1.0);
          p.xy += along * position.y * (size + len) + vec2(along.y, -along.x) * position.x * size;
          vCorner = position.xy;
          float id = float(gl_InstanceID);
          vLook = vec4(aMove.w * smoothstep(0.8, 3.0 + 6.0 * smoothstep(0.2, 0.6, size), -p.z), fract(id * 0.618), fract(id * 0.381), uSunShare);
          vToEye = -(vec4(p.xyz, 0.0) * viewMatrix).xyz;
          gl_Position = aMove.w <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * p;
        }`,
      fragmentShader: SKY_GLSL + SPRITE_GLSL + SPRITE_FRAGMENT,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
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
        1.5, 0.05, 0.9,
      );
    }
    for (let i = 0; i < count / 5; i++) {
      const angle = this.random() * Math.PI * 2;
      this.emit(p, v3(base.x + Math.cos(angle) * power * 0.4, base.y + power * (0.2 + 0.5 * this.random()), base.z + Math.sin(angle) * power * 0.4), 1.5, 0.5, 1.2);
    }
  }

  /** Take-off tears a tall ragged sheet of water off the lip behind the board. */
  private curtain(s: SurferController): void {
    const { position: p, forward: f, velocity: v } = s.pose;
    for (let i = 0; i < 230; i++) {
      const behind = this.random(), up = this.random() ** 1.5, share = 0.35 + 0.5 * this.random();
      const from = v3(p.x - f.x * behind * 3.2, p.y - f.y * behind * 2.2, p.z - f.z * behind * 3.2);
      const speed = v3(v.x * share, 1 + v.y * share + up * 5 * (1 - 0.6 * behind), v.z * share);
      if (i % 9) this.emit(from, speed, 2.4, 0.05, 1);
      else this.emit(from, scale(speed, 0.85), 2.8, 0.42, 0.9);
    }
  }

  onEvent(e: SurferEvent, s: SurferController): void {
    const p = s.pose.position;
    const base = scale(s.pose.velocity, 0.55);
    if (e.type === 'land') this.burst(p, base, e.quality === 'sketchy' ? 260 : 170, 5);
    else if (e.type === 'wipeout') this.burst(p, base, 420, 7);
    else if (e.type === 'launch') this.curtain(s);
  }

  /** Rail spray; call once per physics step. */
  step(s: SurferController, dt: number): void {
    if (s.mode === 'ride') {
      const lean = s.pose.lean;
      this.owed += (30 + 420 * Math.abs(lean) ** 1.4) * Math.min(1, s.speed / 14) * dt;
      const right = cross(s.pose.forward, s.pose.normal);
      while (this.owed >= 1) {
        this.owed--;
        // Leaning right digs the right rail and throws water out to the left.
        const from = addScaled(addScaled(s.pose.position, s.pose.forward, -0.7 + this.random() * 0.7), right, 0.2 * Math.sign(lean));
        const power = (1.5 + 5 * Math.abs(lean)) * (0.35 + 0.9 * this.random());
        const v = addScaled(addScaled(scale(s.pose.velocity, 0.5), right, -Math.sign(lean) * power * 0.7), s.pose.normal, power * 0.75);
        // Most of it is drops; every eighth sprite is the mist they turn into.
        if (this.random() < 0.13) this.emit(from, scale(v, 0.8), 1.5, 0.26 + 0.24 * Math.abs(lean), 1.05);
        else this.emit(from, v, 1.5, 0.045, 0.65);
      }
    }
    const hand = s.waterHand;
    if (hand) {
      // Fingers cutting the water throw a thin fan.
      for (let i = 0; i < 2; i++) this.emit(hand, addScaled(scale(s.pose.velocity, 0.55), s.pose.normal, 0.8 + 2.4 * this.random()), 1.1, i ? 0.035 : 0.06, 0.4);
    }
    if (s.ragdoll) {
      // White water boiling around a fallen rider.
      this.owed += 420 * dt;
      while (this.owed >= 1) {
        this.owed--;
        const p = s.pose.position;
        const v = v3(s.pose.velocity.x * 0.8, s.pose.velocity.y * 0.8 + 2.5, s.pose.velocity.z * 0.8);
        this.emit(v3(p.x + (this.random() - 0.5) * 2.6, p.y, p.z + (this.random() - 0.5) * 2), v, 2.2, this.random() < 0.3 ? 0.55 : 0.06, 0.8);
      }
    }
    for (let i = 0; i < COUNT; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.age[i] += dt;
      const mist = this.size[i] > MIST;
      const drag = 1 - (mist ? 1.9 : 0.6) * dt;
      this.v[i * 3] *= drag;
      this.v[i * 3 + 1] = this.v[i * 3 + 1] * drag - (mist ? 0.28 : 1) * GRAVITY * dt;
      this.v[i * 3 + 2] *= drag;
      this.x[i] += this.v[i * 3] * dt;
      this.y[i] += this.v[i * 3 + 1] * dt;
      this.z[i] += this.v[i * 3 + 2] * dt;
    }
  }

  /** `sun` is the share of sunlight at the rider, 0 in the shadow of the wave. */
  update(originX: number, sun: number): void {
    this.mesh.material.uniforms.uSunShare.value = 0.25 + 0.75 * sun;
    const place = this.mesh.geometry.attributes.aPlace as THREE.InstancedBufferAttribute;
    const move = this.mesh.geometry.attributes.aMove as THREE.InstancedBufferAttribute;
    for (let i = 0; i < COUNT; i++) {
      const k = this.age[i] / this.life[i];
      if (k >= 1) {
        move.setW(i, 0);
        continue;
      }
      const mist = this.size[i] > MIST;
      place.setXYZW(i, this.x[i] - originX, this.y[i], this.z[i], this.size[i] * (1 + k * (mist ? 2.6 : 0.5)));
      move.setXYZW(i, this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2], (mist ? 0.4 : 0.95) * Math.min(1, k * 14 + 0.3) * (1 - k) ** 1.3);
    }
    place.needsUpdate = true;
    move.needsUpdate = true;
  }
}
