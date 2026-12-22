import GUI from 'lil-gui';
import { CAMERA_MODES, type CameraMode } from './camera/debugCameras';
import type { FixedLoop } from './core/loop';
import type { OceanConfig } from './ocean/config';
import { chaseConfig } from './camera/chaseCamera';
import type { Volumes } from './audio/engine';
import type { SurferConfig } from './surfer/config';
import { PRESETS, type QualityName } from './quality/presets';

export interface DebugState {
  camera: CameraMode;
  quality: QualityName;
  wireframe: boolean;
  bot: boolean;
  autoQuality: boolean;
}

export interface DebugHooks {
  onCamera(mode: CameraMode): void;
  onQuality(name: QualityName): void;
  onWireframe(on: boolean): void;
  onGeometry(): void;
}

export function createDebugPanel(state: DebugState, loop: FixedLoop, ocean: OceanConfig, surfer: SurferConfig, volumes: Volumes, comfort: { motionBlur: boolean; lensDrops: boolean }, hooks: DebugHooks): GUI {
  const gui = new GUI({ title: 'Debug (F1)' });
  gui.add(state, 'camera', [...CAMERA_MODES]).onChange(hooks.onCamera).listen();
  gui.add(state, 'quality', Object.keys(PRESETS)).onChange(hooks.onQuality).listen();
  gui.add(state, 'autoQuality').listen();
  gui.add(loop, 'paused').listen();
  gui.add(loop, 'timeScale', 0.05, 2, 0.05);
  gui.add(state, 'wireframe').onChange(hooks.onWireframe);
  gui.add(state, 'bot').listen();
  gui.add(comfort, 'motionBlur');
  gui.add(comfort, 'lensDrops');
  const ride = gui.addFolder('Surfer').close();
  ride.add(surfer, 'climbSpeed', 4, 16, 0.1);
  ride.add(surfer, 'dropSpeed', 4, 16, 0.1);
  ride.add(surfer, 'climbGain', 1, 14, 0.1);
  ride.add(surfer, 'leanRate', 2, 30, 0.5);
  ride.add(surfer, 'trimForward', 0, 12, 0.1);
  ride.add(surfer, 'trimBack', 0, 12, 0.1);
  ride.add(surfer, 'launchBase', 1, 10, 0.1);
  ride.add(surfer, 'popSpeed', 0, 8, 0.1);
  ride.add(surfer, 'airGravity', 6, 20, 0.1);
  ride.add(surfer, 'spinRate', 2, 14, 0.1);
  ride.add(surfer, 'flipRate', 2, 14, 0.1);
  const chase = gui.addFolder('Chase camera').close();
  chase.add(chaseConfig, 'distance', 4, 20, 0.1);
  chase.add(chaseConfig, 'height', 0, 8, 0.1);
  chase.add(chaseConfig, 'lookAhead', 0, 20, 0.1);
  chase.add(chaseConfig, 'lookUp', -2, 6, 0.1);
  chase.add(chaseConfig, 'fov', 40, 90, 1);
  chase.add(chaseConfig, 'turnLag', 0.5, 12, 0.1);
  const sound = gui.addFolder('Sound');
  sound.add(volumes, 'music', 0, 1, 0.01).listen();
  sound.add(volumes, 'effects', 0, 1, 0.01);
  const wave = gui.addFolder('Wave').close();
  wave.add(ocean, 'waveHeight', 2, 12, 0.1).onFinishChange(hooks.onGeometry);
  wave.add(ocean, 'waveSpacing', 110, 220, 1).onFinishChange(hooks.onGeometry);
  wave.add(ocean, 'peelSpeed', 4, 18, 0.1);
  wave.add(ocean, 'crestVariation', 0, 0.3, 0.01);
  wave.add(ocean, 'crestWobble', 0, 6, 0.1);
  wave.add(ocean, 'rippleScale', 0, 3, 0.05);
  // Give the keyboard back to the game after every click in the panel.
  const release = () => setTimeout(() => (document.activeElement as HTMLElement | null)?.blur());
  gui.domElement.addEventListener('change', release);
  gui.domElement.addEventListener('click', (e) => {
    if (e.target instanceof HTMLButtonElement) release();
  });
  return gui;
}
