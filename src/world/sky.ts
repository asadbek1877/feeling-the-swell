import * as THREE from 'three';
import skyGlsl from './sky.glsl?raw';

export interface SkyUniforms {
  [name: string]: THREE.IUniform;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
}

export const SKY_GLSL = skyGlsl;

/** Low sun over the open sea (-Z), as in the reference. */
export function createSkyUniforms(): SkyUniforms {
  return {
    uSunDir: { value: new THREE.Vector3(-0.5, 0.42, -0.76).normalize() },
    uSunColor: { value: new THREE.Color(1.0, 0.86, 0.66) },
  };
}

export function createSky(sky: SkyUniforms, noise: THREE.Texture): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...sky, uNoise: { value: noise } },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform sampler2D uNoise;
      ${SKY_GLSL}
      float cover(vec2 uv) {
        return texture2D(uNoise, uv * 0.11).b * 0.62 + texture2D(uNoise, uv * 0.41 + 0.3).b * 0.28 + texture2D(uNoise, uv * 1.3).b * 0.1;
      }
      void main() {
        vec3 dir = normalize(vDir);
        vec3 c = skyColor(dir);
        // Simple flat cloud layer; volumetric-looking clouds come in M4.
        if (dir.y > 0.015) {
          vec2 uv = dir.xz / (dir.y + 0.12);
          float a = cover(uv);
          float lit = clamp((a - cover(uv + uSunDir.xz * 0.12)) * 5.0 + 0.62, 0.0, 1.0);
          float mask = smoothstep(0.53, 0.62, a) * smoothstep(0.015, 0.09, dir.y);
          c = mix(c, mix(vec3(0.42, 0.5, 0.62), vec3(1.5, 1.38, 1.22), lit), mask * 0.92);
        }
        float s = max(dot(dir, uSunDir), 0.0);
        c += uSunColor * (smoothstep(0.99985, 0.99995, s) * 20.0 + 0.9 * pow(s, 700.0));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
