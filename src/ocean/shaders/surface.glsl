// GPU mirror of WaveField.displace (src/ocean/waveField.ts). Keep both in step.
// x is relative to uOriginX so float precision does not degrade far from the start.
uniform highp sampler2D uNet;
uniform float uWaveHeight;
uniform float uCrestVariation;
uniform float uCrestWobble;
uniform float uPeakK;
uniform vec4 uWaveA[BLOCKS]; // z, peakX (relative), front, growth
uniform vec4 uWaveB[BLOCKS]; // wobble phase, variation phase, -, -
uniform vec4 uRipple[RIPPLES]; // kx, kz, amplitude, phase

// Far vertices are too sparse for short ripples; the mesh lowers this there.
float rippleFade = 1.0;

vec4 bspline(float t) {
  float s = 1.0 - t;
  return vec4(s * s * s, 3.0 * t * t * t - 6.0 * t * t + 4.0, 3.0 * s * s * s - 6.0 * s * s + 4.0, t * t * t) / 6.0;
}

vec2 evalProfile(float xi, float d) {
  float u = (xi - XI_MIN) / XI_STEP;
  if (u <= -2.0 || u >= float(NET_I + 1)) return vec2(0.0);
  float v = clamp((D_MAX - d) / D_STEP, 0.0, float(NET_J - 1));
  int iu = int(floor(u));
  int iv = int(floor(v));
  vec4 wu = bspline(u - float(iu));
  vec4 wv = bspline(v - float(iv));
  vec2 sum = vec2(0.0);
  for (int b = 0; b < 4; b++) {
    int j = clamp(iv - 1 + b, 0, NET_J - 1);
    vec2 row = vec2(0.0);
    for (int a = 0; a < 4; a++) {
      row += texelFetch(uNet, ivec2(clamp(iu - 1 + a, 0, NET_I - 1), j), 0).rg * wu[a];
    }
    sum += row * wv[b];
  }
  return sum;
}

float breakDistance(float x, vec4 wa) {
  float dist = acos(0.995 * cos(uPeakK * (x - wa.y))) / uPeakK;
  return (dist - wa.z) / uWaveHeight;
}

float restXi(float x, float w, vec4 wb) {
  return (w - uCrestWobble * sin(x * 0.017 + wb.x)) / uWaveHeight;
}

// w is the rest position across the wave, measured from the wave centre.
vec3 displace(float x, float w, vec4 wa, vec4 wb) {
  float amp = uWaveHeight * wa.w * (1.0 + uCrestVariation * sin(x * 0.043 + wb.y));
  vec2 p = evalProfile(restXi(x, w, wb), breakDistance(x, wa)) * amp;
  float q = wa.x + w;
  float y = p.y;
  for (int i = 0; i < RIPPLES; i++) {
    vec4 r = uRipple[i];
    y += rippleFade * r.z * sin(r.x * x + r.y * q + r.w);
  }
  return vec3(x, y, q + p.x);
}
