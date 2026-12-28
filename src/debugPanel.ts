import GUI from 'lil-gui';
import { cameraConfig } from './camera/dynamicCamera';
import { WATCH_MODES, type CameraMode } from './camera/viewCameras';
import type { FixedLoop } from './core/loop';
import type { PlayerConfig } from './player/config';
import { PRESETS, type QualityName } from './quality/presets';
import type { WeatherSystem } from './world/weather';

export interface DebugState {
  camera: CameraMode;
  quality: QualityName;
  autoQuality: boolean;
  bot: boolean;
  /** Other surfers round the player. */
  crew: boolean;
}

/** Tuning panel for development, opened with F1. */
export function createDebugPanel(state: DebugState, loop: FixedLoop, player: PlayerConfig, weather: WeatherSystem, onQuality: (q: QualityName) => void): GUI {
  const gui = new GUI({ title: 'Debug (F1)' });
  gui.add(state, 'camera', [...WATCH_MODES]).listen();
  gui.add(state, 'quality', Object.keys(PRESETS)).onChange(onQuality).listen();
  gui.add(state, 'autoQuality').listen();
  gui.add(state, 'bot').listen();
  gui.add(loop, 'paused').listen();
  gui.add(loop, 'timeScale', 0.05, 2, 0.05);
  const sun = { hold: weather.fixed !== null, height: weather.elevation };
  const light = () => (weather.fixed = sun.hold ? sun.height : null);
  gui.add(sun, 'hold').name('hold the sun').onChange(light);
  gui.add(sun, 'height', 4, 42, 0.5).name('sun, degrees').onChange(light);
  const sky = { hold: weather.hour !== null || weather.gale !== null, hour: weather.hour ?? 0.3, storm: weather.gale ?? 0 };
  const climate = () => {
    weather.hour = sky.hold ? sky.hour : null;
    weather.gale = sky.hold ? sky.storm : null;
  };
  gui.add(sky, 'hold').name('hold hour and storm').onChange(climate);
  gui.add(sky, 'hour', 0, 1, 0.01).onChange(climate);
  gui.add(sky, 'storm', 0, 1, 0.05).onChange(climate);
  const view = gui.addFolder('Camera').close();
  view.add(cameraConfig, 'fov', 40, 90, 1);
  view.add(cameraConfig, 'fovSpeed', 0, 30, 1);
  view.add(cameraConfig, 'shake', 0, 2, 0.05);
  const body = gui.addFolder('Player').close();
  for (const [key, value] of Object.entries(player)) if (typeof value === 'number' && value > 0) body.add(player, key as keyof PlayerConfig, 0, value * 3);
  // Give the keyboard back to the game after every click in the panel.
  const release = () => setTimeout(() => (document.activeElement as HTMLElement | null)?.blur());
  gui.domElement.addEventListener('change', release);
  gui.domElement.addEventListener('click', (e) => {
    if (e.target instanceof HTMLButtonElement) release();
  });
  return gui;
}
