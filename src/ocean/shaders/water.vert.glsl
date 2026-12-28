#ifdef PATCH
attribute float aWave;
uniform float uColumn; // from one column to the next in `position.x`
#endif
uniform vec3 uEye;
uniform float uCell; // smallest cell of the grid, metres
uniform float uGrid; // cells across a level
uniform float uReach; // farthest that a wave near the camera carries the water, metres

// Whether nothing within `far` metres of a place is in the picture. Most of the sea
// around the camera is not, and working out its waves is the costly part.
bool unseen(vec3 p, float far) {
  vec3 v = (viewMatrix * vec4(p, 1.0)).xyz;
  float a = projectionMatrix[0][0], b = projectionMatrix[1][1];
  return v.z > far || abs(v.x) * a + v.z > far * sqrt(1.0 + a * a) || abs(v.y) * b + v.z > far * sqrt(1.0 + b * b);
}

varying vec3 vPos;
varying vec3 vPx;
varying vec3 vPz;
varying vec2 vRest;
varying float vWhite;
#ifdef PATCH
flat varying int vWave;
#endif

void main() {
  vec2 r;
  float cell;
#ifdef PATCH
  vWave = int(aWave + 0.5);
  Wave w = readWave(vWave);
  // Columns are close together where the camera is and spread out along the crest.
  vec2 e = uEye.xz - w.at;
  float centre = clamp(e.x * w.dir.y - e.y * w.dir.x, -w.halfWidth, w.halfWidth);
  float gap = max(abs(dot(e, w.dir)) - 4.0 * w.H, 0.0);
  float near = (position.x < 0.0 ? centre + w.halfWidth : w.halfWidth - centre);
  // As far apart as the distance from the eye allows, so that each covers about as many pixels.
  float power = clamp(asinh(near / max(0.7 * gap, 2.0)), 0.5, 5.5);
  float s = centre + near * sinh(power * position.x) / sinh(power);
  float u = position.y * w.H + w.bend * s * s + w.wobble * sin(s * 0.017 + w.phase);
  r = w.at + w.dir * u + vec2(w.dir.y, -w.dir.x) * s;
  cell = 0.0;
  // Columns far along the crest stand far apart: their neighbours must be out of the picture as well.
  float apart = near * power * cosh(power * position.x) / sinh(power) * uColumn;
#else
  // The grid slides under the camera in steps of two cells, so vertices stay put
  // in the world; near the edge of a level they move onto the next coarser one.
  cell = uCell * exp2(position.z);
  vec2 at = floor(uEye.xz / (2.0 * cell)) * 2.0 * cell;
  vec2 g = position.xy;
  vec2 far = abs(g * cell + at - uEye.xz) / (cell * uGrid * 0.5);
  float morph = smoothstep(0.72, 0.9, max(far.x, far.y));
  g -= mod(g, 2.0) * morph;
  r = at + g * cell;
  float apart = cell * 2.0;
#endif
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (!unseen(vec3(r.x, 0.0, r.y), uReach + 1.5 * apart)) {
  Sea sea = surfaceAt(r, max(cell, 0.004 * length(r - uEye.xz)));
  vPos = sea.p;
  vPx = sea.px;
  vPz = sea.pz;
  vRest = r;
  vWhite = sea.white;
  gl_Position = projectionMatrix * viewMatrix * vec4(sea.p, 1.0);
  }
}
