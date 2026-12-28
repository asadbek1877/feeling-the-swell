import * as THREE from 'three';
import type { CloudUniforms } from './sky';

const W = 4096, H = 704;
/** Elevation covered by the panorama, degrees. */
const TOP = 58;
const FULLSCREEN = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Clouds in a direction: colour and opacity. Needs sky.glsl. */
export const CLOUD_GLSL = /* glsl */ `
  uniform sampler2D uCloudA; // sun light, sky light, opacity
  uniform sampler2D uCloudB;
  uniform float uCloudMix;
  vec4 cloudColor(vec3 dir) {
    float up = asin(clamp(dir.y, 0.0, 1.0)) / radians(${TOP.toFixed(1)});
    if (dir.y <= 0.0 || up > 0.995) return vec4(0.0);
    // Gradients are taken by hand: atan jumps at the seam behind the camera.
    vec2 uv = vec2(atan(dir.x, dir.z) / 6.2831853, max(up, 0.0015));
    vec3 k = mix(textureLod(uCloudA, uv, 0.0).rgb, textureLod(uCloudB, uv, 0.0).rgb, uCloudMix);
    // Storm clouds are lit from above only: what is seen from below is dark.
    vec3 c = uSunColor * k.r * 1.8 + uSkyLight * k.g * mix(1.05, 0.62, uStorm);
    // Distant clouds sink into the haze of the horizon.
    c = mix(c, skyColor(dir) * 1.05, 0.6 * smoothstep(0.13, 0.0, dir.y));
    return vec4(c, k.b * smoothstep(0.995, 0.9, up));
  }`;

/** Port of the ray marcher in tools/bake/clouds.mjs, which made the first panorama. */
const MARCH = /* glsl */ `
  uniform vec3 uSun;
  uniform vec2 uDrift;
  uniform float uGrow;
  uniform float uCover;
  uniform float uLean;
  // 27 neighbours and 4 octaves, as a uniform: a compiler that cannot count a loop does not write it out, which takes it seconds here.
  uniform ivec2 uCount;
  const vec4 OFTEN = vec4(1.0, 2.03, 4.1, 8.3), MOVED = vec4(0.0, 7.1, 3.3, 1.7), HEAVY = vec4(0.5, 0.27, 0.15, 0.08);
  const float BASE = 1150.0;
  vec3 hash3(vec3 p) { uvec3 q = uvec3(ivec3(p) + 32768); q = q * 1664525u + 1013904223u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y; q ^= q >> 16u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y; return vec3(q & 0xffffu) / 65535.0; }
  float worley(vec3 p) {
    vec3 i = floor(p), f = p - i; float d = 1.0;
    for (int n = 0; n < uCount.x; n++) {
      vec3 g = vec3(n % 3 - 1, (n / 3) % 3 - 1, n / 9 - 1); vec3 r = g + hash3(i + g) - f; d = min(d, dot(r, r));
    }
    return sqrt(d);
  }
  float value(vec3 p) {
    vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
    #define C(a,b,c) hash3(i + vec3(a,b,c)).x
    return mix(mix(mix(C(0,0,0), C(1,0,0), f.x), mix(C(0,1,0), C(1,1,0), f.x), f.y), mix(mix(C(0,0,1), C(1,0,1), f.x), mix(C(0,1,1), C(1,1,1), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float sum = 0.0;
    for (int n = 0; n < uCount.y; n++) sum += value(p * OFTEN[n] + MOVED[n]) * HEAVY[n];
    return sum;
  }
  float body(vec3 q, bool fine) {
    float y = q.y - BASE;
    vec3 p = q + vec3(uDrift.x, 0.0, uDrift.y);
    float field = fbm(vec3(p.xz / 5200.0, 3.7 + uGrow));
    float big = value(vec3(p.xz / 15000.0, 9.2));
    float near = smoothstep(11000.0, 5500.0, length(q.xz));
    float dome = clamp((field - 0.52 + uCover + 0.16 * (big - 0.5) - (0.3 - 0.9 * max(uCover, 0.0)) * near) * 5.0, -1.0, 1.0);
    float tall = 700.0 + 2500.0 * smoothstep(0.35, 0.85, big);
    float top = dome > 0.0 ? tall * pow(dome, 0.62) : dome * 1500.0;
    float d = min(top - y, (y + 40.0) * 1.4);
    if (d < -900.0) return d;
    float puff = (0.62 - worley(p / 820.0 + 0.35 * fbm(p / 900.0))) * 620.0;
    float inside = d * 0.6 + puff * smoothstep(-60.0, 350.0, y);
    // Details matter at the surface only: deep inside it is full, far outside empty.
    if (inside > 330.0 || inside < -280.0) return inside;
    if (fine) puff += (0.55 - worley(p / 330.0)) * 230.0 + (0.5 - worley(p / 130.0)) * 95.0 + (0.5 - fbm(p / 60.0)) * 60.0;
    return d * 0.6 + puff * smoothstep(-60.0, 350.0, y);
  }
  float density(vec3 p, bool fine) { return clamp(body(p, fine) / 90.0, 0.0, 1.0); }
  void main() {
    vec2 px = gl_FragCoord.xy;
    float az = px.x / ${W}.0 * 6.2831853;
    float el = px.y / ${H}.0 * radians(${TOP.toFixed(1)});
    vec3 dir = vec3(sin(az) * cos(el), sin(el), cos(az) * cos(el));
    float up = max(dir.y, 0.004);
    float t = (BASE - 60.0) / up, end = min(4900.0 / up, 60000.0);
    float through = 1.0, sun = 0.0, sky = 0.0, far = 0.0, seen = 0.0;
    t += 60.0 * hash3(vec3(px, 1.0)).x;
    // On weak cards the longest way through the sky sets the time of a frame: fewer, wider steps.
    int most = uLean > 0.5 ? 64 : 200;
    for (int i = 0; i < most && t < end && through > 0.02; i++) {
      vec3 p = dir * t;
      float b = body(p, true);
      if (b <= 0.0) { t += clamp(-b * mix(0.6, 0.8, uLean), 26.0 + t * 0.002 + uLean * (40.0 + t * 0.006), 1500.0); continue; }
      float rho = clamp(b / 90.0, 0.0, 1.0);
      float dt = 34.0 + t * 0.002 + uLean * (40.0 + t * 0.004);
      float depth = 0.0, l = mix(45.0, 70.0, uLean);
      int steps = uLean > 0.5 ? 3 : 5, fine = uLean > 0.5 ? 0 : 2;
      for (int k = 0; k < steps; k++) { depth += density(p + uSun * l, k < fine) * l * mix(0.85, 1.45, uLean); l *= mix(2.1, 2.9, uLean); }
      float tau = depth * 0.0065;
      float c = dot(dir, uSun);
      float phase = 0.72 + 0.55 * pow(max(c, 0.0), 4.0) + 1.3 * pow(max(c, 0.0), 30.0);
      float direct = (exp(-tau) * 0.78 + exp(-tau * 0.2) * 0.42) * phase;
      direct *= 1.0 - 0.45 * exp(-b / 45.0) * (1.0 - max(c, 0.0));
      float ambient = (0.42 + 0.58 * smoothstep(-50.0, 1300.0, p.y - BASE)) * (0.62 + 0.38 * exp(-b / 70.0));
      float a = 1.0 - exp(-rho * dt * 0.02);
      sun += through * a * direct; sky += through * a * ambient; far += through * a * t; seen += through * a;
      through *= 1.0 - a;
      t += dt;
    }
    float alpha = 1.0 - through;
    if (seen > 0.0) { sun /= seen; sky /= seen; far /= seen; }
    vec2 c = dir.xz / (dir.y + 0.45);
    float wisp = fbm(vec3(c.y * 1.6 + c.x * 0.6, c.x * 7.0 - c.y * 1.6, 21.0 + uGrow)) * 0.75 + fbm(vec3(c * 1.3, 5.0)) * 0.45;
    float thin = smoothstep(0.68, 1.0, wisp) * 0.26 * smoothstep(0.03, 0.2, dir.y);
    float mixA = alpha + (1.0 - alpha) * thin;
    if (mixA > 0.0) { sun = mix(0.72, sun, alpha / mixA); sky = mix(1.0, sky, alpha / mixA); }
    alpha *= exp(-far / 42000.0);
    alpha = alpha + (1.0 - alpha) * thin;
    gl_FragColor = vec4(clamp(sun / 1.8, 0.0, 1.0), sky, alpha * smoothstep(0.0, 0.012, dir.y), 1.0);
  }`;

/**
 * Drifting clouds. A new panorama is ray marched a small tile per frame, for the
 * place of the sun and the wind at that time, and then faded in.
 */
export class Clouds {
  readonly uniforms: CloudUniforms;
  private front: THREE.WebGLRenderTarget;
  private back: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly march: THREE.ShaderMaterial;
  private tile = -1;
  private fade = 1;
  private wait = 1;
  /** The weather has jumped: the next sky is drawn in a second or two instead of half a minute. */
  private hurry = false;
  /** Fewer steps of light, for weak cards. */
  lean = false;
  /** Panorama tiles drawn per frame; 0 keeps the sky as it is. */
  speed = 1;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const make = () => {
      const t = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
      t.texture.wrapS = THREE.RepeatWrapping;
      return t;
    };
    this.front = make();
    this.back = make();
    this.uniforms = { uCloudA: { value: this.front.texture }, uCloudB: { value: this.back.texture }, uCloudMix: { value: 0 } };
    this.march = new THREE.ShaderMaterial({
      uniforms: { uSun: { value: new THREE.Vector3() }, uDrift: { value: new THREE.Vector2() }, uGrow: { value: 0 }, uCover: { value: 0 }, uLean: { value: 0 }, uCount: { value: new THREE.Vector2(27, 4) } },
      vertexShader: FULLSCREEN, fragmentShader: MARCH, depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.BufferGeometry(), this.march);
    this.quad.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** The baked panorama is there from the first frame on. */
  async load(url: string): Promise<void> {
    const image = await new THREE.ImageLoader().loadAsync(url);
    const map = new THREE.Texture(image);
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const copy = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: map } }, vertexShader: FULLSCREEN, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D uMap;
        void main() {
          vec2 uv = gl_FragCoord.xy / vec2(${W}.0, ${H}.0);
          float y = clamp(uv.y, 0.001, 0.999);
          #define P(n) texture2D(uMap, vec2(uv.x, (y + n) / 3.0)).r
          gl_FragColor = vec4(P(2.0), P(1.0), P(0.0), 1.0);
        }`,
    });
    this.quad.material = copy;
    for (const target of [this.front, this.back]) this.draw(target);
    this.quad.material = this.march;
    copy.dispose();
    map.dispose();
    // The shader that draws the next sky takes seconds to build: begin now, next to all the others.
    this.renderer.setRenderTarget(this.back);
    this.building = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
  }
  private building: Promise<unknown> = Promise.resolve();

  /** Waits for the shader and draws one tile with it, so that the first new sky does not stop the game. */
  async warmUp(): Promise<void> {
    await this.building;
    this.back.scissorTest = true;
    this.back.scissor.set(0, 0, 8, 8);
    this.draw(this.back);
    this.back.scissorTest = false;
  }

  renew(): void {
    this.hurry = true;
    this.tile = -1;
    this.wait = 0;
    this.fade = 1;
    this.uniforms.uCloudMix.value = 0;
  }

  private draw(target: THREE.WebGLRenderTarget): void {
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.autoClear = auto;
  }

  private owed = 0;

  /** `sun` and `cover` as they will be when the picture is done. */
  update(sun: THREE.Vector3, cover: number, time: number, seconds: number, draw = true): void {
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + seconds / (this.hurry ? 1.2 : 11));
      this.uniforms.uCloudMix.value = this.fade;
      if (this.fade < 1) return;
      [this.front, this.back] = [this.back, this.front];
      this.uniforms.uCloudA.value = this.front.texture;
      this.uniforms.uCloudB.value = this.back.texture;
      this.uniforms.uCloudMix.value = 0;
      this.hurry = false;
      this.wait = 3;
      return;
    }
    if ((this.wait -= seconds) > 0 || this.speed === 0 || seconds === 0 || !draw) return;
    if (this.tile < 0) {
      const u = this.march.uniforms;
      // Drawn for the moment when it will be fully visible.
      u.uSun.value.copy(sun);
      u.uCover.value = cover;
      u.uDrift.value.set(time * 5.5, time * 2.2);
      u.uGrow.value = time * 0.0012;
      this.tile = 0;
      u.uLean.value = this.lean ? 1 : 0;
    }
    const TW = 128, TH = 16 * this.speed;
    const columns = W / TW, rows = Math.ceil(H / TH);
    // A tile for each sixtieth of a second, however many pictures are drawn in it.
    this.owed = Math.min(2, this.owed + seconds * 60);
    if (this.owed < 1 && !this.hurry) return;
    this.owed -= 1;
    this.back.scissorTest = true;
    for (let n = this.hurry ? 6 : 1; n > 0 && this.tile >= 0; n--) {
      this.back.scissor.set((this.tile % columns) * TW, Math.floor(this.tile / columns) * TH, TW, TH);
      this.draw(this.back);
      if (++this.tile >= columns * rows) {
        this.tile = -1;
        this.fade = 0;
      }
    }
    this.back.scissorTest = false;
  }
}
