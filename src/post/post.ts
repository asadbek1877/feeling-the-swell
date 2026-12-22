import * as THREE from 'three';

export interface PostOptions {
  /** MSAA samples of the scene buffer. */
  samples: number;
  /** Motion blur taps; 0 switches it off. */
  blurTaps: number;
}

const BLOOM_LEVELS = 5;
const FULLSCREEN = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Scene -> HDR buffer -> bloom, motion blur, water on the lens, tone mapping.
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
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly previous = new THREE.Matrix4();
  private readonly current = new THREE.Matrix4();
  private previousX = 0;
  private hasPrevious = false;
  private readonly size = new THREE.Vector2();
  /** 1 = the lens is running with water, dries to 0. */
  wet = 0;
  /** Player settings (comfort). */
  motionBlur = true;
  lensDrops = true;

  constructor(private readonly renderer: THREE.WebGLRenderer, noise: THREE.Texture, private options: PostOptions) {
    const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.scene = this.createScene();
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.bloom.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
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
    this.up.blending = THREE.AdditiveBlending;
    this.up.transparent = true;
    this.final = material(/* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform sampler2D uDepth;
      uniform sampler2D uBloom;
      uniform sampler2D uNoise;
      uniform mat4 uReproject; // clip space now -> clip space one shutter ago
      uniform float uWet;
      uniform float uSplash; // new drops for every splash
      uniform float uTime;
      uniform float uAspect;
      uniform float uExposure;

      vec3 filmic(vec3 x) { // ACES fit (Narkowicz), run a little warm
        x *= 0.72;
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
      }
      // Drops that landed on the lens, each lives in its own cell and dries at its own time.
      vec3 drops(vec2 uv, float cells, float amount) {
        vec2 g = uv * vec2(uAspect, 1.0) * cells;
        vec2 id = floor(g);
        vec4 r = texture2D(uNoise, (id + 0.5) * 0.0713 + cells * 0.031 + uSplash * vec2(0.37, 0.61));
        float size = 0.12 + 0.3 * r.b;
        if (fract(r.b * 17.3 + r.r * 9.1) > amount) return vec3(0.0);
        vec2 p = fract(g) - 0.5 - (r.rg - 0.5) * 0.8;
        p.y *= 0.82;
        float d = length(p) / size;
        return vec3(p * smoothstep(1.0, 0.2, d) * 0.5 / cells, smoothstep(1.0, 0.7, d));
      }
      void main() {
        vec2 uv = vUv;
        float drop = 0.0;
        #ifdef LENS
        if (uWet > 0.01) {
          vec3 d = drops(uv, 5.0, uWet * 0.14) + drops(uv + 0.37, 11.0, uWet * 0.16) + drops(uv + 0.71, 26.0, uWet * 0.1);
          uv -= d.xy * 1.4;
          drop = min(d.z, 1.0);
          // A thin film runs down right after a splash.
          float film = smoothstep(0.55, 1.0, uWet);
          vec2 n = texture2D(uNoise, vec2(uv.x * 1.3, uv.y * 0.5 + uTime * 0.35)).rg - 0.5;
          uv += n * 0.05 * film;
        }
        #endif
        vec4 here = texture2D(uMap, uv);
        vec3 c = here.rgb;
        #if TAPS > 0
        float depth = texture2D(uDepth, uv).r;
        vec4 before = uReproject * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
        vec2 move = (before.xy / before.w * 0.5 + 0.5 - uv) * here.a;
        float len = length(move);
        move *= min(len, 0.06) / max(len, 1e-5);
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
        c += texture2D(uBloom, uv).rgb * 0.085;
        c *= 1.0 - 0.1 * drop;
        // Warm light, cool shade.
        float l = dot(c, vec3(0.25, 0.6, 0.15));
        c *= mix(vec3(0.93, 0.99, 1.07), vec3(1.07, 1.0, 0.9), smoothstep(0.03, 1.1, l));
        c = filmic(c * uExposure);
        c = mix(vec3(dot(c, vec3(0.25, 0.6, 0.15))), c, 0.96);
        vec2 v = (vUv - 0.5) * vec2(1.05, 0.95);
        c *= 1.0 - 0.75 * dot(v, v) * dot(v, v) * 2.0;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`, {
      uMap: { value: null }, uDepth: { value: null }, uBloom: { value: this.bloom[0].texture }, uNoise: { value: noise },
      uReproject: { value: new THREE.Matrix4() }, uWet: { value: 0 }, uSplash: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, uExposure: { value: 1.15 },
    });
    this.final.defines = { TAPS: options.blurTaps, LENS: '' };
    // One triangle that covers the screen.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g, this.final);
    this.quad.frustumCulled = false;
  }

  private createScene(): THREE.WebGLRenderTarget {
    const target = new THREE.WebGLRenderTarget(Math.max(1, this.size.x), Math.max(1, this.size.y), {
      type: THREE.HalfFloatType,
      samples: this.options.samples,
    });
    if (this.options.blurTaps > 0) target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    return target;
  }

  setOptions(options: PostOptions): void {
    if (options.samples === this.options.samples && options.blurTaps === this.options.blurTaps) return;
    this.options = options;
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    this.scene = this.createScene();
    this.final.defines.TAPS = options.blurTaps;
    this.final.needsUpdate = true;
    this.hasPrevious = false;
  }

  /** Call after the renderer changed size. */
  resize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    this.scene.setSize(this.size.x, this.size.y);
    let { x, y } = this.size;
    for (const t of this.bloom) {
      x = Math.max(1, x >> 1);
      y = Math.max(1, y >> 1);
      t.setSize(x, y);
    }
    this.final.uniforms.uAspect.value = this.size.x / this.size.y;
  }

  /** Forget the last view, for a camera cut. */
  cut(): void {
    this.hasPrevious = false;
  }

  splash(amount: number): void {
    if (amount > this.wet) this.final.uniforms.uSplash.value = (this.final.uniforms.uSplash.value + 1) % 97;
    this.wet = Math.min(1, Math.max(this.wet, amount));
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.camera);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, originX: number, dt: number): void {
    const r = this.renderer;
    const auto = r.autoClear;
    camera.updateMatrixWorld();
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    r.info.autoReset = false; // keep the triangle count of the scene
    r.autoClear = false;

    let source: THREE.Texture = this.scene.texture;
    let from = this.size;
    this.bloom.forEach((t, i) => {
      this.down.uniforms.uMap.value = source;
      this.down.uniforms.uTexel.value.set(1 / from.x, 1 / from.y);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.down, t);
      source = t.texture;
      from = new THREE.Vector2(t.width, t.height);
    });
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      this.up.uniforms.uMap.value = this.bloom[i].texture;
      this.up.uniforms.uTexel.value.set(1 / this.bloom[i].width, 1 / this.bloom[i].height);
      this.pass(this.up, this.bloom[i - 1]);
    }

    // The scene is drawn around a moving origin, so the old view is shifted by how far it moved.
    this.current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const u = this.final.uniforms;
    const m = u.uReproject.value as THREE.Matrix4;
    if (this.hasPrevious && this.motionBlur && dt > 0) {
      const shift = new THREE.Matrix4().makeTranslation(originX - this.previousX, 0, 0);
      m.copy(this.previous).multiply(shift).multiply(this.current.clone().invert());
      // Same blur at every frame rate: scale to a 1/110 s shutter around identity.
      const k = Math.min(1.5, 1 / 110 / dt);
      for (let i = 0; i < 16; i++) m.elements[i] = (i % 5 === 0 ? 1 : 0) * (1 - k) + m.elements[i] * k;
    } else m.identity();
    this.previous.copy(this.current);
    this.previousX = originX;
    this.hasPrevious = true;

    this.wet = Math.max(0, this.wet - dt * (this.wet > 0.6 ? 0.7 : 0.22));
    u.uMap.value = this.scene.texture;
    u.uDepth.value = this.scene.depthTexture;
    u.uWet.value = this.lensDrops ? this.wet : 0;
    u.uTime.value = (u.uTime.value + dt) % 1000;
    this.pass(this.final, null);
    r.autoClear = auto;
    r.info.autoReset = true;
  }
}
