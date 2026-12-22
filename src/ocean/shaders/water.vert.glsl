attribute vec3 aGrid; // u (-1..1 across the view), w (metres from wave centre), block

uniform float uSpread;      // metres per unit at the centre
uniform float uSpreadPower; // how fast columns get sparser with distance
uniform vec2 uUvOrigin;
uniform float uSpacing;
uniform vec3 uEye;
uniform float uTrailRate;   // peel speed / wave speed

varying vec3 vPos;      // x relative to uOriginX
varying vec3 vNormalW;
varying vec2 vRest;
varying vec4 vWave;     // xi, d, y / H, amplitude share
varying vec2 vTrail;    // d when this wave / the previous wave passed here
varying vec2 vBehind;   // metres behind this wave / the previous wave

void main() {
  int block = int(aGrid.z + 0.5);
  vec4 wa = uWaveA[block];
  vec4 wb = uWaveB[block];
  vec4 prev = uWaveA[min(block + 1, BLOCKS - 1)];
  float x = uSpread * sinh(uSpreadPower * aGrid.x);
  float w = aGrid.y;
  rippleFade = 1.0 - smoothstep(150.0, 420.0, length(vec2(x, wa.x + w - uEye.z)));

  vec3 p = displace(x, w, wa, wb);
  const float e = 0.1;
  vec3 dx = displace(x + e, w, wa, wb) - p;
  vec3 dq = displace(x, w + e, wa, wb) - p;

  vPos = p;
  vNormalW = normalize(cross(dq, dx));
  vRest = vec2(x, wa.x + w) + uUvOrigin;
  float xi = restXi(x, w, wb);
  float d = breakDistance(x, wa);
  vWave = vec4(xi, d, p.y / uWaveHeight, wa.w);
  vBehind = vec2(-w, uSpacing - w);
  vTrail = vec2(d, breakDistance(x, prev)) + uTrailRate * vBehind / uWaveHeight;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
