import * as THREE from 'three';
import { cross } from '../core/vec';
import type { Vec3 } from '../ocean/waveField';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';
import { bankedFrame, type SurferController, type SurferPose } from './controller';
import { JOINTS, toWorld, type Frame, type Joint, type Joints } from './rider';

const SKIN = new THREE.Color(0xc98a5e), SHORTS = new THREE.Color(0xe2492f), BAND = new THREE.Color(0xfff1dc);
const HAIR = new THREE.Color(0xb98d4a), WHITE = new THREE.Color(0xf7f3ea), TEAL = new THREE.Color(0x0f7f8c), DARK = new THREE.Color(0x22282c);

type Ring = [at: number, rx: number, rz: number, color: THREE.Color, shift?: number];

/** Closed tube along +Y through elliptic rings; the body is made of these. */
function loft(rings: Ring[], sides = 14): THREE.BufferGeometry {
  const position: number[] = [], color: number[] = [], index: number[] = [];
  for (const [y, rx, rz, c, shift = 0] of rings) {
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      position.push(Math.cos(a) * rx, y, Math.sin(a) * rz + shift);
      color.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < sides; i++) {
      const a = j * (sides + 1) + i, b = a + sides + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return finish(position, color, index);
}

function finish(position: number[], color: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Limb of unit length: radius by place, with round ends that hide the joints. */
function limb(points: [at: number, r: number, color?: THREE.Color][]): THREE.BufferGeometry {
  const first = points[0], last = points[points.length - 1];
  const cap = (at: number, r: number, c: THREE.Color, dir: number): Ring[] =>
    [1.5, 1, 0.5].map((a) => [at + dir * r * 2.4 * Math.sin(a), Math.max(0.001, r * Math.cos(a)), Math.max(0.001, r * Math.cos(a)), c]);
  return loft([
    ...cap(first[0], first[1], first[2] ?? SKIN, -1),
    ...points.map(([at, r, c]): Ring => [at, r, r, c ?? SKIN]),
    ...cap(last[0], last[1], last[2] ?? SKIN, 1).reverse(),
  ]);
}

const UPPER_ARM = limb([[0, 0.058], [0.3, 0.056], [0.7, 0.045], [1, 0.039]]);
const FOREARM = limb([[0, 0.04], [0.25, 0.045], [0.7, 0.033], [1, 0.026]]);
const THIGH = limb([
  [0, 0.105, SHORTS], [0.3, 0.105, SHORTS], [0.62, 0.1, SHORTS], [0.64, 0.101, BAND], [0.7, 0.1, BAND], [0.71, 0.066], [0.85, 0.058], [1, 0.054],
]);
const SHIN = limb([[0, 0.053], [0.28, 0.06], [0.6, 0.044], [0.9, 0.032], [1, 0.034]]);
const LIMBS: [Joint, Joint, THREE.BufferGeometry][] = [
  ['shoulderL', 'elbowL', UPPER_ARM], ['elbowL', 'handL', FOREARM],
  ['shoulderR', 'elbowR', UPPER_ARM], ['elbowR', 'handR', FOREARM],
  ['hipL', 'kneeL', THIGH], ['kneeL', 'footL', SHIN],
  ['hipR', 'kneeR', THIGH], ['kneeR', 'footR', SHIN],
];

/** Hips at 0, line of the shoulders at 1; +Z is the chest. */
const TORSO = loft([
  [-0.24, 0.01, 0.01, SHORTS], [-0.22, 0.12, 0.08, SHORTS], [-0.1, 0.17, 0.115, SHORTS], [0.06, 0.17, 0.115, SHORTS],
  [0.13, 0.158, 0.106, SHORTS], [0.135, 0.158, 0.106, BAND], [0.19, 0.154, 0.102, BAND], [0.195, 0.146, 0.096, SKIN], [0.36, 0.14, 0.092, SKIN],
  [0.55, 0.158, 0.1, SKIN, 0.008], [0.75, 0.18, 0.112, SKIN, 0.016], [0.92, 0.185, 0.1, SKIN, 0.01], [1.04, 0.15, 0.075, SKIN],
  [1.12, 0.085, 0.058, SKIN], [1.2, 0.055, 0.052, SKIN], [1.36, 0.05, 0.05, SKIN], [1.4, 0.01, 0.01, SKIN],
], 18);

function blob(color: THREE.Color, sx: number, sy: number, sz: number, phi = Math.PI): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 18, 14, 0, Math.PI * 2, 0, phi).scale(sx, sy, sz);
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [color.r, color.g, color.b]).flat(), 3));
  return g;
}

/** Shortboard: pointed nose, squash tail, rocker. Nose is +Z, deck at y = 0.09. */
function boardGeometry(): THREE.BufferGeometry {
  const position: number[] = [], color: number[] = [], index: number[] = [];
  const ROWS = 44, SIDES = 20, LENGTH = 1.95;
  for (let j = 0; j <= ROWS; j++) {
    const u = j / ROWS;
    const z = (u - 0.5) * LENGTH;
    const width = 0.262 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.13 + u * 0.87)), 0.62) * (u > 0.995 ? 0 : 1);
    const thick = 0.036 * Math.pow(Math.sin(Math.PI * (0.06 + 0.93 * u)), 0.6);
    const rocker = 0.17 * Math.max(0, u - 0.42) ** 2 * 1.6 + 0.05 * Math.max(0, 0.25 - u) ** 2;
    for (let i = 0; i <= SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      const x = Math.cos(a) * width;
      const y = 0.055 + rocker + Math.sin(a) * thick;
      position.push(x, y, z);
      const deck = Math.sin(a) > 0;
      const slant = u + Math.abs(x) * 0.35;
      let c = WHITE;
      if (slant > 0.8) c = SHORTS;
      else if (slant > 0.765) c = TEAL;
      else if (deck && u < 0.21 && u > 0.05 && Math.abs(x) < 0.17) c = DARK; // grip pad
      else if (!deck && u < 0.4) c = TEAL;
      color.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < SIDES; i++) {
      const a = j * (SIDES + 1) + i, b = a + SIDES + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  return finish(position, color, index);
}

/** Jointed figure and board. The rigged character replaces the figure in M5. */
export class RiderMesh {
  readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;
  private readonly board = new THREE.Group();
  private readonly limbs: THREE.Mesh[] = [];
  private readonly torso: THREE.Mesh;
  private readonly head = new THREE.Group();
  private readonly hands: THREE.Mesh[] = [];
  private readonly feet: THREE.Mesh[] = [];
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();

  constructor(sky: SkyUniforms) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...sky, uSunShare: { value: 1 }, uEye: { value: new THREE.Vector3() } },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 color;
        varying vec3 vColor;
        varying vec3 vN;
        varying vec3 vPos;
        void main() {
          vColor = color;
          vN = (vec4(normalMatrix * normal, 0.0) * viewMatrix).xyz;
          vec4 p = modelMatrix * vec4(position, 1.0);
          vPos = p.xyz;
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying vec3 vN;
        varying vec3 vPos;
        uniform float uSunShare;
        uniform vec3 uEye;
        ${SKY_GLSL}
        void main() {
          vec3 V = normalize(uEye - vPos);
          vec3 N = normalize(vN);
          if (dot(N, V) < 0.0) N = -N;
          float sun = dot(N, uSunDir);
          // Light bleeds a little past the edge of the shadow, redder than it came in.
          vec3 wrap = max((vec3(sun) + vec3(0.28, 0.12, 0.08)) / vec3(1.28, 1.12, 1.08), 0.0);
          vec3 around = mix(vec3(0.05, 0.3, 0.32), vec3(0.42, 0.56, 0.78), 0.5 + 0.5 * N.y);
          vec3 c = vColor * (uSunColor * 2.5 * wrap * uSunShare + around * (0.45 + 0.35 * uSunShare));
          // Wet skin and a glassed board.
          float fresnel = 0.03 + 0.5 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
          vec3 R = reflect(-V, N);
          c += skyColor(vec3(R.x, abs(R.y), R.z)) * fresnel * (0.35 + 0.65 * uSunShare);
          c += uSunColor * pow(max(dot(N, normalize(V + uSunDir)), 0.0), 60.0) * 1.3 * uSunShare;
          // Alpha 0 tells the post pass not to blur the rider with the background.
          gl_FragColor = vec4(c, 0.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = (g: THREE.BufferGeometry) => new THREE.Mesh(g, this.material);
    for (const [, , g] of LIMBS) this.limbs.push(mesh(g));
    this.torso = mesh(TORSO);
    for (let i = 0; i < 2; i++) {
      this.hands.push(mesh(blob(SKIN, 0.04, 0.085, 0.022)));
      this.feet.push(mesh(blob(SKIN, 0.045, 0.035, 0.125)));
    }
    const nose = mesh(blob(SKIN, 0.014, 0.022, 0.02));
    nose.position.set(0, -0.012, 0.102);
    const jaw = mesh(blob(SKIN, 0.062, 0.06, 0.07));
    jaw.position.set(0, -0.062, 0.026);
    const hair = mesh(blob(HAIR, 0.094, 0.122, 0.112, Math.PI * 0.56));
    hair.position.set(0, 0.008, -0.008);
    hair.rotation.x = -0.38;
    this.head.add(mesh(blob(SKIN, 0.084, 0.112, 0.1)), jaw, nose, hair);
    this.group.add(...this.limbs, this.torso, ...this.hands, ...this.feet, this.head, this.board);

    this.board.add(mesh(boardGeometry()));
    for (const x of [-0.13, 0, 0.13]) {
      const g = loft([[0, 0.006, 0.06, TEAL], [0.06, 0.005, 0.05, TEAL, -0.02], [0.11, 0.003, 0.03, TEAL, -0.05], [0.13, 0.001, 0.008, TEAL, -0.075]], 8);
      const fin = mesh(g);
      fin.scale.y = -1;
      fin.position.set(x, 0.035, x === 0 ? -0.84 : -0.68);
      this.board.add(fin);
    }
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /**
   * `sun` is the share of sunlight at the rider. `casters` receives the ends of
   * the board and of the body for their shadow on the water.
   */
  update(surfer: SurferController, pose: SurferPose, originX: number, sun: number, eye: THREE.Vector3, casters: THREE.Vector3[]): void {
    this.material.uniforms.uSunShare.value = sun;
    this.material.uniforms.uEye.value.copy(eye);
    const doll = surfer.ragdoll;
    let joints: Joints;
    let frame: Frame;
    if (doll) {
      joints = Object.fromEntries(JOINTS.map((j) => [j, doll.joints[j].p])) as Joints;
      frame = doll.board();
    } else {
      frame = bankedFrame(pose);
      joints = toWorld(surfer.joints, frame);
    }
    this.place(joints, frame, originX);
    const f = frame.forward;
    casters[0].copy(this.board.position).add(this.a.set(f.x, f.y, f.z).multiplyScalar(-0.75));
    casters[1].copy(this.board.position).add(this.a.set(f.x, f.y, f.z).multiplyScalar(0.75));
    casters[2].lerpVectors(this.feet[0].position, this.feet[1].position, 0.5);
    casters[3].copy(this.head.position);
  }

  private place(j: Joints, f: Frame, originX: number): void {
    const set = (v: THREE.Vector3, p: Vec3) => v.set(p.x - originX, p.y, p.z);
    LIMBS.forEach(([from, to], i) => {
      set(this.a, j[from]);
      set(this.b, j[to]);
      this.stretch(this.limbs[i]);
    });
    const middle = (p: Vec3, q: Vec3) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 });
    set(this.a, middle(j.hipL, j.hipR));
    set(this.b, middle(j.shoulderL, j.shoulderR));
    const long = this.b.clone().sub(this.a);
    const length = long.length() || 1;
    long.divideScalar(length);
    const across = new THREE.Vector3(j.shoulderL.x - j.shoulderR.x, j.shoulderL.y - j.shoulderR.y, j.shoulderL.z - j.shoulderR.z);
    across.addScaledVector(long, -across.dot(long)).normalize();
    const front = new THREE.Vector3().crossVectors(across, long);
    this.torso.position.copy(this.a);
    this.torso.quaternion.setFromRotationMatrix(this.basis.makeBasis(across, long, front));
    this.torso.scale.set(1, length, 1);

    // The head looks where the board goes, but never further than a neck can turn.
    const ahead = new THREE.Vector3(f.forward.x, f.forward.y, f.forward.z).lerp(front, 0.35);
    set(this.b, j.head);
    const up = this.b.clone().sub(this.torso.position).normalize().lerp(new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z), 0.6).normalize();
    ahead.addScaledVector(up, -ahead.dot(up)).normalize();
    this.head.position.copy(this.b);
    this.head.quaternion.setFromRotationMatrix(this.basis.makeBasis(new THREE.Vector3().crossVectors(up, ahead), up, ahead));

    const side = cross(f.normal, f.forward);
    this.basis.makeBasis(
      new THREE.Vector3(side.x, side.y, side.z),
      new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z),
      new THREE.Vector3(f.forward.x, f.forward.y, f.forward.z),
    );
    this.board.quaternion.setFromRotationMatrix(this.basis);
    set(this.board.position, f.position);

    // Hands continue the forearms; feet point across the board.
    for (const [i, elbow, hand] of [[0, 'elbowL', 'handL'], [1, 'elbowR', 'handR']] as const) {
      set(this.a, j[elbow]);
      set(this.b, j[hand]);
      this.axis.subVectors(this.b, this.a).normalize();
      this.hands[i].position.copy(this.b).addScaledVector(this.axis, 0.06);
      this.hands[i].quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.axis);
    }
    for (const [i, knee, foot, turn] of [[0, 'kneeL', 'footL', 0.55], [1, 'kneeR', 'footR', 0.05]] as const) {
      set(this.a, j[knee]);
      set(this.b, j[foot]);
      const shin = this.axis.subVectors(this.a, this.b).normalize();
      const toes = new THREE.Vector3(side.x, side.y, side.z).addScaledVector(this.a.set(f.forward.x, f.forward.y, f.forward.z), turn);
      // On the board the sole lies on the deck; in a fall the foot hangs from the shin.
      const sole = new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z);
      if (sole.dot(shin) < 0.2) sole.copy(shin);
      toes.addScaledVector(sole, -toes.dot(sole)).normalize();
      this.feet[i].quaternion.setFromRotationMatrix(this.basis.makeBasis(new THREE.Vector3().crossVectors(sole, toes), sole, toes));
      this.feet[i].position.copy(this.b).addScaledVector(toes, 0.05);
    }
  }

  /** Lays a limb of unit length from point a to point b. */
  private stretch(m: THREE.Mesh): void {
    this.axis.subVectors(this.b, this.a);
    const len = this.axis.length() || 1e-3;
    m.position.copy(this.a);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.axis.divideScalar(len));
    m.scale.set(1, len, 1);
  }
}
