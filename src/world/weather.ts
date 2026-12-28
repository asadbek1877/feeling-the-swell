import * as THREE from 'three';
import { DAY, hourAt, lightningAt, moonAcross, moonHeight, nightAt, stormAt, sunAcross, sunHeight, windAt } from './climate';
import type { SkyUniforms } from './sky';

type Rgb = [number, number, number];
interface Light {
  /** Elevation of the sun, degrees. */
  up: number;
  sun: Rgb;
  sky: Rgb;
  zenith: Rgb;
  middle: Rgb;
  horizon: Rgb;
  glow: Rgb;
}

/** Light by height of the sun, from the deep of the night to a clear noon. */
const LIGHTS: Light[] = [
  { up: -17, sun: [0, 0, 0], sky: [0.062, 0.097, 0.165], zenith: [0.004, 0.011, 0.035], middle: [0.012, 0.03, 0.082], horizon: [0.04, 0.075, 0.14], glow: [0.1, 0.15, 0.235] },
  { up: -6, sun: [0, 0, 0], sky: [0.13, 0.15, 0.25], zenith: [0.01, 0.022, 0.085], middle: [0.045, 0.065, 0.19], horizon: [0.2, 0.17, 0.3], glow: [0.62, 0.3, 0.25] },
  { up: 0, sun: [0.75, 0.25, 0.08], sky: [0.17, 0.18, 0.29], zenith: [0.022, 0.05, 0.17], middle: [0.12, 0.15, 0.34], horizon: [0.46, 0.32, 0.38], glow: [1.5, 0.58, 0.22] },
  { up: 6, sun: [1.35, 0.74, 0.34], sky: [0.19, 0.225, 0.32], zenith: [0.04, 0.085, 0.21], middle: [0.16, 0.24, 0.4], horizon: [0.52, 0.45, 0.46], glow: [1.6, 0.86, 0.38] },
  { up: 13, sun: [1.55, 1.05, 0.62], sky: [0.21, 0.27, 0.38], zenith: [0.04, 0.095, 0.25], middle: [0.13, 0.26, 0.47], horizon: [0.48, 0.53, 0.6], glow: [1.5, 0.98, 0.55] },
  { up: 25, sun: [1.6, 1.3, 0.94], sky: [0.23, 0.33, 0.46], zenith: [0.035, 0.115, 0.32], middle: [0.105, 0.3, 0.6], horizon: [0.44, 0.61, 0.76], glow: [1.25, 1.03, 0.76] },
  { up: 42, sun: [1.32, 1.22, 1.02], sky: [0.28, 0.46, 0.68], zenith: [0.012, 0.115, 0.45], middle: [0.05, 0.33, 0.84], horizon: [0.38, 0.7, 0.98], glow: [0.82, 0.92, 0.94] },
];
const MOONLIGHT: Rgb = [0.36, 0.46, 0.6];
/** How much of each colour is left under storm clouds, and the grey it turns to. */
const GREY: Record<'zenith' | 'middle' | 'horizon' | 'glow', Rgb> = { zenith: [0.3, 0.36, 0.42], middle: [0.38, 0.45, 0.52], horizon: [0.62, 0.7, 0.76], glow: [0.78, 0.8, 0.8] };

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Sun, moon, wind, clouds and storms over the hours. A pure function of the time. */
export class WeatherSystem {
  /** 0..1, also drives the short waves. */
  wind = 0.5;
  /** Direction the wind blows to, radians from +Z towards +X; off the land here. */
  windAngle = Math.PI - 0.4;
  storm = 0;
  night = 0;
  /** 0..1, light of a lightning right now. */
  flash = 0;
  /** Seconds since the last lightning and how near it was, for the thunder. */
  strike = { age: 99, near: 0 };
  /** Share of the sky that clouds cover, on top of a fair day, in half a minute: they take that long to draw. */
  coverAhead = 0;
  /** Where the light will come from in half a minute. */
  readonly lightAhead = new THREE.Vector3();
  elevation = 24;
  /** Set to hold the sun still, for screenshots and tests: its height in degrees. */
  fixed: number | null = null;
  /** The same for the hour (0..1) and the storm (0..1). */
  hour: number | null = null;
  gale: number | null = null;
  /** The same for the side the light comes from. */
  across: number | null = null;

  constructor(private readonly sky: SkyUniforms) {
    this.update(0);
  }

  /** Place of the sun, or of the moon once the sun is well below the horizon. */
  private light(phase: number, out: THREE.Vector3): { sun: number; moon: boolean } {
    const sun = this.fixed ?? sunHeight(phase), moon = sun < -4;
    const across = this.across ?? (moon ? moonAcross(phase) : sunAcross(phase));
    const e = (Math.max(2.5, moon ? moonHeight(phase) : sun) * Math.PI) / 180;
    out.set(-Math.sin(across) * Math.cos(e), Math.sin(e), -Math.cos(across) * Math.cos(e));
    return { sun, moon };
  }

  /** Seconds from the light a new sky is drawn for to the time it is seen. */
  ahead = 32;

  update(t: number): void {
    const { day, phase: real } = hourAt(t), phase = this.hour ?? real, u = this.sky;
    const { sun, moon } = this.light(phase, u.uSunDir.value);
    this.elevation = sun;
    this.night = this.fixed !== null ? 0 : nightAt(phase);
    this.storm = this.gale ?? (this.fixed !== null || this.hour !== null ? 0 : stormAt(t));
    this.wind = this.gale !== null ? 0.35 + 0.55 * this.gale : windAt(t);
    this.windAngle = Math.PI - 0.4 + 0.35 * Math.sin(t / 173);
    const soon = t + this.ahead, ahead = hourAt(soon);
    this.light(this.hour ?? ahead.phase, this.lightAhead);
    const fair = 0.05 * Math.sin(t / 137) + 0.03 * Math.sin(day * 2.4);
    this.coverAhead = fair + 0.25 * (this.gale ?? (this.hour !== null || this.fixed !== null ? 0 : stormAt(soon)));

    let k = 0;
    while (k < LIGHTS.length - 2 && sun > LIGHTS[k + 1].up) k++;
    const a = LIGHTS[k], b = LIGHTS[k + 1], m = Math.min(1, Math.max(0, (sun - a.up) / (b.up - a.up)));
    const at = (key: Exclude<keyof Light, 'up'>, i: number) => a[key][i] + (b[key][i] - a[key][i]) * m;
    // Lightning lights up everything for a moment, softly: one swell of light, no flicker.
    this.strike = lightningAt(t);
    this.flash = this.storm > 0.3 ? smooth(0, 0.06, this.strike.age) * Math.exp(-this.strike.age * 5) * (0.35 + 0.65 * this.strike.near) : 0;
    const veil = 1 - (moon ? 0.4 : 0.7) * this.storm, direct = moon ? smooth(-5, -11, sun) * smooth(0.985, 0.94, phase) : smooth(-2, 3, sun);
    const c = (i: number) => (moon ? MOONLIGHT[i] : at('sun', i)) * direct * veil;
    u.uSunColor.value.setRGB(c(0), c(1), c(2));
    const s = (i: number) => at('sky', i) * (1 + (0.45 * this.night - 0.18) * this.storm) + this.flash * [0.5, 0.58, 0.72][i];
    u.uSkyLight.value.setRGB(s(0), s(1), s(2));
    const bright = (at('horizon', 0) + at('horizon', 1) + at('horizon', 2)) / 3;
    const paint = (uniform: THREE.IUniform<THREE.Color>, key: 'zenith' | 'middle' | 'horizon' | 'glow') => {
      const v = (i: number) => at(key, i) + (GREY[key][i] * bright * 0.8 - at(key, i)) * 0.82 * this.storm + this.flash * [0.22, 0.26, 0.36][i];
      uniform.value.setRGB(v(0), v(1), v(2));
    };
    paint(u.uZenith, 'zenith');
    paint(u.uMiddle, 'middle');
    paint(u.uHorizon, 'horizon');
    paint(u.uGlow, 'glow');
    // The glow stays where the sun went down, then wanders over to the moon.
    const side = phase > 0.85 ? moonAcross(phase) : sunAcross(phase) + (moonAcross(phase) - sunAcross(phase)) * smooth(-8, -16, sun);
    if (moon) u.uGlowDir.value.set(-Math.sin(side), -Math.cos(side));
    else u.uGlowDir.value.set(u.uSunDir.value.x, u.uSunDir.value.z).normalize();
    u.uHaze.value = 1 + 0.35 * Math.sin(t / 97) + 0.5 * smooth(14, 6, sun) * (1 - this.night) + 1.1 * this.storm;
    u.uNight.value = this.night;
    u.uMoon.value = moon ? 1 : 0;
    u.uStorm.value = this.storm;
    // Water that glows where it is stirred: only in the dark, best on calm nights.
    u.uLiving.value = smooth(0.35, 1, this.night) * (1 - 0.45 * this.storm);
  }

  /** The way along the waves that leads towards a low sun or the moon: 1 to +X. */
  facing(t: number): -1 | 1 {
    this.update(t);
    return this.sky.uSunDir.value.x > 0 ? 1 : -1;
  }

  /** Game time a little after sunrise: low, warm light, and the first evening a few minutes away. */
  static morning(after = 0): number {
    return Math.ceil(after / (3 * DAY)) * 3 * DAY + (0.03 + 0.03 * Math.random()) * DAY;
  }
}
