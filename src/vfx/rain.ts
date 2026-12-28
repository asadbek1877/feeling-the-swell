import * as THREE from 'three';
import { createRandom } from '../core/random';
import type { SkyUniforms } from '../world/sky';

const COUNT = 2600;

/** Rain of a storm: streaks that fall through a box which moves with the camera. All on the graphics card. */
export class Rain {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** 0..1 */
  amount = 0;

  constructor(sky: SkyUniforms, eye: THREE.IUniform<THREE.Vector3>) {
    const g = new THREE.InstancedBufferGeometry(), random = createRandom(909);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT * 4 }, random), 4));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uSkyLight: sky.uSkyLight, uSunColor: sky.uSunColor, uEye: eye, uTime: { value: 0 }, uFall: { value: new THREE.Vector3(0, -16, 0) }, uAmount: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform vec3 uEye, uFall;
        uniform float uTime;
        varying vec2 vAt;
        varying float vFade;
        void main() {
          const vec3 BOX = vec3(34.0, 22.0, 34.0);
          vec3 v = uFall * (0.85 + 0.3 * aSeed.w);
          vec3 p = mod(aSeed.xyz * BOX + v * uTime - uEye, BOX) - BOX * 0.5 + uEye;
          vec3 along = normalize(v), side = normalize(cross(along, p - uEye));
          float far = distance(p, uEye);
          p += along * position.y * 0.75 + side * position.x * (0.0035 + 0.0007 * far);
          vAt = position.xy;
          vFade = smoothstep(2.0, 5.0, far) * smoothstep(17.0, 9.0, far) * smoothstep(-0.2, 0.6, p.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        varying float vFade;
        uniform vec3 uSkyLight, uSunColor;
        uniform float uAmount;
        void main() {
          float a = (1.0 - abs(vAt.x)) * smoothstep(0.0, 0.3, vAt.y) * smoothstep(1.0, 0.7, vAt.y) * vFade;
          gl_FragColor = vec4(uSkyLight * 1.7 + uSunColor * 0.4, a * (0.2 + 0.16 * uAmount));
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  update(t: number, windX: number, windZ: number, share: number, hidden: boolean): void {
    const n = Math.round(COUNT * this.amount * Math.min(1, share));
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0 && !hidden;
    const u = this.mesh.material.uniforms;
    // The box is as large as the fall repeats, so a time that wraps round does no harm to a pure function of it.
    u.uTime.value = t % 1000;
    u.uAmount.value = this.amount;
    (u.uFall.value as THREE.Vector3).set(windX * 1.1, -17, windZ * 1.1);
  }
}
