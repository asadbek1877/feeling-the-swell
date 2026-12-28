// Light on the rider and the board. Needs SKY_GLSL before it.
varying vec3 vPos;
varying vec3 vN;
uniform vec3 uEye;
uniform float uSunShare;  // share of the sun that gets past the waves
uniform float uSolid;
uniform float uWet;       // 0 dry .. 1 just out of the water
uniform mat4 uShadowMatrix;
uniform highp sampler2DShadow uShadowMap;
uniform float uShadowSize; // side of the shadow map, 0 = none
uniform sampler2D uNoise;
uniform float uPortrait;   // 1 while the rider is drawn alone, see post/portrait.ts
uniform highp sampler2D uSceneDepth;
uniform mat4 uWhole;       // world -> clip space of the whole picture
uniform vec2 uClip;

/** Drawn alone, the rider must still be hidden by the water in front. */
void hide() {
  if (uPortrait < 0.5) return;
  vec4 p = uWhole * vec4(vPos, 1.0);
  float d = textureLod(uSceneDepth, p.xy / p.w * 0.5 + 0.5, 0.0).r;
  if (uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x)) < p.w - 0.05) discard;
}

/** 1 in the light, 0 where the body or the board is between the point and the sun. */
float selfShadow(vec3 n) {
  if (uShadowSize < 1.0) return 1.0;
  vec3 at = (uShadowMatrix * vec4(vPos + n * 0.007, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) return 1.0;
  float turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
  float lit = 0.0;
  for (int i = 0; i < 6; i++) {
    float a = turn + float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 6.0) * 2.4 / uShadowSize;
    lit += textureLod(uShadowMap, vec3(at.xy + vec2(cos(a), sin(a)) * r, at.z - 0.0007), 0.0);
  }
  return lit / 6.0;
}

/** Normal bent by a height given at the pixel. */
vec3 bump(vec3 n, float height, float amount) {
  vec3 dx = dFdx(vPos), dy = dFdy(vPos);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  return normalize(abs(det) * n - amount * g + 1e-9 * n);
}

float ggx(float nh, float rough) {
  float a = rough * rough, d = nh * nh * (a * a - 1.0) + 1.0;
  return a * a / (3.14159 * d * d);
}
/** Sun highlight of a surface with this roughness and reflectance. */
float glint(vec3 n, vec3 v, float rough, float f0) {
  vec3 h = normalize(v + uSunDir);
  float nv = max(dot(n, v), 0.08), nl = max(dot(n, uSunDir), 0.0);
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float g = 1.0 / ((nv * (1.0 - k) + k) * (nl * (1.0 - k) + k));
  float f = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(h, v), 0.0, 1.0), 5.0);
  return ggx(max(dot(n, h), 0.0), rough) * g * f * nl * 0.25;
}

/** Light of the sky from above and of the lit sea from below. */
vec3 ambient(vec3 n) {
  vec3 sea = mix(vec3(0.05, 0.16, 0.19), vec3(0.10, 0.27, 0.30), uSunShare) * dot(uSkyLight, vec3(0.5));
  vec3 warm = uGlow * 0.18 * max(dot(n, uSunDir), 0.0);
  // At night the eye gets used to the dark, and the glowing water lights the body from below.
  return mix(sea, uSkyLight, 0.5 + 0.5 * n.y) * (1.4 + 1.0 * uNight) + warm + vec3(0.0, 0.035, 0.05) * uLiving * (0.6 - 0.4 * n.y);
}

/** Soft light from the side of the sun and a rim against the sky: gives the body its form where the sun itself does not reach. */
vec3 heroLight(vec3 n, vec3 v) {
  float side = dot(n, normalize(vec3(uSunDir.x, 0.35, uSunDir.z))), rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
  vec3 sky = uSkyLight * 1.1 + uSunColor * 0.1;
  return sky * (0.55 * smoothstep(-0.2, 0.9, side) - 0.18 * smoothstep(0.1, -0.9, side)) + (sky * 1.6 + uGlow * 0.5) * rim * smoothstep(-0.5, 0.6, n.y + 0.5 * side);
}

/** What a surface mirrors: sky, or the dark water below the horizon. */
vec3 mirrored(vec3 r, float rough) {
  vec3 up = skyColor(normalize(vec3(r.x, abs(r.y) + rough * 0.4, r.z)));
  vec3 sea = up * vec3(0.10, 0.22, 0.26);
  return mix(sea, up, smoothstep(-0.05 - rough, 0.05 + rough, r.y));
}
