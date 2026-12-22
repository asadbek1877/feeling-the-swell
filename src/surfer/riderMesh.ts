import * as THREE from 'three';
import { cross } from '../core/vec';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';
import type { Figure } from './rig/animator';
import { BONES, skinMatrices } from './rig/skeleton';

const TEAL = new THREE.Color(0x0f7f8c);

type Ring = [at: number, rx: number, rz: number, color: THREE.Color, shift?: number];

/** Closed tube along +Y through elliptic rings; used for the fins. */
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

/** Shortboard: pointed nose, squash tail, rocker. Nose is +Z, deck at y = 0.09. */
function boardGeometry(): THREE.BufferGeometry {
  const position: number[] = [], color: number[] = [], index: number[] = [];
  const ROWS = 96, SIDES = 32, LENGTH = 1.95;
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
      color.push(-1, -1, -1); // painted in the shader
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

/**
 * The sculpted body from `public/world/rider.bin` (see tools/bake/rider.mjs), bent
 * by the bones of `rig/skeleton.ts`, and the board.
 */
export class RiderMesh {
  readonly group = new THREE.Group();
  private readonly bones = new Float32Array(BONES.length * 16);
  private readonly shared: Record<string, THREE.IUniform>;
  private readonly board = new THREE.Group();
  private readonly basis = new THREE.Matrix4();

  constructor(private readonly sky: SkyUniforms) {
    this.shared = { uSunShare: { value: 1 }, uEye: { value: new THREE.Vector3() }, uTime: { value: 0 }, uBones: { value: this.bones } };
    const material = this.material(false);
    this.board.add(new THREE.Mesh(boardGeometry(), material));
    for (const x of [-0.13, 0, 0.13]) {
      const g = loft([[0, 0.006, 0.06, TEAL], [0.06, 0.005, 0.05, TEAL, -0.02], [0.11, 0.003, 0.03, TEAL, -0.05], [0.13, 0.001, 0.008, TEAL, -0.075]], 8);
      const fin = new THREE.Mesh(g, material);
      fin.scale.y = -1;
      fin.position.set(x, 0.035, x === 0 ? -0.84 : -0.68);
      this.board.add(fin);
    }
    this.group.add(this.board);
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  async load(url: string): Promise<void> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const data = await response.arrayBuffer();
    const [count, indices] = new Uint32Array(data, 0, 2);
    const g = new THREE.BufferGeometry();
    let at = 8;
    const add = (name: string, array: THREE.TypedArray, normalized: boolean) => {
      g.setAttribute(name, new THREE.BufferAttribute(array, 4, normalized));
      at += array.byteLength;
    };
    add('aPlace', new Int16Array(data, at, count * 4), false);
    add('aFacing', new Int8Array(data, at, count * 4), true);
    add('color', new Uint8Array(data, at, count * 4), true);
    add('aBone', new Uint8Array(data, at, count * 4), false);
    add('aWeight', new Uint8Array(data, at, count * 4), true);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at, indices), 1));
    // Three only draws what has a position; the shader reads aPlace instead.
    g.setAttribute('position', g.attributes.aPlace);
    const mesh = new THREE.Mesh(g, this.material(true));
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  private material(body: boolean): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.sky, ...this.shared },
      defines: body ? { BODY: 1, BONES: BONES.length } : {},
      side: body ? THREE.FrontSide : THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec4 vColor; // a = soft shading in creases
        varying vec3 vN;
        varying vec3 vPos;
        varying float vKind;
        varying vec3 vBoard;
        #ifdef BODY
          attribute vec4 color;
          attribute vec4 aPlace;
          attribute vec4 aFacing;
          attribute vec4 aBone;
          attribute vec4 aWeight;
          uniform mat4 uBones[BONES];
          uniform float uTime;
        #else
          attribute vec3 color;
        #endif
        void main() {
          #ifdef BODY
            // aPlace.w and aFacing.w carry the flutter and the kind of surface.
            vec4 raw = aPlace;
            mat4 bend = uBones[int(aBone.x)] * aWeight.x + uBones[int(aBone.y)] * aWeight.y
              + uBones[int(aBone.z)] * aWeight.z + uBones[int(aBone.w)] * aWeight.w;
            vec3 p = raw.xyz / 16000.0;
            float flutter = raw.w / 32767.0;
            p += aFacing.xyz * flutter * 0.011 * (sin(uTime * 31.0 + p.y * 45.0 + p.x * 24.0) + 0.6 * sin(uTime * 47.0 + p.z * 60.0));
            vec4 world = bend * vec4(p, 1.0);
            vN = mat3(bend) * aFacing.xyz;
            vColor = vec4(color.rgb * color.rgb, color.a);
            vKind = aFacing.w;
          #else
            vec4 world = modelMatrix * vec4(position, 1.0);
            vN = (vec4(normalMatrix * normal, 0.0) * viewMatrix).xyz;
            vColor = vec4(color, 1.0);
            vKind = 1.0;
            vBoard = position;
          #endif
          vPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        varying vec3 vN;
        varying vec3 vPos;
        varying float vKind; // 0 cloth and hair, 0.5 skin, 1 glass
        varying vec3 vBoard;
        uniform float uSunShare;
        uniform vec3 uEye;
        ${SKY_GLSL}
        #ifndef BODY
          /** Red nose, teal line, grip pad and a teal tail underneath, with smooth edges. */
          vec3 paint(vec3 p) {
            float u = p.z / 1.95 + 0.5, x = abs(p.x), e = fwidth(u) + 1e-4;
            #define OVER(a, b) smoothstep((b) - e, (b) + e, a)
            vec3 red = vec3(0.76, 0.067, 0.028), teal = vec3(0.005, 0.21, 0.262), white = vec3(0.93, 0.89, 0.82);
            float slant = u + x * 0.35;
            vec3 c = white;
            float deck = step(0.055 + 0.27 * pow(max(0.0, u - 0.42), 2.0), p.y);
            c = mix(c, teal, (1.0 - deck) * (1.0 - OVER(u + x * 0.25, 0.42)));
            c = mix(c, red, (1.0 - deck) * (1.0 - OVER(abs(u + x * 0.25 - 0.46), 0.012)));
            c = mix(c, vec3(0.25), deck * (1.0 - OVER(x, 0.0025))); // stringer
            float pad = deck * OVER(u, 0.05) * (1.0 - OVER(u, 0.21)) * (1.0 - OVER(x, 0.17));
            c = mix(c, vec3(0.016, 0.021, 0.025) * (0.7 + 0.6 * step(0.5, fract(u * 60.0))), pad);
            c = mix(c, teal, OVER(slant, 0.765));
            return mix(c, red, OVER(slant, 0.8));
          }
        #endif
        void main() {
          vec3 base = vColor.rgb;
          #ifndef BODY
            if (base.r < 0.0) base = paint(vBoard);
          #endif
          vec3 V = normalize(uEye - vPos);
          vec3 N = normalize(vN);
          if (!gl_FrontFacing && dot(N, V) < 0.0) N = -N;
          float sun = dot(N, uSunDir);
          float skin = 1.0 - abs(vKind * 2.0 - 1.0);
          // Light bleeds a little past the edge of the shadow, redder than it came in.
          vec3 wide = mix(vec3(0.1), vec3(0.32, 0.13, 0.08), skin);
          vec3 wrap = max((vec3(sun) + wide) / (1.0 + wide), 0.0) * mix(1.0, vColor.a, 0.45);
          vec3 around = mix(vec3(0.05, 0.3, 0.32), vec3(0.42, 0.56, 0.78), 0.5 + 0.5 * N.y);
          vec3 c = base * (uSunColor * 2.5 * wrap * uSunShare + around * (0.72 + 0.12 * uSunShare) * vColor.a);
          // Low sun shows through ears, fingers and hair and draws a rim.
          float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * max(dot(-V, uSunDir), 0.0);
          c += base * uSunColor * rim * 1.6 * uSunShare * step(vKind, 0.9);
          // Wet skin and a glassed board.
          float wet = mix(0.35, 1.0, smoothstep(0.1, 0.5, vKind));
          float fresnel = (0.03 + 0.5 * pow(1.0 - max(dot(N, V), 0.0), 4.0)) * wet * vColor.a;
          vec3 R = reflect(-V, N);
          c += skyColor(vec3(R.x, abs(R.y), R.z)) * fresnel * (0.35 + 0.65 * uSunShare);
          c += uSunColor * pow(max(dot(N, normalize(V + uSunDir)), 0.0), 60.0) * 1.3 * uSunShare * wet;
          // Alpha 0 tells the post pass not to blur the rider with the background.
          gl_FragColor = vec4(c, 0.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  /**
   * `sun` is the share of sunlight at the rider. `casters` receives the ends of
   * the board and of the body for their shadow on the water.
   */
  update(figure: Figure, originX: number, time: number, sun: number, eye: THREE.Vector3, casters: THREE.Vector3[]): void {
    this.shared.uSunShare.value = sun;
    this.shared.uTime.value = time % 1000;
    this.shared.uEye.value.copy(eye);
    const { joints: j, board: f } = figure;
    skinMatrices(j, originX, this.bones);

    const side = cross(f.normal, f.forward);
    this.basis.makeBasis(
      new THREE.Vector3(side.x, side.y, side.z),
      new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z),
      new THREE.Vector3(f.forward.x, f.forward.y, f.forward.z),
    );
    this.board.quaternion.setFromRotationMatrix(this.basis);
    this.board.position.set(f.position.x - originX, f.position.y, f.position.z);
    for (const [i, d] of [[0, -0.75], [1, 0.75]]) {
      casters[i].copy(this.board.position).add(new THREE.Vector3(f.forward.x, f.forward.y, f.forward.z).multiplyScalar(d));
    }
    casters[2].set((j.footL.x + j.footR.x) / 2 - originX, (j.footL.y + j.footR.y) / 2, (j.footL.z + j.footR.z) / 2);
    casters[3].set(j.head.x - originX, j.head.y, j.head.z);
  }
}
