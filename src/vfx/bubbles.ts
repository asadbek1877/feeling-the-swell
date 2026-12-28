import * as THREE from 'three';
import { createRandom } from '../core/random';
import type { OceanSimulation } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import type { SkyUniforms } from '../world/sky';
import { spriteGeometry } from './sprite';

const COUNT = 900, MOTES = 420;
/** Side of the box around the camera that is filled with drifting specks. */
const BOX = 14;

/** What can be seen under water: bubbles of air that was pulled down, and specks that show the depth. */
export class Bubbles {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly data = new Float32Array(COUNT * 8); // position, size, velocity, age
  /** Level of the water above each cloud; it is asked for now and then, because it costs time. */
  private readonly top = new Float32Array(COUNT);
  private turn = 0;
  private next = 0;
  private owed = 0;
  private readonly random = createRandom(5151);

  constructor(sky: SkyUniforms) {
    const g = spriteGeometry(), at = new Float32Array((COUNT + MOTES) * 4), look = new Float32Array((COUNT + MOTES) * 3);
    for (let i = COUNT; i < COUNT + MOTES; i++) at.set([this.random() * BOX, this.random() * BOX, this.random() * BOX, 0.004 + 0.008 * this.random()], i * 4);
    for (let i = 0; i < COUNT; i++) this.data[i * 8 + 7] = 99;
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...sky, uEye: { value: new THREE.Vector3() }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aAt;
        attribute vec3 aLook; // opacity, 1 = cloud of fine bubbles, level of the water above it
        uniform vec3 uEye;
        uniform float uTime;
        varying vec2 vCorner;
        varying vec3 vLook;
        varying float vBelow; // how far under the water
        void main() {
          vec3 p = aAt.xyz;
          bool mote = gl_InstanceID >= ${COUNT};
          if (mote) {
            p += vec3(sin(uTime * 0.2 + p.y), 0.4 * sin(uTime * 0.13 + p.x), cos(uTime * 0.17 + p.z)) * 0.4;
            p = uEye + mod(p - uEye, ${BOX}.0) - ${BOX / 2}.0;
          }
          vec4 view = viewMatrix * vec4(p, 1.0);
          view.xy += position.xy * aAt.w;
          vBelow = aLook.z - p.y - (vec4(position.xy * aAt.w, 0.0, 0.0) * viewMatrix).y;
          float d = -view.z;
          vCorner = position.xy;
          vLook = vec3((mote ? 0.35 * smoothstep(${BOX / 2}.0, 3.0, d) : aLook.x) * smoothstep(0.15, 0.7, d) * exp(-d * 0.06), aLook.y, p.y);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vCorner;
        varying vec3 vLook;
        varying float vBelow;
        uniform vec3 uSunColor, uSkyLight;
        void main() {
          float r = length(vCorner);
          if (r > 1.0) discard;
          // A bubble is a bright rim with a spark; a cloud is soft.
          float ring = smoothstep(0.55, 0.92, r) * smoothstep(1.0, 0.94, r) + 0.18 + smoothstep(0.35, 0.0, length(vCorner - vec2(-0.3, 0.45)));
          float a = vLook.x * mix(ring, (1.0 - r) * (1.0 - r) * 0.3 * smoothstep(0.1, 0.95, vBelow), vLook.y);
          vec3 c = (uSunColor * 0.8 + uSkyLight) * vec3(0.5, 0.95, 0.95) * exp(min(vLook.z, 0.0) * 0.12);
          gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number): void {
    this.data.set([x, y, z, size, vx, vy, vz, 0], this.next * 8);
    this.top[this.next] = NaN;
    this.next = (this.next + 1) % COUNT;
  }

  /** Call once per physics step. */
  step(s: PlayerController, dt: number): void {
    const under = s.mode === 'dive' ? Math.min(1, s.depth) : s.mode === 'wipeout' && s.sunk > 0.2 ? 1 : 0;
    if (under > 0.2) {
      const wild = s.mode === 'wipeout' ? 1 : Math.min(1, s.surface.white + 0.15), p = s.pose.position, v = s.pose.velocity, r = () => this.random() - 0.5;
      this.owed += (150 + 330 * wild + 26 * s.speed) * dt;
      while (this.owed >= 1) {
        this.owed--;
        // Few clouds only: they write no depth, so many of them would paint the rider white. `Post.murk` hides the rest.
        const cloud = this.random() < 0.014, w = 0.9 + 2.2 * wild;
        this.emit(p.x + r() * w, p.y + r() * w * 0.7 + 0.2, p.z + r() * w, v.x * 0.35 + r() * 2.4 * wild, 0.2 + r() * wild * 2, v.z * 0.35 + r() * 2.4 * wild, cloud ? 0.3 + 0.5 * this.random() : 0.008 + 0.034 * this.random() ** 2);
      }
    }
    for (let i = 0; i < COUNT; i++) {
      const o = i * 8, d = this.data;
      if (d[o + 7] > 3) continue;
      d[o + 7] += dt;
      const slow = Math.exp(-2.2 * dt), wobble = d[o + 7] * 9 + i;
      d[o + 4] *= slow;
      d[o + 6] *= slow;
      d[o + 5] += (0.45 + 7 * Math.min(0.03, d[o + 3]) - d[o + 5]) * 2.5 * dt;
      d[o] += (d[o + 4] + 0.12 * Math.sin(wobble)) * dt;
      d[o + 1] += d[o + 5] * dt;
      d[o + 2] += (d[o + 6] + 0.12 * Math.cos(wobble * 0.8)) * dt;
    }
  }

  update(sea: OceanSimulation, eye: THREE.Vector3, submerged: boolean, t: number): void {
    this.mesh.visible = submerged;
    if (!submerged) return;
    const u = this.mesh.material.uniforms, at = this.mesh.geometry.attributes.aAt as THREE.InstancedBufferAttribute, look = this.mesh.geometry.attributes.aLook as THREE.InstancedBufferAttribute, d = this.data;
    u.uEye.value.copy(eye);
    u.uTime.value = t;
    const top = sea.heightAt(eye.x, eye.z);
    this.turn = (this.turn + 1) % 12;
    for (let i = 0; i < COUNT; i++) {
      const o = i * 8, age = d[o + 7], cloud = d[o + 3] > 0.1 ? 1 : 0;
      const a = age > 3 || d[o + 1] > top ? 0 : Math.min(1, age * 8) * Math.min(1, (3 - age) * 1.5);
      if (cloud && a > 0 && (i % 12 === this.turn || Number.isNaN(this.top[i]))) this.top[i] = sea.heightAt(d[o], d[o + 2]);
      at.setXYZW(i, d[o], d[o + 1], d[o + 2], a > 0 ? d[o + 3] * (1 + cloud * age * 0.8) : 0);
      look.setXYZ(i, a, cloud, this.top[i]);
    }
    at.needsUpdate = look.needsUpdate = true;
  }
}
