import * as THREE from 'three';

/** Shared look of all airborne water: soft, lumpy, glowing when the sun is behind it. */
export const SPRITE_GLSL = /* glsl */ `
  varying vec2 vCorner;
  varying vec4 vLook; // opacity, noise offset x, noise offset y, share of sunlight
  varying vec3 vToEye;`;

export const SPRITE_FRAGMENT = /* glsl */ `
  uniform sampler2D uNoise;
  void main() {
    float r = dot(vCorner, vCorner);
    if (r > 1.0) discard;
    float lump = texture2D(uNoise, vCorner * 0.11 + vLook.yz).b * 0.65 + texture2D(uNoise, vCorner * 0.31 + vLook.zy).b * 0.35;
    float a = vLook.x * smoothstep(0.0, 0.7, (1.0 - r) * (0.35 + 1.5 * lump) - 0.22);
    if (a < 0.004) discard;
    float glow = pow(max(dot(normalize(-vToEye), uSunDir), 0.0), 5.0);
    vec3 light = uSunColor * (0.85 + 1.0 * glow + 0.3 * vCorner.y) * vLook.w + vec3(0.32, 0.42, 0.56) * (0.8 + 0.2 * vCorner.y);
    gl_FragColor = vec4(light * (0.72 + 0.4 * lump), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Quad that is drawn once per instance. */
export function spriteGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
