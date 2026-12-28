import * as THREE from 'three';

/** Halton points: every frame looks at another spot inside the pixel. */
const halton = (i: number, base: number) => {
  let f = 1, r = 0;
  for (; i > 0; i = Math.floor(i / base)) r += (f /= base) * (i % base);
  return r;
};
const PHASES = 16;
/** The player and everybody else whose own movement is followed. */
const BODIES = 10;

/**
 * Builds a sharp picture out of several smaller ones. The scene is drawn in
 * fewer pixels than the screen has, each time shifted by a part of a pixel;
 * what earlier frames saw is carried along with the movement of the camera and
 * joined with the new samples. It smooths edges too, so no MSAA is needed.
 */
export class Temporal {
  private readonly history: THREE.WebGLRenderTarget[];
  private turn = 0;
  private frame = 0;
  private fresh = true;
  /** Shift of the current frame in pixels of the small picture. */
  private readonly jitter = new THREE.Vector2();
  private readonly before = new THREE.Matrix4();
  private readonly was = Array.from({ length: BODIES }, () => new THREE.Vector3(0, 0, -1));
  private readonly is = new THREE.Vector3();
  readonly material: THREE.ShaderMaterial;

  constructor(vertexShader: string) {
    const target = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.history = [target(), target()];
    this.material = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader,
      uniforms: {
        uMap: { value: null }, uDepth: { value: null }, uHistory: { value: null }, uSmall: { value: new THREE.Vector2(1, 1) }, uFull: { value: new THREE.Vector2(1, 1) },
        uJitter: { value: this.jitter }, uReproject: { value: new THREE.Matrix4() }, uBody: { value: Array.from({ length: BODIES }, () => new THREE.Vector4()) }, uSizes: { value: new Float32Array(BODIES) }, uAspect: { value: 1 }, uFresh: { value: 1 },
      },
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uMap, uHistory;
        uniform highp sampler2D uDepth;
        uniform vec2 uSmall, uFull, uJitter;
        uniform vec4 uBody[${BODIES}]; // place on the screen, and where it was before relative to that
        uniform float uSizes[${BODIES}];
        uniform float uAspect;
        uniform mat4 uReproject;
        uniform float uFresh;
        // Bright spots are pressed together, or one glint would outweigh everything near it.
        vec3 squeeze(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
        vec3 release(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.004); }
        #ifdef LEAN
        vec3 past(vec2 uv) { return squeeze(texture2D(uHistory, uv).rgb); }
        #else
        vec3 past(vec2 uv) { // Catmull-Rom in five reads: keeps what is sharp sharp
          vec2 p = uv * uFull, mid = floor(p - 0.5) + 0.5, f = p - mid;
          vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
          vec2 w12 = w1 + w2, a = (mid - 1.0) / uFull, b = (mid + w2 / w12) / uFull, c = (mid + 2.0) / uFull;
          float n = w12.x * w0.y, w = w0.x * w12.y, m = w12.x * w12.y, e = w3.x * w12.y, s = w12.x * w3.y;
          vec3 sum = squeeze(texture2D(uHistory, vec2(b.x, a.y)).rgb) * n + squeeze(texture2D(uHistory, vec2(a.x, b.y)).rgb) * w + squeeze(texture2D(uHistory, b).rgb) * m
            + squeeze(texture2D(uHistory, vec2(c.x, b.y)).rgb) * e + squeeze(texture2D(uHistory, vec2(b.x, c.y)).rgb) * s;
          return max(sum / (n + w + m + e + s), 0.0);
        }
        #endif
        void main() {
          vec2 at = vUv * uSmall + uJitter;
          ivec2 here = ivec2(at), most = ivec2(uSmall) - 1;
          vec3 sum = vec3(0.0), wide = vec3(0.0), mean = vec3(0.0), square = vec3(0.0);
          vec2 slope = vec2(0.0);
          float total = 0.0, broad = 0.0, best = 0.0, near = 1.0, solid = 1.0, alpha = 0.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            #ifdef LEAN
              if (x * y != 0) continue;
            #endif
            ivec2 q = clamp(here + ivec2(x, y), ivec2(0), most);
            vec4 s = texelFetch(uMap, q, 0);
            vec3 c = squeeze(max(s.rgb, 0.0));
            slope += vec2(x, y) * dot(c, vec3(0.3, 0.6, 0.1));
            vec2 off = vec2(here + ivec2(x, y)) + 0.5 - at;
            float w = exp(-2.3 * dot(off, off));
            sum += c * w;
            float wider = exp(-1.1 * dot(off, off));
            wide += c * wider;
            broad += wider;
            alpha += s.a * w;
            total += w;
            best = max(best, w);
            mean += c;
            square += c * c;
            solid = min(solid, s.a);
            #ifdef LEAN
              if (x != 0 || y != 0) continue;
            #endif
            near = min(near, texelFetch(uDepth, q, 0).r);
          }
          vec3 now = sum / total;
          #ifdef LEAN
            const float COUNT = 5.0;
          #else
            const float COUNT = 9.0;
          #endif
          mean /= COUNT;
          vec3 spread = sqrt(max(square / COUNT - mean * mean, 0.0));
          vec4 p = uReproject * vec4(vec3(vUv, near) * 2.0 - 1.0, 1.0);
          vec2 from = p.xy / p.w * 0.5 + 0.5;
          // Surfers go their own ways, not with the world.
          if (solid < 0.5) {
            float closest = 1e9;
            for (int i = 0; i < ${BODIES}; i++) {
              vec2 off = (vUv - uBody[i].xy) * vec2(uAspect, 1.0);
              float far = uSizes[i] > 0.0 ? length(off) / uSizes[i] : 1e8;
              if (far < closest) { closest = far; from = vUv + uBody[i].zw; }
            }
          }
          float moved = length((from - vUv) * uFull);
          float keep = uFresh > 0.5 || any(lessThan(from, vec2(0.0))) || any(greaterThan(from, vec2(1.0))) ? 0.0 : 1.0;
          vec3 old = keep > 0.0 ? past(from) : now;
          float room = mix(1.6, 1.0, clamp(moved / 24.0, 0.0, 1.0));
          vec3 held = clamp(old, mean - spread * room, mean + spread * room);
          // What does not fit any more has moved by itself (waves, spray): trust the new picture sooner.
          float gone = clamp(length(old - held) * 5.0, 0.0, 1.0);
          old = held;
          if (solid < 0.5) gone = max(gone, 0.35);
          // Where somebody stood a moment ago nothing is known about the water.
          else if (texture2D(uHistory, from).a < 0.7) { gone = 1.0; old = now; }
          // With nothing to lean on the new samples are spread softly, or their raster would show.
          float alone = max(gone, 1.0 - keep);
          now = mix(now, wide / broad, alone * 0.8);
          // And edges are followed along their run, which takes the steps out of them.
          float steep = length(slope);
          if (alone > 0.05 && steep > 0.02) {
            vec2 run = vec2(-slope.y, slope.x) / steep / uSmall, mid = at / uSmall;
            vec3 line = squeeze(max(textureLod(uMap, mid + run * 0.9, 0.0).rgb, 0.0)) + squeeze(max(textureLod(uMap, mid - run * 0.9, 0.0).rgb, 0.0))
              + squeeze(max(textureLod(uMap, mid + run * 2.3, 0.0).rgb, 0.0)) + squeeze(max(textureLod(uMap, mid - run * 2.3, 0.0).rgb, 0.0));
            now = mix(now, line * 0.25, alone * 0.75 * smoothstep(0.02, 0.12, steep));
          }
          float take = mix(1.0, mix(0.05 + 0.1 * best, 0.24, gone), keep);
          gl_FragColor = vec4(release(mix(old, now, take)), alpha / total);
        }`,
    });
  }

  /** Fewer samples, for weak cards. */
  set lean(on: boolean) {
    if (on === !!this.material.defines.LEAN) return;
    if (on) this.material.defines.LEAN = 1;
    else delete this.material.defines.LEAN;
    this.material.needsUpdate = true;
  }

  get texture(): THREE.Texture {
    return this.history[this.turn].texture;
  }

  resize(small: THREE.Vector2, full: THREE.Vector2): void {
    for (const t of this.history) t.setSize(full.x, full.y);
    this.material.uniforms.uSmall.value.copy(small);
    this.material.uniforms.uFull.value.copy(full);
    this.fresh = true;
  }

  cut(): void {
    this.fresh = true;
  }

  /** Shifts the view for this frame; `restore` takes it back. */
  shift(camera: THREE.PerspectiveCamera): void {
    const i = (this.frame++ % PHASES) + 1, small = this.material.uniforms.uSmall.value as THREE.Vector2;
    this.jitter.set(halton(i, 2) - 0.5, halton(i, 3) - 0.5);
    camera.projectionMatrix.elements[8] -= (2 * this.jitter.x) / small.x;
    camera.projectionMatrix.elements[9] -= (2 * this.jitter.y) / small.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  restore(camera: THREE.PerspectiveCamera): void {
    camera.updateProjectionMatrix();
  }

  /** `view` is the clip matrix of this frame without the shift; `bodies` a point of everybody to be seen, the player first. */
  resolve(scene: THREE.WebGLRenderTarget, view: THREE.Matrix4, inverse: THREE.Matrix4, bodies: readonly THREE.Vector3[], pass: (m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget) => void): THREE.Texture {
    const u = this.material.uniforms;
    const e = view.elements, full = u.uFull.value as THREE.Vector2;
    u.uAspect.value = full.x / full.y;
    for (let i = 0; i < BODIES; i++) {
      const b = bodies[i], was = this.was[i], depth = b ? e[3] * b.x + e[7] * b.y + e[11] * b.z + e[15] : -1;
      u.uSizes.value[i] = depth > 0.2 ? 1 / depth : 0;
      if (depth <= 0.2) {
        was.z = -1;
        continue;
      }
      this.is.copy(b).applyMatrix4(view);
      // `z` tells whether it was in front of the camera before.
      u.uBody.value[i].set(this.is.x / 2 + 0.5, this.is.y / 2 + 0.5, was.z > 0 ? (was.x - this.is.x) / 2 : 0, was.z > 0 ? (was.y - this.is.y) / 2 : 0);
      was.set(this.is.x, this.is.y, 1);
    }
    u.uReproject.value.copy(this.before).multiply(inverse);
    this.before.copy(view);
    u.uMap.value = scene.texture;
    u.uDepth.value = scene.depthTexture;
    u.uHistory.value = this.history[this.turn].texture;
    u.uFresh.value = this.fresh ? 1 : 0;
    this.fresh = false;
    this.turn = 1 - this.turn;
    pass(this.material, this.history[this.turn]);
    return this.texture;
  }
}
