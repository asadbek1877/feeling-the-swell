/**
 * Runs surface.glsl on the GPU via transform feedback and compares it with the
 * CPU version. Physics and picture must agree, otherwise the board floats.
 */
import { createRandom } from '../core/random';
import { defaultOcean } from './config';
import { NET_I, NET_J } from './profile';
import surface from './shaders/surface.glsl?raw';
import { BLOCKS, SURFACE_DEFINES, createSurfaceUniforms, updateSurfaceUniforms } from './surfaceUniforms';
import { WaveField, type WaveState } from './waveField';

export interface ParityResult {
  samples: number;
  maxError: number;
  worst: { x: number; q: number; t: number };
}

function run(): ParityResult {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('WebGL2 is not available');
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'compile error');
    return s;
  };
  const program = gl.createProgram();
  const head = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `${head}${SURFACE_DEFINES}${surface}
    in vec3 aIn; out vec3 vOut;
    void main() {
      int b = int(aIn.z + 0.5);
      vOut = displace(aIn.x, aIn.y, uWaveA[b], uWaveB[b]);
      gl_Position = vec4(0.0); gl_PointSize = 1.0;
    }`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `${head}out vec4 c; void main() { c = vec4(1.0); }`));
  gl.transformFeedbackVaryings(program, ['vOut'], gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link error');
  gl.useProgram(program);

  const field = new WaveField(defaultOcean());
  const u = createSurfaceUniforms(field);
  const loc = (n: string) => gl.getUniformLocation(program, n);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, NET_I, NET_J, 0, gl.RG, gl.FLOAT, field.net);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.uniform1i(loc('uNet'), 0);

  const perCase = 4000;
  const rnd = createRandom(42);
  const input = new Float32Array(perCase * 3);
  const output = new Float32Array(perCase * 3);
  const inBuffer = gl.createBuffer();
  const outBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, inBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, input.byteLength, gl.DYNAMIC_DRAW);
  const a = gl.getAttribLocation(program, 'aIn');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0);
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outBuffer);
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, output.byteLength, gl.DYNAMIC_READ);
  gl.enable(gl.RASTERIZER_DISCARD);

  const result: ParityResult = { samples: 0, maxError: 0, worst: { x: 0, q: 0, t: 0 } };
  const wave = {} as WaveState;
  const cpu = { x: 0, y: 0, z: 0 };
  // Late times and far origins are where float precision would show first.
  for (const [t, origin] of [[0, 0], [37.3, 250], [412.9, -4100], [3605.1, 21000]]) {
    const first = field.waveIndexAt(0, t) + 4;
    updateSurfaceUniforms(u, field, t, origin, first);
    for (const n of ['uWaveHeight', 'uCrestVariation', 'uCrestWobble', 'uPeakK']) gl.uniform1f(loc(n), u[n].value);
    for (const n of ['uWaveA', 'uWaveB', 'uRipple']) {
      gl.uniform4fv(loc(n), (u[n].value as { toArray(): number[] }[]).flatMap((v) => v.toArray()));
    }
    for (let i = 0; i < perCase; i++) {
      input[i * 3] = (rnd() - 0.5) * 900;
      input[i * 3 + 1] = -50 + rnd() * 90;
      input[i * 3 + 2] = Math.floor(rnd() * BLOCKS);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, inBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, input);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, perCase);
    gl.endTransformFeedback();
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, output);
    for (let i = 0; i < perCase; i++) {
      const x = input[i * 3] + origin;
      field.wave(first - input[i * 3 + 2], t, wave);
      const q = wave.z + input[i * 3 + 1];
      field.displace(x, q, t, wave, cpu);
      const e = Math.hypot(cpu.x - origin - output[i * 3], cpu.y - output[i * 3 + 1], cpu.z - output[i * 3 + 2]);
      if (!(e <= result.maxError)) {
        result.maxError = e;
        result.worst = { x, q, t };
      }
      result.samples++;
    }
  }
  const error = gl.getError();
  if (error) throw new Error(`GL error ${error}`);
  return result;
}

const out = document.getElementById('out')!;
try {
  out.textContent = JSON.stringify(run());
} catch (e) {
  out.textContent = `error: ${String(e)}`;
}
