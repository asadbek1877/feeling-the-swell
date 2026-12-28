import * as THREE from 'three';
import { AudioManager, type Around } from './audio/audioManager';
import type { Ears } from './audio/space';
import '@fontsource-variable/sofia-sans/wght.css';
import '@fontsource-variable/sofia-sans-extra-condensed/wght-italic.css';
import './ui/ui.css';
import { cameraConfig, DynamicCamera, type CameraView } from './camera/dynamicCamera';
import { FreeCamera, watch, type CameraMode } from './camera/viewCameras';
import { CharacterModel } from './character/characterModel';
import { Input, type InputState } from './core/input';
import { Pacer } from './core/pacer';
import { FIXED_DT, FixedLoop } from './core/loop';
import { v3 } from './core/vec';
import { createDebugPanel, type DebugState } from './debugPanel';
import { CrewView, LOOKS, TASTES } from './character/crewView';
import { Attempt, boardLook, finish, MISSIONS, rivalLevel, shortsLook, trained, type MissionPlan } from './game/career';
import { ontoWaveNear, Rival } from './game/rival';
import { Bot } from './game/bot';
import { Gates } from './game/gates';
import { Rogue } from './game/rogue';
import { Crew } from './game/crew';
import { Emotion } from './game/emotion';
import { findLineUp } from './game/lineUp';
import { save, saved } from './game/save';
import { number, t } from './i18n';
import { Score } from './game/score';
import { defaultOcean, SPOTS } from './ocean/config';
import { OceanSimulation } from './ocean/oceanSimulation';
import { WaveSpawner } from './ocean/waveSpawner';
import { defaultPlayer } from './player/config';
import { PlayerController } from './player/playerController';
import type { PlayerEvent, PlayerInput } from './player/types';
import { Post } from './post/post';
import { AutoQuality, guessQuality } from './quality/auto';
import { cardName, reopen, windowPlan } from './quality/card';
import { fullScreen } from './core/fullScreen';
import { isQuality, PRESETS, type QualityName } from './quality/presets';
import { GpuTimer, Stats } from './quality/stats';
import { GameHud } from './ui/gameHud';
import { Menu } from './ui/menu';
import { VFXManager } from './vfx/vfxManager';
import { EnvironmentManager } from './world/environmentManager';
import { roughAt, swellAt } from './world/climate';
import { WeatherSystem } from './world/weather';
import { loadWorldMap } from './world/worldMap';

// URL options keep screenshots and tests repeatable:
// ?t=60 start time, bot=1, spot=reef&since=3 put the player on a wave, at=x,z, cam=, paused=1, ui=0, q=high, sun=20 (height of the sun), hour=0.7 (0 sunrise, 0.33 noon, 0.62 sunset, 0.8 night), across=1 (where the light stands, see climate.ts), storm=1, crew=0 (alone on the water), who=3 (look at another surfer)
const query = new URLSearchParams(location.search);
const option = (name: string, fallback: number) => (query.has(name) ? Number(query.get(name)) : fallback);
const startQuality = query.get('q');
const state: DebugState = {
  camera: (query.get('cam') ?? 'dynamic') as CameraMode,
  quality: isQuality(startQuality) ? startQuality : 'high',
  autoQuality: !isQuality(startQuality),
  bot: query.get('bot') === '1',
  crew: query.get('crew') !== '0',
};

const renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
document.body.append(renderer.domElement);
renderer.info.autoReset = false;
const gl = renderer.getContext();
const cardInfo = gl.getExtension('WEBGL_debug_renderer_info');
const gpu = String(gl.getParameter(cardInfo ? cardInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
const auto = new AutoQuality(guessQuality(gpu) === 'low');
if (state.autoQuality) state.quality = guessQuality(gpu);

/** Where the files of the game lie: the build may be opened from any folder. */
const FILES = import.meta.env.BASE_URL;
const map = await loadWorldMap(`${FILES}world/world.bin`);
const sea = new OceanSimulation(map, defaultOcean(), new WaveSpawner(SPOTS, option('seed', 1), swellAt), roughAt);
const environment = new EnvironmentManager(renderer, sea, PRESETS[state.quality]);
if (query.has('sun')) environment.weather.fixed = option('sun', 20);
if (query.has('hour')) environment.weather.hour = option('hour', 0.2);
if (query.has('across')) environment.weather.across = option('across', 1);
if (query.has('storm')) environment.weather.gale = option('storm', 1);
const post = new Post(renderer, environment.noise, environment.sky, PRESETS[state.quality]);
const model = new CharacterModel(environment.sky, environment.noise, environment.ocean.shared, post.portrait.shared);
model.setShadow(PRESETS[state.quality].shadow);
model.setHair(PRESETS[state.quality].hair);
post.body = model.group;
post.onPortrait = (on) => {
  model.solid = on;
  model.fullHair = on;
};
environment.ocean.shared.uUnder.value = post.solid.texture;
environment.ocean.shared.uUnderDepth.value = post.solid.depthTexture;

const vfx = new VFXManager(environment, post);
vfx.setShare(PRESETS[state.quality].particles);

const scene = new THREE.Scene();
// The scene is drawn several times for one picture, but everything is put in its place only once.
scene.matrixWorldAutoUpdate = false;
scene.background = new THREE.Color(0.012, 0.09, 0.12);
const crewView = new CrewView(environment);
scene.add(environment.group, model.group, vfx.group, crewView.group);
post.bodies.push(...crewView.places);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 12000);

let simTime = option('t', 60);
sea.setTime(simTime);
const player = new PlayerController(sea, trained(defaultPlayer()));
player.collide = environment.rocks.collide;

/** The mission that is running, and the other surfer in it. */
let attempt: Attempt | null = null;
let rival: Rival | null = null;
/** Waves that come for the player out in the middle of the sea, and the rocks there. */
const rogue = new Rogue(sea);
const gates = new Gates(environment.gardens.arches, (p, most) => environment.rocks.clearance(p, most));
/** Everybody else on the water. */
const crew = new Crew(sea, TASTES, environment.rocks.collide);
/** A mission leaves some room. */
function setCrew(): void {
  const before = crew.size, many = state.crew ? PRESETS[state.quality].crew : 0;
  crew.size = attempt ? Math.min(5, many) : many;
  if (crew.size > before) crew.gather(player, before);
}
/** Points of the free ride that have been turned into coins. */
let paid = 0;

/** Puts the player on the biggest wave of a set, `since` seconds after it began to break. */
function onWave(spot: string, set: number, since: number, side: -1 | 1, distance: number, xi: number): void {
  const i = Math.max(0, SPOTS.findIndex((s) => s.id === spot));
  const best = sea.waves.spawner.set(SPOTS[i], i, set).reduce((a, b) => (b.height > a.height ? b : a));
  simTime = best.breakTime + since;
  sea.setTime(simTime);
  player.placeOnWave(sea.waves.states.find((s) => s.wave.id === best.id) ?? sea.waves.stateOf(best, simTime), side, distance, xi);
}
if (query.has('since')) onWave(query.get('spot') ?? 'reef', 3, option('since', 3), option('side', 1) > 0 ? 1 : -1, option('d', 3), option('xi', 0.95));
else if (query.has('at')) {
  const [x, z] = query.get('at')!.split(',').map(Number);
  player.spawn(x, z);
}
const cam = new DynamicCamera();
cam.collide = environment.rocks.collide;
const free = new FreeCamera();
if (query.has('eye')) {
  // ?eye=x,y,z&to=x,y,z holds the camera anywhere.
  const [a, b] = ['eye', 'to'].map((k) => (query.get(k) ?? '0,0,0').split(',').map(Number));
  free.copy({ position: v3(...a), target: v3(...b), fov: 60, roll: 0, submerged: false });
  state.camera = 'free';
}
const audio = new AudioManager(`${FILES}audio`);
const bot = new Bot(sea, query.get('spot') ?? 'reef');
const input = new Input(renderer.domElement);
const score = new Score();
/** What the surfer feels; voice, camera and picture follow it. */
const emotion = new Emotion();
const hud = new GameHud();
const showUi = query.get('ui') !== '0';
hud.visible = showUi;
const stats = new Stats(query.has('stats'));
const cards = { name: cardName(gpu), now: guessQuality(gpu) === 'low' ? 'saving' as const : 'strong' as const, vsync: true, app: false, reopen: null as typeof reopen | null };
void windowPlan().then((plan) => {
  if (plan) Object.assign(cards, { vsync: plan.vsync, app: plan.app, reopen });
  if (cards.now === 'strong') auto.aim(cards.vsync);
});
const menu: Menu = new Menu({
  card: cards,
  full: fullScreen,
  crew: {
    get on() {
      return state.crew;
    },
    set on(on) {
      state.crew = on;
      setCrew();
    },
  },
  volumes: audio.volumes, sound: audio, comfort: post, camera: cameraConfig, hud,
  quality: () => (state.autoQuality ? 'auto' : state.quality),
  setQuality: (q) => {
    state.autoQuality = q === 'auto';
    setQuality(q === 'auto' ? guessQuality(gpu) : q);
  },
  showFps: (on) => stats.show(on || query.has('stats')),
});
vfx.onImpact = (p, power) => audio.impact(p, power);
let controls: InputState = input.sample();
/** Keys pressed by a test instead of the player. */
let scripted: Partial<InputState> | null = null;

function playerInput(dt: number): PlayerInput {
  if (state.bot || menu.live) return bot.input(player, dt);
  const c = state.camera === 'free' ? { ...controls, moveX: 0, moveY: 0 } : controls;
  return cam.steer(scripted ? { ...c, ...scripted } : c, player, dt);
}

/** One physics step; the only place that changes the game state. */
function simulate(dt: number): void {
  simTime += dt;
  sea.setTime(simTime);
  const { wind, windAngle } = environment.weather;
  player.wind.x = Math.sin(windAngle) * wind * 7;
  player.wind.z = Math.cos(windAngle) * wind * 7;
  player.tired = emotion.effort;
  player.step(playerInput(dt), dt);
  const cry = emotion.step(player, environment.weather.storm, dt);
  if (cry && !menu.live) {
    audio.speak(cry);
    // What is heard is also seen.
    player.animator.shout(cry.level);
    if ((cry.cry === 'joy' || cry.cry === 'laugh') && player.mode === 'ride' && !player.inBarrel) player.animator.cheer(cry.level > 0.85);
  }
  score.step(dt);
  const edge = score.follow(player, dt);
  if (edge && !menu.live) hud.showTrick(edge);
  for (const e of player.events.splice(0)) react(e);
  const way = gates.step(player, dt);
  if (way && !menu.live) {
    hud.showTrick(score.rocks(way));
    emotion.brave(way === 'arch');
    crew.admire(player, way === 'arch');
  }
  if (!menu.live && !attempt) rogue.step(player, environment.weather.storm, dt);
  if (rival) for (const e of rival.step(player, inView, dt)) crewView.onEvent(e, rival.player);
  for (const { mate, event } of crew.step(player, view.position, inView, dt)) {
    if (event.type !== 'cheer') crewView.onEvent(event, mate.player);
    if (!menu.live) audio.onOther(event, mate.player.pose.position, LOOKS[mate.index].body === 'woman', mate.index);
  }
  crewView.step(crew, rival, sea, PRESETS[state.quality].particles, dt);
  if (attempt && !attempt.over) {
    attempt.step(player, score, rival?.points ?? 0, dt);
    if (attempt.over) endMission(attempt);
  }
  vfx.step(player, sea, dt);
  // Skin and cloth stay wet for a while.
  const soaked = player.mode === 'dive' || player.mode === 'wipeout' || player.mode === 'swim' ? 1 : player.mode === 'paddle' ? 0.55 : 0.4;
  model.wet += (soaked - model.wet) * (soaked > model.wet ? 5 : 0.045) * dt;
}

function react(e: PlayerEvent): void {
  vfx.onEvent(e, player);
  emotion.onEvent(e);
  if (e.type === 'spawn') {
    cam.reset();
    post.cut();
    rogue.clear();
    crew.gather(player);
  } else if (e.type === 'wipeout') {
    cam.shake(0.5 + 0.05 * Math.min(10, e.height));
    cam.knock(-2.5, Math.random() - 0.5);
  } else if (e.type === 'land') {
    const hit = Math.min(1.4, (e.slam ?? 8) / 15);
    cam.shake(0.18 + 0.24 * hit + (e.quality === 'sketchy' ? 0.15 : 0));
    cam.knock(-5 * hit, (e.quality === 'sketchy' ? 1.6 : 0.5) * (Math.random() < 0.5 ? -1 : 1) * hit);
  } else if (e.type === 'launch') {
    // Leaving the crest: a push from below, and a hard hit when it is through breaking water.
    const through = e.over && player.surface.breakDistance < 0.5;
    cam.knock(0.18 * e.speed, 0);
    cam.surge(4 * e.speed);
    cam.shake(through ? 0.6 : 0.1 + 0.015 * e.speed);
  } else if (e.type === 'turn') {
    cam.shake(0.2 * e.power);
    cam.knock(-0.6 * e.power, -0.5 * Math.sign(player.pose.lean) * e.power);
  } else if (e.type === 'takeoff') cam.surge(30 + 6 * Math.min(12, e.height));
  else if (e.type === 'stroke') cam.knock(0.12 * e.power, 0.1 * e.side * e.power);
  else if (e.type === 'surface') {
    cam.shake(0.3);
    cam.knock(2.2, 0.4);
  } else if (e.type === 'dive') cam.knock(-2.4, 0.3);
  const result = score.onEvent(e, player.surface.height);
  attempt?.onEvent(e, result?.parts.filter((p) => p.name !== 'over' && p.name !== 'air' && p.name !== 'bigAir').length ?? 0);
  if (menu.live) return;
  audio.onEvent(e);
  if (result) {
    hud.showTrick(result);
    if (result.points > 900) crew.admire(player, result.points > 2600);
  }
  if (e.type === 'wipeout') hud.showFall(e.reason);
  else if (e.type === 'takeoff') hud.learn('takeoff');
  else if (e.type === 'launch') hud.learn(e.over ? 'over' : 'launch');
  else if (e.type === 'kickout') saved.records.ride = Math.max(saved.records.ride, Math.round(e.distance));
  else if (e.type === 'surface' && e.passed) hud.learn('dive');
  else if (e.type === 'barrel') hud.learn('barrel');
  else if (e.type === 'land') {
    if (e.flips || e.shoves || e.hold) hud.learn('boardTrick');
    // The first flights are records too, but nobody needs to hear that.
    if (e.air > saved.records.air + 0.05 && saved.records.air > 2) hud.showRecord(t('hud.recordAir', { n: number(e.air, 1) }));
    saved.records.air = Math.max(saved.records.air, e.air);
  }
}
const loop = new FixedLoop(simulate);
loop.paused = query.get('paused') === '1';

const timer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
const pacer = new Pacer(renderer.getContext() as WebGL2RenderingContext);

function resize(): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * PRESETS[state.quality].renderScale);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  post.resize(PRESETS[state.quality].share * (state.autoQuality ? auto.scale : 1));
  (environment.ocean.shared.uScreen.value as THREE.Vector2).copy(post.small);
}
addEventListener('resize', resize);
resize();

function setQuality(name: QualityName): void {
  state.quality = name;
  environment.setQuality(PRESETS[name]);
  post.setOptions(PRESETS[name]);
  model.setShadow(PRESETS[name].shadow);
  model.setHair(PRESETS[name].hair);
  crewView.setHair(Math.max(4, Math.round(PRESETS[name].hair * 0.4)));
  setCrew();
  vfx.setShare(PRESETS[name].particles);
  resize();
}

let sunlight = 1;
/** Seconds since the light was last looked up and the display last written. */
let shade = 1, written = 1;
const shadowCentre = { x: 0, y: 0, z: 0 };
let view: CameraView = { position: { x: 0, y: 5, z: 0 }, target: { x: 0, y: 5, z: 1 }, fov: 60, roll: 0, submerged: false };
/** Development: who is in the middle of the picture (-1 = the player), from which side and distance. */
const watching = { who: option('who', -1), look: option('look', 0), near: option('near', 4) };
/** Puts everything that is drawn in its place, `alpha` of the way through the last physics step. */
function place(alpha: number, seconds: number): void {
  const t = simTime - (1 - alpha) * FIXED_DT;
  sea.setTime(t);
  const pose = player.interpolated(alpha);
  if (state.camera === 'free') view = free.update(controls, seconds, sea);
  else if (state.camera === 'dynamic') {
    cam.tension = emotion.tension;
    cam.tremor = emotion.tremor;
    view = cam.update(player, pose, sea, seconds);
  } else {
    const { who, look, near } = watching, other = crew.mates[who], a = other ? crew.alpha(other, alpha) : 0;
    view = watch(state.camera, other?.player ?? player, other ? other.player.interpolated(a) : pose, sea, look, near);
  }
  camera.position.set(view.position.x, view.position.y, view.position.z);
  camera.lookAt(view.target.x, view.target.y, view.target.z);
  camera.rotateZ(view.roll);
  camera.fov = view.fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  if ((shade += seconds) > 0.03 || seconds === 0) {
    sunlight += (environment.sunlightAt(pose.position) - sunlight) * Math.min(1, shade * 8);
    shade = 0;
  }
  model.update(player.figure(pose, alpha, FIXED_DT), t, seconds, sunlight, Math.min(1, player.speed / 24), player.speed, camera.position, environment.ocean.casters);
  const body = pose.position;
  crewView.update(crew, rival, alpha, FIXED_DT, t, seconds, camera);
  post.rider.set(body.x, body.y + 0.6, body.z);
  Object.assign(shadowCentre, { x: body.x, y: body.y + 0.6, z: body.z });
  environment.update(camera, t, seconds, view.submerged);
  vfx.update(player, sea, camera.position, view.submerged, sunlight, seconds);
  const churned = view.submerged ? Math.min(1, Math.max(player.surface.white, player.mode === 'wipeout' ? 0.85 : 0)) : 0;
  post.rush = Math.min(1, player.speed / 24);
  post.pulse = menu.live ? 0 : emotion.pulse * Math.min(1, cameraConfig.shake);
  post.bow = 0.075 * cameraConfig.body;
  audio.effort = Math.max(emotion.effort, 0.8 * emotion.shock);
  post.murk += (churned - post.murk) * Math.min(1, seconds * (churned > post.murk ? 9 : 0.9));
  post.under += ((view.submerged ? 1 : 0) - post.under) * Math.min(1, seconds * 14);
  sea.setTime(simTime);
}

const onScreen = new THREE.Vector3();
const project = (p: { x: number; y: number; z: number }) => {
  onScreen.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
  const front = onScreen.z < -0.1;
  onScreen.applyMatrix4(camera.projectionMatrix);
  // The bent glass moves everything but the middle and the corners a little outwards.
  const x = onScreen.x / 2, y = onScreen.y / 2, a = camera.aspect, r2 = Math.min(1, (x * x * a * a + y * y) / (0.25 * (a * a + 1))), bow = 1 / (1 - post.bow * (1 - r2));
  return { x: 0.5 + x * bow, y: 0.5 - y * bow, front };
};
/** Whether somebody could see what appears there. */
const inView = (p: { x: number; y: number; z: number }): boolean => {
  const at = project(p);
  return at.front && at.x > -0.1 && at.x < 1.1 && Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 180;
};
function draw(seconds: number): void {
  scene.updateMatrixWorld();
  model.fullHair = false;
  model.renderShadow(renderer, shadowCentre);
  post.renderSolid(scene, camera, (on) => {
    model.solid = on;
    // Seen from above, somebody who stands on the board has nothing under water but the board.
    model.boardOnly = on && environment.lean && (player.mode === 'ride' || player.mode === 'air');
  });
  post.render(scene, camera, seconds);
}

/** Where the ears are: at the camera, facing the way it looks. */
const ears: Ears = { position: v3(), right: v3(1), up: v3(0, 1), ahead: v3(0, 0, -1), submerged: false };
const others = crew.mates.map(({ player: p }) => ({ get position() { return p.pose.position; }, get velocity() { return p.pose.velocity; }, get gliding() { return p.mode === 'ride'; } }));
const around: Around = {
  weather: environment.weather, paused: false, menu: true, combo: 0, pulse: 0, others: [], rock: null, rogue: null,
  gull: () => environment.birds.near(view.position),
};
let listened = 0;
function listen(seconds: number): void {
  const e = camera.matrixWorld.elements;
  Object.assign(ears.position, view.position);
  Object.assign(ears.right, { x: e[0], y: e[1], z: e[2] });
  Object.assign(ears.up, { x: e[4], y: e[5], z: e[6] });
  Object.assign(ears.ahead, { x: -e[8], y: -e[9], z: -e[10] });
  ears.submerged = view.submerged;
  if (listened++ % 20 === 0) {
    const r = environment.rocks.nearest(view.position.x, view.position.z, 60);
    around.rock = r && { at: v3(r.x, 1, r.z), size: r.waterline };
    around.others = state.crew ? others.slice(0, crew.size) : [];
  }
  around.paused = loop.paused;
  around.menu = menu.titleOpen;
  around.combo = score.combo;
  around.pulse = post.pulse;
  around.rogue = rogue.wave;
  audio.update(player, sea, ears, around, seconds);
}
// ---- Main menu, game, pause ----
let shows = 0;
/** Behind the main menu the bot shows what the game is about. */
function showcase(): void {
  // In the last hour of the day, sometimes the first or a moonlit one, always towards the light.
  if (!query.has('hour')) setSky([0.6, 0.6, 0.08, 0.6, 0.84][shows % 5], null);
  onWave(['reef', 'ridge', 'heart'][shows % 3], 2 + (shows % 6), 2.4, environment.weather.facing(simTime), 3, 0.95);
  shows++;
  cam.reset();
  post.cut();
}
/** Puts the player in front of the next good wave, with the view on it. */
function toLineUp(): void {
  const at = player.pose.position, home = Math.hypot(at.x, at.z + 100) > 900 ? { x: 160, z: 0 } : at;
  const place = findLineUp(sea, home);
  if (place) player.spawn(place.x, place.z, v3(place.dirX, 0, place.dirZ));
  else player.spawn();
  // On the feet and moving from the first second.
  player.go(11);
  cam.reset(Math.atan2(player.pose.forward.x, player.pose.forward.z));
  post.cut();
}
const store = () => {
  if (attempt || menu.live) {
    save();
    return;
  }
  const earned = Math.floor((score.total - paid) / 1000);
  saved.career.coins += earned;
  paid += earned * 1000;
  saved.records.score = Math.max(saved.records.score, score.total);
  const p = player.pose.position;
  saved.game = { score: score.total, x: p.x, z: p.z, time: simTime };
  save();
};
let playing = false;
/** Escape pressed while the screen was still dark: pause as soon as the game is there. */
let pauseNext = false;
function play(on: boolean): void {
  playing = on;
  loop.paused = !on && !menu.live;
  hud.visible = showUi && on;
  document.body.classList.toggle('playing', on && gui._hidden);
  input.clear();
}
/** Hour and storm of a mission; without them the weather follows the game time again. */
function setSky(hour: number | null, gale: number | null): void {
  environment.weather.hour = hour;
  environment.weather.gale = gale;
  environment.renewed = true;
}
function leaveMission(): void {
  attempt = rival = null;
  setCrew();
  setSky(null, null);
}
/** Off the menu and straight onto a wave: the clock runs from the first moment. */
async function beginMission(m: MissionPlan): Promise<void> {
  audio.unlock();
  pauseNext = false;
  if (m.goal === 'rival') await crewView.loadRival(`${FILES}world`);
  await menu.fade(() => {
    score.reset();
    setSky(m.hour, m.storm ?? null);
    // Towards the light, which lies on the water ahead.
    onWave(m.spot, 2 + Math.floor(Math.random() * 40), 1.8, environment.weather.facing(simTime), 4, 0.95);
    cam.reset(Math.atan2(player.pose.forward.x, player.pose.forward.z));
    post.cut();
    vfx.wake.clear();
    attempt = new Attempt(m);
    rival = null;
    setCrew();
    if (m.goal === 'rival') {
      rival = new Rival(sea, m.spot);
      rival.level = rivalLevel(m);
      rival.join(player);
      crewView.clearRival();
    }
    menu.close();
    play(true);
    hud.showStart(attempt);
    if (pauseNext) setPaused(true);
  });
}
function endMission(a: Attempt): void {
  const points = score.total, outcome = finish(a.plan, a.stars, points);
  save();
  menu.showResult({ ...outcome, plan: a.plan, value: a.value, points });
  play(false);
}
/** Leaves the main menu. */
function begin(fresh: boolean): void {
  audio.unlock();
  pauseNext = false;
  void menu.fade(() => {
    const old = fresh ? null : saved.game;
    leaveMission();
    score.reset();
    if (old) score.total = old.score;
    paid = score.total;
    // A new game begins on a bright day; the first evening comes a few minutes later.
    simTime = old?.time ?? WeatherSystem.morning(Math.random() * 40000);
    sea.setTime(simTime);
    if (old) player.spawn(old.x, old.z);
    toLineUp();
    menu.close();
    play(true);
    store();
    if (pauseNext) setPaused(true);
  });
}
function setPaused(on: boolean): void {
  if (menu.live || on === !playing) return;
  if (on) {
    store();
    menu.showPause();
  } else menu.close();
  play(!on);
}
function toMain(missions = false): void {
  store();
  void menu.fade(() => {
    leaveMission();
    if (missions) menu.showMissions();
    else menu.showMain();
    play(false);
    score.reset();
    showcase();
  });
}
menu.onStart = begin;
menu.onResume = () => setPaused(false);
menu.onMission = (m) => void beginMission(m);
menu.onTry = (ware, id) => model.wear(boardLook(ware === 'board' ? id : undefined), shortsLook(ware === 'shorts' ? id : undefined));
menu.onTrain = () => void Object.assign(player.config, trained(defaultPlayer()));
menu.unsaved = () => !attempt && score.total > 1000;
menu.onRestart = () => {
  if (attempt) {
    void beginMission(attempt.plan);
    return;
  }
  begin(true);
};
menu.onMain = toMain;
menu.onMove = () => audio.unlock();

const gui = createDebugPanel(state, loop, player.config, environment.weather, (q) => setQuality(q));
gui.hide();
const titled = showUi && !['t', 'bot', 'cam', 'since', 'at', 'eye', 'paused'].some((k) => query.has(k));
if (titled) {
  menu.showMain();
  hud.visible = false;
  showcase();
} else playing = !loop.paused;
for (const kind of ['keydown', 'pointerdown']) addEventListener(kind, () => audio.unlock());
const away = () => showUi && playing && !query.has('bot') && setPaused(true);
document.addEventListener('visibilitychange', () => document.hidden && away());
addEventListener('blur', away);

let ready = false;
let previous = performance.now();
let frames = 0;
let idle = 0;
function frame(now: number): void {
  requestAnimationFrame(frame);
  if (!pacer.ready(now)) return;
  const elapsed = now - previous;
  previous = now;
  if (!ready) return;
  const pause = input.consume('Escape') || input.consumePad(9);
  if (pause && !menu.open) {
    if (playing) setPaused(true);
    else pauseNext = true;
  }
  if ((input.consume('KeyR') || input.consumePad(8)) && playing) {
    // In a mission straight onto the next wave: the clock is running.
    if (!attempt || !ontoWaveNear(sea, player, player.pose.position)) toLineUp();
  }
  if (input.consume('F1')) {
    gui.show(gui._hidden);
    document.body.classList.toggle('playing', playing && gui._hidden);
  }
  menu.pad(elapsed / 1000);
  if (menu.titleOpen && ((player.mode !== 'ride' && player.mode !== 'air') || player.rideTime > 24)) {
    // The next wave, a moment after this one is over.
    if ((idle += elapsed) > 1800 || player.rideTime > 24) {
      showcase();
      idle = 0;
    }
  } else idle = 0;
  if (input.consume('KeyM')) audio.muted = !audio.muted;

  controls = input.sample();
  const even = pacer.even(elapsed), alpha = loop.advance(even / 1000);
  const seconds = loop.paused ? 0 : Math.min(even, 100) / 1000;
  renderer.info.reset();
  place(alpha, seconds);
  timer.begin();
  draw(seconds);
  timer.end();
  pacer.sent();
  listen(seconds);
  // Fast screens get the display with every second picture.
  if (showUi && playing && (written += seconds) > 0.009) {
    hud.showGoal(attempt, rival && { points: rival.points, head: { ...rival.player.pose.position, y: rival.player.pose.position.y + 2.1 } }, project);
    hud.threat = rogue.wave;
    hud.update(player, score, sea, scripted ? { ...controls, ...scripted } : controls, project, written);
    written = 0;
  }
  stats.gpuMs = timer.ms;
  stats.push(elapsed, `${(renderer.info.render.triangles / 1000).toFixed(0)}k tri · ${renderer.info.render.calls} calls`);
  frames++;
  if (state.autoQuality && !loop.paused) {
    const better = auto.push(elapsed, timer.ms, state.quality);
    if (better) setQuality(better);
  }
}

/** Builds every shader now: the first splash or dive must not stop the game for a compiler. */
async function warmUp(): Promise<void> {
  // The water reads the shadow map, so that has to exist first.
  place(1, 1 / 60);
  model.renderShadow(renderer, shadowCentre);
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (!o.visible) hidden.push(o);
    o.visible = true;
  });
  await post.warmUp(scene, camera);
  await environment.warmUp();
  for (const o of hidden) o.visible = false;
  // Two whole frames, so that the first one on the screen has nothing left to load.
  const pixel = new Uint8Array(4);
  for (let i = 0; i < 2; i++) {
    place(1, 1 / 60);
    draw(1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  }
}
for (let i = 0; i < option('skip', 0) / FIXED_DT; i++) simulate(FIXED_DT);
void Promise.all([environment.load(), model.load(`${FILES}world`), crewView.load(`${FILES}world`)]).then(warmUp).then(() => {
  ready = true;
  menu.loaded();
});
requestAnimationFrame(frame);

const game = {
  mission: (id: string) => beginMission(MISSIONS.find((m) => m.id === id)!),
  attempt: () => attempt,
  rival: () => rival,
  crew: () => crew,
  rogue,
  frames: () => frames,
  ready: () => ready,
  time: () => simTime,
  player,
  sea,
  cam,
  environment,
  model,
  crewView,
  timer,
  audio,
  score,
  vfx,
  hud,
  view: () => view,
  watching,
  exposure: () => post.exposure,
  stats: () => stats.summary(),
  quality: () => state.quality,
  /** Plays `seconds` at once with these keys held. */
  drive: (keys: Partial<InputState>, seconds: number) => {
    scripted = keys;
    for (let i = 0; i < seconds / FIXED_DT; i++) {
      simulate(FIXED_DT);
      if (i % 2) place(1, 2 * FIXED_DT);
    }
    scripted = null;
  },
  run: (on: boolean) => {
    loop.paused = !on;
  },
  /** Holds these keys until called again with null. */
  hold: (keys: Partial<InputState> | null) => (scripted = keys),
  // Reading a pixel back waits for the GPU, so each value is the full cost of one frame in ms.
  benchmark: (count: number) => {
    const pixel = new Uint8Array(4);
    return Array.from({ length: count }, () => {
      const start = performance.now();
      simulate(1 / 120);
      simulate(1 / 120);
      renderer.info.reset();
      place(1, 1 / 60);
      draw(1 / 60);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return performance.now() - start;
    });
  },
  /** Work of the last frame and what is held in memory. */
  programs: () => renderer.info.programs?.length ?? 0,
  programSource: (i: number) => gl.getShaderSource((renderer.info.programs![i] as unknown as { fragmentShader: WebGLShader }).fragmentShader)?.slice(-900),
  load: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
  /** Milliseconds of the processor for one frame: rules, picture (commands only), HUD. */
  processor: (count: number) => {
    const sum = { rules: 0, picture: 0, hud: 0 };
    for (let i = 0; i < count; i++) {
      const a = performance.now();
      simulate(1 / 120);
      simulate(1 / 120);
      const b = performance.now();
      place(1, 1 / 60);
      draw(1 / 60);
      const c = performance.now();
      hud.update(player, score, sea, controls, project, 1 / 60);
      sum.rules += b - a;
      sum.picture += c - b;
      sum.hud += performance.now() - c;
      gl.finish();
    }
    return { rules: sum.rules / count, picture: sum.picture / count, hud: sum.hud / count };
  },
  gpu,
};
export type GameApi = typeof game;
declare global {
  interface Window {
    __game: GameApi;
  }
}
window.__game = game;
