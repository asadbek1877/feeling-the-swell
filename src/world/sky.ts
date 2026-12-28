import * as THREE from 'three';
import { CLOUD_GLSL } from './clouds';
import skyGlsl from './sky.glsl?raw';

/** Light that every outdoor material shares; WeatherSystem moves it. */
export interface SkyUniforms {
  [name: string]: THREE.IUniform;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uSkyLight: THREE.IUniform<THREE.Color>;
  uZenith: THREE.IUniform<THREE.Color>;
  uMiddle: THREE.IUniform<THREE.Color>;
  uHorizon: THREE.IUniform<THREE.Color>;
  uGlow: THREE.IUniform<THREE.Color>;
  uHaze: THREE.IUniform<number>;
  /** Direction of the glow on the horizon, on the ground plane. */
  uGlowDir: THREE.IUniform<THREE.Vector2>;
  uNight: THREE.IUniform<number>;
  /** 1 = the light in the sky is the moon. */
  uMoon: THREE.IUniform<number>;
  uStorm: THREE.IUniform<number>;
  /** 0..1: glow of stirred water at night. */
  uLiving: THREE.IUniform<number>;
}

export const SKY_GLSL = skyGlsl;

export function createSkyUniforms(): SkyUniforms {
  const color = () => ({ value: new THREE.Color() });
  return {
    uSunDir: { value: new THREE.Vector3(-0.5, 0.42, -0.76).normalize() },
    uSunColor: color(), uSkyLight: color(), uZenith: color(), uMiddle: color(), uHorizon: color(), uGlow: color(),
    uHaze: { value: 1 }, uGlowDir: { value: new THREE.Vector2(-0.5, -0.86) }, uNight: { value: 0 }, uMoon: { value: 0 }, uStorm: { value: 0 }, uLiving: { value: 0 },
  };
}

export interface CloudUniforms {
  [name: string]: THREE.IUniform;
  uCloudA: THREE.IUniform<THREE.Texture | null>;
  uCloudB: THREE.IUniform<THREE.Texture | null>;
  uCloudMix: THREE.IUniform<number>;
}

export function createSky(sky: SkyUniforms, clouds: CloudUniforms): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...sky, ...clouds },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${SKY_GLSL}
      ${CLOUD_GLSL}
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      // Stars sit in the cells of a grid around the eye, most of them faint.
      vec3 stars(vec3 dir) {
        vec3 sum = vec3(0.0);
        for (int k = 0; k < 2; k++) {
          float cells = k == 0 ? 60.0 : 130.0;
          vec3 q = dir * cells, id = floor(q);
          float r = hash(id + float(k) * 17.0);
          if (r < 0.93) continue;
          vec3 at = id + 0.3 + 0.4 * vec3(hash(id + 3.1), hash(id + 5.7), hash(id + 9.3));
          float size = length(q - at * (dot(q, dir) / max(dot(at, dir), 0.01)));
          float width = max(0.1, 0.75 * fwidth(q.x) + 0.05);
          sum += mix(vec3(1.0, 0.86, 0.7), vec3(0.75, 0.87, 1.0), hash(id + 1.3)) * smoothstep(width, 0.0, size) * pow((r - 0.93) / 0.07, 3.0) * (k == 0 ? 1.5 : 0.7);
        }
        return sum;
      }
      void main() {
        vec3 dir = normalize(vDir);
        float s = max(dot(dir, uSunDir), 0.0);
        vec4 cloud = cloudColor(dir);
        vec3 c = mix(skyColor(dir), cloud.rgb, cloud.a);
        float open = (1.0 - cloud.a) * (1.0 - 0.85 * uStorm);
        if (uMoon > 0.5) {
          // The moon: a bright disc with its dark seas.
          vec3 side = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0))), up = cross(side, uSunDir);
          vec2 q = vec2(dot(dir, side), dot(dir, up)) / 0.0235;
          float r = length(q), disc = smoothstep(1.0, 0.93, r) * step(0.0, dot(dir, uSunDir));
          float seas = 0.55 * smoothstep(0.55, 0.1, length(q - vec2(-0.3, 0.32))) + 0.45 * smoothstep(0.4, 0.1, length(q - vec2(0.28, 0.4))) + 0.4 * smoothstep(0.5, 0.05, length(q - vec2(-0.42, -0.2))) + 0.25 * smoothstep(0.35, 0.1, length(q - vec2(0.35, -0.1)));
          float shine = max(uSunColor.b, 0.0) / 0.5;
          c = mix(c, vec3(2.1, 2.15, 2.1) * (1.0 - 0.45 * min(seas, 1.0)) * (1.0 - 0.25 * r * r), disc * open * shine);
          c += uSunColor * (0.5 * pow(s, 900.0) + 0.16 * pow(s, 90.0)) * open * (1.0 - disc);
        } else c += uSunColor * (smoothstep(0.99985, 0.99995, s) * 26.0 + 0.9 * pow(s, 700.0)) * open;
        if (uNight > 0.01) c += stars(dir) * uNight * open * smoothstep(0.02, 0.25, dir.y) * 0.9;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
