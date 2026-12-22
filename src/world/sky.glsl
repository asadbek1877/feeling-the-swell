uniform vec3 uSunDir;
uniform vec3 uSunColor;

vec3 skyColor(vec3 dir) {
  float up = max(dir.y, 0.0);
  float toSun = max(dot(dir, uSunDir), 0.0);
  vec3 zenith = vec3(0.02, 0.1, 0.36);
  vec3 middle = vec3(0.075, 0.29, 0.66);
  vec3 horizon = mix(vec3(0.42, 0.63, 0.82), vec3(1.05, 0.84, 0.56), 0.12 + 0.88 * pow(toSun, 1.5));
  vec3 c = mix(middle, zenith, smoothstep(0.1, 0.75, up));
  c = mix(horizon, c, smoothstep(-0.02, 0.2, up));
  c += uSunColor * (0.32 * pow(toSun, 6.0) + 0.8 * pow(toSun, 40.0)) * 0.55;
  return c;
}
