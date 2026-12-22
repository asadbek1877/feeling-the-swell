import * as THREE from 'three';
import { AudioEngine } from './audio/engine';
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
import { AutoQuality } from './quality/auto';
import { Score } from './game/score';
import { Bot } from './surfer/bot';
import { defaultSurfer } from './surfer/config';
import { SurferController, type RideInput } from './surfer/controller';
import { RiderMesh } from './surfer/riderMesh';
import { Spray } from './surfer/spray';
import { Hud } from './ui/hud';
import { Wake } from './surfer/wake';
import { createSky, createSkyUniforms } from './world/sky';

// URL options keep screenshots and tests repeatable: ?t=60&cam=barrel&paused=1&ui=0&q=high&bot=1
// The title screen is skipped when any of t, bot, cam or ui is given.
const query = new URLSearchParams(location.search);
const showUi = query.get('ui') !== '0';
const startCamera = CAMERA_MODES.find((m) => m === query.get('cam')) ?? 'chase';
const startQuality = query.get('q');
const state: DebugState = {
  camera: startCamera,
  quality: isQuality(startQuality) ? startQuality : 'high',
  wireframe: false,
  bot: query.get('bot') === '1',
  autoQuality: !isQuality(startQuality),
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
const figure = new RiderMesh();
const spray = new Spray();
const wake = new Wake(noise);
const sun = new THREE.DirectionalLight(skyUniforms.uSunColor.value, 2.6);
sun.position.copy(skyUniforms.uSunDir.value);
scene.add(createSky(skyUniforms, noise), ocean.mesh, wake.mesh, figure.group, spray.points, sun, new THREE.HemisphereLight(0xcfe4ff, 0x3a7c86, 2.2));

let simTime = Number(query.get('t') ?? 60);
const surfer = new SurferController(field, defaultSurfer(), simTime);
const chase = new ChaseCamera();
const bot = new Bot();
const score = new Score();
const hud = new Hud(showUi);
const audio = new AudioEngine('/audio/music.m4a');
const auto = new AutoQuality();
let controls: InputState = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, up: 0, boost: false, pump: false };

function rideInput(): RideInput {
  if (state.bot || hud.titleOpen) return bot.input(surfer);
  if (state.camera === 'free') return { lean: 0, trim: 0, pump: false };
  return { lean: controls.moveX, trim: controls.moveY, pump: controls.pump };
}

/** One physics step; the only place that changes the game state. */
function simulate(dt: number): void {
  simTime += dt;
  surfer.step(rideInput(), simTime, dt);
  score.step(dt);
  for (const e of surfer.events.splice(0)) {
    spray.onEvent(e, surfer);
    if (e.type === 'spawn') {
      chase.reset();
      wake.clear();
    }
    const result = score.onEvent(e);
    if (hud.titleOpen) continue;
    audio.onEvent(e);
    if (result) hud.showTrick(result);
    if (e.type === 'wipeout') hud.showFall();
    if (e.type === 'launch') hud.learned('launch');
    if (e.type === 'land' && (e.spin || e.flip)) hud.learned('trick');
  }
  spray.step(surfer, dt);
  wake.record(surfer, simTime);
}
const loop = new FixedLoop(simulate);
hud.showTitle(showUi && !['t', 'bot', 'cam'].some((k) => query.has(k)));

/** Leaves the title screen, where the bot shows the game. */
function start(): void {
  audio.unlock();
  if (!hud.titleOpen) return;
  hud.showTitle(false);
  score.reset();
  surfer.spawn(simTime);
}
addEventListener('keydown', (e) => !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d/.test(e.code) && start());
addEventListener('pointerdown', (e) => !(e.target as HTMLElement).closest('.lil-gui') && start());

// `?skip=8` plays seconds ahead before the first frame, for repeatable screenshots.
for (let i = 0; i < Number(query.get('skip') ?? 0) / FIXED_DT; i++) simulate(FIXED_DT);
loop.paused = query.get('paused') === '1';

const input = new Input(renderer.domElement);
const free = new FreeCamera();
const stats = new Stats(false);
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

const panel = createDebugPanel(state, loop, field.config, surfer.config, audio.volumes, {
  onCamera: setCamera,
  onQuality: (name) => {
    state.autoQuality = false;
    setQuality(name);
  },
  onWireframe: (on) => (ocean.mesh.material.wireframe = on),
  onGeometry: () => ocean.rebuild(),
});
panel.hide();
addEventListener('keydown', (e) => {
  if (e.code === 'F1') e.preventDefault();
});

let previous = performance.now();
function frame(now: number): void {
  const elapsed = now - previous;
  previous = now;
  if (input.consume('KeyC')) setCamera(CAMERA_MODES[(CAMERA_MODES.indexOf(state.camera) + 1) % CAMERA_MODES.length]);
  if (input.consume('KeyP')) loop.paused = !loop.paused;
  if (input.consume('KeyR')) surfer.recover('manual');
  if (input.consume('KeyM')) audio.muted = !audio.muted;
  if (input.consume('KeyH')) hud.showTitle(!hud.titleOpen);
  if (input.consume('F1')) {
    panel.show(panel._hidden);
    stats.show(!panel._hidden);
  }

  controls = input.sample();
  const alpha = loop.advance(elapsed / 1000);
  const t = simTime + alpha * FIXED_DT;
  const rider = surfer.interpolated(alpha);
  const seconds = Math.min(elapsed, 100) / 1000;
  let roll = 0;
  let pose: Pose;
  if (state.camera === 'free') pose = free.update(controls, seconds);
  else if (state.camera === 'chase') {
    const followed = chase.update(rider, surfer.side, field, t, loop.paused ? 0 : seconds, controls.lookX);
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
  figure.update(surfer, rider, originX);
  wake.update(field, t, originX);
  spray.update(originX, renderer.domElement.height);
  hud.update(surfer, score, seconds, surfer.side < 0);
  audio.update(surfer, loop.paused);

  timer.begin();
  renderer.render(scene, camera);
  timer.end();
  stats.gpuMs = timer.ms;
  stats.push(elapsed, `${(renderer.info.render.triangles / 1000).toFixed(0)}k tri`);
  frames++;
  if (state.autoQuality && !loop.paused) {
    const better = auto.push(elapsed, timer.ms, state.quality);
    if (better) setQuality(better);
  }
  requestAnimationFrame(frame);
}
let frames = 0;
requestAnimationFrame(frame);

declare global {
  interface Window {
    __game: { frames(): number; time(): number; stats(): ReturnType<Stats['summary']>; benchmark(frames: number): number[]; rider(): { x: number; q: number; speed: number; lean: number; recovers: number; xi: number; d: number; mode: string; y: number }; score(): number; quality(): string; audio: AudioEngine; gpu: string };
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
    mode: surfer.mode,
    y: surfer.pose.position.y,
  }),
  score: () => score.total,
  quality: () => state.quality,
  audio,
  // Reading a pixel back waits for the GPU, so each value is the full cost of one frame in ms.
  benchmark: (count) => {
    const pixel = new Uint8Array(4);
    return Array.from({ length: count }, () => {
      const start = performance.now();
      ocean.update(simTime, lastPose.position.x, camera.position);
      simulate(1 / 60);
      const rider = surfer.interpolated(1);
      chase.update(rider, surfer.side, field, simTime, 1 / 60);
      figure.update(surfer, rider, lastPose.position.x);
      spray.update(lastPose.position.x, renderer.domElement.height);
      wake.update(field, simTime, lastPose.position.x);
      renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return performance.now() - start;
    });
  },
  gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
};
