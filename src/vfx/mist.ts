import * as THREE from 'three';
import { createRandom } from '../core/random';
import type { OceanMesh } from '../ocean/oceanMesh';
import surface from '../ocean/shaders/surface.glsl?raw';
import { SURFACE_DEFINES } from '../ocean/surfaceUniforms';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';
import { SPRITE_FRAGMENT, SPRITE_GLSL, spriteGeometry } from './sprite';

const COUNT = 2400;

/**
 * Spindrift torn off the crests, spray where the lip lands and the boil over
 * white water. It lives entirely on the graphics card: every sprite works out
 * from the time where on which wave it was born.
 */
export class Mist {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  constructor(ocean: OceanMesh, sky: SkyUniforms, noise: THREE.Texture) {
    const g = spriteGeometry();
    const random = createRandom(4242);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT * 4 }, random), 4));
    const shared = ocean.mesh.material.uniforms;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...ocean.uniforms,
        ...sky,
        uNoise: { value: noise },
        uTime: shared.uTime,
        uEye: shared.uEye,
        uPeel: { value: 1 },
        uPeakSpacing: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: SURFACE_DEFINES + surface + SPRITE_GLSL + /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform vec3 uEye;
        uniform float uPeel; // wave heights per second
        uniform float uPeakSpacing;
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float life = 1.5 + 1.7 * aSeed.x;
          float turn = uTime / life + aSeed.y * 7.0;
          float k = fract(turn);
          float age = k * life;
          float n = mod(floor(turn), 512.0) + aSeed.z * 97.0;
          float r1 = hash(n), r2 = hash(n + 1.7), r3 = hash(n + 3.1), r4 = hash(n + 5.3);
          int block = 3 + int(floor(aSeed.w * 3.999));
          vec4 wa = uWaveA[block];
          vec4 wb = uWaveB[block];
          // Kinds: 0 spindrift, 1 impact of the lip, 2 boil over the white water.
          int kind = aSeed.x < 0.62 ? 0 : aSeed.x < 0.78 ? 1 : 2;
          float d = kind == 0 ? mix(4.5, -4.2, pow(r1, 0.7)) : kind == 1 ? mix(-2.6, -5.5, r1) : -4.5 - 26.0 * r1 * r1;
          float xi = kind == 0 ? mix(-0.05, 0.34, r2) : kind == 1 ? mix(1.0, 1.7, r2) : mix(-0.2, 1.5, r2);
          // The place stays put while the break runs on along the crest.
          float now = d - age * uPeel;
          float side = r4 < 0.5 ? -1.0 : 1.0;
          float x = wa.y + side * (wa.z + now * uWaveHeight);
          x -= uPeakSpacing * floor(x / uPeakSpacing + 0.5);
          float alive = step(0.0, wa.z + now * uWaveHeight) * step(abs(wa.z + now * uWaveHeight), uPeakSpacing * 0.5);
          float wobble = uCrestWobble * sin(x * 0.017 + wb.x);
          vec3 p = displace(x, xi * uWaveHeight + wobble, wa, wb);
          float power = 0.5 + r3;
          // Air holds the drops back while the wave runs away from under them.
          vec3 drift = kind == 0 ? vec3(1.2 * (r4 - 0.5), 3.4 * power - 0.55 * age, -4.6 * power - 1.2 * age) * age
            : kind == 1 ? vec3(3.0 * (r4 - 0.5), 8.0 * power - 3.6 * age, 3.4 * power - 2.0 * age) * age
            : vec3(1.5 * (r4 - 0.5), 3.0 * power - 1.3 * age, -2.0 * power) * age;
          p += drift;
          float size = (kind == 0 ? mix(0.7, 4.6, sqrt(k)) : kind == 1 ? mix(0.9, 3.8, sqrt(k)) : mix(1.0, 3.2, sqrt(k))) * (0.6 + 0.8 * r2);
          float fade = smoothstep(0.0, 0.12, k) * pow(1.0 - k, 1.4);
          float strength = kind == 0 ? 0.5 * smoothstep(5.0, 0.0, d) + 0.12 : kind == 1 ? 0.55 : 0.32;
          float dist = length(uEye - p);
          // Never a sprite in the face of the camera, none where it would be a dot.
          float a = strength * fade * alive * smoothstep(0.25, 0.8, wa.w) * smoothstep(3.0, 11.0, dist) * smoothstep(900.0, 500.0, dist);
          vCorner = position.xy;
          vLook = vec4(a, r1, r2, kind == 0 ? 1.0 : kind == 1 ? 0.5 : 0.9);
          vToEye = uEye - p;
          float c = cos(r3 * 6.28), s = sin(r3 * 6.28);
          vec4 view = viewMatrix * vec4(p, 1.0);
          view.xy += mat2(c, s, -s, c) * position.xy * size;
          vCorner = mat2(c, s, -s, c) * position.xy;
          gl_Position = a < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * view;
        }`,
      fragmentShader: SKY_GLSL + SPRITE_GLSL + SPRITE_FRAGMENT,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** `share` of the sprites to draw, from the quality preset. */
  setShare(share: number): void {
    this.mesh.geometry.instanceCount = Math.min(COUNT, Math.round((COUNT / 1.5) * share));
  }

  update(peelSpeed: number, waveHeight: number, peakSpacing: number): void {
    this.mesh.material.uniforms.uPeel.value = peelSpeed / waveHeight;
    this.mesh.material.uniforms.uPeakSpacing.value = peakSpacing;
  }
}
