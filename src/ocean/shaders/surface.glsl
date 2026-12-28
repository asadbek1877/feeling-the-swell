// GPU mirror of OceanSimulation.evaluate (src/ocean/oceanSimulation.ts). Keep both in step.
uniform highp sampler2D uNet;
uniform highp sampler2D uWorld;
uniform highp sampler2D uWaves;
uniform sampler2D uCells;
uniform vec4 uAmbient[AMBIENT];
uniform vec2 uAmbientB[AMBIENT];
uniform float uSeaTime;

struct Wave {
  vec2 at, dir;
  float H, amp, halfWidth, speed;
  float peak, since;
  vec2 peel;
  float bend, phase;
  vec2 reach;
  float variant, wobble, spent;
  float rank; // place in the list of waves with a mesh of their own, 0 = none
};
struct Sea {
  vec3 p, px, pz; // position and its change per metre of rest x and z
  float xi, d, h, white; // place on the ruling wave, its local height, whitewater
  float grow;            // share of the full height the ruling wave has here
  int wave;
};

vec2 worldUv(vec2 r) { return r / (2.0 * MAP_HALF) + 0.5; }
float depthMask(float ground) { return smoothstep(0.05, -2.6, ground); }

Wave readWave(int i) {
  vec4 a = texelFetch(uWaves, ivec2(0, i), 0), b = texelFetch(uWaves, ivec2(1, i), 0), c = texelFetch(uWaves, ivec2(2, i), 0);
  vec4 d = texelFetch(uWaves, ivec2(3, i), 0), e = texelFetch(uWaves, ivec2(4, i), 0);
  return Wave(a.xy, a.zw, b.x, b.y, b.z, texelFetch(uWaves, ivec2(5, i), 0).x, c.x, c.y, c.zw, d.x, d.y, d.zw, e.x, e.y, e.z, e.w);
}

// Quick look at a wave: false when nothing of it can be at `r`. `ahead` and `behind`
// are how far it reaches along its travel, in wave heights plus metres.
bool touches(int i, vec2 r, float ahead, float behind, float metres, float least) {
  vec4 b = texelFetch(uWaves, ivec2(1, i), 0);
  // Below zero stands for "also those without a crest": trails of foam and waves with a mesh of their own.
  if (least < 0.0 ? b.w < 0.0 : b.y < least) return false;
  vec4 a = texelFetch(uWaves, ivec2(0, i), 0);
  vec2 q = r - a.xy;
  float run = dot(q, a.zw);
  float slack = abs(b.w);
  return abs(q.x * a.w - q.y * a.z) < b.z && run < ahead * b.x + slack && run > -behind * b.x - slack - metres;
}

// The n-th wave (0..11) that touches the cell of a rest point, or -1.
ivec4 cellWaves(vec2 r, int page) {
  ivec2 c = clamp(ivec2(floor((r + MAP_HALF) / CELL_SIZE)), ivec2(0), ivec2(CELLS - 1));
  return ivec4(texelFetch(uCells, ivec2(c.x + page * CELLS, c.y), 0) * 255.0 + 0.5);
}

// Along the travel (minus the bend of the crest) and along the crest.
vec2 waveLocal(Wave w, vec2 r) {
  vec2 q = r - w.at;
  float s = q.x * w.dir.y - q.y * w.dir.x;
  return vec2(dot(q, w.dir) - w.bend * s * s - w.wobble * sin(s * 0.017 + w.phase), s);
}

// Distance to the breaking front in wave heights and its change along the crest.
// The break starts at the peak, runs both ways and stops at the reach, where the
// water is too deep: the second distance keeps the shoulder there whole.
vec2 breakDistance(Wave w, float s, float since) {
  float a = s - w.peak, rounding = 1.2 * w.H;
  float R = sqrt(a * a + rounding * rounding);
  float e = clamp(a / (4.0 * w.H) + 0.5, 0.0, 1.0);
  float side = e * e * (3.0 - 2.0 * e), sideS = 6.0 * e * (1.0 - e) / (4.0 * w.H);
  float d1 = (R - rounding - mix(w.peel.x, w.peel.y, side) * since) / w.H;
  float d2 = (R - rounding - mix(w.reach.x, w.reach.y, side)) / w.H;
  float m = clamp(0.5 + 0.5 * (d1 - d2) / 1.2, 0.0, 1.0);
  float d = mix(d2, d1, m) + 1.2 * m * (1.0 - m);
  float dS = (a / R - ((w.peel.y - w.peel.x) * since * m + (w.reach.y - w.reach.x) * (1.0 - m)) * sideS) / w.H;
  return vec2(d, dS);
}

vec4 splineWeights(float t) {
  float s = 1.0 - t;
  return vec4(s * s * s, 3.0 * t * t * t - 6.0 * t * t + 4.0, 3.0 * s * s * s - 6.0 * s * s + 4.0, t * t * t) / 6.0;
}
vec4 splineSlopes(float t) {
  float s = 1.0 - t;
  return vec4(-s * s, 3.0 * t * t - 4.0 * t, 4.0 * s - 3.0 * s * s, t * t) * 0.5;
}

// Shape of the cross-section: (dz, y), and their change by xi and by d.
void evalProfile(float variant, float xi, float d, out vec2 f, out vec2 fXi, out vec2 fD) {
  f = fXi = fD = vec2(0.0);
  float u = (xi - XI_MIN) / XI_STEP;
  if (u <= -2.0 || u >= float(NET_I + 1)) return;
  float raw = (D_MAX - d) / D_STEP;
  float v = clamp(raw, 0.0, float(NET_J - 1));
  int iu = int(floor(u)), iv = int(floor(v)), base = int(variant + 0.5) * NET_J;
  vec4 wu = splineWeights(u - float(iu)), du = splineSlopes(u - float(iu));
  vec4 wv = splineWeights(v - float(iv)), dv = splineSlopes(v - float(iv));
  for (int b = 0; b < 4; b++) {
    int j = base + clamp(iv - 1 + b, 0, NET_J - 1);
    vec2 row = vec2(0.0), rowXi = vec2(0.0);
    for (int a = 0; a < 4; a++) {
      vec2 n = texelFetch(uNet, ivec2(clamp(iu - 1 + a, 0, NET_I - 1), j), 0).rg;
      row += n * wu[a];
      rowXi += n * du[a];
    }
    f += row * wv[b];
    fXi += rowXi * wv[b];
    fD += row * dv[b];
  }
  fXi /= XI_STEP;
  fD *= raw == v ? -1.0 / D_STEP : 0.0;
}

float envelope(Wave w, float s) { return smoothstep(0.0, 1.0, (1.0 - abs(s) / w.halfWidth) / 0.45); }

// `cell` is the distance between neighbouring vertices; shorter waves fade out.
Sea surfaceAt(vec2 r, float cell) {
  Sea o;
  o.p = vec3(r.x, 0.0, r.y);
  o.px = vec3(1.0, 0.0, 0.0);
  o.pz = vec3(0.0, 0.0, 1.0);
  o.xi = 9.0; o.d = 99.0; o.h = 0.0; o.white = 0.0; o.grow = 0.0; o.wave = -1;
  vec2 world = textureLod(uWorld, worldUv(r), 0.0).rg;
  float mask = depthMask(world.x);
  vec2 scale = mask * vec2(0.45 + 0.55 * world.y, 0.12 + 0.88 * world.y);
  for (int i = 0; i < AMBIENT; i++) {
    vec4 a = uAmbient[i];
    float k = length(a.xy);
    float A = a.z * (uAmbientB[i].y > 0.5 ? scale.y : scale.x) * smoothstep(1.6, 0.9, cell * k);
    float p = dot(a.xy, r) + a.w;
    float sn = sin(p) * A, cs = cos(p) * A;
    vec2 h = a.xy / k * uAmbientB[i].x;
    o.p += vec3(h.x * cs, sn, h.y * cs);
    vec3 slope = vec3(-h.x * sn, cs, -h.y * sn);
    o.px += slope * a.x;
    o.pz += slope * a.y;
  }
  float best = 0.0;
  for (int page = 0; page < PAGES; page++) {
    ivec4 list = cellWaves(r, page);
    for (int n = 0; n < 4; n++) {
      if (list[n] == 255) return o;
      if (!touches(list[n], r, 3.9, 5.9, 0.0, 0.002)) continue;
      Wave w = readWave(list[n]);
      vec2 us = waveLocal(w, r);
      float u = us.x, s = us.y, xi = u / w.H;
      if (abs(s) >= w.halfWidth || xi < -5.9 || xi > 3.9) continue;
      float angle = s * 0.017 + w.phase;
      float xiS = -(2.0 * w.bend * s + 0.017 * w.wobble * cos(angle)) / w.H;
      vec2 d = breakDistance(w, s, w.since);
      float e = clamp((1.0 - abs(s) / w.halfWidth) / 0.45, 0.0, 1.0);
      float env = e * e * (3.0 - 2.0 * e);
      float envS = -sign(s) * 6.0 * e * (1.0 - e) / (0.45 * w.halfWidth);
      float vary = 1.0 + 0.08 * sin(s * 0.043 + w.phase * 2.0);
      float A = w.amp * mask * env * vary;
      float AS = w.amp * mask * (envS * vary + env * 0.08 * 0.043 * cos(s * 0.043 + w.phase * 2.0));
      vec2 f, fXi, fD;
      evalProfile(w.variant, xi, d.x, f, fXi, fD);
      float white = smoothstep(-2.6, -6.5, d.x) * smoothstep(-1.6, -0.2, xi) * (1.0 - smoothstep(1.4, 2.2, xi));
      float t = uSeaTime;
      float lump = white * min(A, 3.5) * 0.07 * (sin(s * 1.9 + u * 0.8 + t * 3.1) * sin(u * 2.3 - t * 4.3) + 0.6 * sin(s * 0.83 - t * 1.7) * sin(u * 1.1 + s * 0.4));
      o.p += vec3(w.dir.x * f.x * A, f.y * A + lump, w.dir.y * f.x * A);
      vec2 U = fXi * A / w.H;
      vec2 S = (fXi * xiS + fD * d.y) * A + f * AS;
      vec2 gx = U * w.dir.x + S * w.dir.y, gz = U * w.dir.y - S * w.dir.x;
      o.px += vec3(w.dir.x * gx.x, gx.y, w.dir.y * gx.x);
      o.pz += vec3(w.dir.x * gz.x, gz.y, w.dir.y * gz.x);
      float pull = A * (1.0 - smoothstep(1.2, 5.0, abs(xi - 0.4)));
      if (pull > best) {
        best = pull;
        o.xi = xi; o.d = d.x; o.h = A; o.grow = A / w.H; o.wave = list[n];
      }
      o.white = max(o.white, white * min(1.0, A / 0.5));
    }
  }
  return o;
}
