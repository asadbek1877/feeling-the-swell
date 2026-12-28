import * as THREE from 'three';
import { SKY_GLSL } from '../world/sky';

/** Length of the board in metres; the nose is +Z and the deck lies at y = 0.09. */
export const BOARD_LENGTH = 1.93;

/** Half the width of the outline at `u`, 0 = tail, 1 = nose: a squash-tail shortboard. */
function outline(u: number): number {
  const tail = 0.158 + 0.33 * u - 0.32 * u * u;
  const nose = 0.262 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (u - 0.4) / 0.6), 2.25)), 0.78);
  const mix = Math.min(1, Math.max(0, (u - 0.3) / 0.25));
  const round = Math.min(1, Math.sqrt(Math.max(0, 1 - ((0.022 - Math.min(u, 0.022)) / 0.022) ** 2)) * 0.32 + 0.68);
  return (tail + (nose - tail) * mix * mix * (3 - 2 * mix)) * (u < 0.022 ? round : 1);
}

function boardGeometry(fine: boolean): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  const ROWS = fine ? 110 : 34, SIDES = fine ? 40 : 16;
  for (let j = 0; j <= ROWS; j++) {
    // More rows where the outline turns fast.
    const s = j / ROWS, u = s < 0.1 ? s * s * 5 : 0.05 + (s - 0.1) * (0.95 / 0.9);
    const width = Math.max(0.0008, outline(u));
    const thick = 0.0315 * Math.pow(Math.max(0.0005, Math.sin(Math.PI * (0.1 + 0.89 * u))), 0.62);
    const rocker = 0.17 * Math.max(0, u - 0.42) ** 2 * 1.75 + 0.06 * Math.max(0, 0.3 - u) ** 2;
    for (let i = 0; i <= SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2, c = Math.cos(a), t = Math.sin(a);
      // Soft rails: fuller than an ellipse, the deck domed, the bottom nearly flat with a slight concave.
      const x = Math.sign(c) * Math.pow(Math.abs(c), 0.72) * width;
      const across = x / width;
      const y = t > 0 ? thick * Math.pow(t, 0.8) * (0.82 + 0.18 * (1 - across * across)) : -thick * 0.86 * Math.pow(-t, 0.52) + 0.0045 * (1 - across * across) * (1 - u);
      position.push(x, 0.058 + rocker + y, (u - 0.5) * BOARD_LENGTH);
    }
  }
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < SIDES; i++) {
      const a = j * (SIDES + 1) + i, b = a + SIDES + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // The seam of the tube: both ends get the same normal.
  const n = g.attributes.normal;
  for (let j = 0; j <= ROWS; j++) {
    const a = j * (SIDES + 1), b = a + SIDES;
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

/** A raked fin, foiled, tip backwards. */
function finGeometry(): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  const ROWS = 14, SIDES = 14;
  for (let j = 0; j <= ROWS; j++) {
    const t = j / ROWS, chord = 0.112 * Math.pow(1 - t, 0.62) + 0.004, back = -0.085 * Math.pow(t, 1.7);
    for (let i = 0; i <= SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      position.push(Math.sin(a) * 0.0045 * (1 - 0.8 * t), t * 0.116, Math.cos(a) * chord * 0.5 + back);
    }
  }
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < SIDES; i++) {
    const a = j * (SIDES + 1) + i, b = a + SIDES + 1;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The writing on the board. */
function logo(): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 256 });
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 1024, 256);
  c.fillStyle = c.strokeStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'italic 900 82px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  c.fillText('FEELING THE SWELL', 512, 122);
  c.lineWidth = 9;
  c.beginPath();
  for (let x = 130; x <= 894; x += 6) c.lineTo(x, 206 + Math.sin((x - 130) / 38) * 9);
  c.stroke();
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 8;
  return t;
}

const made: { fine?: THREE.BufferGeometry; plain?: THREE.BufferGeometry; fin?: THREE.BufferGeometry; logo?: THREE.CanvasTexture } = {};

/** `fine`: for the player, whose board is always close to the camera. */
export function createBoard(uniforms: Record<string, THREE.IUniform>, lightGlsl: string, fine = true): THREE.Group {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uLogo: { value: (made.logo ??= logo()) } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vN;
      varying vec3 vBoard;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vN = (vec4(normalMatrix * normal, 0.0) * viewMatrix).xyz;
        vPos = world.xyz;
        vBoard = position;
        #ifdef FIN
          vBoard = vec3(9.0, position.yz);
        #endif
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vBoard;
      uniform sampler2D uLogo;
      uniform vec3 uBoard[3];
      uniform float uPattern;
      ${SKY_GLSL}
      ${lightGlsl}
      void main() {
        hide();
        vec3 V = normalize(uEye - vPos);
        vec3 N = normalize(vN);
        if (dot(N, V) < 0.0) N = -N;
        vec3 p = vBoard;
        float rough = 0.12, coat = 1.0;
        vec3 base;
        if (p.x > 5.0) {
          base = mix(vec3(0.01, 0.12, 0.15), vec3(0.02, 0.02, 0.025), smoothstep(0.02, 0.05, p.y));
        } else {
          float u = p.z / LENGTH + 0.5, x = abs(p.x), e = fwidth(u) + 1e-4;
          #define OVER(a, b) smoothstep((b) - e, (b) + e, a)
          vec3 red = uBoard[0], teal = uBoard[1], white = uBoard[2];
          float deck = step(0.058 + 0.2975 * pow(max(0.0, u - 0.42), 2.0), p.y);
          base = white;
          // Resin tint at the nose, pinlines, stringer.
          float slant = u + x * 0.35;
          if (uPattern < 0.5) {
            base = mix(base, teal, OVER(slant, 0.765));
            base = mix(base, red, OVER(slant, 0.8));
            base = mix(base, white, OVER(slant, 0.812));
            base = mix(base, red, OVER(slant, 0.822));
          } else if (uPattern < 1.5) {
            // Dyed resin: one colour runs into the other.
            float run = u + 0.1 * (texture2D(uNoise, p.xz * vec2(1.6, 0.7)).b - 0.5);
            base = mix(mix(white, red, smoothstep(0.2, 0.55, run)), teal, smoothstep(0.55, 0.95, run));
          } else if (uPattern < 2.5) {
            // Rails in colour, with a pinline.
            float rail = 0.62 * (0.158 + 0.42 * u - 0.42 * u * u) / 0.262;
            base = mix(base, teal, smoothstep(rail - 0.002, rail + 0.002, x / 0.262));
            base = mix(base, red, 1.0 - smoothstep(0.012, 0.018, abs(x / 0.262 - rail + 0.03)));
          } else {
            // Slanted blocks.
            float block = fract((u + p.x * 0.5) * 3.2);
            base = mix(base, red, smoothstep(0.0, 0.01, block - 0.3) * (1.0 - smoothstep(0.0, 0.01, block - 0.62)));
            base = mix(base, teal, smoothstep(0.0, 0.01, block - 0.66));
          }
          base = mix(base, teal, (1.0 - deck) * (1.0 - OVER(u + x * 0.25, 0.42)));
          base = mix(base, red, (1.0 - deck) * (1.0 - OVER(abs(u + x * 0.25 - 0.46), 0.012)));
          base = mix(base, vec3(0.22, 0.13, 0.07), deck * (1.0 - OVER(x, 0.0022)));
          vec2 at = vec2(0.5 - p.x / 0.3 * 1.0, (u - 0.62) / 0.045 + 0.5);
          at = vec2((u - 0.33) / 0.27, 0.5 + p.x / 0.13);
          if (deck < 0.5 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) base = mix(base, white, texture2D(uLogo, at).r);
          at = vec2((u - 0.6) / 0.14, 0.5 - (p.x - 0.09) / 0.068);
          if (deck > 0.5 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) base = mix(base, teal, texture2D(uLogo, at).r);
          // Grip pad with its kicker, and wax under the front foot.
          float pad = deck * OVER(u, 0.045) * (1.0 - OVER(u, 0.21)) * (1.0 - OVER(x, 0.158 - 0.4 * max(0.0, 0.08 - u))) * OVER(x, 0.0025);
          if (pad > 0.0) {
            float groove = smoothstep(0.35, 0.65, abs(fract(u * 62.0) - 0.5) * 2.0) * smoothstep(0.35, 0.65, abs(fract(p.x * 105.0) - 0.5) * 2.0);
            base = mix(base, vec3(0.014, 0.016, 0.018) * (0.6 + 0.8 * groove), pad);
            rough = mix(rough, 0.7, pad);
            coat = mix(coat, 0.35, pad);
          }
          float wax = deck * (1.0 - pad) * OVER(u, 0.23) * smoothstep(0.74, 0.62, slant) * smoothstep(0.2, 0.6, texture2D(uNoise, p.xz * 5.0).b);
          float lumps = texture2D(uNoise, p.xz * 17.0).b;
          N = bump(N, lumps * 0.004, wax);
          rough = mix(rough, 0.55, wax * 0.8);
          base = mix(base, vec3(0.8, 0.78, 0.72), wax * 0.25);
        }
        // Drops and runs of water on the gloss.
        float drop = texture2D(uNoise, vBoard.xz * vec2(3.7, 2.4)).b;
        vec3 G = bump(N, drop * 0.004, uWet);
        float shadow = selfShadow(N) * uSunShare;
        vec3 c = base * (uSunColor * max(dot(N, uSunDir), 0.0) * shadow + ambient(N) * 0.9);
        c += uSunColor * min(glint(G, V, rough, 0.045) * coat, 6.0) * shadow;
        float fresnel = 0.045 + 0.8 * pow(1.0 - clamp(dot(G, V), 0.0, 1.0), 5.0);
        c += mirrored(reflect(-V, G), rough) * fresnel * coat * (1.0 - rough * 0.7);
        gl_FragColor = vec4(c, uSolid);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    defines: { LENGTH: BOARD_LENGTH.toFixed(3) },
  });
  const finMaterial = material.clone();
  finMaterial.uniforms = material.uniforms;
  finMaterial.defines = { ...material.defines, FIN: 1 };
  const group = new THREE.Group();
  group.add(new THREE.Mesh((made[fine ? 'fine' : 'plain'] ??= boardGeometry(fine)), material));
  const fin = (made.fin ??= finGeometry());
  for (const x of [-0.125, 0, 0.125]) {
    const m = new THREE.Mesh(fin, finMaterial);
    m.scale.y = -1;
    m.position.set(x, 0.031, x === 0 ? -0.84 : -0.68);
    group.add(m);
  }
  return group;
}
