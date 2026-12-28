/**
 * Hours of the day and storms as pure functions of the game time. The sea, the
 * light, the wind and the sound all ask here, so they always agree.
 */

/** Length of a day in seconds of play: over a quarter of an hour of light, then dusk, night and dawn. */
export const DAY = 1680;
/** The game clock starts a little after sunrise. */
const DAWN = 60;
/** Phase of the sunset. */
const DUSK = 0.66;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface Hour {
  /** Which day it is, from 0. */
  day: number;
  /** 0 sunrise, 0.33 noon, 0.62 sunset, 0.74..0.93 night. */
  phase: number;
}
export function hourAt(t: number): Hour {
  const days = (t + DAWN) / DAY, day = Math.floor(days);
  return { day, phase: days - day };
}

/** Height of the sun in degrees; far below the horizon at night. */
export function sunHeight(phase: number): number {
  // The power keeps the sun low for minutes at both ends of the day, where the light is best.
  if (phase < DUSK) return -3 + 32 * Math.sin((Math.PI * phase) / DUSK) ** 1.3;
  return phase < 0.85 ? -3 - 15 * smooth(DUSK, 0.75, phase) : -18 + 15 * smooth(0.92, 1, phase);
}
/** Height of the moon in degrees. */
export const moonHeight = (phase: number) => 7 + 7 * Math.sin(Math.PI * Math.min(1, Math.max(0, (phase - 0.68) / 0.27)));
/**
 * Where sun and moon stand, radians from the open sea towards -X. The sun comes
 * up at one end of the waves and goes down at the other, so that somebody who
 * rides along a wave has it ahead and its path of light on the water.
 */
export function sunAcross(phase: number): number {
  const way = phase > 0.85 ? 1 : Math.cos((Math.PI * Math.min(phase, DUSK)) / DUSK);
  return SIDEWAYS * Math.sign(way) * Math.abs(way) ** 0.6;
}
export const moonAcross = (phase: number) => 1.45 + (SIDEWAYS - 1.45) * smooth(0.72, 0.94, phase);
const SIDEWAYS = 1.8;

/** 0 by day, 1 when it is dark. */
export const nightAt = (phase: number) => smooth(0.665, 0.75, phase) * (1 - smooth(0.93, 0.99, phase));

/** Storms: none on the first day, by day on the second, late in the third night, then again. */
const STORMS: ([from: number, to: number] | null)[] = [null, [0.26, 0.38], [0.79, 0.89]];
/** 0 calm, 1 storm at its height. It builds and dies down over about a minute. */
export function stormAt(t: number): number {
  const { day, phase } = hourAt(t), storm = STORMS[((day % 3) + 3) % 3];
  if (!storm) return 0;
  return smooth(storm[0] - 0.03, storm[0] + 0.015, phase) * (1 - smooth(storm[1] - 0.01, storm[1] + 0.035, phase));
}

/** 0..1: strength of the wind, with its gusts. */
export function windAt(t: number): number {
  const slow = 0.36 + 0.2 * Math.sin(t / 61 + 0.8) + 0.1 * Math.sin(t / 23), gust = 0.5 * Math.sin(t * 0.21) + 0.5 * Math.sin(t * 0.083 + 1.3);
  const storm = stormAt(t);
  return Math.min(1, slow * (1 - storm) + 0.86 * storm + (0.05 + 0.09 * storm) * gust);
}

/** How much higher than usual the waves are that break at time `t`. */
export const swellAt = (t: number) => 1 + 0.24 * stormAt(t);
/** Height of the short open sea compared with a usual day. */
export const roughAt = (t: number) => 0.72 + 0.6 * windAt(t) + 0.45 * stormAt(t);

/** Seconds since the last lightning at time `t`, and how near it was (0..1). */
export function lightningAt(t: number): { age: number; near: number } {
  const slot = 17;
  for (let k = Math.floor(t / slot); k >= Math.floor(t / slot) - 1; k--) {
    const noise = (n: number) => Math.abs(Math.sin(k * 127.1 + n * 311.7) * 43758.5453) % 1;
    const at = (k + 0.1 + 0.8 * noise(1)) * slot;
    if (at <= t && noise(2) < 0.8 && stormAt(at) > 0.6) return { age: t - at, near: noise(3) };
  }
  return { age: 99, near: 0 };
}
