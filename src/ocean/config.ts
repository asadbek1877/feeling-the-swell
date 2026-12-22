import data from '../../data/ocean.json';

export interface Ripple {
  length: number;
  amplitude: number;
  angle: number;
  phase: number;
}

export interface OceanConfig {
  /** Trough-to-crest scale of a fully grown wave, metres. */
  waveHeight: number;
  /** Speed towards the shore (+Z), m/s. */
  waveSpeed: number;
  waveSpacing: number;
  /** Speed at which the break runs along the crest, m/s. */
  peelSpeed: number;
  /** Distance between neighbouring peaks along X, metres. */
  peakSpacing: number;
  breakStartZ: number;
  shoreZ: number;
  crestVariation: number;
  crestWobble: number;
  rippleScale: number;
  ripples: Ripple[];
}

export const defaultOcean = (): OceanConfig => structuredClone(data) as OceanConfig;
