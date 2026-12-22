import GUI from 'lil-gui';
import { CAMERA_MODES, type CameraMode } from './camera/debugCameras';
import type { FixedLoop } from './core/loop';
import type { OceanConfig } from './ocean/config';
import { PRESETS, type QualityName } from './quality/presets';

export interface DebugState {
  camera: CameraMode;
  quality: QualityName;
  wireframe: boolean;
}

export interface DebugHooks {
  onCamera(mode: CameraMode): void;
  onQuality(name: QualityName): void;
  onWireframe(on: boolean): void;
  onGeometry(): void;
}

export function createDebugPanel(state: DebugState, loop: FixedLoop, ocean: OceanConfig, hooks: DebugHooks): GUI {
  const gui = new GUI({ title: 'Debug (F1)' });
  gui.add(state, 'camera', [...CAMERA_MODES]).onChange(hooks.onCamera).listen();
  gui.add(state, 'quality', Object.keys(PRESETS)).onChange(hooks.onQuality);
  gui.add(loop, 'paused').listen();
  gui.add(loop, 'timeScale', 0.05, 2, 0.05);
  gui.add(state, 'wireframe').onChange(hooks.onWireframe);
  const wave = gui.addFolder('Wave');
  wave.add(ocean, 'waveHeight', 2, 12, 0.1).onFinishChange(hooks.onGeometry);
  wave.add(ocean, 'waveSpacing', 110, 220, 1).onFinishChange(hooks.onGeometry);
  wave.add(ocean, 'peelSpeed', 4, 18, 0.1);
  wave.add(ocean, 'crestVariation', 0, 0.3, 0.01);
  wave.add(ocean, 'crestWobble', 0, 6, 0.1);
  wave.add(ocean, 'rippleScale', 0, 3, 0.05);
  return gui;
}
