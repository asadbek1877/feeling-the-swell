export interface QualityPreset {
  renderScale: number;
  oceanDensity: number;
  /** MSAA samples of the scene buffer. */
  samples: number;
  /** Motion blur taps, 0 = off. */
  blurTaps: number;
  /** Map samples between terrain vertices. */
  coastDetail: number;
  /** Share of the mist and spray sprites. */
  particles: number;
}

export const PRESETS = {
  low: { renderScale: 0.65, oceanDensity: 0.25, samples: 0, blurTaps: 0, coastDetail: 6, particles: 0.3 },
  medium: { renderScale: 0.85, oceanDensity: 0.5, samples: 2, blurTaps: 5, coastDetail: 4, particles: 0.6 },
  high: { renderScale: 1, oceanDensity: 1, samples: 4, blurTaps: 9, coastDetail: 2, particles: 1 },
  ultra: { renderScale: 1.25, oceanDensity: 1.5, samples: 4, blurTaps: 12, coastDetail: 2, particles: 1.5 },
} satisfies Record<string, QualityPreset>;

export type QualityName = keyof typeof PRESETS;
export const isQuality = (v: string | null): v is QualityName => v !== null && v in PRESETS;
