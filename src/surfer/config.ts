import data from '../../data/surfer.json';

/** Tuning values in SI units; see data/surfer.json. */
export type SurferConfig = typeof data;
export const defaultSurfer = (): SurferConfig => structuredClone(data);
