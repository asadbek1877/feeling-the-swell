import * as THREE from 'three';

/**
 * Tileable foam, drawn once on the GPU. R = lace: 1 on the threads that last
 * longest, 0 in the holes that open first. G = height of the bubbles, for light.
 * B = soft cloudy noise, A = long streaks.
 */
export function createFoamTexture(renderer: THREE.WebGLRenderer, sharpness = 8, size = 1024): THREE.Texture {
  const target = new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
  });
  target.texture.anisotropy = sharpness;
  const material = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      vec2 hash2(ivec2 p) { uvec2 q = uvec2(p + 32768); q = q * 1664525u + 1013904223u; q.x += q.y * 1664525u; q.y += q.x * 1664525u; q ^= q >> 16u; q.x += q.y * 1664525u; q.y += q.x * 1664525u; q ^= q >> 16u; return vec2(q & 0xffffu) / 65535.0; }
      float value(vec2 uv, int n, int seed) {
        vec2 p = uv * float(n); ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        #define V(a, b) hash2(((i + ivec2(a, b)) % n + n) % n + seed * 131).x
        return mix(mix(V(0, 0), V(1, 0), f.x), mix(V(0, 1), V(1, 1), f.x), f.y);
      }
      float fbm(vec2 uv, int n, int seed) { return value(uv, n, seed) * 0.5 + value(uv, n * 2, seed + 1) * 0.27 + value(uv, n * 4, seed + 2) * 0.15 + value(uv, n * 8, seed + 3) * 0.08; }
      // Distance to the nearest and second nearest point.
      vec2 cells(vec2 uv, int n, int seed) {
        vec2 p = uv * float(n); ivec2 i = ivec2(floor(p)); vec2 f = p - vec2(i); vec2 d = vec2(9.0);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 o = vec2(x, y) + hash2(((i + ivec2(x, y)) % n + n) % n + seed * 97) * 0.92 - f;
          float l = dot(o, o);
          if (l < d.x) d = vec2(l, d.x); else if (l < d.y) d.y = l;
        }
        return sqrt(d);
      }
      void main() {
        vec2 uv = vUv;
        vec2 warp = vec2(fbm(uv, 6, 1), fbm(uv, 6, 7)) - 0.5;
        vec2 fine = vec2(fbm(uv, 24, 11), fbm(uv, 24, 17)) - 0.5;
        vec2 w = uv + warp * 0.16 + fine * 0.022;
        // Holes of many sizes: every level cuts its own holes into the sheet.
        vec2 a = cells(w, 9, 1), b = cells(w + warp * 0.05, 21, 2), c = cells(w + fine * 0.03, 47, 3), e = cells(uv + fine * 0.05, 110, 4);
        float thread = min(min((a.y - a.x) * 1.15, (b.y - b.x) * 0.95 + 0.06), (c.y - c.x) * 0.9 + 0.16);
        float lace = 1.0 - clamp(thread * 1.35, 0.0, 1.0);
        float patchy = fbm(uv, 5, 21);
        lace = clamp(lace * (0.62 + 0.75 * patchy) + 0.14 * (e.y - e.x) - 0.06, 0.0, 1.0);
        float bubbles = 0.42 * (1.0 - c.x) + 0.3 * (1.0 - e.x) + 0.38 * fbm(uv, 12, 31);
        float soft = fbm(uv, 4, 41);
        float streak = fbm(vec2(uv.x + warp.x * 0.05, uv.y * 0.125 + 0.3) , 32, 51);
        streak = value(vec2(uv.x + warp.x * 0.06 + fine.x * 0.02, 0.0) + vec2(0.0, uv.y), 1, 9) * 0.0 + fbm(vec2(uv.x + warp.x * 0.09, uv.y), 8, 51) * 0.4
          + 0.6 * value(vec2(uv.x + warp.x * 0.1 + fine.x * 0.02, 0.5), 64, 61);
        gl_FragColor = vec4(lace, clamp(bubbles, 0.0, 1.0), clamp((soft - 0.2) * 1.6, 0.0, 1.0), clamp(streak, 0.0, 1.0));
      }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(null);
  material.dispose();
  quad.geometry.dispose();
  return target.texture;
}
