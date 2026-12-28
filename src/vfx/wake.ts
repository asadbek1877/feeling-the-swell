import * as THREE from 'three';
import type { OceanMesh } from '../ocean/oceanMesh';
import { SURFACE_DEFINES } from '../ocean/oceanUniforms';
import surface from '../ocean/shaders/surface.glsl?raw';
import type { PlayerController } from '../player/playerController';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';

const POINTS = 170;
const SPACING = 0.036; // seconds between points
const LIFE = (POINTS - 2) * SPACING;
/** Times are sent as seconds of this clock, so that they stay exact; it is much longer than any trail. */
const CLOCK = 4096;
/** Vertices across the trail, so that it bends with the hollow face and its edges can stand up. */
const ACROSS = 9;

/**
 * The trail of the board: churned foam in the middle, clearing with time, and on
 * both sides a small bow wave that runs outwards. In a turn the rail digs in, so
 * the outside of the trail is wider and whiter. Points are stored as rest
 * coordinates, i.e. bits of water; the graphics card puts them on the moving
 * surface, so the trail is lifted and stretched by the wave like real foam. It
 * also lets them grow old: only new points are ever sent to it.
 */
export class Wake {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly x = new Float32Array(POINTS);
  private readonly z = new Float32Array(POINTS);
  private head = 0;
  private last = -1e9;
  /** Seconds of foam since the ride began; lets a new trail fade in. */
  private started = 0;
  /** Rows of the strip that have changed since they were last sent. */
  private fresh = new Set<number>();

  constructor(ocean: OceanMesh, sky: SkyUniforms) {
    const g = new THREE.BufferGeometry(), index: number[] = [];
    for (const [name, size] of [['position', 3], ['aInfo', 4], ['aMore', 2]] as const) {
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(POINTS * ACROSS * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    // The points go round in a ring; the oldest one is always cut, so no end meets the other.
    for (let i = 0; i < POINTS; i++) {
      for (let k = 0; k < ACROSS - 1; k++) {
        const a = i * ACROSS + k, b = ((i + 1) % POINTS) * ACROSS + k;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...ocean.uniforms, ...sky, uFoam: ocean.shared.uFoam, uEye: ocean.shared.uEye, uSunShare: { value: 1 }, uNow: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: SURFACE_DEFINES + surface + /* glsl */ `
        attribute vec4 aInfo; // side, time it was made (-1 = never), strength, turn
        attribute vec2 aMore; // direction across the trail
        uniform float uNow;
        varying float vCut;
        varying vec4 vInfo;
        varying float vTurn;
        varying vec3 vPos;
        varying vec3 vNormal;
        varying vec3 vSide;
        varying vec2 vRest;
        void main() {
          float age = mod(uNow - aInfo.y, ${CLOCK.toFixed(1)});
          vCut = aInfo.y < 0.0 || age > ${LIFE.toFixed(2)} ? 1.0 : 0.0;
          // The bow wave runs out to both sides, quickly at first.
          float width = 0.3 + 1.9 * pow(age, 0.72) * (0.35 + 0.65 * aInfo.z);
          vInfo = vec4(aInfo.x, age, aInfo.z, width);
          vTurn = aInfo.w;
          vRest = position.xz + aMore * width * aInfo.x;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          if (vCut > 0.5) return;
          Sea o = surfaceAt(vRest, 0.3);
          vNormal = normalize(cross(o.pz, o.px));
          vSide = normalize(o.px * aMore.x + o.pz * aMore.y);
          // The bow wave stands up on both sides, the track of the fins is a shallow furrow.
          float x = abs(aInfo.x), arm = exp(-pow((x - 0.78) / 0.16, 2.0));
          float high = aInfo.z * exp(-age * 1.1);
          // Raised off the water along its normal; up alone does nothing on a wall.
          vPos = o.p + vNormal * (0.05 + 0.2 * arm * high);
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      // The same foam as the rest of the sea, lying on the same water: only how
      // densely it covers the surface comes from the board.
      fragmentShader: /* glsl */ `
        varying vec4 vInfo;
        varying float vTurn;
        varying vec3 vPos;
        varying vec3 vNormal;
        varying vec3 vSide;
        varying vec2 vRest;
        varying float vCut;
        uniform sampler2D uFoam;
        uniform vec3 uEye;
        uniform float uSunShare;
        ${SKY_GLSL}
        void main() {
          if (vCut > 0.001) discard;
          float age = vInfo.y, k = age / ${LIFE.toFixed(2)}, strength = vInfo.z, across = vInfo.x * vInfo.w; // metres from the middle
          vec4 f0 = texture2D(uFoam, vRest / 19.0 + 0.31), f1 = texture2D(uFoam, vRest / 7.3 + 0.13), f2 = texture2D(uFoam, vRest / 2.9 + 0.37), f3 = texture2D(uFoam, vRest / 1.05 + 0.71);
          float lace = f1.r * 0.26 + f2.r * 0.42 + f3.r * 0.32, puff = f2.g * 0.5 + f3.g * 0.5;
          float rough = f1.b - 0.5 + 0.6 * (f2.b - 0.5);
          // Churned water in the middle: narrow and solid at the tail, then wider and open.
          float core = 0.1 + 0.62 * (1.0 - exp(-age * 1.9)) * (0.55 + 0.45 * strength);
          float x = (across + rough * core * 1.5) / core;
          // Thrown to the outside of a turn.
          float out1 = max(vTurn * sign(vInfo.x), 0.0);
          x = abs(x) / (1.0 + 1.5 * out1);
          float body = 1.0 - smoothstep(0.0, 1.3, x + 0.35 * (f3.b - 0.5));
          float fresh = exp(-age * 6.5);
          // It tears open in patches, soon in the middle and later at the borders.
          float worn = smoothstep(0.15, 1.6, age) * (0.3 * (1.0 - smoothstep(0.0, 0.7, x)) + 0.42 * smoothstep(0.62, 0.3, f0.b * 0.5 + f1.b * 0.5));
          float dense = body * mix(0.56 + 0.26 * out1 - worn, 0.94, fresh) * strength * pow(1.0 - k, 1.5);
          // Broken crest of the bow wave, in short pieces.
          float edge = abs(vInfo.x) + 0.22 * rough;
          float arm = exp(-pow((edge - 0.78) / 0.12, 2.0)) * smoothstep(0.4, 0.75, f0.b * 0.4 + f2.b * 0.6 + 0.4 * out1);
          dense = max(dense, arm * (0.4 + 0.42 * out1) * smoothstep(0.0, 0.25, age) * strength * exp(-age * 1.05));
          float open = 1.08 - 0.86 * dense;
          float a = smoothstep(open, open + 0.42, lace * 0.92 + 0.42 * puff) * smoothstep(0.02, 0.2, dense) * smoothstep(1.0, 0.9, abs(vInfo.x));
          // Air under the surface makes the water milky before the foam is gone.
          float milk = 0.34 * body * strength * exp(-age * 0.75) * smoothstep(1.0, 0.75, abs(vInfo.x));
          vec3 n = normalize(vNormal), side = normalize(vSide) * sign(vInfo.x);
          // Slopes of the bow wave catch the light on one side and the dark on the other.
          float slope = (0.8 - abs(vInfo.x)) / 0.16, ridge = exp(-slope * slope) * strength * exp(-age * 1.1);
          vec3 tilted = normalize(n + side * slope * ridge * 0.55);
          vec3 V = normalize(uEye - vPos), H = normalize(V + uSunDir);
          // Torn into pieces: water in motion never shines in one line.
          float pieces = smoothstep(0.42, 0.8, f3.b * 0.5 + f2.g * 0.5) * smoothstep(0.3, 0.6, f1.b);
          float shine = pow(max(dot(tilted, H), 0.0), 60.0) * ridge * uSunShare * pieces;
          float glance = pow(1.0 - max(dot(tilted, V), 0.0), 4.0) * ridge * (0.15 + pieces);
          vec3 light = uSunColor * max(dot(tilted, uSunDir) * 0.62 + 0.38 + (puff - 0.45) * 0.5, 0.05) * uSunShare * 1.5 + uSkyLight * (0.7 + 0.35 * n.y);
          vec3 foam = light * (0.3 + 0.94 * puff) * (0.86 + 0.14 * fresh);
          vec3 water = vec3(0.05, 0.3, 0.32) * (uSunColor * uSunShare + uSkyLight);
          float film = max(milk, 0.5 * glance);
          vec3 c = mix(mix(water, uMiddle * 1.1, clamp(glance / max(film, 1e-3) * 0.5, 0.0, 1.0)), foam, a) + uSunColor * shine * 2.6;
          // Stirred water glows at night.
          c += vec3(0.01, 0.42, 0.6) * uLiving * max(a * (0.25 + 1.1 * puff * puff + 0.5 * f3.r), 0.6 * film) * (0.3 + 0.9 * exp(-age * 0.9));
          float alpha = clamp(max(a * mix(0.8, 0.95, fresh), film) + shine * 0.8, 0.0, 1.0);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(throughAir(c, uEye - vPos, vPos.y), alpha);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Forgets the trail, for a jump to another place. */
  clear(): void {
    const { aInfo } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    for (let i = 0; i < aInfo.count; i++) aInfo.setY(i, -1);
    for (let i = 0; i < POINTS; i++) this.fresh.add(i);
    this.last = -1e9;
    this.started = 0;
    this.alive = 0;
  }
  /** Seconds until the last foam is gone. */
  private alive = 0;

  /** Call once per physics step. */
  record(player: PlayerController, t: number): void {
    if (t < this.last) this.clear(); // time was moved back
    else if (t - this.last < SPACING) return;
    const since = Math.min(1, t - this.last);
    this.last = t;
    const riding = player.mode === 'ride', paddling = player.mode === 'paddle';
    this.started = riding || paddling ? Math.min(2, this.started + SPACING * 6) : 0;
    const before = this.head, i = (this.head = (before + 1) % POINTS), p = player.physics;
    this.x[i] = p.x;
    this.z[i] = p.z;
    let dx = this.x[i] - this.x[before], dz = this.z[i] - this.z[before];
    const step = Math.hypot(dx, dz), older = (before - 1 + POINTS) % POINTS;
    dx /= step || 1;
    dz /= step || 1;
    const strength = Math.min(1, this.started) * (riding ? Math.min(1, player.physics.waterSpeed / 15) : paddling ? 0.3 * Math.min(1, Math.max(0, player.speed - 1.6) / 4) : 0);
    this.alive = strength > 0 ? LIFE : this.alive - since;
    // After a jump to another place one point is left out: nothing connects the two.
    const { aInfo, aMore } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    // Leaning right throws the water to the left.
    this.set(i, step > 9 || step < 1e-4 ? -1 : t % CLOCK, strength, riding ? -player.pose.lean * Math.min(1, player.physics.waterSpeed / 12) : 0, dx, dz);
    // The one before now knows both of its neighbours.
    if (step < 9 && aInfo.getY(before * ACROSS) >= 0) {
      let ax = this.x[i] - this.x[older], az = this.z[i] - this.z[older];
      const l = Math.hypot(ax, az);
      if (l > 1e-4 && l < 18) {
        ax /= l;
        az /= l;
        for (let k = 0; k < ACROSS; k++) aMore.setXY(before * ACROSS + k, -az, ax);
        this.fresh.add(before);
      }
    }
    // The oldest one gives way to the next.
    const next = (i + 1) % POINTS;
    for (let k = 0; k < ACROSS; k++) aInfo.setY(next * ACROSS + k, -1);
    this.fresh.add(next);
  }

  private set(row: number, time: number, strength: number, turn: number, dx: number, dz: number): void {
    const { position, aInfo, aMore } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    for (let k = 0; k < ACROSS; k++) {
      const o = row * ACROSS + k;
      position.setXYZ(o, this.x[row], 0, this.z[row]);
      aInfo.setXYZW(o, (k / (ACROSS - 1)) * 2 - 1, time, strength, turn);
      aMore.setXY(o, -dz, dx);
    }
    this.fresh.add(row);
  }

  update(t: number, sun: number): void {
    const u = this.mesh.material.uniforms;
    u.uSunShare.value = sun;
    u.uNow.value = t % CLOCK;
    this.mesh.visible = this.alive > 0;
    if (!this.fresh.size) return;
    for (const a of Object.values(this.mesh.geometry.attributes) as THREE.BufferAttribute[]) {
      a.clearUpdateRanges();
      if (this.fresh.size < 24) for (const row of this.fresh) a.addUpdateRange(row * ACROSS * a.itemSize, ACROSS * a.itemSize);
      a.needsUpdate = true;
    }
    this.fresh.clear();
  }
}
