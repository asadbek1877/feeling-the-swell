import * as THREE from 'three';
import { createRandom } from '../core/random';
import { addScaled, cross, scale, v3 } from '../core/vec';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import type { PlayerEvent } from '../player/types';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';
import { KEEP_CLEAR, SPRITE_FRAGMENT, SPRITE_GLSL, spriteGeometry } from './sprite';

const GRAVITY = 9.81;
/** Sprites larger than this (metres) are clouds of mist: they hang and spread. */
const MIST = 0.2;

/** Water thrown up by the board, hands, landings, falls and rocks. Ballistic with air drag. */
export class Spray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Share of the drops that are really made, from the quality preset. */
  share = 1;
  windX = 0;
  windZ = 0;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly v: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size: Float32Array;
  /** Sprites in the air right now. */
  private flying = 0;
  private next = 0;
  private owed = 0;
  /** Slow noise that tears the sheet of a turn into tongues. */
  private tear = 0;
  private readonly random = createRandom(77);

  constructor(sky: SkyUniforms, noise: THREE.Texture, rider: THREE.IUniform<THREE.Vector3>, private readonly count = 9000) {
    [this.x, this.y, this.z, this.size] = Array.from({ length: 4 }, () => new Float32Array(count));
    [this.age, this.life] = [0, 1].map(() => new Float32Array(count).fill(1));
    this.v = new Float32Array(count * 3);
    const g = spriteGeometry();
    g.setAttribute('aPlace', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aMove', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...sky, uNoise: { value: noise }, uSunShare: { value: 1 }, uRider: rider, uWater: { value: new THREE.Vector4(0, 1, 0, 0) } },
      transparent: true,
      depthWrite: false,
      vertexShader: SPRITE_GLSL + KEEP_CLEAR + /* glsl */ `
        attribute vec4 aPlace; // position, size in metres
        attribute vec4 aMove;  // velocity, opacity
        uniform float uSunShare;
        uniform vec4 uWater; // the water under the board as a plane: normal, distance
        void main() {
          vec4 p = viewMatrix * vec4(aPlace.xyz, 1.0);
          float size = aPlace.w;
          // Single drops near the lens stay drops.
          if (size < 0.2) {
            // Many small ones, a few large.
            float pick = fract(aPlace.w * 977.0);
            size = min(size, (0.005 + 0.0014 * distance(aPlace.xyz, cameraPosition)) * (0.45 + 1.2 * pick * pick * pick) * (1.0 + 1.6 * smoothstep(0.045, 0.07, size)));
          }
          // Drops leave a short streak, torn sheets of water a longer one, clouds of mist none.
          vec2 streak = (viewMatrix * vec4(aMove.xyz, 0.0)).xy * (0.009 + 0.006 * smoothstep(0.045, 0.09, size)) * smoothstep(0.35, 0.16, size);
          float len = length(streak);
          vec2 along = len > 1e-4 ? streak / len : vec2(0.0, 1.0);
          p.xy += along * position.y * (size + len) + vec2(along.y, -along.x) * position.x * size;
          vCorner = position.xy;
          vFine = 1.0 - smoothstep(0.045, 0.09, aPlace.w);
          vec2 id = fract(aPlace.w * vec2(618.0, 381.0));
          vLook = vec4(aMove.w * smoothstep(1.2, 4.5 + 5.0 * smoothstep(0.2, 0.6, size), -p.z), id, uSunShare);
          if (size > 0.2) vLook.x *= keepClear(aPlace.xyz, cameraPosition, size);
          vToEye = -(vec4(p.xyz, 0.0) * viewMatrix).xyz;
          // Only near the board is the sea as flat as that plane.
          vec3 world = cameraPosition - vToEye;
          float over = (dot(world, uWater.xyz) - uWater.w + 0.12) / max(size, 0.05);
          vAbove = mix(over, 1.0, max(smoothstep(4.0, 9.0, distance(aPlace.xyz, uRider)), 1.0 - smoothstep(0.05, 0.12, size)));
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: SKY_GLSL + SPRITE_GLSL + SPRITE_FRAGMENT,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  private emit(p: Vec3, v: Vec3, spread: number, size: number, life: number): void {
    if (this.share < 1 && this.random() > this.share) return;
    const i = this.next, r = () => (this.random() + this.random() - 1) * spread;
    this.next = (this.next + 1) % this.count;
    this.flying = this.count;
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

  /** A crown of drops with a cloud of mist in it. */
  burst(p: Vec3, base: Vec3, count: number, power: number, wide = 0.5): void {
    for (let i = 0; i < count * 1.5; i++) {
      const angle = this.random() * Math.PI * 2, out = power * (0.25 + 0.75 * this.random());
      this.emit(v3(p.x + Math.cos(angle) * wide, p.y + 0.1, p.z + Math.sin(angle) * wide), v3(base.x + Math.cos(angle) * out * 0.6, base.y + out, base.z + Math.sin(angle) * out * 0.6), power * 0.3, 0.011 + 0.0045 * power, 0.35 + 0.11 * power);
    }
    if (power < 1.6) return;
    // A ring of mist, open in the middle: a heap of it would look like a snowball.
    for (let i = 0; i < count / 9; i++) {
      const angle = this.random() * Math.PI * 2, out = power * (0.45 + 0.4 * this.random()), r = wide * (1 + 1.6 * this.random());
      this.emit(v3(p.x + Math.cos(angle) * r, p.y, p.z + Math.sin(angle) * r), v3(base.x + Math.cos(angle) * out, base.y + power * (0.12 + 0.75 * this.random() ** 2), base.z + Math.sin(angle) * out), power * 0.3, (0.05 + 0.06 * this.random()) * power, 0.4 + 0.12 * power);
    }
  }

  /** A wave hits a rock: a wall of white water goes up over it. */
  impact(p: Vec3, dirX: number, dirZ: number, width: number, power: number): void {
    const n = Math.min(260, 40 + 26 * width * power * 0.3);
    for (let i = 0; i < n; i++) {
      const side = (this.random() * 2 - 1) * width, up = power * (0.35 + 0.8 * this.random()) * (1 - 0.35 * Math.abs(side / width));
      const from = v3(p.x + dirZ * side, p.y + this.random() * 0.8, p.z - dirX * side);
      const v = v3(-dirX * power * 0.25 + dirZ * side * 0.5, up, -dirZ * power * 0.25 - dirX * side * 0.5);
      if (i % 4) this.emit(from, v, power * 0.22, 0.07 + 0.008 * power, 0.7 + 0.1 * power);
      else this.emit(from, scale(v, 0.85), power * 0.2, 0.45 + 0.1 * power, 0.9 + 0.12 * power);
    }
  }

  /** Take-off tears a tall ragged sheet of water off the lip behind the board. */
  private curtain(s: PlayerController): void {
    const { position: p, forward: f, velocity: v } = s.pose;
    for (let i = 0; i < 420; i++) {
      const behind = this.random(), up = this.random() ** 1.5, share = 0.35 + 0.5 * this.random();
      const from = v3(p.x - f.x * behind * 3.2, p.y - f.y * behind * 2.2, p.z - f.z * behind * 3.2);
      const speed = v3(v.x * share, 1 + v.y * share + up * 5 * (1 - 0.6 * behind), v.z * share);
      if (i % 14) this.emit(from, speed, 2.4, 0.018, 1);
      else this.emit(from, scale(speed, 0.85), 2.8, 0.27, 0.8);
    }
  }

  /** The board hits the water flat: a crown, and a sheet out to each side. */
  private slam(s: PlayerController, hit: number): void {
    const { position: p, forward: f, normal: n, velocity: v } = s.pose, right = cross(f, n);
    this.burst(p, scale(v, 0.4), Math.round(170 + 180 * hit), 4.5 + 3.6 * hit, 0.8);
    for (let i = 0; i < 1000 * hit; i++) {
      const side = i % 2 ? 1 : -1, along = this.random(), reach = (0.35 + 0.65 * this.random()) * (6 + 6.5 * hit);
      const from = addScaled(addScaled(p, f, -1 + 1.9 * along), right, side * 0.28);
      const speed = addScaled(addScaled(scale(v, 0.45), right, side * reach * 0.85), n, reach * (0.5 + 0.55 * this.random()));
      if (i % 24 === 0) this.emit(addScaled(from, speed, 0.09), scale(speed, 0.85), 2, 0.3 + 0.2 * hit, 1.5);
      else this.emit(from, speed, 1.3, i % 5 === 0 ? 0.07 : 0.028, 1.35);
    }
  }

  /** A hard turn throws a bright fan of water off the outside of the board. */
  private fan(s: PlayerController, power: number): void {
    const { position: p, forward: f, normal: n, velocity: v } = s.pose, right = cross(f, n), out = -Math.sign(s.pose.lean || 1);
    for (let i = 0; i < 520 * power; i++) {
      const along = this.random(), reach = (0.3 + 0.7 * this.random()) * (4.5 + 6.5 * power);
      const from = addScaled(addScaled(p, f, -0.9 + 0.8 * along), right, out * 0.25);
      const speed = addScaled(addScaled(scale(v, 0.45), right, out * reach * 0.75), n, reach * (0.45 + 0.35 * along));
      if (i % 13) this.emit(from, speed, 1.7, i % 4 ? 0.024 : 0.06, 0.95);
      else this.emit(from, scale(speed, 0.8), 1.6, 0.42 + 0.36 * power, 1.35);
    }
  }

  onEvent(e: PlayerEvent, s: PlayerController): void {
    const p = s.pose.position, base = scale(s.pose.velocity, 0.55);
    switch (e.type) {
      case 'land': return this.slam(s, Math.min(1.7, 0.45 + (e.slam ?? 8) / 16));
      case 'wipeout': return this.burst(p, base, 420, 6 + 0.2 * e.height);
      case 'launch': return this.curtain(s);
      case 'turn': return this.fan(s, e.power * (e.kind === 'bottom' ? 0.5 : e.kind === 'carve' ? 0.7 : 1));
      case 'dive': return this.burst(p, scale(base, 0.8), 130, 3.1);
      case 'surface': return this.burst(p, scale(base, 0.8), 210, 4.2);
      case 'splash': return this.burst(e.position, scale(base, 0.5), Math.round(6 + 26 * e.power), 0.9 + 1.7 * e.power, 0.12);
      case 'barrel': {
        // The tube spits its trapped air out behind the rider.
        const f = s.pose.forward;
        for (let i = 0; i < 150; i++) this.emit(addScaled(p, f, -2.5 - 3 * this.random()), addScaled(scale(s.pose.velocity, 0.9), f, 3 + 6 * this.random()), 3, i % 6 ? 0.028 : 0.6, 1);
      }
    }
  }

  /** Spray of the rails and of a body in white water; call once per physics step. */
  step(s: PlayerController, sea: OceanSimulation, dt: number): void {
    this.throwUp(s, sea, dt);
    this.advance(dt);
  }

  /** What one surfer throws up in this step. */
  throwUp(s: PlayerController, sea: OceanSimulation, dt: number): void {
    if (s.mode === 'ride') {
      const lean = s.pose.lean;
      // Digging the rail in, dropping down a wall and plain speed all throw water.
      const run = s.physics.waterSpeed, fast = Math.min(1.35, run / 15), dig = Math.min(1, Math.abs(lean) * 1.15) ** 1.5 * fast;
      const drop = Math.min(1, Math.max(0, -s.pose.velocity.y - 3) / 8) * fast;
      this.owed += (70 * fast + 3400 * dig + 900 * drop) * dt;
      const right = cross(s.pose.forward, s.pose.normal), out = -Math.sign(lean || 1);
      this.tear += dt;
      const tongue = 0.62 + 0.38 * Math.sin(this.tear * 21) * Math.sin(this.tear * 8.3 + 1) + 0.25 * Math.sin(this.tear * 47);
      while (this.owed >= 1) {
        this.owed--;
        const pick = this.random(), of = dig * 3400 / (70 * fast + 3400 * dig + 900 * drop + 1e-3);
        if (pick < of) {
          // One sheet, not a cloud: all of it leaves the rail in the same direction, the front of
          // the board low and wide, the tail high, and tears into drops on the way.
          const along = this.random(), reach = (3.2 + 9.2 * dig) * tongue * (0.72 + 0.4 * this.random());
          const from = addScaled(addScaled(s.pose.position, s.pose.forward, -0.95 + 1.25 * along), right, out * 0.24);
          const v = addScaled(addScaled(scale(s.pose.velocity, 0.42), right, out * reach * (0.62 + 0.3 * along)), s.pose.normal, reach * (0.86 - 0.38 * along));
          const kind = this.random();
          if (kind < 0.05) this.emit(from, scale(v, 0.82), 1.1, 0.34 + 0.42 * dig, 1.5);
          else if (kind < 0.22) this.emit(from, v, 0.8, 0.055 + 0.03 * dig, 0.6);
          else this.emit(from, v, 1.15, 0.021 + 0.016 * this.random(), 1.2);
          continue;
        }
        if (this.random() < drop) {
          // Down the face: both rails and the nose part the water.
          const side = this.random() < 0.5 ? 1 : -1, reach = (2.5 + 5 * drop) * (0.4 + 0.7 * this.random());
          const from = addScaled(addScaled(s.pose.position, s.pose.forward, 0.6 * this.random()), right, side * 0.22);
          this.emit(from, addScaled(addScaled(scale(s.pose.velocity, 0.6), right, side * reach), s.pose.normal, reach * 0.6), 0.9, this.random() < 0.2 ? 0.1 : 0.028, 0.8);
          continue;
        }
        // Leaning right digs the right rail and throws water out to the left.
        const from = addScaled(addScaled(s.pose.position, s.pose.forward, -0.7 + this.random() * 0.7), right, 0.2 * Math.sign(lean));
        const power = (1.5 + 5 * Math.abs(lean)) * (0.35 + 0.9 * this.random());
        const v = addScaled(addScaled(scale(s.pose.velocity, 0.5), right, -Math.sign(lean) * power * 0.7), s.pose.normal, power * 0.75);
        this.emit(from, v, 1.3, 0.024, 0.65);
      }
    } else if (s.mode === 'paddle' && s.speed > 2.5) {
      // The nose parts the water.
      this.owed += 26 * (s.speed - 2.5) * dt;
      while (this.owed >= 1) {
        this.owed--;
        const side = this.random() < 0.5 ? 1 : -1, right = cross(s.pose.forward, s.pose.normal);
        this.emit(addScaled(addScaled(s.pose.position, s.pose.forward, 0.75), right, side * 0.2), addScaled(addScaled(scale(s.pose.velocity, 0.7), right, side * 0.9), v3(0, 1), 0.7), 0.5, 0.017, 0.4);
      }
    }
    const hand = s.waterHand;
    // Fingers cutting the water throw a thin fan.
    if (hand) for (let i = 0; i < 2; i++) this.emit(hand, addScaled(scale(s.pose.velocity, 0.55), s.pose.normal, 0.8 + 2.4 * this.random()), 1.1, i ? 0.018 : 0.028, 0.4);
    if (s.ragdoll || s.surface.white > 0.5) {
      // White water boils around whoever is in it.
      this.owed += (s.ragdoll ? 420 : 170) * dt;
      while (this.owed >= 1) {
        this.owed--;
        const p = s.pose.position, x = p.x + (this.random() - 0.5) * 3.4, z = p.z + (this.random() - 0.5) * 3.4, y = Math.max(p.y, sea.heightAt(x, z));
        const v = v3(s.pose.velocity.x * 0.8, Math.max(0, s.pose.velocity.y) * 0.8 + 2.3, s.pose.velocity.z * 0.8);
        this.emit(v3(x, y, z), v, 2, this.random() < 0.2 ? 0.5 : 0.035, 0.8);
      }
    }
  }

  /** Lets everything fly on. */
  advance(dt: number): void {
    if (!this.flying) return;
    this.flying = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.age[i] >= this.life[i]) continue;
      this.flying++;
      this.age[i] += dt;
      const mist = this.size[i] > MIST, drag = (mist ? 1.9 : 0.6) * dt;
      this.v[i * 3] += (this.windX - this.v[i * 3]) * drag;
      this.v[i * 3 + 1] += -this.v[i * 3 + 1] * drag - (mist ? 0.28 : 1) * GRAVITY * dt;
      this.v[i * 3 + 2] += (this.windZ - this.v[i * 3 + 2]) * drag;
      this.x[i] += this.v[i * 3] * dt;
      this.y[i] += this.v[i * 3 + 1] * dt;
      this.z[i] += this.v[i * 3 + 2] * dt;
    }
  }

  /** `sun` is the share of sunlight at the player, 0 in the shadow of the wave. */
  update(sun: number, water: { position: Vec3; normal: Vec3 }): void {
    const { position: w, normal: up } = water;
    (this.mesh.material.uniforms.uWater.value as THREE.Vector4).set(up.x, up.y, up.z, w.x * up.x + w.y * up.y + w.z * up.z);
    this.mesh.material.uniforms.uSunShare.value = 0.25 + 0.75 * sun;
    const g = this.mesh.geometry, place = g.attributes.aPlace as THREE.InstancedBufferAttribute, move = g.attributes.aMove as THREE.InstancedBufferAttribute;
    let n = 0;
    for (let i = 0; this.flying && i < this.count; i++) {
      const k = this.age[i] / this.life[i];
      if (k >= 1) continue;
      const mist = this.size[i] > MIST;
      place.setXYZW(n, this.x[i], this.y[i], this.z[i], this.size[i] * (1 + k * (mist ? 2.6 : this.size[i] > 0.045 ? 0.6 : 0.2)));
      move.setXYZW(n++, this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2], (mist ? 0.21 : this.size[i] > 0.045 ? 0.6 : 0.95) * Math.min(1, k * 14 + 0.3) * (1 - k) ** (!mist && this.size[i] > 0.045 ? 2.8 : 2));
    }
    g.instanceCount = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    for (const a of [place, move]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4);
      a.needsUpdate = true;
    }
  }
}
