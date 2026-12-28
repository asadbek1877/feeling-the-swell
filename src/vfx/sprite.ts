import * as THREE from 'three';

/** Shared look of all airborne water: soft, lumpy, glowing when the sun is behind it. */
export const SPRITE_GLSL = /* glsl */ `
  varying vec2 vCorner;
  varying vec4 vLook; // opacity, noise offset x, noise offset y, share of sunlight
  varying vec3 vToEye;
  varying float vFine;  // 1 = a single drop, 0 = a cloud of them
  varying float vAbove; // height over the water in sizes of the sprite; keeps the edge soft where it dips in`;

export const SPRITE_FRAGMENT = /* glsl */ `
  uniform sampler2D uNoise;
  void main() {
    float r = dot(vCorner, vCorner);
    if (r > 1.0) discard;
    float lump = texture2D(uNoise, vCorner * 0.11 + vLook.yz).b * 0.65 + texture2D(uNoise, vCorner * 0.31 + vLook.zy).b * 0.35;
    float a = vLook.x * mix(smoothstep(0.0, 0.7, (1.0 - r) * (0.12 + 1.9 * lump) - 0.24), smoothstep(1.0, 0.72, r) * (0.55 + 0.45 * r), vFine) * smoothstep(0.0, 0.7, vAbove);
    if (a < 0.004) discard;
    float toSun = max(dot(normalize(-vToEye), uSunDir), 0.0);
    vec3 light = uSunColor * (1.05 + 1.9 * pow(toSun, 5.0) + 0.35 * vCorner.y) * vLook.w + uSkyLight * (0.95 + 0.2 * vCorner.y) + vec3(0.01, 0.3, 0.42) * uLiving * smoothstep(0.35, 0.75, lump) * vLook.w;
    light *= 0.72 + 0.4 * lump;
    vec3 look = normalize(-vToEye);
    if (vFine > 0.01) {
      // A drop is a small lens: it shows the sky upside down, dark at its rim, with the sun as a spark in it.
      vec3 across = normalize(vec3(-look.z, 0.0, look.x)), up = cross(across, look);
      vec3 through = normalize(look * 0.75 - across * vCorner.x - up * vCorner.y);
      vec3 clear = mix(uSkyLight * 0.5, skyColor(vec3(through.x, abs(through.y), through.z)), 0.75) * (1.12 - 0.75 * r * r);
      vec2 spark = vCorner - vec2(dot(uSunDir, across), dot(uSunDir, up)) * 0.55;
      clear += uSunColor * vLook.w * (6.0 * exp(-dot(spark, spark) * 22.0) + 0.45 + 1.6 * pow(toSun, 5.0));
      light = mix(light, clear, vFine * 0.8);
    } else {
      // With the sun in the back, clouds of drops carry a rainbow: 42 degrees round the shadow of the head.
      float bow = (degrees(acos(clamp(-dot(look, uSunDir), -1.0, 1.0))) - 38.6) / 4.4;
      if (bow > 0.0 && bow < 1.0) {
        vec3 band = clamp(1.25 - abs(vec3(bow - 0.76, bow - 0.5, bow - 0.24)) * vec3(4.4, 4.0, 4.4), 0.0, 1.0);
        light = mix(light, (uSunColor * 1.35 * vLook.w + uSkyLight * 0.5) * (0.35 + 1.1 * band), 0.7 * smoothstep(0.0, 0.18, bow) * smoothstep(1.0, 0.82, bow));
      }
    }
    gl_FragColor = vec4(throughAir(light, vToEye, 1.0), a);
  }`;

/** 0 for a cloud that would hide the rider from the camera, 1 when it is out of the way. */
export const KEEP_CLEAR = /* glsl */ `
  uniform vec3 uRider;
  float keepClear(vec3 p, vec3 eye, float size) {
    vec3 line = uRider - eye;
    float t = clamp(dot(p - eye, line) / max(dot(line, line), 0.01), 0.0, 1.0);
    return smoothstep(0.3, 2.6, length(p - eye - line * t) - 0.75 * size + 0.5);
  }`;

/** Quad that is drawn once per instance. */
export function spriteGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
