import GUI from 'lil-gui';
import { CAMERA_MODES, type CameraMode } from './camera/debugCameras';
import type { FixedLoop } from './core/loop';
import type { OceanConfig } from './ocean/config';
import { chaseConfig } from './camera/chaseCamera';
import type { SurferConfig } from './surfer/config';
import { PRESETS, type QualityName } from './quality/presets';

export interface DebugState {
  camera: CameraMode;
  quality: QualityName;
  wireframe: boolean;
  bot: boolean;
}

export interface DebugHooks {
  onCamera(mode: CameraMode): void;
  onQuality(name: QualityName): void;
  onWireframe(on: boolean): void;
  onGeometry(): void;
}

export function createDebugPanel(state: DebugState, loop: FixedLoop, ocean: OceanConfig, surfer: SurferConfig, hooks: DebugHooks): GUI {
  const gui = new GUI({ title: 'Debug (F1)' });
  gui.add(state, 'camera', [...CAMERA_MODES]).onChange(hooks.onCamera).listen();
  gui.add(state, 'quality', Object.keys(PRESETS)).onChange(hooks.onQuality);
  gui.add(loop, 'paused').listen();
  gui.add(loop, 'timeScale', 0.05, 2, 0.05);
  gui.add(state, 'wireframe').onChange(hooks.onWireframe);
  gui.add(state, 'bot').listen();
  const ride = gui.addFolder('Surfer').close();
  ride.add(surfer, 'gravity', 5, 20, 0.1);
  ride.add(surfer, 'drag', 0, 0.03, 0.0005);
  ride.add(surfer, 'shoulderDrag', 0, 0.1, 0.001);
  ride.add(surfer, 'waterCarry', 0, 1, 0.01);
  ride.add(surfer, 'grip', 1, 20, 0.1);
  ride.add(surfer, 'turnRate', 0.5, 5, 0.05);
  ride.add(surfer, 'turnAccel', 10, 80, 1);
  ride.add(surfer, 'leanRate', 1, 20, 0.5);
  ride.add(surfer, 'lineAssist', 0, 3, 0.05);
  ride.add(surfer, 'pumpBoost', 0, 12, 0.1);
  ride.add(surfer, 'pocketAccel', 0, 10, 0.1);
  const chase = gui.addFolder('Chase camera').close();
  chase.add(chaseConfig, 'distance', 4, 20, 0.1);
  chase.add(chaseConfig, 'height', 0, 8, 0.1);
  chase.add(chaseConfig, 'lookAhead', 0, 20, 0.1);
  chase.add(chaseConfig, 'lookUp', -2, 6, 0.1);
  chase.add(chaseConfig, 'fov', 40, 90, 1);
  chase.add(chaseConfig, 'turnLag', 0.5, 12, 0.1);
  const wave = gui.addFolder('Wave').close();
  wave.add(ocean, 'waveHeight', 2, 12, 0.1).onFinishChange(hooks.onGeometry);
  wave.add(ocean, 'waveSpacing', 110, 220, 1).onFinishChange(hooks.onGeometry);
  wave.add(ocean, 'peelSpeed', 4, 18, 0.1);
  wave.add(ocean, 'crestVariation', 0, 0.3, 0.01);
  wave.add(ocean, 'crestWobble', 0, 6, 0.1);
  wave.add(ocean, 'rippleScale', 0, 3, 0.05);
  return gui;
}
