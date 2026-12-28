import * as THREE from 'three';
import type { SkyUniforms } from '../world/sky';
import { LensWater } from './lens';
import { Portrait } from './portrait';
import { Temporal } from './temporal';

export interface PostOptions {
  /** MSAA samples of the scene buffer. */
  samples: number;
  /** Motion blur taps; 0 switches it off. */
  blurTaps: number;
  /** Side of the picture of the rider. */
  portrait: number;
  /** Shafts of sunlight in the haze and under water. */
  rays: boolean;
}

/** Things on this layer are also drawn on their own, for the water to refract and mirror. */
export const SOLID_LAYER = 1;

const BLOOM_LEVELS = 5;
const FULLSCREEN = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Scene -> HDR buffer -> bloom, sun shafts, motion blur, water in front of and on
 * the lens, tone mapping.
 * Alpha of the HDR buffer is 0 where the rider is: it moves with the camera,
 * so motion blur must leave it alone.
 */
export class Post {
  private scene: THREE.WebGLRenderTarget;
  private readonly bloom: THREE.WebGLRenderTarget[] = [];
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly final: THREE.ShaderMaterial;
  private readonly shafts: THREE.ShaderMaterial;
  /** One pixel each: how far the eye has opened, now and one frame ago. */
  private readonly eyes = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  private readonly meter: THREE.ShaderMaterial;
  private fresh = true;
  private readonly rays = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  /** Rider and rocks alone, at half size. */
  readonly solid: THREE.WebGLRenderTarget;
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly previous = new THREE.Matrix4();
  private readonly current = new THREE.Matrix4();
  private hasPrevious = false;
  /** Pixels of the finished picture. */
  private readonly size = new THREE.Vector2();
  /** Pixels the scene is drawn in; `Temporal` makes the full picture out of them. */
  readonly small = new THREE.Vector2(1, 1);
  private readonly temporal = new Temporal(FULLSCREEN);
  /** Where the rider is: the picture of a body that moves with the camera is carried along with it. */
  readonly rider = new THREE.Vector3();
  /** The player first, then everybody else. */
  bodies: THREE.Vector3[] = [this.rider];
  readonly lens: LensWater;
  /** The rider alone, sharp. `body` is what is drawn into it. */
  readonly portrait: Portrait;
  body: THREE.Object3D | null = null;
  onPortrait: (on: boolean) => void = () => {};
  /** 0..1: how hard the wind of the ride blows on the lens. */
  rush = 0;
  /** 0..1: heartbeat at the edges of the picture. */
  pulse = 0;
  /** How much the wide lens bends the picture. */
  bow = 0;
  /** Player settings (comfort). */
  motionBlur = true;
  lensDrops = true;
  /** 0 = above the water, 1 = the lens is under it. */
  under = 0;
  /** How full of bubbles the water around the camera is, 0..1. */
  murk = 0;
  private readonly sun = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer, noise: THREE.Texture, private readonly sky: SkyUniforms, private options: PostOptions) {
    const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.temporal.lean = !options.blurTaps;
    this.portrait = new Portrait(options.portrait);
    this.scene = this.createScene();
    this.lens = new LensWater(renderer);
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.bloom.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
    this.solid = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.solid.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.shafts = material(/* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform vec3 uSun; // place on the screen, strength
      uniform float uUnderwater;
      uniform float uTime;
      uniform sampler2D uNoise;
      void main() {
        vec2 step = (uSun.xy - vUv) / 26.0 * mix(0.85, 0.7, uUnderwater);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec2 uv = vUv + step * jitter;
        vec3 sum = vec3(0.0);
        float fade = 1.0;
        for (int i = 0; i < 26; i++) {
          vec3 c = min(texture2D(uMap, clamp(uv, 0.002, 0.998)).rgb, 5.0);
          sum += max(c - mix(0.75, 0.18, uUnderwater), 0.0) * fade;
          fade *= 0.945;
          uv += step;
        }
        // Under water the light comes in beams that sway with the surface above.
        // Read on a circle, so that the first and the last beam meet without a seam.
        vec2 to = normalize(vUv - uSun.xy + 1e-5);
        float beams = texture2D(uNoise, to * 0.55 + uTime * 0.013).b * 0.6 + texture2D(uNoise, to * 1.3 - uTime * 0.021).b * 0.4;
        sum *= mix(1.0, 0.25 + 2.6 * smoothstep(0.42, 0.78, beams), uUnderwater);
        gl_FragColor = vec4(sum / 26.0 * uSun.z, 1.0);
      }`, { uMap: { value: null }, uSun: { value: new THREE.Vector3() }, uUnderwater: { value: 0 }, uTime: { value: 0 }, uNoise: { value: noise } });
    this.down = material(/* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform vec2 uTexel;
      uniform float uFirst;
      vec3 tap(vec2 o) {
        vec3 c = texture2D(uMap, vUv + o * uTexel).rgb;
        if (uFirst > 0.5) {
          // Only what is brighter than white; the weight stops single hot pixels from flickering.
          float l = max(c.r, max(c.g, c.b));
          c *= smoothstep(0.85, 2.2, l) / (1.0 + 0.25 * l);
        }
        return c;
      }
      void main() {
        gl_FragColor = vec4((tap(vec2(-1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0)) + tap(vec2(0.0)) * 4.0) / 8.0, 1.0);
      }`, { uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = material(/* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform vec2 uTexel;
      void main() {
        vec3 c = vec3(0.0);
        for (int i = 0; i < 4; i++) {
          vec2 o = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0);
          c += texture2D(uMap, vUv + o * uTexel).rgb + texture2D(uMap, vUv + (i < 2 ? vec2(o.y, 0.0) : vec2(0.0, o.y)) * uTexel * 1.6).rgb;
        }
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`, { uMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.meter = material(/* glsl */ `
      uniform sampler2D uMap;
      uniform sampler2D uOld;
      uniform float uTake;
      uniform vec3 uSunColor;
      uniform vec3 uSkyLight;
      void main() {
        float sum = 0.0, total = 0.0;
        for (int y = 0; y < 8; y++) for (int x = 0; x < 12; x++) {
          vec2 p = (vec2(x, y) + 0.5) / vec2(12.0, 8.0), d = p - vec2(0.5, 0.42);
          float w = exp(-5.0 * dot(d, d));
          sum += w * log(clamp(dot(textureLod(uMap, p, 0.0).rgb, vec3(0.25, 0.6, 0.15)), 0.002, 3.0));
          total += w;
        }
        // Measured against the light there is, so that the night stays night.
        float usual = dot(uSunColor * 0.09 + uSkyLight * 0.3, vec3(0.25, 0.6, 0.15));
        float open = clamp(pow(usual / exp(sum / total), 0.5), 0.86, 1.7), old = texture2D(uOld, vec2(0.5)).r;
        gl_FragColor = vec4(mix(old, open, uTake), 0.0, 0.0, 1.0);
      }`, { uMap: { value: null }, uOld: { value: null }, uTake: { value: 1 }, uSunColor: sky.uSunColor, uSkyLight: sky.uSkyLight });
    this.up.blending = THREE.AdditiveBlending;
    this.up.transparent = true;
    this.final = material(/* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform sampler2D uDepth;
      uniform sampler2D uBloom;
      uniform sampler2D uNoise;
      uniform mat4 uReproject; // clip space now -> clip space one shutter ago
      uniform sampler2D uLens; // drops: bend, distance from the middle, cover
      uniform float uWet;
      uniform float uFilm;
      uniform vec4 uSheet; // a sheet of water on its way over the glass: direction, how far, how thick
      uniform vec2 uFeel; // pulse of the rider, bend of the glass
      uniform float uTime;
      uniform float uAspect;
      uniform float uExposure;
      uniform sampler2D uEyeOpen;
      uniform float uSharp; // how much is lost by drawing in fewer pixels than the screen has
      uniform vec2 uPixel;
      uniform vec2 uCoarse; // one pixel of the scene as it was drawn
      uniform sampler2D uPortrait;
      uniform vec4 uRect;
      uniform vec2 uPart;
      uniform sampler2D uRays;
      uniform float uUnderwater;
      uniform float uMurk; // air beaten into the water by a breaking wave
      uniform vec2 uNearFar;
      uniform vec3 uSunColor;
      uniform vec3 uSkyLight;
      uniform vec3 uSunDir;
      uniform mat4 uInverse; // clip space -> world
      uniform vec4 uStar; // the sun on the screen, strength, turn of the rays

      vec3 filmic(vec3 x) { // ACES fit (Narkowicz), run a little warm
        x *= 0.72;
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
      }
      void main() {
        // A wide lens close to the action: straight lines bow a little towards the edges.
        vec2 lens = (vUv - 0.5) * vec2(uAspect, 1.0);
        float r2 = dot(lens, lens) / (0.25 * (uAspect * uAspect + 1.0));
        vec2 uv = 0.5 + (vUv - 0.5) * (1.0 - uFeel.y * (1.0 - r2));
        float gloss = 0.0;
        vec4 drop = vec4(0.5, 0.5, 0.0, 0.0);
        #ifdef LENS
        if (uWet > 0.01) {
          drop = texture2D(uLens, uv);
          drop.rg = mix(vec2(0.5), drop.rg / max(drop.a, 0.01), step(0.01, drop.a));
          drop.a *= uWet;
          uv = clamp(uv - (drop.rg * 2.0 - 1.0) * drop.a * vec2(0.13 / uAspect, 0.13), 0.001, 0.999);
          // A thin film runs down right after a splash.
          vec2 run = uSheet.xy * uTime * 1.6;
          vec2 n = texture2D(uNoise, vec2(vUv.x * 1.1, vUv.y * 0.8) - run).rg - 0.5;
          uv += n * 0.03 * uFilm * uFilm * uWet;
          if (uSheet.w > 0.0) {
            // It comes in with a torn front, and tears open again behind it.
            vec2 torn = texture2D(uNoise, vUv * vec2(1.6, 1.1) - run * 0.6).rg;
            float at = dot(vUv - 0.5, uSheet.xy) * 0.95 + 0.5 + (torn.r - 0.5) * 0.55;
            float cover = smoothstep(0.0, 0.12, uSheet.z - at) * smoothstep(0.55, 0.0, uSheet.z - at - 0.25) * uSheet.w * uWet;
            vec2 e = vec2(0.012, 0.0), look = vUv * vec2(1.3, 0.9) - run;
            float h = texture2D(uNoise, look).b;
            vec2 slope = vec2(texture2D(uNoise, look + e.xy).b, texture2D(uNoise, look + e.yx).b) - h;
            uv += slope * 0.32 * cover;
            gloss = cover * 0.55 * smoothstep(0.0, 0.2, slope.y + slope.x * 0.4);
          }
          uv = clamp(uv, 0.001, 0.999);
        }
        #endif
        if (uUnderwater > 0.01) {
          // Everything seen through water sways a little.
          vec2 w = texture2D(uNoise, uv * vec2(0.9, 0.6) + uTime * vec2(0.02, 0.035)).rg - 0.5;
          uv += w * 0.014 * uUnderwater;
        }
        vec4 here = texture2D(uMap, uv);
        vec3 c = here.rgb;
        if (uSharp > 0.0) {
          // Contrast to the neighbours is raised, but never past the brightest and darkest of them.
          vec3 n = texture2D(uMap, uv + vec2(0.0, uPixel.y)).rgb, s = texture2D(uMap, uv - vec2(0.0, uPixel.y)).rgb;
          vec3 e = texture2D(uMap, uv + vec2(uPixel.x, 0.0)).rgb, w = texture2D(uMap, uv - vec2(uPixel.x, 0.0)).rgb;
          vec3 low = min(c, min(min(n, s), min(e, w))), high = max(c, max(max(n, s), max(e, w)));
          c = clamp(c + (c * 4.0 - n - s - e - w) * 0.25 * uSharp, low, high);
        }
        float depth = texture2D(uDepth, uv).r;
        #if TAPS > 0
        vec4 before = uReproject * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
        vec2 move = (before.xy / before.w * 0.5 + 0.5 - uv) * here.a;
        float len = length(move);
        // The eye follows the rider: the middle of the picture stays sharp, only its edges rush by.
        float rim = length((vUv - 0.5) * vec2(1.0, 0.9));
        move *= min(len, 0.05) / max(len, 1e-5) * (0.06 + 0.94 * smoothstep(0.26, 0.62, rim));
        len = length(move);
        if (len > 0.0008) {
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
          float weight = 1.0;
          for (int i = 0; i < TAPS; i++) {
            vec4 s = texture2D(uMap, uv + move * ((float(i) + 0.5 + jitter) / float(TAPS) - 0.5));
            c += s.rgb * s.a;
            weight += s.a;
          }
          c /= weight;
        }
        #endif
        if (uRect.z > 0.0) {
          vec2 at = (uv - uRect.xy) / uRect.zw;
          if (at.x > 0.0 && at.y > 0.0 && at.x < 1.0 && at.y < 1.0) {
            vec4 body = texture2D(uPortrait, at * uPart);
            if (body.a > 0.0) {
              // Alpha over the rider counts the spray in front; next to the edge the neighbours know better.
              float veil = min(here.a, min(min(texture2D(uMap, uv + vec2(uCoarse.x, 0.0)).a, texture2D(uMap, uv - vec2(uCoarse.x, 0.0)).a), min(texture2D(uMap, uv + vec2(0.0, uCoarse.y)).a, texture2D(uMap, uv - vec2(0.0, uCoarse.y)).a)));
              c = mix(c, body.rgb + c * (1.0 - body.a), 1.0 - smoothstep(0.1, 0.8, veil));
            }
          }
        }
        if (uUnderwater > 0.01) {
          // The water takes the red out first and gives its own colour back.
          float far = uNearFar.x * uNearFar.y / (uNearFar.y - depth * (uNearFar.y - uNearFar.x));
          vec4 p = uInverse * vec4(vec3(uv, 1.0) * 2.0 - 1.0, 1.0);
          vec4 q = uInverse * vec4(vec2(uv) * 2.0 - 1.0, -1.0, 1.0);
          vec3 dir = normalize(p.xyz / p.w - q.xyz / q.w);
          vec3 day = uSunColor * 0.8 + uSkyLight * 0.7;
          vec3 body = mix(vec3(0.001, 0.04, 0.12), vec3(0.01, 0.21, 0.34), smoothstep(-0.75, 0.7, dir.y)) * day;
          vec3 kept = exp(-vec3(0.26, 0.07, 0.045) * far * 0.8);
          // Shafts of sunlight fan out from the place where the sun stands above the surface.
          vec3 sun = normalize(vec3(uSunDir.x * 0.75, max(uSunDir.y, 0.35), uSunDir.z * 0.75)), across = normalize(cross(sun, vec3(0.0, 0.0, 1.0))), third = cross(sun, across);
          float around = atan(dot(dir, across), dot(dir, third)) / 6.2832, near = max(dot(dir, sun), 0.0);
          float shaft = textureLod(uNoise, vec2(around * 2.0, uTime * 0.013), 3.0).b * 0.65 + textureLod(uNoise, vec2(around * 5.0 + 0.3, 0.4 - uTime * 0.021), 2.0).b * 0.35;
          body += uSunColor * vec3(0.06, 0.27, 0.28) * smoothstep(0.32, 0.8, shaft) * pow(near, 1.5) * (1.0 - 0.7 * uMurk);
          // Clouds of bubbles roll past and hide what is behind them.
          // Two projections, mixed by direction, so that no seam shows wherever one looks.
          float side = smoothstep(0.35, 0.65, abs(dir.x));
          vec2 move = uTime * vec2(0.021, -0.034), swirl = uTime * vec2(0.05, 0.043);
          vec2 a1 = vec2(dir.x, dir.y * 1.4), a2 = vec2(dir.z + 0.37, dir.y * 1.4);
          vec2 c1 = vec2(texture2D(uNoise, a1 * 0.3 + move).b, texture2D(uNoise, a1 * 0.8 - swirl).g), c2 = vec2(texture2D(uNoise, a2 * 0.3 + move).b, texture2D(uNoise, a2 * 0.8 - swirl).g);
          float cloud = dot(mix(c1, c2, side), vec2(0.6, 0.4));
          float thick = uMurk * smoothstep(0.1, 0.8, cloud + 0.25 * dir.y);
          kept *= exp(-far * (0.12 * uMurk + 0.75 * thick));
          body = mix(body, vec3(0.1, 0.42, 0.44) * day * (0.5 + 0.5 * smoothstep(-0.5, 0.8, dir.y)) * (0.35 + 0.8 * cloud), thick * 0.8);
          c = mix(c, c * kept + body * (1.0 - kept), uUnderwater);
        }
        c += texture2D(uRays, uv).rgb;
        c += texture2D(uBloom, uv).rgb * mix(0.075, 0.03, uUnderwater);
        if (uStar.z > 0.01) {
          // The sun in a small lens: rays from the edges of the shutter, and faint rings on the other side of the middle.
          vec2 to = (vUv - uStar.xy) * vec2(uAspect, 1.0);
          float far = length(to), open = uStar.z * smoothstep(0.6, 3.0, dot(texture2D(uBloom, uStar.xy).rgb, vec3(0.33)));
          float turn = atan(to.y, to.x), ray = pow(abs(cos(turn * 3.0 + uStar.w)), 34.0) + 0.45 * pow(abs(cos(turn * 5.0 - uStar.w * 1.7)), 50.0);
          // No two of them are equally long.
          ray *= 0.45 + 0.55 * sin(turn * 2.0 + 1.3 + uStar.w) * sin(turn + 0.4);
          vec3 star = vec3(1.0, 0.93, 0.8) * max(ray, 0.0) * exp(-far * 6.0) * 0.3 * smoothstep(0.0, 0.06, far);
          vec2 back = (0.5 - uStar.xy) * vec2(uAspect, 1.0);
          float a = length(to - back * 1.55), b = length(to - back * 2.3), d = length(to - back * 0.7);
          star += vec3(0.2, 0.75, 0.6) * smoothstep(0.06, 0.05, a) * (0.3 + 0.7 * smoothstep(0.02, 0.055, a)) * 0.02;
          star += vec3(0.7, 0.35, 0.95) * smoothstep(0.13, 0.115, b) * (0.2 + 0.8 * smoothstep(0.06, 0.12, b)) * 0.014;
          star += vec3(1.0, 0.6, 0.3) * smoothstep(0.032, 0.022, d) * 0.025;
          c += star * uSunColor * open;
        }
        // The rim of a drop is dark, and the sky makes a bright spot in its lower half.
        c *= 1.0 - drop.a * (0.12 + 0.3 * smoothstep(0.62, 1.0, drop.b));
        c += (uSkyLight * 0.35 + uSunColor * 0.12) * drop.a * smoothstep(0.16, 0.05, length(drop.rg - vec2(0.42, 0.34)));
        c += (uSkyLight * 0.5 + uSunColor * 0.16) * gloss;
        // Warm light, cool shade.
        float l = dot(c, vec3(0.25, 0.6, 0.15));
        c *= mix(vec3(0.95, 0.99, 1.05), vec3(1.05, 1.0, 0.92), smoothstep(0.03, 1.1, l));
        c = filmic(c * uExposure * mix(texture2D(uEyeOpen, vec2(0.5)).r, 1.0, uUnderwater));
        // Dull colours gain more than those that are strong already, sea and sky more than skin.
        float grey = dot(c, vec3(0.25, 0.6, 0.15)), vivid = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
        c = max(mix(vec3(grey), c, 0.93 - 0.2 * vivid + 0.29 * smoothstep(0.0, 0.2, c.b - c.r) * (1.0 - vivid)), 0.0);
        // The curve of a photograph: deeper shade, the middle as it was.
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.3);
        vec2 v = (vUv - 0.5) * vec2(1.05, 0.95);
        c *= 1.0 - 0.8 * dot(v, v) * dot(v, v);
        // Fear closes in from the edges with every beat of the heart.
        float close = uFeel.x * smoothstep(0.32, 0.78, length(vUv - 0.5) * 1.25);
        c = mix(c, c * vec3(0.62, 0.42, 0.42), close * 0.75);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`, {
      uMap: { value: null }, uDepth: { value: null }, uBloom: { value: this.bloom[0].texture }, uNoise: { value: noise },
      uReproject: { value: new THREE.Matrix4() }, uLens: { value: this.lens.target.texture }, uWet: { value: 0 }, uFilm: { value: 0 }, uSheet: { value: this.lens.sheet }, uFeel: { value: new THREE.Vector2() }, uTime: { value: 0 }, uAspect: { value: 1 }, uExposure: { value: 1.32 }, uEyeOpen: { value: null }, uSharp: { value: 0 }, uPixel: { value: new THREE.Vector2() },
      uCoarse: { value: new THREE.Vector2() }, uPortrait: { value: this.portrait.target.texture }, uRect: { value: this.portrait.rect }, uPart: { value: this.portrait.part },
      uRays: { value: this.rays.texture }, uUnderwater: { value: 0 }, uMurk: { value: 0 }, uNearFar: { value: new THREE.Vector2(0.1, 12000) }, uSunColor: sky.uSunColor, uSunDir: sky.uSunDir, uSkyLight: sky.uSkyLight, uInverse: { value: new THREE.Matrix4() }, uStar: { value: new THREE.Vector4() },
    });
    this.final.defines = { TAPS: options.blurTaps, LENS: '' };
    // One triangle that covers the screen.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g, this.final);
    this.quad.frustumCulled = false;
  }

  private createScene(): THREE.WebGLRenderTarget {
    const target = new THREE.WebGLRenderTarget(Math.max(1, this.small.x), Math.max(1, this.small.y), {
      type: THREE.HalfFloatType,
      samples: this.options.samples,
    });
    target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    return target;
  }

  setOptions(options: PostOptions): void {
    const same = options.samples === this.options.samples && options.blurTaps === this.options.blurTaps;
    this.options = { ...options };
    this.temporal.lean = !options.blurTaps;
    this.portrait.side = options.portrait;
    if (same) return;
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    this.scene = this.createScene();
    this.final.defines.TAPS = options.blurTaps;
    this.final.needsUpdate = true;
    this.hasPrevious = false;
  }

  /** Call after the renderer changed size. `share`: side of the drawn scene against the finished picture. */
  resize(share: number): void {
    this.renderer.getDrawingBufferSize(this.size);
    this.small.set(Math.max(1, Math.round(this.size.x * share)), Math.max(1, Math.round(this.size.y * share)));
    this.temporal.resize(this.small, this.size);
    this.scene.setSize(this.small.x, this.small.y);
    this.solid.setSize(Math.max(1, this.small.x >> 1), Math.max(1, this.small.y >> 1));
    this.rays.setSize(Math.max(1, this.small.x >> 2), Math.max(1, this.small.y >> 2));
    let { x, y } = this.small;
    for (const t of this.bloom) {
      x = Math.max(1, x >> 1);
      y = Math.max(1, y >> 1);
      t.setSize(x, y);
    }
    this.final.uniforms.uAspect.value = this.size.x / this.size.y;
    this.lens.resize(this.size.x, this.size.y);
    this.final.uniforms.uSharp.value = 0.3 + 0.5 * Math.max(0, 1 - share);
    this.final.uniforms.uPixel.value.set(1 / this.size.x, 1 / this.size.y);
    this.final.uniforms.uCoarse.value.set(1.6 / this.small.x, 1.6 / this.small.y);
  }

  /** Forget the last view, for a camera cut. */
  cut(): void {
    this.temporal.cut();
    this.hasPrevious = false;
    this.fresh = true;
  }

  /** Compiles and draws everything in the scene once, out of sight. */
  async warmUp(scene: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<void> {
    const r = this.renderer, old = r.getRenderTarget();
    r.setRenderTarget(this.scene);
    const done = r.compileAsync(scene, camera);
    r.setRenderTarget(old);
    await done;
    // The driver finishes its part only when something is drawn.
    const counts: [THREE.InstancedBufferGeometry, number][] = [], culled: THREE.Object3D[] = [];
    scene.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g instanceof THREE.InstancedBufferGeometry && !g.instanceCount) {
        counts.push([g, g.instanceCount]);
        g.instanceCount = 1;
      }
      if (o.frustumCulled) culled.push(o);
      o.frustumCulled = false;
    });
    this.render(scene, camera, 0);
    this.pass(this.shafts, this.rays);
    for (const [g, n] of counts) g.instanceCount = n;
    for (const o of culled) o.frustumCulled = true;
    r.setRenderTarget(old);
  }

  /** `side` -1..1: from the left or the right. */
  splash(amount: number, side = 0): void {
    this.lens.splash(Math.min(1, amount), side);
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.camera);
  }

  /** Draws rider and rocks alone; call before `render`. `solidPass` is told when it starts and ends. */
  renderSolid(scene: THREE.Scene, camera: THREE.PerspectiveCamera, solidPass: (on: boolean) => void): void {
    const r = this.renderer;
    const layers = camera.layers.mask, color = r.getClearAlpha();
    camera.updateMatrixWorld();
    solidPass(true);
    camera.layers.set(SOLID_LAYER);
    r.setClearAlpha(0);
    r.setRenderTarget(this.solid);
    r.clear();
    r.render(scene, camera);
    r.setClearAlpha(color);
    camera.layers.mask = layers;
    solidPass(false);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void {
    const r = this.renderer;
    const auto = r.autoClear;
    camera.updateMatrixWorld();
    r.setRenderTarget(this.scene);
    this.temporal.shift(camera);
    r.render(scene, camera);
    this.temporal.restore(camera);
    if (this.body) {
      this.onPortrait(true);
      this.portrait.render(r, this.body, camera, this.rider, this.size, this.scene.depthTexture);
      this.onPortrait(false);
    }
    r.autoClear = false;

    let source: THREE.Texture = this.scene.texture;
    let from = this.small;
    this.bloom.forEach((t, i) => {
      this.down.uniforms.uMap.value = source;
      this.down.uniforms.uTexel.value.set(1 / from.x, 1 / from.y);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.down, t);
      source = t.texture;
      from = new THREE.Vector2(t.width, t.height);
    });
    const u = this.final.uniforms;
    this.current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uInverse.value.copy(this.current).invert();
    u.uNearFar.value.set(camera.near, camera.far);
    u.uUnderwater.value = this.under;
    u.uMurk.value = this.murk;
    u.uTime.value = (u.uTime.value + dt) % 1000;

    // Shafts of light from where the sun stands on the screen; bloom level 1 is a cheap blurred source.
    const rays = this.shafts.uniforms;
    this.sun.copy(this.sky.uSunDir.value).multiplyScalar(1000).add(camera.position).project(camera);
    const ahead = this.sky.uSunDir.value.dot(camera.getWorldDirection(new THREE.Vector3()));
    const off = Math.max(Math.abs(this.sun.x), Math.abs(this.sun.y));
    const strength = this.options.rays && ahead > 0.05 ? Math.max(0, 1 - Math.max(0, off - 1) / 0.9) * Math.min(1, ahead * 3) : 0;
    if (strength > 0.01) {
      rays.uMap.value = this.bloom[1].texture;
      rays.uSun.value.set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5, strength * (0.32 + 0.65 * this.under));
      rays.uUnderwater.value = this.under;
      rays.uTime.value = u.uTime.value;
      this.pass(this.shafts, this.rays);
      this.hadRays = true;
    } else if (this.hadRays) {
      r.setRenderTarget(this.rays);
      r.clear();
      this.hadRays = false;
    }

    // Only a sun that is in the picture, above the water, makes a star.
    u.uStar.value.set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5, ahead > 0 ? Math.max(0, 1 - Math.max(0, off - 0.92) / 0.08) * (1 - this.under) * (1 - this.sky.uMoon.value) : 0, 0.6 + 0.35 * this.sun.x);

    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      this.up.uniforms.uMap.value = this.bloom[i].texture;
      this.up.uniforms.uTexel.value.set(1 / this.bloom[i].width, 1 / this.bloom[i].height);
      this.pass(this.up, this.bloom[i - 1]);
    }

    const m = u.uReproject.value as THREE.Matrix4;
    if (this.hasPrevious && this.motionBlur && dt > 0) {
      m.copy(this.previous).multiply(u.uInverse.value);
      // Same blur at every frame rate: scale to a 1/140 s shutter around identity.
      const k = Math.min(1.8, 1 / 140 / dt);
      for (let i = 0; i < 16; i++) m.elements[i] = (i % 5 === 0 ? 1 : 0) * (1 - k) + m.elements[i] * k;
    } else m.identity();
    this.previous.copy(this.current);
    this.hasPrevious = true;

    this.lens.update(dt, this.rush, (o, c, t) => {
      r.setRenderTarget(t);
      r.render(o, c);
    });
    u.uMap.value = this.temporal.resolve(this.scene, this.current, u.uInverse.value, this.bodies, (m, t) => this.pass(m, t));
    // The eye opens in the shade of the wave and closes against the sun, in about half a second.
    const e = this.meter.uniforms;
    e.uMap.value = u.uMap.value;
    e.uOld.value = this.eyes[0].texture;
    e.uTake.value = this.fresh ? 1 : 1 - Math.exp(-dt * 2.6);
    this.fresh = false;
    this.pass(this.meter, this.eyes[1]);
    this.eyes.reverse();
    u.uEyeOpen.value = this.eyes[0].texture;
    u.uDepth.value = this.scene.depthTexture;
    u.uWet.value = this.lensDrops && (this.lens.wet || this.lens.film > 0) ? 1 - this.under : 0;
    u.uFilm.value = this.lens.film;
    u.uFeel.value.set(this.pulse, this.bow);
    this.pass(this.final, null);
    r.autoClear = auto;
  }
  /** For tests: how far the eye is open. */
  get exposure(): number {
    const out = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(this.eyes[0], 0, 0, 1, 1, out);
    return THREE.DataUtils.fromHalfFloat(out[0]);
  }
  private hadRays = false;
}
