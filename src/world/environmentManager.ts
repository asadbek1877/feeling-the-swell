import * as THREE from 'three';
import { clamp } from '../core/vec';
import { createFoamTexture } from '../ocean/foamTexture';
import { createNoiseTexture } from '../ocean/noiseTexture';
import { OceanMesh } from '../ocean/oceanMesh';
import type { OceanSimulation, Vec3 } from '../ocean/oceanSimulation';
import { Ripples } from '../ocean/ripples';
import type { QualityPreset } from '../quality/presets';
import { Clouds } from './clouds';
import { EnvProbe } from './envProbe';
import { createSky, createSkyUniforms, type SkyUniforms } from './sky';
import { Birds } from './birds';
import { Plants } from './plants';
import { Rocks } from './rocks';
import { buildGardens } from './gardens';
import { scatterPlants, scatterRocks } from './scatter';
import { Terrain } from './terrain';
import { WeatherSystem } from './weather';

const FILES = `${import.meta.env.BASE_URL}world`;

/** Everything that is there without the player: sea, sky, land and what grows and flies there. */
export class EnvironmentManager {
  /** Rocks to ride between, out at sea. */
  readonly gardens = buildGardens();
  readonly group = new THREE.Group();
  readonly sky: SkyUniforms = createSkyUniforms();
  readonly weather: WeatherSystem;
  readonly noise = createNoiseTexture();
  readonly ocean: OceanMesh;
  readonly terrain: Terrain;
  readonly probe: EnvProbe;
  readonly rocks: Rocks;
  readonly plants: Plants;
  readonly birds: Birds;
  private readonly ripples: Ripples;
  private readonly clouds: Clouds;
  private readonly dome: THREE.Mesh;

  constructor(renderer: THREE.WebGLRenderer, readonly sea: OceanSimulation, quality: QualityPreset) {
    this.weather = new WeatherSystem(this.sky);
    this.clouds = new Clouds(renderer);
    this.ripples = new Ripples(renderer);
    this.probe = new EnvProbe(renderer);
    this.ocean = new OceanMesh(sea, this.sky, this.ripples, createFoamTexture(renderer, quality.detail < 0.6 ? 2 : 8), this.probe.uniform);
    this.terrain = new Terrain(renderer, sea.map, this.ocean.uniforms.uWorld.value, this.sky, this.noise, this.ocean.uniforms.uSeaTime);
    this.probe.add(createSky(this.sky, this.clouds.uniforms), this.terrain.far);
    this.dome = createSky(this.sky, this.clouds.uniforms);
    this.rocks = new Rocks(renderer, [...scatterRocks(sea.map), ...this.gardens.rocks], this.terrain.uniforms);
    this.plants = new Plants(scatterPlants(sea.map), this.terrain.uniforms);
    this.birds = new Birds(this.sky, this.terrain.uniforms.uEye);
    this.ocean.shared.uRockRing.value = this.rocks.ring.texture;
    this.ocean.shared.uRockPlace.value = this.rocks.ringPlace;
    this.group.add(this.dome, this.terrain.group, this.rocks.group, this.plants.group, this.birds.mesh, this.ocean.group);
    this.setQuality(quality);
  }

  async load(): Promise<void> {
    await Promise.all([this.clouds.load(`${FILES}/clouds.webp`), this.rocks.load(FILES, this.pictureSide), this.plants.load(FILES), this.terrain.load(`${FILES}/ground.webp`)]);
  }

  /** What only shows itself later in the game. */
  warmUp(): Promise<void> {
    return this.clouds.warmUp();
  }

  private pictureSide = 1024;

  setQuality(q: QualityPreset): void {
    // Textures are read once, at the start.
    this.pictureSide = q.detail < 0.6 ? 512 : 1024;
    this.rocks.detail = this.plants.detail = q.detail;
    this.plants.setSamples(q.samples);
    this.ocean.setDetail(q.ocean);
    this.terrain.detail = q.detail;
    for (const seen of [this.rocks, this.plants, this.terrain]) seen.glance.forget();
    this.lean = this.clouds.lean = q.detail < 0.6;
    this.weather.ahead = this.lean ? 60 : 32;
    this.ripples.setSharpness(this.lean ? 2 : 4);
    this.ocean.shared.uLean.value = this.lean ? 1 : 0;
  }

  /** Set after a jump in time or weather. */
  renewed = false;
  /** On weak cards some things are drawn in turn or left out. */
  lean = false;
  private turn = 0;
  private rippled = -1;

  /** Call after `sea.setTime` with the camera already in its place. */
  update(camera: THREE.PerspectiveCamera, t: number, dt: number, submerged: boolean): void {
    this.weather.update(t);
    // Weak cards share the work out: ripples, a piece of sky, ripples, one side of what the water mirrors.
    this.turn = (this.turn + 1) % 4;
    // Nobody sees more than a hundred steps of a ripple in a second.
    if (this.lean ? this.turn % 2 === 0 : Math.abs(t - this.rippled) > 0.0095) this.ripples.update((this.rippled = t));
    if (this.renewed) this.clouds.renew();
    this.renewed = false;
    this.clouds.update(this.weather.lightAhead, this.weather.coverAhead, t, dt, !this.lean || this.turn === 1);
    this.terrain.update(camera, this.sky.uSunDir.value);
    this.rocks.update(camera);
    this.plants.update(camera, this.weather.wind);
    this.birds.update(t, dt, camera.position);
    if (!this.lean || this.turn === 3) this.probe.update(camera.position);
    this.ocean.shared.uWind.value = this.weather.wind * 2;
    this.ocean.shared.uSubmerged.value = submerged ? 1 : 0;
    // Between the sea bed and the surface there is only more water.
    this.dome.visible = !submerged;
    this.ocean.update(camera);
  }

  /** Share of direct sunlight at a point: waves and hills throw shadows. */
  sunlightAt(p: Vec3): number {
    const s = this.sky.uSunDir.value, flat = Math.hypot(s.x, s.z), rise = s.y / flat;
    let light = 1;
    for (const d of [1.5, 3.5, 7, 13, 24]) {
      const x = p.x + (s.x / flat) * d, z = p.z + (s.z / flat) * d;
      const over = p.y + d * rise - this.sea.heightAt(x, z);
      light = Math.min(light, clamp(0.5 + over / (0.35 + d * 0.09), 0, 1));
    }
    return light;
  }
}
