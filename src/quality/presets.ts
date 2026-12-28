import type { OceanDetail } from '../ocean/oceanMesh';

export interface QualityPreset {
  /** Side of the finished picture against the screen. */
  renderScale: number;
  /** Side of the drawn scene against the finished picture; earlier frames fill in the rest. */
  share: number;
  ocean: OceanDetail;
  /** MSAA samples of the scene buffer. */
  samples: number;
  /** Motion blur taps, 0 = off. */
  blurTaps: number;
  /** Shafts of sunlight. */
  rays: boolean;
  /** Distance factor for fine terrain, rocks and plants. */
  detail: number;
  /** Share of the mist, spray and plants. */
  particles: number;
  /** Side of the picture the rider is drawn in on their own. */
  portrait: number;
  /** Layers of the hair. */
  hair: number;
  /** Side of the rider's shadow map, 0 = none. */
  shadow: number;
  /** Other surfers on the water. */
  crew: number;
}

export const PRESETS = {
  low: { renderScale: 0.67, share: 0.68, ocean: { grid: 48, cell: 0.7, columns: 112, rows: 52, waves: 12, fine: 3 }, samples: 0, blurTaps: 0, rays: true, detail: 0.55, particles: 0.35, portrait: 512, hair: 7, shadow: 0, crew: 4 },
  medium: { renderScale: 1, share: 0.62, ocean: { grid: 72, cell: 0.45, columns: 200, rows: 84, waves: 20, fine: 4 }, samples: 0, blurTaps: 5, rays: true, detail: 0.8, particles: 0.65, portrait: 768, hair: 12, shadow: 512, crew: 7 },
  high: { renderScale: 1, share: 0.75, ocean: { grid: 96, cell: 0.3, columns: 300, rows: 120, waves: 28, fine: 5 }, samples: 0, blurTaps: 6, rays: true, detail: 1.25, particles: 1, portrait: 1024, hair: 18, shadow: 1024, crew: 8 },
  ultra: { renderScale: 1, share: 0.85, ocean: { grid: 104, cell: 0.27, columns: 320, rows: 136, waves: 32, fine: 6 }, samples: 0, blurTaps: 8, rays: true, detail: 1.7, particles: 1.4, portrait: 1280, hair: 22, shadow: 2048, crew: 8 },
} satisfies Record<string, QualityPreset>;

export type QualityName = keyof typeof PRESETS;
export const isQuality = (v: string | null): v is QualityName => v !== null && v in PRESETS;
