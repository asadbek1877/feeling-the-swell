import ocean from '../../data/ocean.json';
import spots from '../../data/spots.json';

/** One travelling sine of the open-sea surface. */
export interface SwellComponent {
  length: number;
  amplitude: number;
  /** Direction of travel, degrees from +Z towards +X. */
  angle: number;
}

export interface OceanConfig {
  /** Scale of the long components (over 20 m) and of the short ones. */
  swellScale: number;
  chopScale: number;
  components: SwellComponent[];
}

/** A place where the sea bed makes waves break, and what they are like there. */
export interface Spot {
  id: string;
  kind: string;
  /** Where the middle wave of a set starts to break. */
  x: number;
  z: number;
  angle: number;
  height: [number, number];
  /** Waves in a set. */
  set: [number, number];
  /** Seconds between waves of a set, and of calm between sets. */
  interval: number;
  lull: number;
  /** Scatter of the breaking point along the crest and of the direction. */
  spread: number;
  angleSpread: number;
  halfWidth: number;
  /** How far the break runs to the left and right; 0 = the wave never breaks. */
  reach: [number, number];
  /** Speed of the break along the crest as a share of the wave speed. */
  peel: [number, number];
  /** Shape variant, see profile.ts */
  hollow: number;
  /** Seconds a wave can be seen coming, and rolls on after the break has ended. */
  approach: number;
  roll: number;
}

export const defaultOcean = (): OceanConfig => structuredClone(ocean) as OceanConfig;
/** Waves that run across the others, out at sea. */
export const SIDE_SWELL = 'Side swell';
export const SPOTS = spots as unknown as Spot[];
