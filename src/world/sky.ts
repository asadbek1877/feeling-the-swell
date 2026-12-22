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

/** Panorama made by tools/bake/clouds.mjs: sun light, sky light and opacity panels. */
export function createSky(sky: SkyUniforms, clouds: THREE.Texture): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...sky, uClouds: { value: clouds } },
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
      uniform sampler2D uClouds;
      ${SKY_GLSL}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 c = skyColor(dir);
        float s = max(dot(dir, uSunDir), 0.0);
        float open = 1.0;
        float up = asin(clamp(dir.y, 0.0, 1.0)) / radians(58.0);
        if (dir.y > 0.0 && up < 0.995) {
          // Gradients are taken by hand: atan jumps at the seam behind the camera.
          vec2 uv = vec2(atan(dir.x, dir.z) / 6.2831853, max(up, 0.0015));
          float lit = textureLod(uClouds, vec2(uv.x, (uv.y + 2.0) / 3.0), 0.0).r * 1.8;
          float sky = textureLod(uClouds, vec2(uv.x, (uv.y + 1.0) / 3.0), 0.0).r;
          float a = textureLod(uClouds, vec2(uv.x, uv.y / 3.0), 0.0).r * smoothstep(0.995, 0.9, up);
          vec3 cloud = uSunColor * lit * 1.25 + vec3(0.3, 0.42, 0.62) * sky * 0.75;
          // Distant clouds sink into the haze of the horizon.
          cloud = mix(cloud, c * 1.05, 0.55 * smoothstep(0.12, 0.0, dir.y));
          c = mix(c, cloud, a);
          open = 1.0 - a;
        }
        c += uSunColor * (smoothstep(0.99985, 0.99995, s) * 40.0 + 1.4 * pow(s, 700.0)) * open;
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
