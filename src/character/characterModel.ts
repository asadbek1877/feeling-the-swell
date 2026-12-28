import { readBinary } from '../core/files';
import * as THREE from 'three';
import { clamp, cross } from '../core/vec';
import { boardLook, shortsLook, type BoardLook, type ShortsLook } from '../game/career';
import { SOLID_LAYER } from '../post/post';
import { SKY_GLSL, type SkyUniforms } from '../world/sky';
import { createBoard } from './boardModel';
import lightGlsl from './character.glsl?raw';
import type { Figure } from './characterAnimationController';
import { BONES, skinMatrices } from './skeleton';

type PartName = 'skin' | 'cloth' | 'eyes' | 'hair' | 'lashes';
/** The player, and the two lighter bodies of the other surfers (tools/bake/crew.mjs). */
export type BodyName = 'surfer' | 'woman' | 'man';
const PICTURES: Record<BodyName, { skin: Record<'light' | 'dark', string>; hair: string }> = {
  surfer: { skin: { light: 'surfer/skin', dark: 'surfer/skin' }, hair: 'surfer/hair' },
  woman: { skin: { light: 'crew/woman-light', dark: 'crew/woman-dark' }, hair: 'crew/ponytail' },
  man: { skin: { light: 'crew/man-light', dark: 'crew/man-dark' }, hair: 'surfer/hair' },
};
/** What makes one surfer look different from the next. */
export interface Look {
  body: BodyName;
  skin: 'light' | 'dark';
  /** Tone of the skin, 1 = as in the picture. */
  tone: [number, number, number];
  /** Roots and tips of the hair, and how thick it stands. */
  hair: [string, string];
  thick: number;
  /** Rash guard, if any: body, then sleeves and stripe. */
  top: [string, string] | null;
  /** Height compared with the player. */
  size: number;
}
const PLAYER: Look = { body: 'surfer', skin: 'light', tone: [1, 1, 1], hair: ['', ''], thick: 1, top: null, size: 1 };
/** From this distance on fewer triangles do, and nobody sees eyes and lashes. */
const FAR = 26;

/** Half the side of the box that the shadow map covers, in metres. */
const SHADOW_REACH = 1.5;

/** Bones, breath and loose cloth: shared by the picture and the shadow. */
const BODY_VERTEX = /* glsl */ `
  attribute vec4 aPlace;  // w = soft shading
  attribute vec4 aFacing; // w = kind of surface
  attribute vec2 aUv;
  attribute vec4 aBone;
  attribute vec4 aWeight;
  uniform mat4 uBones[BONES];
  uniform float uTime;
  uniform float uBreath;
  uniform float uLayers;
  uniform float uWind;
  uniform float uThick;
  mat4 bend() {
    return uBones[int(aBone.x)] * aWeight.x + uBones[int(aBone.y)] * aWeight.y
      + uBones[int(aBone.z)] * aWeight.z + uBones[int(aBone.w)] * aWeight.w;
  }
  vec3 restPlace() {
    vec3 p = aPlace.xyz / 16000.0;
    #ifdef SKIN
      // The ribs widen with every breath.
      vec3 c = p - vec3(0.0, 1.3, 0.03);
      p += aFacing.xyz * uBreath * exp(-dot(c * vec3(5.5, 7.0, 7.0), c * vec3(5.5, 7.0, 7.0)));
    #endif
    #ifdef CLOTH
      float loose = smoothstep(0.25, 0.75, aUv.x) * step(aFacing.w, 0.5);
      p += aFacing.xyz * loose * uWind * (sin(uTime * 27.0 + p.y * 40.0 + p.x * 21.0) + 0.6 * sin(uTime * 43.0 + p.z * 60.0));
    #endif
    #ifdef HAIR
      #ifdef LONG
        // A ponytail: the head holds it, the rest swings and streams in the wind.
        float free = smoothstep(1.72, 1.45, p.y) * smoothstep(-0.05, -0.13, p.z), pull = uWind * 250.0;
        p += free * vec3((0.035 + 0.03 * pull) * sin(uTime * (3.1 + 9.0 * pull) + p.y * 6.0), (0.05 + 0.13 * pull) * pull + 0.02 * sin(uTime * 13.0 * (0.3 + pull) + p.y * 11.0), -(0.02 + 0.2 * pull) * pull - 0.02 * sin(uTime * 2.3));
        return p;
      #endif
      // Shells from the scalp outwards; the outer ones hang down and trail.
      float h = float(gl_InstanceID) / (uLayers - 1.0);
      // Longer on top; the wind of the ride lays them back and makes them flutter.
      float blow = uWind * 250.0, top = smoothstep(1.66, 1.76, p.y);
      float flap = sin(uTime * 19.0 + p.x * 60.0 + p.y * 34.0) + 0.6 * sin(uTime * 31.0 + p.z * 70.0);
      vec3 out3 = normalize(aFacing.xyz + vec3(0.0, -0.4 + 0.25 * blow, -0.15 - 0.75 * blow) * h + vec3(0.12, 0.1, 0.0) * flap * blow * h);
      p += out3 * (h * mix(0.034, 0.019, uWet) * (0.62 + 0.55 * top) * uThick - 0.004);
    #endif
    return p;
  }`;

const BODY_MAIN = /* glsl */ `
  void main() {
    mat4 m = bend();
    vec4 world = m * vec4(restPlace(), 1.0);
    vN = mat3(m) * aFacing.xyz;
    vPos = world.xyz;
    vRest = aPlace.xyz / 16000.0;
    vShade = aPlace.w / 32767.0;
    vKind = aFacing.w;
    vUv0 = aUv;
    #ifdef HAIR
      vLayer = float(gl_InstanceID) / (uLayers - 1.0);
      vGrain = mat3(m) * vec3(0.0, -0.8, -0.55);
    #endif
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const VARYINGS = /* glsl */ `
  varying vec3 vRest;
  varying float vShade;
  varying float vKind;
  varying vec2 vUv0;
  varying float vLayer;
  varying vec3 vGrain;`;

const SURFACES: Record<PartName, string> = {
  skin: /* glsl */ `
    vec3 tex = texture2D(uMap, vUv0).rgb;
    float light = dot(tex, vec3(0.3, 0.5, 0.2));
    // A tan from years in the water, paler where the shorts sit.
    vec3 base = pow(tex, vec3(1.15, 1.18, 1.16)) * vec3(0.8, 0.71, 0.64) * uTone;
    float pores = texture2D(uNoise, vRest.xy * 9.0 + vRest.z * 5.0).b;
    N = bump(N, light * 0.012 + pores * 0.0006, 1.0);
    // Water stands in drops on the skin and runs down.
    vec2 where = vec2(atan(vRest.x, vRest.z + 0.02) * 0.5, vRest.y);
    vec4 drop = texture2D(uNoise, where * vec2(6.0, 3.4) + vec2(0.0, uTime * 0.012 * uWet));
    float beads = smoothstep(0.55, 0.8, drop.b) * uWet, cloth = 0.0;
    #ifdef GUARD
      // Rash guard: sleeves in the second colour, swell lines across the chest, a hem at every edge.
      float edge = fwidth(vKind) + 0.004;
      cloth = smoothstep(0.5 - edge, 0.5 + edge, vKind);
      if (cloth > 0.0) {
        float sleeves = smoothstep(0.158, 0.164, abs(vRest.x) + 0.3 * (vRest.y - 1.4)), line = vRest.y - 1.24 - 0.014 * sin(vRest.x * 30.0 + 0.6), aa = fwidth(line) + 0.0005;
        vec3 dye = mix(uTop[0], uTop[1], max(sleeves, smoothstep(0.017 + aa, 0.017 - aa, abs(line))));
        dye = mix(dye, vec3(0.85), smoothstep(0.005 + aa, 0.005 - aa, abs(line - 0.032)) * (1.0 - sleeves));
        dye *= (0.92 + 0.16 * texture2D(uNoise, vRest.xy * 2.3 + vRest.z).b) * mix(0.6, 1.0, smoothstep(0.54, 0.56, vKind)) * mix(1.0, 0.68, uWet);
        base = mix(base, dye, cloth);
        // Fine creases that pull from the arms to the waist.
        N = normalize(mix(N, bump(N, texture2D(uNoise, vec2(vRest.x * 2.6 + vRest.y * 1.3, vRest.y * 1.7 - vRest.x + vRest.z)).b * 0.008, 1.0), cloth));
        beads *= 1.0 - cloth;
      }
    #endif
    vec3 film = bump(N, drop.b * 0.0034 + drop.a * 0.0007, uWet * (1.0 - 0.8 * cloth) * exp(-length(uEye - vPos) * 0.12));
    base *= 1.0 - 0.16 * uWet;
    float shadow = selfShadow(N) * uSunShare;
    float nl = dot(N, uSunDir);
    // Hollows between the muscles are darker, their backs catch more light.
    base *= mix(0.78, 1.06, smoothstep(0.35, 0.95, shade));
    // Light spreads under the skin: past the edge of the shadow it turns red.
    vec3 wide = mix(vec3(0.34, 0.13, 0.07), vec3(0.1), cloth);
    vec3 wrap = max((nl + wide) / (1.0 + wide), 0.0);
    vec3 lit = uSunColor * wrap * mix(vec3(shadow), pow(vec3(shadow), vec3(0.6, 1.0, 1.15)), 0.7);
    vec3 crease = pow(vec3(shade), vec3(0.75, 1.05, 1.15));
    c = base * (lit + ambient(N) * crease);
    // Ears, nostrils and fingers glow against the sun.
    float through = pow(max(dot(-V, uSunDir), 0.0), 3.0) * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.0);
    c += uSunColor * uSunShare * vec3(0.55, 0.12, 0.05) * base * through * 1.4 * (1.0 - cloth);
    // The sky behind draws a line of light round the body, also in the shade of the wave.
    c += base * heroLight(N, V) * shade;
    float rough = mix(mix(0.52, 0.2, uWet * 0.75 + beads * 0.25), 0.5, cloth);
    float spec = glint(N, V, 0.5, 0.028) * 0.9 + glint(film, V, rough, 0.028) * (0.35 + 0.95 * uWet);
    c += uSunColor * min(spec, 2.5) * shadow;
    float rim = 0.028 + 0.5 * pow(1.0 - clamp(dot(film, V), 0.0, 1.0), 5.0);
    c += mirrored(reflect(-V, film), rough) * rim * (0.35 + 0.65 * uWet) * shade;`,
  cloth: /* glsl */ `
    float down = vUv0.x * 1.1 - 0.25;
    vec3 base;
    vec3 plain = uShorts[0];
    if (vKind > 0.5) base = vec3(0.018, 0.02, 0.024);
    else {
      // Navy shorts with a sun-bleached band of swell lines round the thighs.
      float around = vUv0.y * 6.2832, aa = fwidth(down) + 1e-4;
      base = plain;
      float wave = down + 0.012 * sin(around * 3.0) + 0.006 * sin(around * 7.0 + 1.0);
      #define BAND(a, b) (smoothstep((a) - aa, (a) + aa, wave) * (1.0 - smoothstep((b) - aa, (b) + aa, wave)))
      base = mix(base, uShorts[1], BAND(0.31, 0.355));
      base = mix(base, uShorts[2], BAND(0.37, 0.405));
      base = mix(base, uShorts[3], BAND(0.42, 0.5));
      // Waistband, fly and cord.
      float fromTop = vRest.y - (WAIST - vRest.z * 0.12);
      base = mix(base, plain * 1.6 + 0.008, smoothstep(-0.034, -0.031, fromTop));
      float front = step(0.0, vRest.z);
      base *= 1.0 - 0.6 * front * (1.0 - smoothstep(0.0, 0.0015, abs(vRest.x - 0.004))) * smoothstep(-0.17, -0.16, fromTop);
      float cord = 1.0 - smoothstep(0.0022, 0.0034, abs(abs(vRest.x + 0.002) - 0.012 + fromTop * -0.09));
      base = mix(base, vec3(0.75, 0.72, 0.66), front * cord * step(fromTop, -0.012) * step(-0.095, fromTop));
      // Bleached by sun and salt.
      base *= 0.86 + 0.3 * texture2D(uNoise, vRest.xy * 2.3 + vRest.z).b;
    }
    float weave = texture2D(uNoise, vec2(vRest.x + vRest.z, vRest.y) * 14.0).b;
    float fold = texture2D(uNoise, vec2(vUv0.y * 2.0 + vRest.y * 0.6, vRest.y * 1.4 + vRest.z)).b;
    N = bump(N, weave * 0.0012 + fold * 0.018, 1.0);
    base *= 1.0 - 0.45 * uWet;
    float shadow = selfShadow(N) * uSunShare;
    float inside = gl_FrontFacing ? 1.0 : 0.25;
    c = base * (uSunColor * max(dot(N, uSunDir) * 0.85 + 0.15, 0.0) * shadow * inside + (ambient(N) + heroLight(N, V) * 0.6) * shade * inside);
    float rough = mix(0.8, 0.38, uWet);
    c += uSunColor * glint(N, V, rough, 0.04) * shadow * inside;
    c += mirrored(reflect(-V, N), rough) * (0.02 + 0.3 * uWet * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0)) * shade * inside;`,
  eyes: /* glsl */ `
    vec3 base = texture2D(uMap, vUv0).rgb;
    base = mix(vec3(dot(base, vec3(0.4, 0.4, 0.2))), base, 0.62) * vec3(0.92, 0.9, 0.86);
    // The lids keep the light off the white of the eye.
    float shadow = selfShadow(N) * uSunShare;
    float lid = 0.45 + 0.3 * N.y * 0.0;
    c = base * (uSunColor * max(dot(N, uSunDir) * 0.7 + 0.3, 0.0) * shadow * 0.65 + ambient(N) * lid);
    c += uSunColor * glint(N, V, 0.09, 0.03) * shadow * 0.5;
    c += mirrored(reflect(-V, N), 0.05) * (0.025 + 0.4 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0)) * 0.6;`,
  hair: /* glsl */ `
    vec4 tex = texture2D(uMap, vUv0);
    #ifdef LONG
      alpha = smoothstep(0.18, 0.62, tex.a);
      if (alpha < 0.04) discard;
      float grey = dot(tex.rgb, vec3(0.33));
      vec3 long0 = mix(uHair[0], uHair[1], smoothstep(0.04, 0.42, grey) * (0.55 + 0.45 * smoothstep(1.72, 1.4, vRest.y))) * (0.45 + 2.6 * grey) * mix(1.0, 0.66, uWet);
      vec3 T0 = normalize(cross(N, cross(vGrain, N)) + N * 0.2);
      float s0 = selfShadow(N) * uSunShare * (0.55 + 0.45 * shade), l0 = dot(T0, uSunDir), h0 = dot(T0, normalize(uSunDir + V));
      float face0 = smoothstep(-0.3, 0.6, dot(N, uSunDir));
      c = long0 * (uSunColor * (sqrt(max(1.0 - l0 * l0, 0.0)) * 0.75 * face0 * s0) + ambient(N) + heroLight(N, V));
      c += uSunColor * pow(sqrt(max(1.0 - h0 * h0, 0.0)), 70.0) * face0 * s0 * (0.05 + 0.1 * uWet);
      c += long0 * uSunColor * uSunShare * pow(max(dot(-V, uSunDir), 0.0), 4.0) * 1.4;
    #else
    float strand = dot(tex.rgb, vec3(0.33)) * 3.2;
    float fine = texture2D(uNoise, vUv0 * vec2(9.0, 9.0)).b;
    float clump = texture2D(uNoise, vUv0 * 2.7).b;
    // Wet hair hangs together in strands.
    float tall = strand * 0.5 + fine * 0.3 + (clump - 0.38) * mix(0.75, 1.2, uWet) + mix(0.2, 0.14, uWet);
    float edge = tex.a * smoothstep(-0.05, 0.12, tall - vLayer * 1.02);
    if (vLayer < 0.01) edge = tex.a;
    alpha = edge;
    if (alpha < 0.04) discard;
    // Sun-bleached towards the tips.
    vec3 base = mix(uHair[0], uHair[1], smoothstep(0.1, 0.95, vLayer) * (0.45 + 0.55 * strand));
    base *= (0.55 + 0.9 * fine) * mix(1.0, 0.62, uWet);
    vec3 T = normalize(cross(N, cross(vGrain, N)) + N * 0.25 + (fine - 0.5) * 0.5 * cross(N, vGrain));
    float depth = mix(0.3, 1.0, vLayer);
    float shadow = selfShadow(N) * uSunShare * depth;
    float tl = dot(T, uSunDir), tv = dot(T, V);
    float across = sqrt(max(1.0 - tl * tl, 0.0));
    float halfway = dot(T, normalize(uSunDir + V));
    float streak = pow(sqrt(max(1.0 - halfway * halfway, 0.0)), mix(38.0, 120.0, uWet));
    float facing = smoothstep(-0.35, 0.55, dot(N, uSunDir));
    c = base * (uSunColor * across * 0.8 * facing * shadow + (ambient(N) * 1.25 + heroLight(N, V)) * depth);
    c += uSunColor * streak * facing * shadow * (vec3(0.05, 0.036, 0.022) + 0.11 * uWet);
    // Strands at the edge light up against the sun.
    c += base * uSunColor * uSunShare * pow(max(dot(-V, uSunDir), 0.0), 4.0) * pow(1.0 - min(abs(dot(N, V)), 1.0), 1.5) * 2.2;
    #endif`,
  lashes: /* glsl */ `
    vec4 tex = texture2D(uMap, vUv0);
    alpha = smoothstep(0.12, 0.7, tex.a) * 0.92;
    if (alpha < 0.03) discard;
    vec3 base = vUv0.x < 0.5 ? vec3(0.05, 0.03, 0.018) : vec3(0.008);
    c = base * (uSunColor * max(dot(N, uSunDir), 0.0) * uSunShare * 0.6 + ambient(N));`,
};

interface Part {
  geometry: THREE.BufferGeometry;
  /** The same vertices with fewer triangles. */
  far: THREE.BufferGeometry | null;
}
/** Everybody with the same body shares its vertices and pictures. */
const bodies = new Map<BodyName, Promise<[PartName, Part][]>>();
const pictures = new Map<string, Promise<THREE.Texture>>();
function picture(folder: string, name: string): Promise<THREE.Texture> {
  let p = pictures.get(name);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(`${folder}/${name}.webp`).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    });
    pictures.set(name, p);
  }
  return p;
}
async function readBody(folder: string, body: BodyName): Promise<[PartName, Part][]> {
  const data = await readBinary(`${folder}/${body}.bin`), length = new DataView(data).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as Record<PartName, { count: number; indices: number; far?: number; offset: number }>;
  return (Object.keys(header) as PartName[]).map((name) => {
    const { count, indices, far, offset } = header[name], g = new THREE.BufferGeometry();
    let at = 4 + length + offset;
    const add = (attribute: string, array: THREE.TypedArray, size: number, normalized: boolean) => {
      g.setAttribute(attribute, new THREE.BufferAttribute(array, size, normalized));
      at += array.byteLength;
    };
    add('aPlace', new Int16Array(data, at, count * 4), 4, false);
    add('aFacing', new Int8Array(data, at, count * 4), 4, true);
    add('aUv', new Uint16Array(data, at, count * 2), 2, true);
    add('aBone', new Uint8Array(data, at, count * 4), 4, false);
    add('aWeight', new Uint8Array(data, at, count * 4), 4, true);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at, indices), 1));
    at += (indices + (indices % 2)) * 2;
    // Three only draws what has a position; the shader reads aPlace instead.
    g.setAttribute('position', g.attributes.aPlace);
    return [name, { geometry: g, far: far ? sharing(g, new THREE.BufferGeometry(), new THREE.BufferAttribute(new Uint16Array(data, at, far), 1)) : null }];
  });
}
/** `to` with the vertices of `from`; nothing is copied. */
function sharing<T extends THREE.BufferGeometry>(from: THREE.BufferGeometry, to: T, index = from.index!): T {
  for (const [name, a] of Object.entries(from.attributes)) to.setAttribute(name, a);
  to.setIndex(index);
  return to;
}

/** The surfer: a MakeHuman body on the game's bones (see tools/bake/character.mjs), and the board. */
export class CharacterModel {
  readonly group = new THREE.Group();
  /** 0 dry .. 1 dripping. */
  wet = 1;
  private readonly bones = new Float32Array(BONES.length * 16);
  private readonly shared: Record<string, THREE.IUniform>;
  private readonly board: THREE.Group;
  private readonly basis = new THREE.Matrix4();
  private readonly shadowScene = new THREE.Scene();
  private readonly shadowCamera = new THREE.OrthographicCamera(-SHADOW_REACH, SHADOW_REACH, SHADOW_REACH, -SHADOW_REACH, 0.1, 20);
  private shadowMap: THREE.WebGLRenderTarget | null = null;
  private readonly shadowBoard = new THREE.Group();
  private readonly blurred: THREE.ShaderMaterial[] = [];
  private breathing = 0;
  /** Moves apart from the camera: for the post effects a part of the scene, not of the lens. */
  moving = false;

  /** `receiver` holds the uniforms of the water, which shows the shadow too. */
  constructor(private readonly sky: SkyUniforms, noise: THREE.Texture, receiver: Record<string, THREE.IUniform>, portrait: Record<string, THREE.IUniform>, private readonly look: Look = PLAYER) {
    this.shared = {
      ...portrait,
      uSolid: { value: 0 }, uSunShare: { value: 1 }, uEye: { value: new THREE.Vector3() }, uTime: { value: 0 }, uBones: { value: this.bones },
      uWet: { value: 1 }, uBreath: { value: 0 }, uWind: { value: 0 }, uNoise: { value: noise },
      uBoard: { value: [0, 1, 2].map(() => new THREE.Color()) }, uPattern: { value: 0 }, uShorts: { value: [0, 1, 2, 3].map(() => new THREE.Color()) },
      uShadowMap: receiver.uShadowMap, uShadowMatrix: receiver.uShadowMatrix, uShadowSize: receiver.uShadowSize, uLayers: { value: 7 },
      uTone: { value: look.tone }, uThick: { value: look.thick }, uTop: { value: (look.top ?? ['#000', '#000']).map((c) => new THREE.Color(c)) },
      uHair: { value: look.hair[0] ? look.hair.map((c) => new THREE.Color(c)) : [new THREE.Color(0.075, 0.042, 0.022), new THREE.Color(0.52, 0.31, 0.135)] },
    };
    this.board = createBoard({ ...this.sky, ...this.shared }, lightGlsl, look.body === 'surfer');
    this.board.scale.setScalar(look.size);
    this.group.add(this.board);
    const depth = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
    this.board.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = new THREE.Mesh(o.geometry as THREE.BufferGeometry, depth);
        m.position.copy(o.position);
        m.scale.copy(o.scale);
        this.shadowBoard.add(m);
      }
    });
    this.shadowScene.add(this.shadowBoard);
    this.setUp();
    this.wear(boardLook(), shortsLook());
  }

  /** Colours of the board and the shorts. */
  wear(board: BoardLook, shorts: ShortsLook): void {
    board.colours.forEach((c, i) => (this.shared.uBoard.value as THREE.Color[])[i].set(c));
    this.shared.uPattern.value = board.pattern;
    shorts.colours.forEach((c, i) => (this.shared.uShorts.value as THREE.Color[])[i].set(c));
  }

  /** Nothing here is ever far from the camera's subject, so the boxes are not worth testing. */
  private setUp(): void {
    for (const root of [this.group, this.shadowScene]) root.traverse((o) => (o.frustumCulled = false));
    // Seen through the water as well.
    this.group.traverse((o) => o.layers.enable(SOLID_LAYER));
  }

  async load(folder: string): Promise<void> {
    const { body, skin } = this.look, files = PICTURES[body];
    let loading = bodies.get(body);
    if (!loading) bodies.set(body, (loading = readBody(folder, body)));
    const names: Partial<Record<PartName, string>> = { skin: files.skin[skin], hair: files.hair, eyes: 'surfer/eyes', lashes: 'surfer/lashes' };
    const [parts, ...maps] = await Promise.all([loading, ...Object.entries(names).map(async ([part, name]) => [part, await picture(folder, name)] as const)]);
    const map = Object.fromEntries(maps) as Partial<Record<PartName, THREE.Texture>>;
    for (const [name, part] of parts) {
      let g = part.geometry, far = part.far;
      if (name === 'hair' && !this.long) {
        // Every head has its own number of shells.
        this.hair = [g, ...(far ? [far] : [])].map((o) => sharing(o, new THREE.InstancedBufferGeometry()));
        this.fullHair = true;
        [g, far = null] = this.hair;
      }
      const soft = name === 'hair' || name === 'lashes';
      const mesh = new THREE.Mesh(g, this.material(name, map[name] ?? null, soft));
      mesh.renderOrder = soft ? 6 : 0;
      this.group.add(mesh);
      this.body.push({ mesh, near: g, far, small: name === 'lashes' || name === 'eyes' });
      if (body === 'surfer' && name !== 'lashes' && name !== 'eyes') this.shadowScene.add(new THREE.Mesh(g, this.shadowMaterial(name)));
    }
    this.setUp();
  }

  private defines(name: PartName): Record<string, string | number> {
    return { [name.toUpperCase()]: 1, BONES: BONES.length, WAIST: '1.0055', ...(name === 'hair' && this.long ? { LONG: 1 } : {}), ...(name === 'skin' && this.look.top ? { GUARD: 1 } : {}) };
  }
  private get long(): boolean {
    return this.look.body === 'woman';
  }

  private material(name: PartName, map: THREE.Texture | null, soft: boolean): THREE.ShaderMaterial {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.sky, ...this.shared, uMap: { value: map } },
      defines: this.defines(name),
      side: name === 'skin' || name === 'eyes' ? THREE.FrontSide : THREE.DoubleSide,
      vertexShader: `varying vec3 vPos; varying vec3 vN; uniform float uWet; ${VARYINGS} ${BODY_VERTEX} ${BODY_MAIN}`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uTime;
        uniform vec3 uShorts[4];
        uniform vec3 uTone;
        uniform vec3 uTop[2];
        uniform vec3 uHair[2];
        ${VARYINGS}
        ${SKY_GLSL}
        ${lightGlsl}
        void main() {
          hide();
          vec3 V = normalize(uEye - vPos);
          vec3 N = normalize(vN);
          #ifndef SKIN
            if (!gl_FrontFacing) N = -N;
          #endif
          vec3 c = vec3(0.0);
          float alpha = 1.0, shade = clamp(vShade, 0.0, 1.0);
          ${SURFACES[name]}
          #ifdef SOFT
            gl_FragColor = vec4(c, alpha);
          #else
            // Alpha 0 tells the post pass not to blur the rider with the background.
            gl_FragColor = vec4(c, uSolid);
          #endif
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    if (soft) {
      m.defines.SOFT = 1;
      m.transparent = true;
      // Colour is mixed by the alpha, while the alpha of the picture goes to 0 (or to 1 in the pass for the water).
      m.blending = THREE.CustomBlending;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendDst = THREE.OneMinusSrcAlphaFactor;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
      m.depthWrite = name === 'hair';
      this.blurred.push(m);
    }
    return m;
  }

  private shadowMaterial(name: PartName): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: this.shared,
      defines: this.defines(name),
      side: THREE.DoubleSide,
      colorWrite: false,
      vertexShader: `uniform float uWet; ${BODY_VERTEX} void main() { gl_Position = projectionMatrix * viewMatrix * bend() * vec4(restPlace(), 1.0); }`,
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    });
  }

  /** In the pass for the water the alpha is coverage, not a mask for the blur. */
  set solid(on: boolean) {
    on ||= this.moving;
    this.shared.uSolid.value = on ? 1 : 0;
    for (const m of this.blurred) m.blendSrcAlpha = on ? THREE.OneFactor : THREE.ZeroFactor;
  }

  set boardOnly(on: boolean) {
    for (const m of this.body) m.mesh.visible = !on;
  }
  private readonly body: { mesh: THREE.Mesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry | null; small: boolean }[] = [];
  private hair: THREE.InstancedBufferGeometry[] = [];
  /** Shells the hair is made of: each one is drawn over the other. */
  setHair(layers: number): void {
    this.shared.uLayers.value = layers;
    this.fullHair = true;
  }
  /** Where the hair is painted over afterwards, or hardly seen, the shells next to the head will do. */
  set fullHair(on: boolean) {
    for (const h of this.hair) h.instanceCount = on ? this.shared.uLayers.value : Math.ceil(this.shared.uLayers.value / 4);
  }
  /** Chooses how much of the body is drawn at this distance from the camera. */
  setDistance(metres: number): void {
    for (const { mesh, near, far, small } of this.body) {
      if (far) mesh.geometry = metres > FAR ? far : near;
      if (small) mesh.visible = metres < FAR;
      // Through the water only somebody close by can be made out.
      if (metres < FAR) mesh.layers.enable(SOLID_LAYER);
      else mesh.layers.disable(SOLID_LAYER);
    }
  }

  setShadow(size: number): void {
    if (this.shadowMap?.width === size) return;
    this.shadowMap?.dispose();
    this.shadowMap?.depthTexture?.dispose();
    this.shadowMap = null;
    this.shared.uShadowSize.value = size;
    if (!size) return;
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.shadowMap = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth });
    this.shared.uShadowMap.value = depth;
  }

  /**
   * `sun` is the share of sunlight at the rider, `effort` 0..1 how hard the
   * rider breathes, `wind` the speed of the air past the shorts. `casters`
   * receives the ends of the board and of the body for their shadow on the water.
   */
  update(figure: Figure, time: number, dt: number, sun: number, effort: number, wind: number, eye: THREE.Vector3, casters: THREE.Vector3[]): void {
    this.breathing += dt * (1.6 + 4.2 * effort);
    this.shared.uBreath.value = (0.5 + 0.5 * Math.sin(this.breathing)) * (0.006 + 0.007 * effort);
    this.shared.uWind.value = clamp((wind - 3) / 14, 0, 1) * 0.004;
    this.shared.uWet.value = this.wet;
    this.shared.uSunShare.value = sun;
    this.shared.uTime.value = time % 1000;
    this.shared.uEye.value.copy(eye);
    const { joints: j, board: f } = figure;
    skinMatrices(j, 0, this.bones);

    const side = cross(f.normal, f.forward);
    this.basis.makeBasis(
      new THREE.Vector3(side.x, side.y, side.z),
      new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z),
      new THREE.Vector3(f.forward.x, f.forward.y, f.forward.z),
    );
    for (const b of [this.board, this.shadowBoard]) {
      b.quaternion.setFromRotationMatrix(this.basis);
      b.position.set(f.position.x, f.position.y, f.position.z);
    }
    for (const [i, d] of [[0, -0.75], [1, 0.75]]) {
      casters[i].copy(this.board.position).add(new THREE.Vector3(f.forward.x, f.forward.y, f.forward.z).multiplyScalar(d));
    }
    casters[2].set((j.footL.x + j.footR.x) / 2, (j.footL.y + j.footR.y) / 2, (j.footL.z + j.footR.z) / 2);
    casters[3].set(j.head.x, j.head.y, j.head.z);
    const { size } = this.look;
    if (size === 1) return;
    // Taller or smaller about the feet, or about the middle of a body that swims.
    const o = figure.board.position, foot = casters[2], near = Math.hypot(foot.x - o.x, foot.y - o.y, foot.z - o.z) < 0.7 ? foot : { x: j.spine.x, y: j.spine.y, z: j.spine.z };
    for (let i = 0; i < this.bones.length; i += 16) {
      for (let k = 0; k < 12; k++) this.bones[i + k] *= size;
      this.bones[i + 12] = near.x + (this.bones[i + 12] - near.x) * size;
      this.bones[i + 13] = near.y + (this.bones[i + 13] - near.y) * size;
      this.bones[i + 14] = near.z + (this.bones[i + 14] - near.z) * size;
    }
  }

  /** Draws the rider as the sun sees it. Call once per frame after `update`. */
  renderShadow(renderer: THREE.WebGLRenderer, centre: { x: number; y: number; z: number }): void {
    if (!this.shadowMap) return;
    const cam = this.shadowCamera, sun = this.sky.uSunDir.value;
    cam.position.set(centre.x + sun.x * 6, centre.y + sun.y * 6, centre.z + sun.z * 6);
    cam.lookAt(centre.x, centre.y, centre.z);
    cam.updateMatrixWorld();
    this.shared.uShadowMatrix.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    // The map is written now, so no material may still read it.
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.shadowMap);
    renderer.clear(false, true, false);
    renderer.render(this.shadowScene, cam);
    renderer.setRenderTarget(before);
  }
}
