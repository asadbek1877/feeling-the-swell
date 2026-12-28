uniform vec3 uSunDir;
uniform vec3 uSunColor;  // direct sunlight
uniform vec3 uSkyLight;  // light from the whole sky, on a surface that faces up
uniform vec3 uZenith;
uniform vec3 uMiddle;
uniform vec3 uHorizon;
uniform vec3 uGlow;      // horizon under the sun
uniform float uHaze;     // 1 = usual sea air
uniform vec2 uGlowDir;   // where on the horizon the glow is
uniform float uNight;
uniform float uMoon;     // 1 = the light in the sky is the moon
uniform float uStorm;
uniform float uLiving;   // glow of stirred water at night

vec3 skyColor(vec3 dir) {
  float up = max(dir.y, 0.0);
  float toSun = max(dot(dir, uSunDir), 0.0);
  // The warm side follows the direction of the sun, not its height.
  float side = max(dot(normalize(dir.xz + 1e-5), uGlowDir), 0.0);
  vec3 horizon = mix(uHorizon, uGlow, 0.1 + 0.9 * pow(side, 2.2));
  vec3 c = mix(uMiddle, uZenith, smoothstep(0.1, 0.75, up));
  c = mix(horizon, c, smoothstep(-0.02, 0.22, up));
  c += uSunColor * (0.17 * pow(toSun, 6.0) + 0.42 * pow(toSun, 40.0));
  return c;
}

// Air between the eye and a point: thicker low over the sea and towards the sun.
vec3 throughAir(vec3 color, vec3 toEye, float height) {
  float dist = length(toEye);
  vec3 V = toEye / dist;
  vec3 haze = skyColor(normalize(vec3(-V.x, 0.035, -V.z)));
  float air = 1.0 - exp(-uHaze * (dist / 30000.0 + dist / 15000.0 * exp(-max(height, 0.0) / 130.0)));
  return mix(color, haze * vec3(0.86, 0.93, 1.0), air);
}
