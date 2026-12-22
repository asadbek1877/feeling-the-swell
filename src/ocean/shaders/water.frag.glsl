uniform sampler2D uNoise;
uniform float uTime;
uniform vec3 uEye; // x relative to uOriginX

varying vec3 vPos;
varying vec3 vNormalW;
varying vec2 vRest;
varying vec4 vWave;
varying vec2 vTrail;
varying vec2 vBehind;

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

  // --- Inside of the barrel gets little sky light.
  float hollow = smoothstep(1.2, -0.6, d) * (1.0 - smoothstep(-4.2, -6.5, d));
  float cavity = hollow * smoothstep(0.3, 0.75, xi) * (1.0 - smoothstep(1.2, 2.1, xi));

  // --- Water body.
  float thin = pow(clamp(h, 0.0, 1.0), 2.2) * smoothstep(-1.2, 0.0, xi);
  float lip = hollow * smoothstep(-0.35, 0.1, xi) * (1.0 - smoothstep(0.62, 0.95, xi));
  float through = 0.4 + 0.6 * pow(0.5 + 0.5 * dot(-V, S), 1.5);
  float soft = texture2D(uNoise, vRest / vec2(24.0, 48.0)).b;
  vec3 body = vec3(0.001, 0.024, 0.044);
  body += vec3(0.0, 0.07, 0.078) * (0.22 + 0.78 * lit) * (0.5 + 0.9 * soft);
  body += vec3(0.0, 0.3, 0.29) * thin * through * (0.45 + 1.1 * soft);
  body += vec3(0.02, 0.4, 0.25) * lip * through;
  body *= 1.0 - 0.72 * cavity;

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
  float veins = smoothstep(4.0, 0.0, d) * smoothstep(-0.6, 0.0, xi) * (1.0 - smoothstep(1.3, 1.9, xi));
  float foam = smoothstep(1.02 - old * 0.62, 1.16 - old * 0.5, web) * smoothstep(0.0, 0.15, old);
  foam = max(foam, smoothstep(0.54, 0.72, streak) * veins * 0.6 * (0.3 + web));
  foam = max(foam, edge * smoothstep(0.35, 0.65, streak + (web - 0.5) * 0.3));
  foam = max(foam, smoothstep(0.95 - bore, 1.25 - bore, cloud + 0.25) * smoothstep(0.0, 0.25, bore));
  foam *= 1.0 - 0.5 * cavity;
  foam = clamp(foam, 0.0, 1.0);

  vec3 foamLight = uSunColor * max(dot(N, S) * 0.75 + 0.25, 0.0) * lit * 1.9 + vec3(0.2, 0.31, 0.46) * (0.6 + 0.4 * N.y);
  color = mix(color, foamLight * (0.75 + 0.35 * cloud), foam * 0.94);

  // --- Aerial perspective.
  vec3 haze = skyColor(normalize(vec3(-V.x, 0.03, -V.z)));
  color = mix(color, haze, 1.0 - exp(-dist / 3800.0));

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
