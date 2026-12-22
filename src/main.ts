import * as THREE from 'three';
import { CAMERA_MODES, FreeCamera, heroWave, posePreset, xAtBreak, type CameraMode, type Pose } from './camera/debugCameras';
import { Input } from './core/input';
import { FIXED_DT, FixedLoop } from './core/loop';
import { createDebugPanel, type DebugState } from './debugPanel';
import { defaultOcean } from './ocean/config';
import { createNoiseTexture } from './ocean/noiseTexture';
import { OceanMesh } from './ocean/oceanMesh';
import { WaveField } from './ocean/waveField';
import { PRESETS, isQuality, type QualityName } from './quality/presets';
import { GpuTimer, Stats } from './quality/stats';
import { createPlaceholderSurfer } from './surfer/placeholder';
import { createSky, createSkyUniforms } from './world/sky';

// URL options keep screenshots and tests repeatable: ?t=60&cam=barrel&paused=1&ui=0&q=high
const query = new URLSearchParams(location.search);
const showUi = query.get('ui') !== '0';
const startCamera = CAMERA_MODES.find((m) => m === query.get('cam')) ?? 'barrel';
const startQuality = query.get('q');
const state: DebugState = {
  camera: startCamera,
  quality: isQuality(startQuality) ? startQuality : 'high',
  wireframe: false,
};

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 12000);
const field = new WaveField(defaultOcean());
const noise = createNoiseTexture();
const skyUniforms = createSkyUniforms();
const ocean = new OceanMesh(field, skyUniforms, noise, PRESETS[state.quality].oceanDensity);
const surfer = createPlaceholderSurfer();
const sun = new THREE.DirectionalLight(skyUniforms.uSunColor.value, 2.6);
sun.position.copy(skyUniforms.uSunDir.value);
scene.add(createSky(skyUniforms, noise), ocean.mesh, surfer, sun, new THREE.HemisphereLight(0x9fc8ff, 0x0b4a58, 1.4));

let simTime = Number(query.get('t') ?? 60);
const loop = new FixedLoop((dt) => (simTime += dt));
loop.paused = query.get('paused') === '1';

const input = new Input(renderer.domElement);
const free = new FreeCamera();
const stats = new Stats(showUi);
const timer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
let lastPose: Pose = posePreset('barrel', field, simTime);

function resize(): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * PRESETS[state.quality].renderScale);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
}
addEventListener('resize', resize);
resize();

const setCamera = (mode: CameraMode) => {
  if (mode === 'free') free.copy(lastPose);
  state.camera = mode;
};
const setQuality = (name: QualityName) => {
  state.quality = name;
  ocean.setDensity(PRESETS[name].oceanDensity);
  resize();
};

const panel = createDebugPanel(state, loop, field.config, {
  onCamera: setCamera,
  onQuality: setQuality,
  onWireframe: (on) => (ocean.mesh.material.wireframe = on),
  onGeometry: () => ocean.rebuild(),
});
if (!showUi) panel.hide();
const help = document.createElement('div');
help.id = 'help';
help.textContent = "C — kamera · P — pauza · F1 — panel · Erkin kamera: WASD, Q/E, sichqoncha, Shift";
help.hidden = !showUi;
document.body.append(help);
addEventListener('keydown', (e) => {
  if (e.code === 'F1') e.preventDefault();
});

const basis = new THREE.Matrix4();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const ahead = new THREE.Vector3();

/** Stands the rider on the CPU surface; any TS/GLSL mismatch is visible at once. */
function placeSurfer(t: number, originX: number): void {
  const k = heroWave(field, t);
  const x = xAtBreak(field, k, t, 2.2);
  const s = field.sample(x, field.restZ(x, k, 1.45, t), t);
  up.set(s.normal.x, s.normal.y, s.normal.z);
  ahead.set(-1, 0.1, 0.35);
  right.crossVectors(up, ahead).normalize();
  ahead.crossVectors(right, up);
  basis.makeBasis(right, up, ahead);
  surfer.quaternion.setFromRotationMatrix(basis);
  surfer.position.set(s.position.x - originX, s.position.y, s.position.z);
}

let previous = performance.now();
function frame(now: number): void {
  const elapsed = now - previous;
  previous = now;
  if (input.consume('KeyC')) setCamera(CAMERA_MODES[(CAMERA_MODES.indexOf(state.camera) + 1) % CAMERA_MODES.length]);
  if (input.consume('KeyP')) loop.paused = !loop.paused;
  if (input.consume('F1')) panel.show(panel._hidden);

  const alpha = loop.advance(elapsed / 1000);
  const t = simTime + alpha * FIXED_DT;
  const controls = input.sample();
  const pose =
    state.camera === 'free' ? free.update(controls, Math.min(elapsed, 100) / 1000) : posePreset(state.camera, field, t);
  lastPose = pose;

  // The scene is rendered relative to the camera's X (floating origin).
  const originX = pose.position.x;
  camera.position.set(0, pose.position.y, pose.position.z);
  camera.lookAt(pose.target.x - originX, pose.target.y, pose.target.z);
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  ocean.update(t, originX, camera.position);
  placeSurfer(t, originX);

  timer.begin();
  renderer.render(scene, camera);
  timer.end();
  stats.gpuMs = timer.ms;
  stats.push(elapsed, `${(renderer.info.render.triangles / 1000).toFixed(0)}k tri`);
  frames++;
  requestAnimationFrame(frame);
}
let frames = 0;
requestAnimationFrame(frame);

declare global {
  interface Window {
    __game: { frames(): number; time(): number; stats(): ReturnType<Stats['summary']>; benchmark(frames: number): number[]; gpu: string };
  }
}
const gl = renderer.getContext();
const info = gl.getExtension('WEBGL_debug_renderer_info');
window.__game = {
  frames: () => frames,
  time: () => simTime,
  stats: () => stats.summary(),
  // Reading a pixel back waits for the GPU, so each value is the full cost of one frame in ms.
  benchmark: (count) => {
    const pixel = new Uint8Array(4);
    return Array.from({ length: count }, () => {
      const start = performance.now();
      simTime += 1 / 60;
      ocean.update(simTime, lastPose.position.x, camera.position);
      placeSurfer(simTime, lastPose.position.x);
      renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return performance.now() - start;
    });
  },
  gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
};
