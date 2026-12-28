uniform vec3 uEye;
uniform samplerCube uEnv;
uniform sampler2D uRipple[3];
uniform sampler2D uFoam;
uniform float uWind;
uniform sampler2D uUnder;             // things in the water: colour, coverage
uniform highp sampler2D uUnderDepth;
uniform sampler2D uRockRing; // how near the next rock is
uniform vec4 uRockPlace;    // middle and side of the square it covers
uniform vec2 uScreen;
uniform vec2 uNearFar;
uniform float uGlitter;   // strength of the single flashes of the sun
uniform float uLean;      // 1 on weak cards
uniform float uSubmerged; // 1 = the camera is under water
// Board tail and nose, feet and head: their shadow is made of capsules when there is no shadow map.
uniform vec3 uCaster[4];
uniform mat4 uShadowMatrix;
uniform highp sampler2DShadow uShadowMap;
uniform float uShadowSize;

varying vec3 vPos;
varying vec3 vPx;
varying vec3 vPz;
varying vec2 vRest;
varying float vWhite;
#ifdef PATCH
flat varying int vWave;
#endif

const vec3 ABSORB = vec3(0.36, 0.062, 0.034); // per metre, clear tropical water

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

/** Shadow of the rider and the board, softer the farther it falls. */
float bodyShade(vec3 p) {
  vec3 at = (uShadowMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0))) || at.z < 0.0) return 0.0;
  float soft = 0.004 + 0.03 * clamp((at.z - 0.3) * 2.5, 0.0, 1.0);
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, open = 0.0;
  for (int i = 0; i < 9; i++) {
    float a = turn + float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 9.0) * soft;
    open += textureLod(uShadowMap, vec3(at.xy + vec2(cos(a), sin(a)) * r, min(at.z, 0.9999) - 0.002), 0.0);
  }
  return 1.0 - open / 9.0;
}

float viewDepth(float z) { return uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x)); }

vec3 spin3(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
/** Facets of one size: each leans its own way, sways, and flashes when it throws the sun at the eye. */
float facets(vec2 at, float size, vec2 miss, float lean, float sharp) {
  vec2 cell = at / size, id = floor(cell);
  vec3 r = spin3(id + size * 17.0), r2 = spin3(id.yx + 71.3 + size);
  float turn = uSeaTime * (0.9 + 2.2 * r.z) + 6.2832 * r.x, far = sqrt(-2.0 * log(max(r.y, 0.004)));
  vec2 off = miss - vec2(cos(turn), sin(turn)) * far * lean;
  vec2 q = fract(cell) - 0.5 - 0.36 * (r2.xy - 0.5);
  return exp(-dot(off, off) / (2.0 * sharp * sharp)) * smoothstep(0.36, 0.06, length(q));
}

void main() {
  float t = uSeaTime;
  vec3 toEye = uEye - vPos;
  float dist = length(toEye);
  vec3 V = toEye / dist, S = uSunDir;
  vec2 world = texture2D(uWorld, worldUv(vRest)).rg;

  // --- Waves here: who draws this place, and the foam their breaks left behind.
  float old = 0.0, age = 60.0, fresh = 0.0;
  Wave own;
  bool ruled = false;
  float share = 1.0;
#ifdef PATCH
  own = readWave(vWave);
  ruled = true;
  // Where waves cross, the one that stands highest here gives the water its look, whoever's mesh this is.
  float mesh = own.rank, strongest = 0.0, second = 0.0;
#endif
  for (int page = 0; page < PAGES; page++) {
    ivec4 list = cellWaves(vRest, page);
    bool last = false;
    for (int n = 0; n < 4; n++) {
      if (list[n] == 255) { last = true; break; }
      if (!touches(list[n], vRest, 3.9, 5.9, FOAM_LIFE * 16.0, -1.0)) continue;
      Wave w = readWave(list[n]);
      vec2 us = waveLocal(w, vRest);
      float xi = us.x / w.H;
      if (w.rank > 0.5 && abs(us.y) < 0.985 * w.halfWidth && xi > -5.3 && xi < 3.3) {
#ifdef PATCH
        if (w.rank < mesh) discard;
#else
        discard;
#endif
      }
#ifdef PATCH
      float near = xi - 0.4, felt = w.amp * envelope(w, us.y) * exp(-0.7 * near * near);
      if (felt > strongest) {
        second = strongest;
        strongest = felt;
        own = w;
      } else second = max(second, felt);
#endif
      if (w.reach.x < 0.0 || us.x > 0.4 * w.H || abs(us.y) > w.halfWidth) continue;
      float since = max(-us.x, 0.0) / w.speed; // seconds since the crest went by
      float then = w.since - since;
      float broke = smoothstep(-1.6, -4.6, breakDistance(w, us.y, then).x) * envelope(w, us.y) * (1.0 - smoothstep(w.spent - 16.0, w.spent, then));
      broke *= smoothstep(0.6, 2.2, w.H);
      // Foam of small waves is thin and dissolves sooner.
      float worn = since * mix(2.6, 1.0, smoothstep(1.0, 6.0, w.H));
      float left = broke * smoothstep(FOAM_LIFE, 2.0, worn) * smoothstep(0.4, -0.5, us.x / w.H);
      if (left > old) { old = left; age = worn; }
      fresh = max(fresh, broke * exp(-since / 2.2));
    }
    if (last) break;
  }

#ifdef PATCH
  // Neither has a say where both are equal: so the look changes hands without an edge.
  share = smoothstep(0.0, 0.45, 1.0 - second / max(strongest, 1e-3));
#endif

  // --- Place on the wave.
  float xi = 9.0, d = 99.0, h = 0.0, grow = 0.0, along = 0.0;
  vec2 travel = vec2(0.0, 1.0);
  if (ruled) {
    vec2 us = waveLocal(own, vRest);
    along = us.y;
    xi = us.x / own.H;
    d = breakDistance(own, us.y, own.since).x;
    h = vPos.y / own.H;
    grow = own.amp / own.H * envelope(own, us.y) * depthMask(world.x) * smoothstep(0.3, 1.6, own.H) * share;
    travel = own.dir;
  }
  float facing = max(-dot(S.xz, travel), 0.0); // the sun stands behind the wave

  // --- Normal: the shape, plus ripples that lie on it and stretch with it.
  vec3 N0 = normalize(cross(vPz, vPx));
  float nearFoam = max(vWhite, fresh);
  vec4 r0 = texture2D(uRipple[0], vRest / TILES.x);
  vec4 r1 = texture2D(uRipple[1], vRest / TILES.y + 0.31);
  vec4 r2 = texture2D(uRipple[2], vRest / TILES.z + 0.57);
  vec4 soft = texture2D(uFoam, vRest / 213.0 + t * vec2(0.0006, 0.0009));
  float gust = (0.5 + 0.9 * soft.b) * uWind * mix(0.55, 1.0, world.y);
  vec3 weight = vec3(0.62, 0.85, 0.8) * gust * mix(1.0, 0.45, nearFoam);
  vec2 slope = r0.rg * weight.x + r1.rg * weight.y + r2.rg * weight.z;
  float lost = max(r0.a - dot(r0.rg, r0.rg), 0.0) * weight.x * weight.x + max(r1.a - dot(r1.rg, r1.rg), 0.0) * weight.y * weight.y
    + max(r2.a - dot(r2.rg, r2.rg), 0.0) * weight.z * weight.z;
  // Close by, the smallest ripples carry ripples of their own.
  float fine = exp(-dist / 16.0);
  if (fine > 0.02) slope += (texture2D(uRipple[2], vRest.yx / 1.73 + 0.19).gr * 0.5 + texture2D(uRipple[1], vRest.yx / 5.9 + 0.43).gr * 0.45) * fine * gust * mix(1.0, 0.45, nearFoam);
  vec3 N = normalize(N0 - vPx * (slope.x / dot(vPx, vPx)) - vPz * (slope.y / dot(vPz, vPz)));
  // A collapsing tube cuts through itself; its back side is just more foam.
  bool below = !gl_FrontFacing && uSubmerged > 0.5;
  bool torn = !gl_FrontFacing && !below;
  if (torn) { N0 = -N0; N = -N; }

  // --- Shadow the wave throws on its own face and trough.
  float hollowness = own.variant * 0.5;
  float broken = smoothstep(-4.5, -10.0, d);
  float crest = mix(0.64, 1.0, smoothstep(12.0, 3.6, d)) * mix(1.0, 0.42, broken) * grow;
  float overhang = xi + 0.1;
  float shade = ruled ? smoothstep(-0.12, 0.16, crest - h - S.y / max(0.05, facing) * overhang) * smoothstep(-0.05, 0.25, overhang) * smoothstep(0.02, 0.2, facing) : 0.0;
  float lit = 1.0 - shade;
  float clear = 1.0; // 0 in the shadow of the rider
  vec3 toCaster = uCaster[2] - vPos;
  if (dot(toCaster, toCaster) < 900.0) {
    float cover = uShadowSize > 0.5 ? bodyShade(vPos) : max(capsuleShade(vPos, uCaster[0], uCaster[1], 0.24), capsuleShade(vPos, uCaster[2], uCaster[3], 0.2));
    // Light that only grazes the water throws no shadow worth seeing.
    cover *= smoothstep(0.06, 0.4, dot(N0, S));
    clear = 1.0 - cover * (1.0 - 0.75 * shade);
    lit *= clear;
  }
  float hollow = ruled ? smoothstep(1.2, -0.6, d) * (1.0 - smoothstep(-4.2, -6.5, d)) * grow : 0.0;
  float cavity = hollow * hollowness * smoothstep(0.3, 0.75, xi) * (1.0 - smoothstep(1.2, 2.1, xi)) * smoothstep(-4.6, -3.2, d);

  // --- Light that comes up out of the water: the sea bed, the water itself, thin crests.
  float column = max(vPos.y - world.x, 0.05);
  vec3 bent = refract(-V, below ? -N : N, 0.75);
  float reach = min(column / max(-bent.y, 0.22), column * 3.0);
  vec2 floorAt = vRest + bent.xz * reach;
  float deep = max(vPos.y - texture2D(uWorld, worldUv(floorAt)).r, 0.05);
  float path = min(reach, deep / max(-bent.y, 0.22)) + deep * 1.12;
  vec3 through = exp(-ABSORB * path);
  float sunUp = clamp(S.y * 2.2, 0.0, 1.0);
  vec3 color = vec3(0.0);
  vec2 floorX = dFdx(floorAt), floorY = dFdy(floorAt);
  // Below thirty metres nothing of the bottom comes back up.
  if (path < mix(42.0, 26.0, uLean)) {
    #define ON_FLOOR(scale, shift) textureGrad(uFoam, floorAt / scale + shift, floorX / scale, floorY / scale)
    vec4 ground = ON_FLOOR(37.0, 0.0);
    vec4 grit = ON_FLOOR(6.3, 0.2);
    float reef = smoothstep(0.42, 0.62, ON_FLOOR(171.0, 0.4).b * 0.65 + ground.b * 0.35 + 0.012 * deep);
    vec3 bed = mix(vec3(0.72, 0.6, 0.41) * (0.8 + 0.3 * grit.b), mix(vec3(0.1, 0.09, 0.05), vec3(0.24, 0.2, 0.11), grit.g), reef * 0.85);
    // Ripples focus sunlight into a moving net on the bottom.
    vec2 net = r1.rg * 0.03;
    float caustic = deep > 14.0 ? 0.0 : min(ON_FLOOR(5.2, net + t * vec2(0.021, 0.013)).r, ON_FLOOR(4.6, net - t * vec2(0.016, 0.022)).r);
    float focus = 0.65 + 2.6 * smoothstep(0.45, 0.95, caustic) * exp(-deep * 0.16);
    vec3 bedLight = uSunColor * 1.7 * sunUp * focus * lit + uSkyLight * 0.75;
    color = bed * bedLight * through * (1.0 - 0.85 * smoothstep(9.0, 26.0, deep)) * smoothstep(mix(42.0, 26.0, uLean), mix(20.0, 14.0, uLean), path);
  }
  float cloudy = texture2D(uFoam, vRest / 90.0 + 0.13).b;
  vec3 daylight = uSunColor * (0.25 + 0.75 * lit) * sunUp + uSkyLight * 0.55;
  // Deep water is blue because nothing but blue finds its way back; over sand it turns to turquoise.
  vec3 scatter = mix(vec3(0.0015, 0.036, 0.096), vec3(0.004, 0.094, 0.162), 0.2 + 0.7 * cloudy) * daylight;
  scatter = mix(scatter, vec3(0.004, 0.115, 0.15) * daylight, 0.7 * smoothstep(17.0, 4.0, deep));
  // Bubbles and sand under the surf make the water milky green.
  float milk = max(old * smoothstep(26.0, 2.0, age), nearFoam) * 0.8;
  scatter += vec3(0.03, 0.165, 0.185) * milk * daylight;
  color += scatter * (1.0 - exp(-vec3(0.068, 0.05, 0.05) * 3.2 * path * (1.0 + 2.0 * milk)));
  color *= (1.0 - 0.5 * milk * exp(-path * 0.05)) * 0.92;

  if (ruled) {
    // Low sun behind the wave glows through where the water is thin.
    float thin = pow(clamp(h, 0.0, 1.0), 2.0) * smoothstep(-1.2, 0.0, xi) * grow;
    float lip = hollow * smoothstep(-0.35, 0.1, xi) * (1.0 - smoothstep(0.62, 0.95, xi));
    float away = pow(0.5 + 0.5 * dot(-V, S), 1.6) * smoothstep(0.0, 0.35, facing + 0.1);
    // Threads of denser water drawn up the face break up the glow.
    float thread = texture2D(uFoam, vec2(along / 17.0 + cloudy * 0.2, xi * 0.05)).a * 0.6 + texture2D(uFoam, vec2(along / 47.0 + cloudy * 0.15, xi * 0.03 + 0.4)).a * 0.4;
    float weave = smoothstep(0.25, 0.75, thread);
    // Finer ones close by, long and thin like brushed silk.
    float silk = texture2D(uFoam, vec2(along / 6.1 + cloudy * 0.1, xi * 0.035 + 0.7)).a * 0.55 + texture2D(uFoam, vec2(along / 2.3, xi * 0.06 + 0.2)).a * 0.45;
    weave = mix(weave, smoothstep(0.3, 0.72, silk), 0.45 * exp(-dist / 45.0));
    float size = smoothstep(0.5, 3.0, own.H);
    vec3 glow = mix(vec3(0.002, 0.1, 0.2), vec3(0.008, 0.2, 0.215), h * 0.6 + 0.5 * weave) * thin * (0.3 + 0.4 * cloudy + 0.75 * weave)
      + vec3(0.04, 0.4, 0.37) * lip * (0.4 + 0.85 * weave)
      + vec3(0.02, 0.26, 0.2) * smoothstep(0.55, 1.0, h) * thin * pow(max(dot(-V, S), 0.0), 2.0);
    color += glow * (0.3 + 0.95 * away) * uSunColor * 1.15 * size * (0.45 + 0.55 * clear);
    // The face is seen against deep water, not against the sea bed.
    color *= mix(1.0, 0.82, thin * (1.0 - away));
  }
  color *= (1.0 - 0.72 * cavity) * (0.45 + 0.55 * clear);

  // --- Bodies and rocks seen through the surface, bent by it.
  vec2 screen = gl_FragCoord.xy / uScreen;
  float here = viewDepth(gl_FragCoord.z);
  vec2 bend = (N.xz - N0.xz * 0.6) * clamp(0.9 / here, 0.0, 0.16);
  vec4 under = texture2D(uUnder, screen + bend);
  float behind = viewDepth(texture2D(uUnderDepth, screen + bend).r) - here;
  if (behind < 0.0) {
    under = texture2D(uUnder, screen);
    behind = viewDepth(texture2D(uUnderDepth, screen).r) - here;
  }
  if (under.a > 0.02 && behind > 0.0 && !below) color = mix(color, under.rgb / max(under.a, 0.02) * exp(-ABSORB * behind * 1.5), under.a * exp(-behind * 0.3));

  // --- Reflection of the sky, the clouds and the land.
  float nv = max(dot(N, V), 0.02);
  float rough = 0.0009 + 1.6 * lost;
  float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + 14.0 * rough);
  fresnel *= mix(1.0, 0.66, smoothstep(250.0, 2200.0, dist));
  vec3 R = reflect(-V, N);
  // Rays that go down hit another piece of water.
  vec3 mirrored = mix(vec3(0.004, 0.068, 0.135) * daylight * 1.6, textureLod(uEnv, vec3(R.x, max(R.y, 0.02), R.z), 1.9 + 26.0 * rough).rgb, smoothstep(-0.18, 0.1, R.y));
  color = mix(color, mirrored, fresnel * (1.0 - 0.8 * cavity));

  // --- Sun glitter: microfacets, wider where ripples are smaller than a pixel.
  vec3 H = normalize(V + S);
  float nh = max(dot(N, H), 0.0), a2 = rough;
  float den = nh * nh * (a2 - 1.0) + 1.0;
  float glint = a2 / (3.1416 * den * den) * (0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0));
  color += uSunColor * min(glint * 1.1 * max(dot(N, S), 0.0) / (4.0 * max(nv, 0.12)) * 4.0, 34.0) * lit * (1.0 - cavity);
  // Up to here the sun is spread evenly over a pixel. Real water breaks it into flashes: single facets, a few pixels wide.
  vec2 stretch = vec2(length(vPx), length(vPz)), wideX = dFdx(vRest), wideY = dFdy(vRest);
  vec2 miss = vec2(dot(H, vPx), dot(H, vPz)) / stretch / max(dot(H, N0), 0.2) + slope / stretch;
  // The smallest ripples, which no texture here holds: slopes as measured at sea in a light wind.
  float lean = sqrt(0.5 * lost + 0.011 + 0.008 * uWind) * mix(1.0, 0.5, nearFoam), sharp = 0.042, reachable = dot(miss, miss) / (lean * lean + sharp * sharp);
  if (reachable < 14.0 && !below && lit > 0.02 && S.y > -0.02) {
    float grain = 0.5 * uLean + log2(3.2 * sqrt(max(length(wideX) * length(wideY), 1e-6))), level = floor(grain), part = grain - level;
    float flash = facets(vRest, max(exp2(level), 0.012), miss, lean, sharp) * (uLean > 0.5 ? 1.0 : 1.0 - part);
    if (uLean < 0.5) flash += facets(vRest, max(exp2(level + 1.0), 0.012), miss, lean, sharp) * part;
    float mirror = (0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0)) / (4.0 * max(dot(N0, V), 0.14));
    // A third of the light stays an even shine, the path under the sun; the rest is in the flashes.
    float path = exp(-dot(miss, miss) / (2.0 * lean * lean)) / (6.2832 * lean * lean) * 0.33;
    color += uSunColor * min(mirror * (path * 0.4 + flash * uGlitter), 48.0) * lit * (1.0 - cavity);
  }

  if (below) {
    // From under water: the sky through a round window, a mirror around it.
    vec3 M = -N;
    vec3 out3 = refract(-V, M, 1.333);
    float window = dot(out3, out3) > 0.01 ? 1.0 - pow(1.0 - max(dot(M, V), 0.0), 3.0) : 0.0;
    vec3 sky = textureLod(uEnv, vec3(out3.x, max(out3.y, 0.02), out3.z), 1.5).rgb;
    float disc = pow(max(dot(normalize(out3 + 1e-5), S), 0.0), 180.0);
    color = mix(vec3(0.002, 0.085, 0.16) * daylight * 1.5, sky * vec3(0.48, 0.85, 0.95) + uSunColor * disc * 7.0, window);
  }

  // --- Foam. Threads that hold longest are bright in the lace texture.
  vec2 drag = slope * 0.35, restX = dFdx(vRest), restY = dFdy(vRest);
  vec4 f1 = texture2D(uFoam, (vRest + drag) / 23.0), f2 = texture2D(uFoam, (vRest + drag) / 7.9 + 0.37), f3 = vec4(0.0);
  float close = uLean > 0.5 ? 0.0 : exp(-dist / 60.0);
  if (close > 0.03) f3 = textureGrad(uFoam, vRest / 2.7 + 0.71, restX / 2.7, restY / 2.7);
  float lace = f1.r * 0.42 + f2.r * 0.4 + mix(0.12, f3.r * 0.3, close);
  float puff = f1.g * 0.3 + f2.g * 0.4 + mix(0.12, f3.g * 0.3, close);
  // Fresh foam covers everything; holes open and grow until only threads are left.
  // It gathers in patches, with clear water between them.
  float patches = smoothstep(0.3, 0.72, soft.b * 0.6 + f1.b * 0.4);
  float hold = old * exp(-age / 3.0) * mix(0.42, 1.0, max(patches, exp(-age / 1.1)));
  float open = mix(0.93, 0.2, hold) - 0.2 * (soft.b - 0.5);
  float cover = smoothstep(open, open + 0.18, lace) * smoothstep(0.0, 0.06, old);
  cover *= mix(0.95, 0.55 * patches, smoothstep(2.5, 0.75 * FOAM_LIFE, age));
  if (ruled) {
    float bore = smoothstep(-3.4, -5.8, d) * smoothstep(-1.25, -0.35, xi) * (1.0 - smoothstep(1.5 + 0.7 * soft.b, 2.0 + 0.5 * soft.b, xi)) * smoothstep(0.02, 0.25, grow);
    // A soft wave crumbles from the top as soon as it breaks.
    float crumble = (1.0 - hollowness) * smoothstep(0.9, -1.4, d) * smoothstep(-0.5, -0.05, xi) * (1.0 - smoothstep(0.35, 0.75, xi - 0.3 * smoothstep(0.0, -3.0, d))) * grow;
    float churn = max(bore, crumble);
    cover = max(cover, smoothstep(1.02 - 0.82 * churn, 1.2 - 0.72 * churn, puff + 0.5 * lace) * smoothstep(0.0, 0.22, churn));
    // The throwing edge, and streaks that the face draws up out of old foam.
    float edge = hollow * smoothstep(0.02, 0.2, xi) * (1.0 - smoothstep(0.26, 0.5, xi));
    float streak = texture2D(uFoam, vec2(along / 13.0 + 0.1 * soft.b, xi * 0.09)).a * 0.6 + texture2D(uFoam, vec2(along / 5.1, xi * 0.17 + 0.3)).a * 0.4;
    float shred = streak * 0.5 + lace * 0.5;
    cover = max(cover, smoothstep(0.86 - 0.62 * edge, 1.05 - 0.55 * edge, shred + 0.16 * edge) * smoothstep(0.0, 0.3, edge));
    // Where the tube shuts everything is churned.
    float shut = smoothstep(-3.6, -5.0, d) * smoothstep(-0.2, 0.1, xi) * (1.0 - smoothstep(1.7, 2.3, xi)) * grow;
    cover = max(cover, smoothstep(1.0 - 0.75 * shut, 1.2 - 0.65 * shut, puff + 0.5 * lace) * smoothstep(0.0, 0.2, shut));
    float veins = smoothstep(6.0, 0.0, d) * smoothstep(-0.7, 0.0, xi) * (1.0 - smoothstep(1.3, 2.0, xi)) * grow;
    cover = max(cover, veins * smoothstep(0.7, 0.94, streak * 0.45 + lace * 0.55) * 0.2);
    float feather = smoothstep(4.5, 1.2, d) * smoothstep(-0.32, -0.12, xi) * (1.0 - smoothstep(0.02, 0.2, xi)) * grow;
    cover = max(cover, feather * smoothstep(0.46, 0.74, lace * 0.6 + streak * 0.4) * 0.75);
  }
  if (torn) cover = 1.0;
  // Surf that runs up the beach and wraps the rocks.
  float depth = -world.x;
  if (depth < 4.0) {
    // Low lines of foam run in one after the other and thin out behind, the last one washes up the sand.
    float phase = depth * 3.1 + t * 0.62 + 4.5 * soft.b + 1.4 * f1.b, line = fract(phase / 6.2832);
    float band = pow(1.0 - line, 2.2) * smoothstep(0.0, 0.05, line);
    float shore = smoothstep(2.6, 0.5, depth), edge = smoothstep(0.42, 0.08, depth + 0.12 * sin(phase));
    float wash = max(shore * (0.24 + 0.85 * band), edge * 0.74);
    cover = max(cover, smoothstep(1.05 - 0.95 * wash, 1.3 - 0.95 * wash, lace + 0.3 * puff) * smoothstep(0.0, 0.2, wash));
  }
  // Water that washes round rocks stays white and trails off in threads.
  vec2 ringUv = (vPos.xz - uRockPlace.xy) / uRockPlace.z;
  if (max(abs(ringUv.x), abs(ringUv.y)) < 0.49) {
    float close = texture2D(uRockRing, ringUv + 0.5).r;
    float wash = (0.26 * close + 0.6 * close * close * close) * (0.85 + 0.3 * sin(t * 0.9 + 6.0 * soft.b + vPos.x * 0.05)) * smoothstep(0.49, 0.42, max(abs(ringUv.x), abs(ringUv.y)));
    cover = max(cover, 0.94 * smoothstep(0.98 - 0.9 * wash, 1.32 - 0.8 * wash, lace + 0.3 * puff) * smoothstep(0.02, 0.35, wash));
  }
  // Wind-blown lines of old foam far out, and white caps when it blows hard.
  cover = max(cover, 0.22 * smoothstep(0.68, 0.92, lace) * smoothstep(0.6, 0.85, soft.b) * world.y);
  float caps = smoothstep(1.1, 2.0, uWind) * smoothstep(0.55, 1.5, vPos.y) * smoothstep(0.5, 0.78, f1.b * 0.5 + soft.b * 0.5) * world.y;
  cover = max(cover, 0.75 * caps * smoothstep(0.5, 0.78, f2.r * 0.55 + f1.r * 0.45));
  cover *= 1.0 - 0.45 * cavity;
  if (cover > 0.004) {
    float relief = (f1.g - textureGrad(uFoam, (vRest + drag) / 23.0 + S.xz * 0.012, restX / 23.0, restY / 23.0).g) * 0.9;
    if (uLean < 0.5) relief += (f2.g - textureGrad(uFoam, (vRest + drag) / 7.9 + 0.37 + S.xz * 0.008, restX / 7.9, restY / 7.9).g) * 0.35;
    if (close > 0.03) relief += (f3.g - textureGrad(uFoam, vRest / 2.7 + 0.71 + S.xz * 0.012, restX / 2.7, restY / 2.7).g) * 0.4 * close;
    vec3 foamLight = uSunColor * max(dot(N0, S) * 0.62 + 0.38 + relief * 1.6, 0.05) * lit * 1.5 + uSkyLight * (0.7 + 0.35 * N0.y) * (1.0 - 0.5 * cavity);
    // Between the bubbles the water shines through.
    vec3 foamColor = foamLight * (0.42 + 0.66 * puff) * 0.94 * mix(vec3(0.5, 0.8, 0.92), vec3(1.0), smoothstep(0.12, 0.5, puff + 0.22 * lace));
    if (below) foamColor *= vec3(0.12, 0.3, 0.34);
    color = mix(color, foamColor, clamp(cover, 0.0, 1.0) * 0.95);
  }

  if (uLiving > 0.01 && !below) {
    // Tiny creatures light up where the water is stirred: in fresh foam and along breaking crests, in patches.
    float bloom = smoothstep(0.3, 0.75, texture2D(uFoam, vRest / 340.0 + 0.27).b * 0.75 + soft.b * 0.25);
    float stirred = clamp(cover, 0.0, 1.0) * (0.12 + 0.9 * max(exp(-age / 3.0) * old, nearFoam)) + (ruled ? (0.4 + 0.3 * uStorm) * hollow * smoothstep(-0.5, 0.2, xi) * (1.0 - smoothstep(0.6, 1.4, xi)) : 0.0);
    color += vec3(0.008, 0.33, 0.5) * uLiving * stirred * (0.12 + 0.95 * bloom) * (0.5 + 0.9 * puff);
  }
  if (!below) color = throughAir(color, toEye, vPos.y);
  gl_FragColor = vec4(color, 1.0);
}
