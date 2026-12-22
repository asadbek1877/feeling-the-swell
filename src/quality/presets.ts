export interface QualityPreset {
  renderScale: number;
  oceanDensity: number;
}

export const PRESETS = {
  low: { renderScale: 0.65, oceanDensity: 0.25 },
  medium: { renderScale: 0.85, oceanDensity: 0.5 },
  high: { renderScale: 1, oceanDensity: 1 },
  ultra: { renderScale: 1.25, oceanDensity: 1.5 },
} satisfies Record<string, QualityPreset>;

export type QualityName = keyof typeof PRESETS;
export const isQuality = (v: string | null): v is QualityName => v !== null && v in PRESETS;
