import * as THREE from 'three';
import { addScaled, v3 } from './core/vec';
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
import { SurferController, type RideInput, type SurferPose } from './surfer/controller';
import { RiderMesh } from './surfer/riderMesh';
import { Spray } from './surfer/spray';
import { Hud } from './ui/hud';
import { Wake } from './surfer/wake';
import { Post } from './post/post';
import { sunAt } from './ocean/sunlight';
import { Mist } from './vfx/mist';
import { Coast, createCoastUniforms } from './world/coast';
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

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 12000);
const field = new WaveField(defaultOcean());
const noise = createNoiseTexture();
const skyUniforms = createSkyUniforms();
const coastUniforms = createCoastUniforms();
const ocean = new OceanMesh(field, skyUniforms, coastUniforms, noise, PRESETS[state.quality].oceanDensity);
const figure = new RiderMesh(skyUniforms);
const spray = new Spray(skyUniforms, noise);
const wake = new Wake(noise, skyUniforms);
const mist = new Mist(ocean, skyUniforms, noise);
mist.setShare(PRESETS[state.quality].particles);
const coast = new Coast(skyUniforms, coastUniforms, noise, skyUniforms.uSunDir.value);
coast.setDetail(PRESETS[state.quality].coastDetail);
const post = new Post(renderer, noise, PRESETS[state.quality]);
const clouds = new THREE.Texture();
clouds.generateMipmaps = false;
clouds.minFilter = THREE.LinearFilter;
clouds.wrapS = THREE.RepeatWrapping;
/** Baked scenery. The game is playable while it is still loading. */
const scenery = Promise.all([
  coast.load('/world/coast.bin'),
  figure.load('/world/rider.bin'),
  new THREE.ImageLoader().loadAsync('/world/clouds.webp').then((image) => {
    clouds.image = image;
    clouds.needsUpdate = true;
  }),
]).then(() => true, (error: unknown) => {
  console.error('Scenery failed to load', error);
  return false;
});
let sceneryReady = false;
void scenery.then((ok) => (sceneryReady = ok));
scene.add(createSky(skyUniforms, clouds), coast.mesh, ocean.mesh, wake.mesh, figure.group, mist.mesh, spray.mesh);

let simTime = Number(query.get('t') ?? 60);
const surfer = new SurferController(field, defaultSurfer(), simTime);
const chase = new ChaseCamera();
const bot = new Bot();
const score = new Score();
const hud = new Hud(showUi);
const audio = new AudioEngine('/audio/music.m4a');
const auto = new AutoQuality();
let controls: InputState = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, up: 0, boost: false, pump: false, kick: false, hold: false };
/** Keys pressed by a test or a screenshot script instead of the player. */
let scripted: RideInput | null = null;

function rideInput(): RideInput {
  if (scripted) return scripted;
  if (state.bot || hud.titleOpen) return bot.input(surfer);
  if (state.camera === 'free') return { lean: 0, trim: 0, pump: false };
  return { lean: controls.moveX, trim: controls.moveY, pump: controls.pump, kick: controls.kick, hold: controls.hold };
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
      post.cut();
      wake.clear();
    }
    const result = score.onEvent(e);
    if (hud.titleOpen) continue;
    audio.onEvent(e);
    if (result) hud.showTrick(result);
    if (e.type === 'wipeout') hud.showFall();
    if (e.type === 'wipeout') post.splash(1);
    if (e.type === 'land') post.splash(e.quality === 'sketchy' ? 0.75 : 0.5);
    if (e.type === 'board') hud.learned('board');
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
  post.resize();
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
  coast.setDetail(PRESETS[name].coastDetail);
  post.setOptions(PRESETS[name]);
  mist.setShare(PRESETS[name].particles);
  resize();
};

const panel = createDebugPanel(state, loop, field.config, surfer.config, audio.volumes, post, {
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

let closeTurn = Number(query.get('look') ?? 0.5);
const closeUp = Number(query.get('near') ?? 4);
let sunlight = 1;
/** Puts everything that is drawn in its place for time `t`. */
function drawWorld(rider: SurferPose, alpha: number, t: number, originX: number, seconds: number): void {
  const target = sunAt(field, rider.position, t, skyUniforms.uSunDir.value);
  sunlight += (target - sunlight) * Math.min(1, seconds * 8);
  ocean.update(t, originX, camera.position);
  mist.update(field.config.peelSpeed, field.config.waveHeight, field.config.peakSpacing);
  coast.update(originX, camera.position);
  figure.update(surfer.figure(rider, alpha, FIXED_DT), originX, t, sunlight, camera.position, ocean.casters);
  wake.update(field, t, originX, sunlight);
  spray.update(originX, sunlight);
}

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
  } else if (state.camera === 'rider') {
    // Close-up from the shore side; `look` and dragging walk round the rider.
    closeTurn += controls.lookX;
    const p = addScaled(rider.position, v3(0, 0.75), 1);
    pose = { position: { x: p.x + Math.sin(closeTurn) * closeUp, y: p.y + 0.35, z: p.z + Math.cos(closeTurn) * closeUp }, target: p, fov: 40 };
  } else pose = posePreset(state.camera, field, t);
  lastPose = pose;

  // The scene is rendered relative to the camera's X (floating origin).
  const originX = pose.position.x;
  camera.position.set(0, pose.position.y, pose.position.z);
  camera.lookAt(pose.target.x - originX, pose.target.y, pose.target.z);
  camera.rotateZ(roll);
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  drawWorld(rider, alpha, t, originX, seconds);
  hud.update(surfer, score, seconds, surfer.side < 0);
  audio.update(surfer, loop.paused);

  timer.begin();
  post.render(scene, camera, originX, loop.paused ? 0 : elapsed / 1000);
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
    __game: { frames(): number; drive(input: RideInput, seconds: number): void; ready(): boolean; time(): number; stats(): ReturnType<Stats['summary']>; benchmark(frames: number): number[]; rider(): { x: number; q: number; speed: number; lean: number; recovers: number; xi: number; d: number; mode: string; y: number }; score(): number; quality(): string; audio: AudioEngine; gpu: string };
  }
}
const gl = renderer.getContext();
const info = gl.getExtension('WEBGL_debug_renderer_info');
window.__game = {
  frames: () => frames,
  /** Plays `seconds` at once with these keys held. */
  drive: (input, seconds) => {
    scripted = input;
    for (let i = 0; i < seconds / FIXED_DT; i++) {
      simulate(FIXED_DT);
      if (i % 2) chase.update(surfer.interpolated(1), surfer.side, field, simTime, 2 * FIXED_DT);
    }
    scripted = null;
  },
  /** Baked scenery has loaded and is on screen. */
  ready: () => sceneryReady,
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
      simulate(1 / 60);
      const rider = surfer.interpolated(1);
      chase.update(rider, surfer.side, field, simTime, 1 / 60);
      drawWorld(rider, 1, simTime, lastPose.position.x, 1 / 60);
      post.render(scene, camera, lastPose.position.x, 1 / 60);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return performance.now() - start;
    });
  },
  gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
};
