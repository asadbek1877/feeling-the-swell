import data from '../../data/player.json';

export type PlayerConfig = typeof data;
export const defaultPlayer = (): PlayerConfig => structuredClone(data);
