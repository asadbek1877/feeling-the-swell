import * as THREE from 'three';
import { ChaseCamera } from './camera/chaseCamera';
import { CAMERA_MODES, FreeCamera, posePreset, type CameraMode, type Pose } from './camera/debugCameras';
import { Input, type InputState } from './core/input';
import { FIXED_DT, FixedLoop } from './core/loop';
import { createDebugPanel, type DebugState } from './debugPanel';
import { defaultOcean } from './ocean/config';
import { createNoiseTexture } from './ocean/noiseTexture';
import { OceanMesh } from './ocean/oceanMesh';
import { WaveField } from './ocean/waveField';
import { PRESETS, isQuality, type QualityName } from './quality/presets';
import { GpuTimer, Stats } from './quality/stats';
import { cross } from './core/vec';
import { botInput } from './surfer/bot';
import { defaultSurfer } from './surfer/config';
import { SurferController, type RideInput } from './surfer/controller';
import { createPlaceholderSurfer } from './surfer/placeholder';
import { Wake } from './surfer/wake';
import { createSky, createSkyUniforms } from './world/sky';

// URL options keep screenshots and tests repeatable: ?t=60&cam=barrel&paused=1&ui=0&q=high&bot=1
const query = new URLSearchParams(location.search);
const showUi = query.get('ui') !== '0';
const startCamera = CAMERA_MODES.find((m) => m === query.get('cam')) ?? 'chase';
const startQuality = query.get('q');
const state: DebugState = {
  camera: startCamera,
  quality: isQuality(startQuality) ? startQuality : 'high',
  wireframe: false,
  bot: query.get('bot') === '1',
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
const figure = createPlaceholderSurfer();
const wake = new Wake(noise);
const sun = new THREE.DirectionalLight(skyUniforms.uSunColor.value, 2.6);
sun.position.copy(skyUniforms.uSunDir.value);
scene.add(createSky(skyUniforms, noise), ocean.mesh, wake.mesh, figure, sun, new THREE.HemisphereLight(0x9fc8ff, 0x0b4a58, 1.4));

let simTime = Number(query.get('t') ?? 60);
const surfer = new SurferController(field, defaultSurfer(), simTime);
const chase = new ChaseCamera();
let controls: InputState = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, up: 0, boost: false, pump: false };

function rideInput(t: number): RideInput {
  if (state.bot) return botInput(surfer, field, t);
  if (state.camera === 'free') return { lean: 0, trim: 0, pump: false };
  return { lean: controls.moveX, trim: controls.moveY, pump: controls.pump };
}

/** One physics step; the only place that changes the game state. */
function simulate(dt: number): void {
  simTime += dt;
  const recovering = surfer.mode === 'recover';
  surfer.step(rideInput(simTime), simTime, dt);
  if (recovering && surfer.mode === 'ride') chase.reset();
  wake.record(surfer, simTime);
}
const loop = new FixedLoop(simulate);
// `?skip=8` plays seconds ahead before the first frame, for repeatable screenshots.
for (let i = 0; i < Number(query.get('skip') ?? 0) / FIXED_DT; i++) simulate(FIXED_DT);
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

const panel = createDebugPanel(state, loop, field.config, surfer.config, {
  onCamera: setCamera,
  onQuality: setQuality,
  onWireframe: (on) => (ocean.mesh.material.wireframe = on),
  onGeometry: () => ocean.rebuild(),
});
if (!showUi) panel.hide();
const help = document.createElement('div');
help.id = 'help';
help.textContent = "A/D — burilish · W — tezlik · S — tormoz · Space — bosib tur, ko'tarilishda qo'yib yubor (pump) · R — qayta boshlash · C — kamera · P — pauza · F1 — panel";
help.hidden = !showUi;
document.body.append(help);
const fade = document.createElement('div');
fade.id = 'fade';
const speedLabel = document.createElement('div');
speedLabel.id = 'speed';
speedLabel.hidden = !showUi;
document.body.append(fade, speedLabel);
addEventListener('keydown', (e) => {
  if (e.code === 'F1') e.preventDefault();
});

const basis = new THREE.Matrix4();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const ahead = new THREE.Vector3();

function placeFigure(pose: ReturnType<SurferController['interpolated']>, originX: number): void {
  up.set(pose.normal.x, pose.normal.y, pose.normal.z);
  ahead.set(pose.forward.x, pose.forward.y, pose.forward.z);
  const side = cross(pose.normal, pose.forward);
  right.set(side.x, side.y, side.z);
  figure.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, ahead));
  figure.rotateZ(pose.lean * 0.6);
  figure.scale.y = 1 - 0.3 * pose.crouch;
  figure.position.set(pose.position.x - originX, pose.position.y, pose.position.z);
}

let previous = performance.now();
function frame(now: number): void {
  const elapsed = now - previous;
  previous = now;
  if (input.consume('KeyC')) setCamera(CAMERA_MODES[(CAMERA_MODES.indexOf(state.camera) + 1) % CAMERA_MODES.length]);
  if (input.consume('KeyP')) loop.paused = !loop.paused;
  if (input.consume('KeyR')) surfer.recover('manual');
  if (input.consume('F1')) panel.show(panel._hidden);

  controls = input.sample();
  const alpha = loop.advance(elapsed / 1000);
  const t = simTime + alpha * FIXED_DT;
  const rider = surfer.interpolated(alpha);
  const seconds = Math.min(elapsed, 100) / 1000;
  let roll = 0;
  let pose: Pose;
  if (state.camera === 'free') pose = free.update(controls, seconds);
  else if (state.camera === 'chase') {
    const followed = chase.update(rider, field, t, loop.paused ? 0 : seconds, controls.lookX);
    roll = followed.roll;
    pose = followed;
  } else pose = posePreset(state.camera, field, t);
  lastPose = pose;

  // The scene is rendered relative to the camera's X (floating origin).
  const originX = pose.position.x;
  camera.position.set(0, pose.position.y, pose.position.z);
  camera.lookAt(pose.target.x - originX, pose.target.y, pose.target.z);
  camera.rotateZ(roll);
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  ocean.update(t, originX, camera.position);
  placeFigure(rider, originX);
  wake.update(field, t, originX);
  fade.style.opacity = surfer.mode === 'recover' ? '1' : '0';
  speedLabel.textContent = `${(surfer.speed * 3.6).toFixed(0)} km/soat`;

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
    __game: { frames(): number; time(): number; stats(): ReturnType<Stats['summary']>; benchmark(frames: number): number[]; rider(): { x: number; q: number; speed: number; lean: number; recovers: number; xi: number; d: number }; gpu: string };
  }
}
const gl = renderer.getContext();
const info = gl.getExtension('WEBGL_debug_renderer_info');
window.__game = {
  frames: () => frames,
  time: () => simTime,
  stats: () => stats.summary(),
  rider: () => ({
    x: surfer.x,
    q: surfer.q,
    speed: surfer.speed,
    lean: surfer.pose.lean,
    recovers: surfer.recoverCount,
    xi: surfer.surface.xi,
    d: surfer.surface.breakDistance,
  }),
  // Reading a pixel back waits for the GPU, so each value is the full cost of one frame in ms.
  benchmark: (count) => {
    const pixel = new Uint8Array(4);
    return Array.from({ length: count }, () => {
      const start = performance.now();
      ocean.update(simTime, lastPose.position.x, camera.position);
      simulate(1 / 60);
      const rider = surfer.interpolated(1);
      chase.update(rider, field, simTime, 1 / 60);
      placeFigure(rider, lastPose.position.x);
      wake.update(field, simTime, lastPose.position.x);
      renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return performance.now() - start;
    });
  },
  gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
};
