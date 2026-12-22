uniform sampler2D uNoise;
uniform float uTime;
uniform vec3 uEye; // x relative to uOriginX
uniform highp sampler2D uShore;
uniform float uShoreX;

varying vec3 vPos;
varying vec3 vNormalW;
varying vec2 vRest;
varying vec4 vWave;
varying vec2 vTrail;
varying vec2 vBehind;

// Board tail and nose, feet and head; x relative to uOriginX.
uniform vec3 uCaster[4];

// Soft shadow of a capsule for a ray from p to the sun.
float capsuleShade(vec3 p, vec3 a, vec3 b, float radius) {
  vec3 ab = b - a, ap = p - a;
  float dd = dot(uSunDir, ab), len2 = dot(ab, ab);
  float den = len2 - dd * dd;
  float t = clamp((dot(ap, ab) - dot(ap, uSunDir) * dd) / max(den, 1e-4), 0.0, 1.0);
  vec3 c = a + ab * t - p;
  float along = dot(c, uSunDir);
  float miss = length(c - uSunDir * along);
  float soft = 0.05 + 0.035 * along;
  return along < 0.0 ? 0.0 : (1.0 - smoothstep(radius - soft, radius + soft, miss)) / (1.0 + 0.05 * along);
}

vec2 slope(vec2 uv) { return texture2D(uNoise, uv).rg * 2.0 - 1.0; }

void main() {
  float xi = vWave.x;
  float d = vWave.y;
  float h = vWave.z;
  vec3 toEye = uEye - vPos;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  vec3 S = uSunDir;

  // --- Normal: mesh normal plus drifting ripples in rest space, so detail is
  // stretched up the face exactly as the water itself is.
  vec3 N0 = normalize(vNormalW);
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N0 * N0.x);
  vec3 B = cross(T, N0);
  vec2 s = slope(vRest / 4.0 + vec2(0.03, 0.05) * uTime) * 0.35;
  s += slope(vRest / 12.0 - vec2(0.022, 0.013) * uTime) * 0.5;
  s += slope(vRest / 48.0 + vec2(0.004, -0.006) * uTime) * 0.35;
  vec3 N = normalize(N0 - (T * s.x + B * s.y) * 0.42);

  // --- Shadow the wave throws on its own face and trough (sun is seaward).
  float broken = smoothstep(-4.5, -10.0, d);
  float crest = mix(0.64, 1.0, smoothstep(12.0, 3.6, d)) * mix(1.0, 0.42, broken) * vWave.w;
  float rise = S.y / max(0.05, -S.z);
  float overhang = xi + 0.1;
  float shade = smoothstep(-0.12, 0.16, crest - h - rise * overhang) * smoothstep(-0.05, 0.25, overhang);
  float lit = 1.0 - shade;
  float clear = 1.0; // 0 in the shadow of the rider
  vec3 toCaster = uCaster[2] - vPos;
  if (dot(toCaster, toCaster) < 900.0) {
    float cover = max(capsuleShade(vPos, uCaster[0], uCaster[1], 0.24), capsuleShade(vPos, uCaster[2], uCaster[3], 0.2));
    clear = 1.0 - cover * (1.0 - 0.75 * shade); // no sun to block where the wave shades
    lit *= clear;
  }

  // --- Inside of the barrel gets little sky light.
  float hollow = smoothstep(1.2, -0.6, d) * (1.0 - smoothstep(-4.2, -6.5, d));
  float cavity = hollow * smoothstep(0.3, 0.75, xi) * (1.0 - smoothstep(1.2, 2.1, xi));

  // --- Water body.
  float thin = pow(clamp(h, 0.0, 1.0), 2.2) * smoothstep(-1.2, 0.0, xi);
  float lip = hollow * smoothstep(-0.35, 0.1, xi) * (1.0 - smoothstep(0.62, 0.95, xi));
  float through = 0.4 + 0.6 * pow(0.5 + 0.5 * dot(-V, S), 1.5);
  float soft = texture2D(uNoise, vRest / vec2(24.0, 48.0)).b;
  vec3 body = vec3(0.001, 0.024, 0.044);
  // Threads of denser water drawn up the face; they break up the glow.
  float thread = texture2D(uNoise, vec2(vRest.x / 9.0 + soft * 0.35, vRest.y / 96.0)).b * 0.55
    + texture2D(uNoise, vec2(vRest.x / 32.0 + soft * 0.25, vRest.y / 192.0 + 0.4)).b * 0.45;
  float weave = smoothstep(0.2, 0.52, thread);
  float patches = texture2D(uNoise, vRest / 192.0 + 0.37).b;
  body += vec3(0.0, 0.08, 0.084) * (0.2 + 0.8 * lit) * (0.35 + 0.75 * soft + 0.55 * patches);
  body += vec3(0.004, 0.235, 0.2) * thin * through * (0.2 + 0.35 * soft + 1.15 * weave * weave);
  // The lip is thin enough for the sun to shine through: emerald, not blue.
  body += vec3(0.03, 0.5, 0.28) * lip * through * (0.35 + 0.95 * weave);
  body += vec3(0.02, 0.2, 0.1) * smoothstep(0.55, 1.0, h) * thin * pow(max(dot(-V, S), 0.0), 2.0);
  body *= (1.0 - 0.72 * cavity) * (0.4 + 0.6 * clear);

  // --- Reflection.
  float nv = max(dot(N, V), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  fresnel *= mix(0.72, 0.4, smoothstep(60.0, 900.0, dist));
  vec3 R = reflect(-V, N);
  vec3 mirrored = mix(vec3(0.01, 0.1, 0.13), skyColor(vec3(R.x, abs(R.y), R.z)) * vec3(0.8, 0.98, 0.9), smoothstep(-0.15, 0.12, R.y));
  vec3 color = mix(body, mirrored, fresnel * (1.0 - 0.8 * cavity));

  // --- Sun glitter. Wider lobe far away stands in for sub-pixel ripples.
  float gloss = mix(260.0, 60.0, smoothstep(10.0, 400.0, dist));
  float spec = pow(max(dot(N, normalize(V + S)), 0.0), gloss) * gloss * 0.022;
  color += uSunColor * spec * lit;

  // --- Foam: whitewater, water already churned by a break, lip streaks.
  vec2 lace = vec2(texture2D(uNoise, vRest / 12.0 + s * 0.02).a, texture2D(uNoise, vRest / 4.0 + s * 0.02).a);
  float web = lace.x * 0.6 + lace.y * 0.4;
  float cloud = texture2D(uNoise, vRest / 16.0).b * 0.6 + texture2D(uNoise, vRest / 4.0).b * 0.4;
  vec2 churn = smoothstep(vec2(-2.5), vec2(-5.5), vTrail) * exp(-max(vBehind, 0.0) / 70.0) * step(0.0, vBehind);
  float old = max(churn.x, churn.y) * smoothstep(0.02, 0.2, vWave.w);
  float bore = smoothstep(-4.2, -6.2, d) * smoothstep(-1.3, -0.3, xi) * (1.0 - smoothstep(1.7, 2.3, xi)) * vWave.w;
  float drift = texture2D(uNoise, vRest / 48.0).b * 3.0;
  float streak = texture2D(uNoise, vec2((vRest.x + drift) / 24.0, vRest.y / 96.0)).b * 0.6
    + texture2D(uNoise, vec2((vRest.x + drift) / 6.0, vRest.y / 48.0)).b * 0.4;
  float edge = hollow * smoothstep(-0.1, 0.12, xi) * (1.0 - smoothstep(0.25, 0.42, xi));
  // Wide soft bands of old foam that the face draws upwards.
  float bands = texture2D(uNoise, vec2((vRest.x + drift * 2.0) / 48.0, vRest.y / 192.0 + 0.2)).b;
  float wall = smoothstep(9.0, 3.0, d) * smoothstep(-0.9, -0.1, xi) * (1.0 - smoothstep(1.4, 2.4, xi)) * vWave.w;
  float veins = smoothstep(4.0, 0.0, d) * smoothstep(-0.6, 0.0, xi) * (1.0 - smoothstep(1.3, 1.9, xi));
  float foam = smoothstep(1.02 - old * 0.62, 1.16 - old * 0.5, web) * smoothstep(0.0, 0.15, old);
  foam = max(foam, smoothstep(0.54, 0.72, streak) * veins * 0.7 * (0.35 + web));
  foam = max(foam, wall * smoothstep(0.38, 0.56, bands * 0.55 + streak * 0.45) * (0.25 + 0.75 * smoothstep(0.3, 0.7, cloud)) * 0.62);
  // Scattered leftovers on open water.
  foam = max(foam, smoothstep(0.42, 0.62, patches) * smoothstep(0.62, 0.95, web + 0.35 * (cloud - 0.5)) * 0.55 * exp(-dist / 260.0));
  foam = max(foam, edge * smoothstep(0.35, 0.65, streak + (web - 0.5) * 0.3));
  foam = max(foam, smoothstep(0.95 - bore, 1.25 - bore, cloud + 0.25) * smoothstep(0.0, 0.25, bore));
  // Surf rolling up the beach.
  if (vPos.z > COAST_Z - 60.0) {
    float shore = texture2D(uShore, vec2(uShoreX + vPos.x / 6144.0, 0.5)).r - vPos.z;
    float roll = sin(shore / 9.0 + uTime * 0.9 + 3.0 * drift);
    float surf = smoothstep(230.0, 40.0, shore + 60.0 * (cloud - 0.5));
    foam = max(foam, surf * smoothstep(0.35, 0.75, cloud + 0.35 * roll + 0.35 * surf));
  }
  foam *= 1.0 - 0.5 * cavity;
  foam = clamp(foam, 0.0, 1.0);

  vec3 foamLight = uSunColor * max(dot(N, S) * 0.75 + 0.25, 0.0) * lit * 1.7 + vec3(0.2, 0.31, 0.46) * (0.6 + 0.4 * N.y);
  color = mix(color, foamLight * (0.75 + 0.35 * cloud), foam * 0.94);

  // --- Aerial perspective.
  vec3 haze = skyColor(normalize(vec3(-V.x, 0.03, -V.z)));
  color = mix(color, haze, 1.0 - exp(-dist / 3800.0));

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
