import * as THREE from 'three';
import { createRandom } from '../core/random';
import { SKY_GLSL } from './sky';

interface Bird {
  flock: number;
  /** Own circle around the flock's middle. */
  radius: number;
  angle: number;
  speed: number;
  lift: number;
  wobble: number;
}
/** Middle of the circles, height above the sea, birds. The last flocks keep to the player's part of the sea. */
const FLOCKS = [
  { x: 1180, z: -120, y: 46, n: 16, r: 90 },
  { x: -1360, z: -260, y: 52, n: 16, r: 100 },
  { x: -120, z: 640, y: 24, n: 9, r: 60 },
  { x: -1080, z: -1960, y: 60, n: 12, r: 150 },
  { x: 720, z: -1240, y: 44, n: 14, r: 110 },
  { x: -620, z: -760, y: 30, n: 12, r: 80 },
  { x: 0, z: 0, y: 17, n: 16, r: 55 },
  { x: 0, z: 0, y: 34, n: 14, r: 95 },
];
const GUESTS = 2;
/** Gulls that fly along with the player, in two lines like the arms of a V. */
const ESCORT = 9;

/** Gulls: they glide in circles, flap now and then and bank into their turns. */
export class Birds {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly birds: Bird[] = [];
  private readonly guest = new THREE.Vector3(60, 17, -80);
  /** The first of the escort: where it is and how it flies. */
  private readonly lead = new THREE.Vector3(30, 9, -40);
  private readonly course = new THREE.Vector3(0, 0, -11);
  private readonly before = new THREE.Vector3();
  private readonly pace = new THREE.Vector3();
  private bank = 0;

  constructor(sky: Record<string, THREE.IUniform>, eye: THREE.IUniform<THREE.Vector3>) {
    const random = createRandom(31);
    FLOCKS.forEach((f, flock) => {
      for (let i = 0; i < f.n; i++) this.birds.push({ flock, radius: f.r * (0.35 + 0.9 * random()), angle: random() * 6.283, speed: (8 + 4 * random()) * (random() < 0.2 ? -1 : 1), lift: (random() - 0.4) * 14, wobble: random() * 6.283 });
    });
    for (let i = 0; i < ESCORT; i++) this.birds.push({ flock: -1, radius: i, angle: 0, speed: 1, lift: random() - 0.5, wobble: random() * 6.283 });
    // x to the right, z forward; the third number of `aPart` is how much a point moves with the wing.
    const p: number[] = [], part: number[] = [], shade: number[] = [];
    const tri = (...v: [number, number, number, number, number][]) => v.forEach(([x, y, z, w, s]) => { p.push(x, y, z); part.push(w); shade.push(s); });
    for (const s of [1, -1]) {
      tri([0, 0.05, 0.34, 0, 1], [s * 0.07, 0, 0.08, 0, 0.95], [0, 0.07, -0.02, 0, 1]);
      tri([0, 0.07, -0.02, 0, 1], [s * 0.07, 0, 0.08, 0, 0.95], [0, 0.02, -0.38, 0, 0.9]);
      tri([0, 0.05, 0.34, 0, 1], [0, -0.06, 0.05, 0, 0.8], [s * 0.07, 0, 0.08, 0, 0.95]);
      tri([s * 0.07, 0, 0.08, 0, 0.95], [0, -0.06, 0.05, 0, 0.8], [0, 0.02, -0.38, 0, 0.9]);
      tri([0, 0.05, 0.34, 0, 0.6], [s * 0.012, 0.03, 0.34, 0, 0.6], [0, 0.03, 0.43, 0, 0.5]);
      tri([0, 0.02, -0.38, 0, 0.95], [s * 0.09, 0.02, -0.52, 0, 0.9], [0, 0.02, -0.5, 0, 0.9]);
      const w: [number, number, number, number, number][] = [[s * 0.05, 0.03, 0.14, 0, 0.8], [s * 0.05, 0.03, -0.08, 0, 0.7], [s * 0.36, 0.03, 0.2, 0.45, 0.72], [s * 0.36, 0.03, -0.03, 0.45, 0.62], [s * 0.72, 0.03, 0.02, 1, 0.12]];
      tri(w[0], w[1], w[2]);
      tri(w[2], w[1], w[3]);
      tri(w[2], w[3], w[4]);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 1));
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(this.birds.length * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aTurn', new THREE.InstancedBufferAttribute(new Float32Array(this.birds.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = this.birds.length;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...sky, uEye: eye },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform vec3 uEye;
        attribute float aPart, aShade;
        attribute vec4 aAt;   // position, angle of the wings
        attribute vec3 aTurn; // heading x and z, bank
        varying vec3 vPos;
        varying float vShade;
        void main() {
          // A gull that crosses close to the lens would fill the picture.
          vec3 p = position * 1.15 * smoothstep(9.0, 16.0, distance(aAt.xyz, uEye));
          // The arm lifts from the shoulder, the hand follows later.
          float reach = abs(p.x), lift = aAt.w * smoothstep(0.0, 0.3, aPart);
          p.y += reach * sin(lift) * (0.6 + 0.4 * aPart);
          p.x *= mix(1.0, cos(lift), step(0.01, aPart));
          float c = cos(aTurn.z), s = sin(aTurn.z);
          p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
          vec3 ahead = vec3(aTurn.x, 0.0, aTurn.y), right = vec3(-aTurn.y, 0.0, aTurn.x);
          vPos = aAt.xyz + right * p.x + vec3(0.0, p.y, 0.0) + ahead * p.z;
          vShade = aShade;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        varying float vShade;
        uniform vec3 uEye;
        ${SKY_GLSL}
        void main() {
          vec3 N = normalize(cross(dFdx(vPos), dFdy(vPos))), toEye = uEye - vPos;
          if (dot(N, toEye) < 0.0) N = -N;
          float sun = max(dot(N, uSunDir), 0.0) + 0.3 * max(-dot(N, uSunDir), 0.0);
          vec3 c = vec3(0.78, 0.8, 0.82) * vShade * (uSunColor * 2.4 * sun + uSkyLight * (0.9 + 0.5 * N.y));
          gl_FragColor = vec4(throughAir(c, toEye, vPos.y), 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
  }

  /** Where one of the gulls near a point is. */
  near(p: { x: number; z: number }, reach = 170): THREE.Vector3 | null {
    const at = this.mesh.geometry.getAttribute('aAt'), first = Math.floor(Math.random() * this.birds.length);
    for (let k = 0; k < this.birds.length; k++) {
      const i = (first + k) % this.birds.length;
      if (Math.hypot(at.getX(i) - p.x, at.getZ(i) - p.z) < reach) return new THREE.Vector3(at.getX(i), at.getY(i), at.getZ(i));
    }
    return null;
  }

  update(t: number, dt: number, camera: THREE.Vector3): void {
    // The guests drift over to wherever the player went.
    this.guest.lerp(new THREE.Vector3(camera.x + 45 * Math.sin(t * 0.03), 17, camera.z - 70 + 40 * Math.cos(t * 0.023)), Math.min(1, dt * 0.06));
    if (this.guest.distanceTo(camera) > 900) this.guest.copy(camera).add(new THREE.Vector3(90, 14, -140));
    const at = this.mesh.geometry.getAttribute('aAt') as THREE.InstancedBufferAttribute, turn = this.mesh.geometry.getAttribute('aTurn') as THREE.InstancedBufferAttribute;
    this.escort(t, dt, camera);
    this.birds.forEach((b, i) => {
      if (b.flock < 0) return this.fly(b, i, t, at, turn);
      const f = FLOCKS[b.flock], guest = b.flock >= FLOCKS.length - GUESTS, a = b.angle + (t * b.speed) / b.radius, dir = Math.sign(b.speed);
      const stretch = 1 + 0.25 * Math.sin(t * 0.05 + b.wobble);
      const x = (guest ? this.guest.x : f.x + 30 * Math.sin(t * 0.021 + b.flock)) + Math.cos(a) * b.radius * stretch, z = (guest ? this.guest.z : f.z) + Math.sin(a) * b.radius;
      const y = Math.max(4, f.y + b.lift + 3 * Math.sin(t * 0.31 + b.wobble) + 5 * Math.sin(t * 0.07 + b.wobble * 2));
      // Several strokes, then a long glide.
      const beat = Math.sin(t * 0.55 + b.wobble * 3) > 0.35 ? 1 : 0, wings = 0.14 + beat * 0.62 * Math.sin(t * 13 + b.wobble * 9) + 0.05 * Math.sin(t * 1.1 + b.wobble);
      at.setXYZW(i, x, y, z, wings);
      turn.setXYZ(i, -Math.sin(a) * dir, Math.cos(a) * dir, dir * (0.3 + 0.12 * Math.sin(t * 0.8 + b.wobble)));
    });
    at.needsUpdate = turn.needsUpdate = true;
  }

  /** The first gull looks for a place ahead of the player, a little to one side; if the player rests it circles. */
  private escort(t: number, dt: number, camera: THREE.Vector3): void {
    if (dt <= 0) return;
    const p = this.pace, jump = this.before.distanceTo(camera);
    if (jump < 60) p.lerp(new THREE.Vector3(camera.x - this.before.x, 0, camera.z - this.before.z).divideScalar(Math.max(dt, 1e-3)), Math.min(1, dt * 1.5));
    this.before.copy(camera);
    const speed = Math.hypot(p.x, p.z), calm = Math.max(0, 1 - speed / 7), side = Math.sin(t * 0.083) > 0 ? 1 : -1, round = t * 0.24;
    const x = p.x / (speed || 1), z = p.z / (speed || 1), wide = side * (11 + 5 * Math.sin(t * 0.31));
    const goal = new THREE.Vector3(camera.x + (x * 24 - z * wide) * (1 - calm) + 34 * Math.cos(round) * calm, 0, camera.z + (z * 24 + x * wide) * (1 - calm) + 34 * Math.sin(round) * calm);
    const l = this.lead, v = this.course;
    if (l.distanceTo(camera) > 260) {
      l.set(camera.x - 70 * side, 22, camera.z - 60);
      v.set(p.x || 0, 0, p.z || -10);
    }
    // Birds turn in curves: the wish only bends the course.
    const want = goal.sub(l).setY(0).multiplyScalar(0.55).add(p), top = 27;
    if (want.length() > top) want.setLength(top);
    const old = Math.atan2(v.x, v.z);
    v.lerp(want, Math.min(1, dt * 0.9)).setY(0);
    if (v.length() < 8) v.setLength(8);
    const bend = Math.atan2(v.x, v.z) - old, rate = Math.atan2(Math.sin(bend), Math.cos(bend)) / dt;
    this.bank += (Math.max(-0.75, Math.min(0.75, rate * 0.9)) - this.bank) * Math.min(1, dt * 3);
    l.addScaledVector(v, dt);
    l.y += (Math.max(camera.y + 2.2, 5.5) + 2.2 * Math.sin(t * 0.21) + 7 * calm - l.y) * Math.min(1, dt * 0.8);
  }
  private fly(b: Bird, i: number, t: number, at: THREE.InstancedBufferAttribute, turn: THREE.InstancedBufferAttribute): void {
    const v = this.course, s = 1 / (v.length() || 1), x = v.x * s, z = v.z * s, n = Math.ceil(b.radius / 2), side = b.radius % 2 ? 1 : -1;
    const out = side * n * (2.1 + 0.25 * Math.sin(t * 0.4 + b.wobble)), back = n * 1.9 + 0.5 * Math.sin(t * 0.53 + b.wobble * 2);
    // Strokes run down the line, then all of them glide.
    const beat = Math.max(0, Math.sin(t * 0.62 - n * 0.35)), wings = 0.13 + 0.6 * Math.min(1, beat * 1.6) * Math.sin(t * 11.5 - n * 0.8 + b.wobble * 0.3);
    at.setXYZW(i, this.lead.x - z * out - x * back, this.lead.y + b.lift + 0.45 * Math.sin(t * 0.9 + b.wobble) + out * Math.sin(this.bank) * 0.5, this.lead.z + x * out - z * back, wings);
    turn.setXYZ(i, x, z, this.bank + 0.06 * Math.sin(t * 1.3 + b.wobble));
  }
}
