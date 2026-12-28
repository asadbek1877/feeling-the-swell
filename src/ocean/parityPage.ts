/**
 * Runs surface.glsl on the GPU and compares it with OceanSimulation. Physics and
 * picture must agree, otherwise the board floats above the water or sinks in it.
 */
import * as THREE from 'three';
import { createRandom } from '../core/random';
import { loadWorldMap } from '../world/worldMap';
import { defaultOcean, SPOTS } from './config';
import { OceanSimulation } from './oceanSimulation';
import { SURFACE_DEFINES, createSurfaceUniforms, updateSurfaceUniforms } from './oceanUniforms';
import surface from './shaders/surface.glsl?raw';
import { WaveSpawner } from './waveSpawner';

export interface ParityResult {
  samples: number;
  onWaves: number;
  maxError: number;
  worst: { x: number; z: number; t: number };
}

async function run(): Promise<ParityResult> {
  const N = 96;
  const renderer = new THREE.WebGLRenderer();
  const sea = new OceanSimulation(await loadWorldMap(`${import.meta.env.BASE_URL}world/world.bin`), defaultOcean(), new WaveSpawner(SPOTS));
  const uniforms = createSurfaceUniforms(sea);
  const input = new THREE.DataTexture(new Float32Array(N * N * 4), N, N, THREE.RGBAFormat, THREE.FloatType);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uIn: { value: input } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `precision highp sampler2D; uniform sampler2D uIn;
${SURFACE_DEFINES}${surface}
      void main() { gl_FragColor = vec4(surfaceAt(texelFetch(uIn, ivec2(gl_FragCoord.xy), 0).xy, 0.0).p, 1.0); }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad), camera = new THREE.Camera();
  const target = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType });
  const output = new Float32Array(N * N * 4);
  const rnd = createRandom(42);
  const result: ParityResult = { samples: 0, onWaves: 0, maxError: 0, worst: { x: 0, z: 0, t: 0 } };
  const data = input.image.data as unknown as Float32Array;
  for (const t of [63.2, 131.7, 912.9, 3605.1]) {
    sea.setTime(t);
    updateSurfaceUniforms(uniforms, sea);
    const waves = sea.waves.states.filter((w) => w.amp > 0.3);
    for (let i = 0; i < N * N; i++) {
      const w = waves[i % waves.length];
      const p = i % 5 ? sea.restOn(w, (rnd() * 2 - 1) * w.wave.halfWidth, -5.8 + rnd() * 9.6) : { x: (rnd() - 0.5) * 5600, z: rnd() * 3400 - 2800 };
      data[i * 4] = p.x;
      data[i * 4 + 1] = p.z;
    }
    input.needsUpdate = true;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, N, N, output);
    for (let i = 0; i < N * N; i++) {
      const x = data[i * 4], z = data[i * 4 + 1];
      const c = sea.sample(x, z);
      const e = Math.hypot(c.position.x - output[i * 4], c.position.y - output[i * 4 + 1], c.position.z - output[i * 4 + 2]);
      if (!(e <= result.maxError)) {
        result.maxError = e;
        result.worst = { x, z, t };
      }
      if (c.height > 0.3) result.onWaves++;
      result.samples++;
    }
  }
  const error = renderer.getContext().getError();
  if (error) throw new Error(`GL error ${error}`);
  return result;
}

const out = document.getElementById('out')!;
run().then((r) => (out.textContent = JSON.stringify(r)), (e: unknown) => (out.textContent = `error: ${String(e)}`));
