import * as THREE from 'three';
import type { WaveField, WaveState } from '../ocean/waveField';
import type { SkyUniforms } from '../world/sky';
import type { SurferController } from './controller';

const POINTS = 150;
const SPACING = 0.04; // seconds between points
const LIFE = POINTS * SPACING;
/** Vertices across the trail, so that it bends with the hollow face. */
export const ACROSS = 5;

/**
 * Foam line behind the board. Points are stored as rest coordinates, i.e. bits
 * of water, so the trail is lifted and stretched by the wave like real foam.
 */
export class Wake {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly x = new Float64Array(POINTS);
  private readonly q = new Float64Array(POINTS);
  private readonly time = new Float64Array(POINTS).fill(-1e9);
  private readonly strength = new Float32Array(POINTS);
  private head = 0;
  private last = -1e9;
  /** Seconds of foam since the ride began; lets a new trail fade in. */
  private started = 0;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly normal = new THREE.Vector3(0, 1, 0);

  constructor(noise: THREE.Texture, sky: SkyUniforms) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * ACROSS * 3), 3));
    g.setAttribute('aInfo', new THREE.BufferAttribute(new Float32Array(POINTS * ACROSS * 4), 4));
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) {
      for (let k = 0; k < ACROSS - 1; k++) {
        const a = i * ACROSS + k, b = a + ACROSS;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    g.setIndex(index);
    const material = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noise }, uSunColor: sky.uSunColor, uSunShare: { value: 1 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aInfo; // side, age 0..1, strength, distance
        varying vec4 vInfo;
        void main() { vInfo = aInfo; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec4 vInfo;
        uniform sampler2D uNoise;
        uniform vec3 uSunColor;
        uniform float uSunShare;
        void main() {
          float age = vInfo.y;
          float n = texture2D(uNoise, vec2(vInfo.x * 0.1, vInfo.w * 0.045)).b * 0.45 + texture2D(uNoise, vec2(vInfo.x * 0.16, vInfo.w * 0.1)).a * 0.25
            + texture2D(uNoise, vec2(vInfo.x * 0.33, vInfo.w * 0.21)).b * 0.3;
          float edge = abs(vInfo.x) + 0.55 * (texture2D(uNoise, vec2(vInfo.x * 0.05, vInfo.w * 0.13)).b - 0.4);
          float rails = mix(1.0, smoothstep(0.05, 0.7, edge), smoothstep(0.0, 0.15, age));
          float a = smoothstep(0.24 + age * 0.4, 0.56 + age * 0.4, n + 0.22 * rails) * rails;
          a *= smoothstep(1.0, 0.72, edge) * smoothstep(1.0, 0.85, abs(vInfo.x)) * (1.0 - age) * vInfo.z;
          vec3 light = uSunColor * (0.3 + 0.75 * uSunShare) + vec3(0.12, 0.18, 0.26);
          gl_FragColor = vec4(light * (0.62 + 0.55 * n), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Forgets the trail, for a jump to another place. */
  clear(): void {
    this.time.fill(-1e9);
    this.last = -1e9;
    this.started = 0;
  }

  /** Call once per physics step. */
  record(surfer: SurferController, t: number): void {
    if (t < this.last) this.time.fill(-1e9); // time was moved back
    else if (t - this.last < SPACING) return;
    this.last = t;
    this.started = surfer.mode === 'ride' ? Math.min(2, this.started + SPACING * 2.2) : 0;
    this.head = (this.head + 1) % POINTS;
    this.x[this.head] = surfer.x;
    this.q[this.head] = surfer.q;
    this.time[this.head] = t;
    this.strength[this.head] =
      surfer.mode === 'ride' ? Math.min(1, this.started) * Math.min(1, surfer.speed / 16) * (0.65 + 0.35 * Math.abs(surfer.pose.lean)) : 0;
  }

  update(field: WaveField, t: number, originX: number, sun: number): void {
    this.mesh.material.uniforms.uSunShare.value = sun;
    const position = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const info = this.mesh.geometry.attributes.aInfo as THREE.BufferAttribute;
    const wave = {} as WaveState;
    const p = { x: 0, y: 0, z: 0 };
    let run = 0;
    for (let i = 0; i < POINTS; i++) {
      const k = (this.head - i + POINTS) % POINTS;
      const newer = (k + 1) % POINTS;
      const older = (k - 1 + POINTS) % POINTS;
      const a = i === 0 ? k : newer;
      const b = i === POINTS - 1 ? k : older;
      let dx = this.x[a] - this.x[b], dq = this.q[a] - this.q[b];
      const len = Math.hypot(dx, dq);
      // A respawn leaves a gap: hide the pieces on both sides of it.
      const broken = len > 8 || len < 1e-4;
      dx /= len || 1;
      dq /= len || 1;
      const age = (t - this.time[k]) / LIFE;
      const width = 0.18 + 1.5 * Math.sqrt(Math.max(0, Math.min(1, age)));
      const strength = broken || age >= 1 ? 0 : this.strength[k];
      if (i > 0 && !broken) run += Math.min(4, Math.hypot(this.x[k] - this.x[newer], this.q[k] - this.q[newer]));
      for (let side = 0; side < ACROSS; side++) {
        const s = (side / (ACROSS - 1)) * 2 - 1;
        if (strength > 0) {
          const x = this.x[k] - dq * width * s;
          const q = this.q[k] + dx * width * s;
          field.wave(field.waveIndexAt(q, t), t, wave);
          field.displace(x, q, t, wave, p);
          position.setXYZ(i * ACROSS + side, p.x - originX, p.y, p.z);
        }
        info.setXYZW(i * ACROSS + side, s, Math.max(0, Math.min(1, age)), strength, run);
      }
    }
    this.lift(position, info);
    // Points without foam sit on the nearest foam, so no strip is drawn across the gap.
    for (let i = 0; i < POINTS; i++) {
      if (info.getZ(i * ACROSS) > 0) continue;
      const from = i + 1 < POINTS && info.getZ((i + 1) * ACROSS) > 0 ? i + 1 : i - 1;
      for (let side = 0; side < ACROSS && from >= 0; side++) position.copyAt(i * ACROSS + side, position, from * ACROSS + side);
    }
    position.needsUpdate = true;
    info.needsUpdate = true;
  }
  /** Raises the foam off the water along the surface normal; up alone does nothing on a wall. */
  private lift(position: THREE.BufferAttribute, info: THREE.BufferAttribute): void {
    const { a, b, c } = this;
    let last = -1;
    for (let i = 0; i < POINTS; i++) {
      if (info.getZ(i * ACROSS) <= 0) continue;
      // Across the trail and along it to the next older point, still in place.
      const next = i + 1 < POINTS && info.getZ((i + 1) * ACROSS) > 0 ? i + 1 : last;
      if (next > i) {
        a.fromBufferAttribute(position, i * ACROSS + ACROSS - 1).sub(b.fromBufferAttribute(position, i * ACROSS));
        c.fromBufferAttribute(position, i * ACROSS + 2).sub(b.fromBufferAttribute(position, next * ACROSS + 2));
        this.normal.crossVectors(a, c).normalize();
        last = next;
      }
      for (let side = 0; side < ACROSS; side++) {
        const k = i * ACROSS + side;
        position.setXYZ(k, position.getX(k) + this.normal.x * 0.09, position.getY(k) + this.normal.y * 0.09, position.getZ(k) + this.normal.z * 0.09);
      }
    }
  }
}
