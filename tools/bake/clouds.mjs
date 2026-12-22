// Bakes the cloud panorama: node tools/bake/clouds.mjs
// Clouds are ray marched here once with many samples, so that in the game they
// cost only a texture lookup and look the same on every graphics card.
// Output: public/world/clouds.webp, three grey panels from top to bottom:
// sun light, sky light, opacity. Across = azimuth, up = elevation 0..MAX_ELEVATION.
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const W = 4096, H = 704;
const quick = process.argv.includes('--quick');
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--force_high_performance_gpu'] });
const page = await browser.newPage();
page.on('console', (m) => console.log(m.text().slice(0, 1500)));
const base64 = await page.evaluate(async ({ W, H, STEPS }) => {
  const canvas = new OffscreenCanvas(512, 64);
  const gl = canvas.getContext('webgl2');
  const fs = `#version 300 es
  precision highp float;
  uniform vec2 uFrom; out vec4 o;
  const float PI = 3.14159265;
  const vec3 SUN = normalize(vec3(-0.5, 0.42, -0.76)); // as in src/world/sky.ts
  const float BASE = 1150.0;
  vec3 hash3(vec3 p) { uvec3 q = uvec3(ivec3(p) + 32768); q = q * 1664525u + 1013904223u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y; q ^= q >> 16u; q.x += q.y * q.z; q.y += q.z * q.x; q.z += q.x * q.y; return vec3(q & 0xffffu) / 65535.0; }
  float worley(vec3 p) {
    vec3 i = floor(p), f = p - i; float d = 1.0;
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 g = vec3(x, y, z); vec3 r = g + hash3(i + g) - f; d = min(d, dot(r, r));
    }
    return sqrt(d);
  }
  float value(vec3 p) {
    vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
    #define C(a,b,c) hash3(i + vec3(a,b,c)).x
    return mix(mix(mix(C(0,0,0), C(1,0,0), f.x), mix(C(0,1,0), C(1,1,0), f.x), f.y), mix(mix(C(0,0,1), C(1,0,1), f.x), mix(C(0,1,1), C(1,1,1), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { return value(p) * 0.5 + value(p * 2.03 + 7.1) * 0.27 + value(p * 4.1 + 3.3) * 0.15 + value(p * 8.3 + 1.7) * 0.08; }
  // Metres inside (+) or outside (-) of the cloud, roughly.
  float body(vec3 p, bool fine) {
    float y = p.y - BASE;
    float field = fbm(vec3(p.xz / 5200.0, 3.7));
    float big = value(vec3(p.xz / 15000.0, 9.2));
    // Nothing overhead: a lone cloud there would sit in the frame for ever.
    float near = smoothstep(11000.0, 5500.0, length(p.xz));
    float dome = clamp((field - 0.52 + 0.16 * (big - 0.5) - 0.3 * near) * 5.0, -1.0, 1.0);
    float tall = 700.0 + 2500.0 * smoothstep(0.35, 0.85, big);
    float top = dome > 0.0 ? tall * pow(dome, 0.62) : dome * 1500.0;
    float d = min(top - y, (y + 40.0) * 1.4);
    if (d < -900.0) return d;
    float puff = (0.62 - worley(p / 820.0 + 0.35 * fbm(p / 900.0))) * 620.0;
    if (fine) puff += (0.55 - worley(p / 330.0)) * 230.0 + (0.5 - worley(p / 130.0)) * 95.0 + (0.5 - fbm(p / 60.0)) * 60.0;
    // Flat bases, cauliflower tops.
    return d * 0.6 + puff * smoothstep(-60.0, 350.0, y);
  }
  float density(vec3 p, bool fine) { return clamp(body(p, fine) / 90.0, 0.0, 1.0); }
  void main() {
    vec2 px = gl_FragCoord.xy + uFrom;
    float az = px.x / ${W}.0 * 2.0 * PI;
    float el = px.y / ${H}.0 * radians(58.0);
    vec3 dir = vec3(sin(az) * cos(el), sin(el), cos(az) * cos(el));
    float up = max(dir.y, 0.004);
    float t = (BASE - 60.0) / up, end = min(4900.0 / up, 60000.0);
    float through = 1.0, sun = 0.0, sky = 0.0, far = 0.0, seen = 0.0;
    t += 60.0 * hash3(vec3(px, 1.0)).x;
    for (int i = 0; i < ${STEPS} && t < end && through > 0.01; i++) {
      vec3 p = dir * t;
      float b = body(p, true);
      if (b <= 0.0) { t += clamp(-b * 0.55, 22.0 + t * 0.0012, 1200.0); continue; }
      float rho = clamp(b / 90.0, 0.0, 1.0);
      float dt = 26.0 + t * 0.0012;
      float depth = 0.0, l = 35.0;
      for (int k = 0; k < 7; k++) { depth += density(p + SUN * l, k < 3) * l * 0.62; l *= 1.75; }
      float tau = depth * 0.0065;
      float c = dot(dir, SUN);
      float phase = 0.72 + 0.55 * pow(max(c, 0.0), 4.0) + 1.3 * pow(max(c, 0.0), 30.0);
      float direct = (exp(-tau) * 0.78 + exp(-tau * 0.2) * 0.42) * phase;
      direct *= 1.0 - 0.45 * exp(-b / 45.0) * (1.0 - max(c, 0.0));
      float ambient = (0.42 + 0.58 * smoothstep(-50.0, 1300.0, p.y - BASE)) * (0.62 + 0.38 * exp(-b / 70.0));
      float a = 1.0 - exp(-rho * dt * 0.02);
      sun += through * a * direct; sky += through * a * ambient; far += through * a * t; seen += through * a;
      through *= 1.0 - a;
      t += dt;
    }
    float alpha = 1.0 - through;
    if (seen > 0.0) { sun /= seen; sky /= seen; far /= seen; }
    // High thin streaks behind the cumulus.
    vec2 c = dir.xz / (dir.y + 0.45);
    float wisp = fbm(vec3(c.y * 1.6 + c.x * 0.6, c.x * 7.0 - c.y * 1.6, 21.0)) * 0.75 + fbm(vec3(c * 1.3, 5.0)) * 0.45;
    float thin = smoothstep(0.68, 1.0, wisp) * 0.26 * smoothstep(0.03, 0.2, dir.y);
    float mixA = alpha + (1.0 - alpha) * thin;
    if (mixA > 0.0) { sun = mix(0.72, sun, alpha / mixA); sky = mix(1.0, sky, alpha / mixA); }
    alpha = mix(alpha, 0.0, (1.0 - exp(-far / 42000.0)) * alpha);
    alpha = alpha + (1.0 - alpha) * thin;
    o = vec4(clamp(sun / 1.8, 0.0, 1.0), sky, alpha * smoothstep(0.0, 0.012, dir.y), 1.0);
  }`;
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = gl.createProgram();
  gl.attachShader(program, make(gl.VERTEX_SHADER, `#version 300 es
  void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`));
  gl.attachShader(program, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program); gl.useProgram(program);
  const from = gl.getUniformLocation(program, 'uFrom');
  const out = new ImageData(W, H * 3);
  const tile = new Uint8Array(512 * 64 * 4);
  for (let y = 0; y < H; y += 64) for (let x = 0; x < W; x += 512) {
    gl.uniform2f(from, x, y); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 512, 64, gl.RGBA, gl.UNSIGNED_BYTE, tile);
    for (let j = 0; j < 64; j++) for (let i = 0; i < 512; i++) for (let c = 0; c < 3; c++) {
      const k = (((c + 1) * H - 1 - (y + j)) * W + x + i) * 4, v = tile[(j * 512 + i) * 4 + c];
      out.data[k] = out.data[k + 1] = out.data[k + 2] = v; out.data[k + 3] = 255;
    }
  }
  const big = new OffscreenCanvas(W, H * 3);
  big.getContext('2d').putImageData(out, 0, 0);
  const bytes = new Uint8Array(await (await big.convertToBlob({ type: 'image/webp', quality: 0.86 })).arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}, { W, H, STEPS: quick ? 140 : 420 });
writeFileSync('public/world/clouds.webp', Buffer.from(base64, 'base64'));
console.log(`clouds.webp ${(base64.length * 0.75 / 1024).toFixed(0)} KB`);
await browser.close();
