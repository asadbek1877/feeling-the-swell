import * as THREE from 'three';
import { createRandom } from '../core/random';
import type { OceanMesh } from '../ocean/oceanMesh';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import { SURFACE_DEFINES } from '../ocean/oceanUniforms';
import surface from '../ocean/shaders/surface.glsl?raw';
import type { Wave } from '../ocean/waveSpawner';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';
import { KEEP_CLEAR, SPRITE_FRAGMENT, SPRITE_GLSL, spriteGeometry } from './sprite';

const SLOTS = 8, COUNT = SLOTS * 800;

/**
 * Spindrift torn off the crests, spray where the lip lands and the boil over
 * white water, on the eight waves that matter most to the camera. It lives on the
 * graphics card: every sprite works out from the time where on its wave it was born.
 */
export class Mist {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly rider = { value: new THREE.Vector3() };
  private readonly slots: (Wave | null)[] = Array.from({ length: SLOTS }, () => null);
  private readonly rows: THREE.Vector2[] = Array.from({ length: SLOTS }, () => new THREE.Vector2(-1, 0));

  constructor(ocean: OceanMesh, sky: SkyUniforms, noise: THREE.Texture) {
    const g = spriteGeometry(), random = createRandom(4242);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT * 4 }, random), 4));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...ocean.uniforms, ...sky, uNoise: { value: noise }, uEye: ocean.shared.uEye, uWind: ocean.shared.uWind, uSlots: { value: this.rows }, uRider: this.rider },
      transparent: true,
      depthWrite: false,
      vertexShader: SURFACE_DEFINES + surface + SPRITE_GLSL + KEEP_CLEAR + /* glsl */ `
        attribute vec4 aSeed;
        uniform vec3 uEye;
        uniform float uWind;
        uniform vec2 uSlots[${SLOTS}]; // row in the table of waves, how much of the wave is shown
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vec2 slot = uSlots[gl_InstanceID % ${SLOTS}];
          if (slot.x < 0.0) return;
          Wave w = readWave(int(slot.x));
          float life = 1.5 + 1.7 * aSeed.x, turn = uSeaTime / life + aSeed.y * 7.0, k = fract(turn), age = k * life;
          float n = mod(floor(turn), 512.0) + aSeed.z * 97.0;
          float r1 = hash(n), r2 = hash(n + 1.7), r3 = hash(n + 3.1), r4 = hash(n + 5.3);
          // Kinds: 0 spindrift, 1 impact of the lip, 2 boil over the white water.
          // 3 what the wind tears off tall crests that have not broken yet.
          int kind = aSeed.x < 0.42 ? 0 : aSeed.x < 0.6 ? 1 : aSeed.x < 0.78 ? 2 : 3;
          float s, xi, d = 0.0;
          if (kind == 3) {
            s = (r1 * 2.0 - 1.0) * w.halfWidth * 0.8;
            xi = mix(-0.2, 0.08, r2);
            // It comes in gusts: whole stretches of the crest smoke at once.
            float gust = sin(s * 0.03 + uSeaTime * 0.35 + w.phase * 3.0) + 0.6 * sin(s * 0.083 - uSeaTime * 0.5);
            if (gust < 0.7 - 0.75 * uWind) return;
          } else {
          d = kind == 0 ? mix(4.5, -4.2, pow(r1, 0.7)) : kind == 1 ? mix(-2.4, -5.5, r1) : -4.5 - 24.0 * r1 * r1;
          xi = kind == 0 ? mix(-0.05, 0.3, r2) : kind == 1 ? mix(1.0, 1.75, r2) : mix(-0.2, 1.6, r2);
          // Where along the crest that is; the place stays put while the break runs on.
          float born = w.since - age, side = r4 < 0.5 ? -1.0 : 1.0, peel = side < 0.0 ? w.peel.x : w.peel.y, reach = side < 0.0 ? w.reach.x : w.reach.y;
          float rounding = 1.2 * w.H, R = d * w.H + rounding + peel * born;
          if (born < 0.0 || R < rounding || R - rounding > reach) return;
          s = w.peak + side * sqrt(R * R - rounding * rounding);
          }
          float u = xi * w.H + w.bend * s * s + w.wobble * sin(s * 0.017 + w.phase);
          vec2 crest = vec2(w.dir.y, -w.dir.x), rest = w.at + w.dir * u + crest * s;
          vec3 p = surfaceAt(rest, 1.0).p;
          float grow = w.amp / w.H * envelope(w, s), force = sqrt(w.H / 6.0), power = (0.5 + r3) * force;
          // Air holds the drops back while the wave runs away from under them. x = along the crest, z = with the wave.
          vec3 drift = kind == 3 ? vec3(0.8 * (r4 * 2.0 - 1.0), 2.4 * power - 0.7 * age, -(2.6 + 2.6 * uWind) * power - 1.4 * age) * age
            : kind == 0 ? vec3(1.2 * (r4 * 2.0 - 1.0), 3.4 * power - 0.55 * age, -(3.4 + 1.6 * uWind) * power - 1.2 * age) * age
            : kind == 1 ? vec3(3.0 * (r3 - 0.5), 8.5 * power - 3.6 * age, 3.4 * power - 2.0 * age) * age
            : vec3(1.5 * (r3 - 0.5), 3.2 * power - 1.3 * age, -2.0 * power) * age;
          p += vec3(crest.x, 0.0, crest.y) * drift.x + vec3(0.0, drift.y, 0.0) + vec3(w.dir.x, 0.0, w.dir.y) * drift.z;
          float size = (kind == 3 ? mix(0.35, 3.0, sqrt(k)) : kind == 0 ? mix(0.6, 4.4, sqrt(k)) : kind == 1 ? mix(0.9, 4.2, sqrt(k)) : mix(0.9, 3.4, sqrt(k))) * (0.6 + 0.8 * r2) * clamp(force, 0.35, 1.5);
          float fade = smoothstep(0.0, 0.12, k) * pow(1.0 - k, 1.4);
          float strength = kind == 3 ? (0.07 + 0.13 * uWind) * smoothstep(2.6, 6.0, w.H) : kind == 0 ? (0.3 * smoothstep(5.0, 0.0, d) + 0.05) * (0.6 + 0.4 * uWind) : kind == 1 ? 0.5 : 0.24;
          float dist = length(uEye - p);
          // Never a sprite in the face of the camera, none where it would be a dot.
          float a = strength * fade * slot.y * smoothstep(0.3, 0.8, grow) * smoothstep(0.6, 2.0, w.H) * smoothstep(2.5, 10.0, dist) * smoothstep(2600.0, 1600.0, dist) * keepClear(p, uEye, size);
          if (a < 0.004) return;
          float c = cos(r3 * 6.28), e = sin(r3 * 6.28);
          vCorner = mat2(c, e, -e, c) * position.xy;
          vLook = vec4(a, r1, r2, kind == 0 ? 1.0 : kind == 1 ? 0.7 : 0.9);
          vToEye = uEye - p;
          vAbove = 1.0;
          vFine = 0.0;
          vec4 view = viewMatrix * vec4(p, 1.0);
          view.xy += vCorner * size;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: SKY_GLSL + SPRITE_GLSL + SPRITE_FRAGMENT,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** `share` of the sprites to draw, from the quality preset. */
  setShare(share: number): void {
    this.mesh.geometry.instanceCount = Math.min(COUNT, SLOTS * Math.round((COUNT / SLOTS) * 0.72 * share));
  }

  update(sea: OceanSimulation, eye: Vec3, seconds: number): void {
    const { states } = sea.waves;
    // Which waves matter changes slowly; where they are in the table is looked up for each picture.
    if ((this.age += seconds) > 0.1 || seconds === 0) {
      this.age = 0;
      this.choose(sea, eye);
    }
    this.slots.forEach((w, k) => {
      const row = this.rows[k];
      row.x = w ? states.findIndex((s) => s.wave === w) : -1;
      row.y = Math.min(1, row.y + 1.8 * seconds);
    });
  }
  private age = 1;

  private choose(sea: OceanSimulation, eye: Vec3): void {
    const { states } = sea.waves;
    const worth = (i: number) => {
      const s = states[i], w = s.wave;
      if (s.amp < 0.5) return 0;
      const whole = s.since < 0 || w.reachLeft <= 0;
      if (whole && s.amp < 2.6) return 0;
      const dx = eye.x - s.x, dz = eye.z - s.z, along = Math.max(0, Math.abs(dx * w.dirZ - dz * w.dirX) - (whole ? w.halfWidth * 0.7 : Math.max(w.reachLeft, w.reachRight)));
      return (whole ? 0.6 : 1) * s.amp ** 1.2 / (40 + Math.hypot(along, dx * w.dirX + dz * w.dirZ));
    };
    const order = states.map((_, i) => i).filter((i) => worth(i) > 0).sort((a, b) => worth(b) - worth(a)).slice(0, SLOTS);
    // A wave keeps its slot, otherwise its mist would jump.
    this.slots.forEach((w, k) => {
      if (w && !order.some((i) => states[i].wave === w)) this.slots[k] = null;
    });
    for (const i of order) if (!this.slots.includes(states[i].wave)) {
      const free = this.slots.indexOf(null);
      if (free >= 0) {
        this.slots[free] = states[i].wave;
        this.rows[free].y = 0;
      }
    }
    this.mesh.visible = order.length > 0;
  }
}
