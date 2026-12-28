import * as THREE from 'three';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import type { PlayerController } from '../player/playerController';
import type { PlayerEvent } from '../player/types';
import type { Post } from '../post/post';
import type { EnvironmentManager } from '../world/environmentManager';
import { Bubbles } from './bubbles';
import { Mist } from './mist';
import { Rain } from './rain';
import { Spray } from './spray';
import { Wake } from './wake';

interface Struck {
  height: number;
  quiet: number;
}

/** Everything that flies, foams and bubbles; driven by what the player and the waves do. */
export class VFXManager {
  readonly group = new THREE.Group();
  readonly spray: Spray;
  readonly mist: Mist;
  readonly wake: Wake;
  readonly bubbles: Bubbles;
  readonly rain: Rain;
  /** A wave has hit a rock: place and power 0..1. */
  onImpact: (p: Vec3, power: number) => void = () => undefined;
  private readonly struck = new Map<object, Struck>();
  private dripAt = 0;

  constructor(private readonly environment: EnvironmentManager, private readonly post: Post) {
    const { sky, noise, ocean } = environment;
    this.mist = new Mist(ocean, sky, noise);
    this.spray = new Spray(sky, noise, this.mist.rider);
    this.wake = new Wake(ocean, sky);
    this.bubbles = new Bubbles(sky);
    this.rain = new Rain(sky, ocean.shared.uEye);
    this.group.add(this.rain.mesh, this.wake.mesh, this.mist.mesh, this.spray.mesh, this.bubbles.mesh);
  }

  setShare(share: number): void {
    this.spray.share = Math.min(1, share);
    this.mist.setShare(share);
  }

  onEvent(e: PlayerEvent, player: PlayerController): void {
    this.spray.onEvent(e, player);
    // Water on the lens.
    const lean = Math.sign(player.pose.lean) || (Math.random() < 0.5 ? -1 : 1);
    if (e.type === 'wipeout') {
      this.post.splash(1, lean);
      this.post.splash(0.5, -lean);
    } else if (e.type === 'land') {
      // The deeper the board digs in, the more comes up, on both sides of it.
      const deep = Math.min(1, 0.12 + ((e.slam ?? 8) / 26) ** 1.4 + (e.quality === 'sketchy' ? 0.22 : 0));
      this.post.splash(deep, lean);
      this.post.splash(deep * 0.6, -lean);
    }
    // Through the torn top of the wave, and in the fan of a hard turn, the lens gets its share.
    else if (e.type === 'launch') this.post.splash(e.over ? (player.surface.breakDistance < 0.5 ? 1 : 0.55) : 0.28, e.over ? 0 : player.side);
    else if (e.type === 'turn' && e.power > 0.4) this.post.splash(0.42 * e.power, lean);
    else if (e.type === 'surface') this.post.splash(e.passed ? 1 : 0.7);
    else if (e.type === 'barrel') this.post.splash(0.75, -player.side);
    else if (e.type === 'spawn') {
      this.wake.clear();
      this.post.lens.clear();
    }
  }

  /** Once per physics step. */
  step(player: PlayerController, sea: OceanSimulation, dt: number): void {
    const w = this.environment.weather;
    this.spray.windX = Math.sin(w.windAngle) * w.wind * 5;
    this.spray.windZ = Math.cos(w.windAngle) * w.wind * 5;
    this.spray.step(player, sea, dt);
    this.bubbles.step(player, dt);
    this.wake.record(player, sea.time);
  }

  update(player: PlayerController, sea: OceanSimulation, eye: THREE.Vector3, submerged: boolean, sun: number, dt: number): void {
    const p = player.pose.position;
    this.mist.rider.value.set(p.x, p.y + 0.8, p.z);
    this.wake.update(sea.time, sun);
    this.spray.update(sun, player.surface);
    this.mist.update(sea, eye, dt);
    this.bubbles.update(sea, eye, submerged, sea.time);
    const { storm, wind, windAngle } = this.environment.weather;
    this.rain.amount = Math.min(1, Math.max(0, (storm - 0.35) / 0.5));
    this.rain.update(sea.time, Math.sin(windAngle) * wind * 9, Math.cos(windAngle) * wind * 9, this.spray.share, submerged);
    // Drops in the air cannot be seen from below; the ones that fell in would hang there as fog.
    if (submerged) this.spray.mesh.visible = this.mist.mesh.visible = false;
    if (dt <= 0) return;
    this.strikeRocks(sea, eye, dt);
    // Spray drifts onto the lens in the barrel and beside white water.
    this.dripAt -= dt;
    if (this.dripAt < 0 && !submerged) {
      const near = player.inBarrel ? 0.5 : player.mode === 'ride' && player.surface.breakDistance < 1 ? 0.22 : player.surface.white > 0.5 ? 0.6 : 0;
      // Single drops at high speed.
      const speck = (player.mode === 'ride' && player.physics.waterSpeed > 14 ? 0.14 : 0) + 0.2 * this.rain.amount;
      // From the side of the wall, otherwise from anywhere.
      if (near || speck) this.post.splash(Math.max(near, speck), player.rideFrame ? player.side * (player.inBarrel ? -1 : 1) : Math.random() < 0.5 ? -1 : 1);
      this.dripAt = 0.35 + Math.random() * 0.8;
    }
  }

  private strikeRocks(sea: OceanSimulation, eye: THREE.Vector3, dt: number): void {
    let checked = 0;
    for (const r of this.environment.rocks.near(eye.x, eye.z, 150)) {
      if (r.waterline < 1.4 || checked > 40) continue;
      checked++;
      // Water on the side the swell comes from.
      const height = sea.heightAt(r.x, r.z - r.waterline), old = this.struck.get(r);
      if (!old) {
        this.struck.set(r, { height, quiet: Math.random() * 3 });
        continue;
      }
      const rise = (height - old.height) / dt;
      old.height = height;
      old.quiet -= dt;
      if (old.quiet > 0 || rise < 0.26 || rise > 20 || height < 0.08) continue;
      const power = Math.min(12, 1.4 + rise * 4.2 + height * 1.8) * (0.75 + 0.5 * Math.random()), p = { x: r.x, y: height, z: r.z - r.waterline * 0.9 };
      this.spray.impact(p, 0, 1, Math.min(6, r.waterline), power);
      this.onImpact(p, power / 12);
      old.quiet = 2.5 + Math.random() * 3;
    }
    if (this.struck.size > 400) this.struck.clear();
  }
}
