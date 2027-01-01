// Sunlight in the air: beams between the trees, and a glow around the sun in the mist. Steps along each
// ray and asks the shadow maps, at every step, whether the sun gets there.
#include "lygia/color/dither/interleavedGradientNoise.glsl"
#include "lygia/lighting/common/henyeyGreenstein.glsl"

uniform sampler2D tDepth;
uniform mat4 uToWorld;
uniform vec3 uEye;
uniform sampler2DShadow uShadows[4];
uniform mat4 uToShadow[4];
uniform float uStrength;
uniform int uSteps;

varying vec2 vUv;

/** Furthest that beams are visible (m). */
const float REACH = 110.0;

float mistRandom(vec3 cell) {
  return fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}

/** Banks of mist that drift with the wind. */
float mistNoise(vec3 point) {
  vec3 cell = floor(point);
  vec3 t = fract(point);
  t = t * t * (3.0 - 2.0 * t);
  vec4 low = vec4(mistRandom(cell), mistRandom(cell + vec3(1, 0, 0)), mistRandom(cell + vec3(0, 0, 1)), mistRandom(cell + vec3(1, 0, 1)));
  vec4 high = vec4(mistRandom(cell + vec3(0, 1, 0)), mistRandom(cell + vec3(1, 1, 0)), mistRandom(cell + vec3(0, 1, 1)), mistRandom(cell + vec3(1, 1, 1)));
  vec4 layer = mix(low, high, t.y);
  vec2 row = mix(layer.xy, layer.zw, t.z);
  return mix(row.x, row.y, t.x);
}

float sunAt(vec3 place) {
  for (int i = 0; i < 4; i++) {
    vec3 spot = (uToShadow[i] * vec4(place, 1.0)).xyz;
    vec2 edge = abs(spot.xy * 2.0 - 1.0);
    if (max(edge.x, edge.y) > 0.96) continue;
    spot.z -= 0.0002;
    if (i == 0) return texture(uShadows[0], spot);
    if (i == 1) return texture(uShadows[1], spot);
    if (i == 2) return texture(uShadows[2], spot);
    return texture(uShadows[3], spot);
  }
  return 1.0;
}

void main() {
  // Places are relative to the camera.
  vec4 end = uToWorld * vec4(vec3(vUv, texture2D(tDepth, vUv).r) * 2.0 - 1.0, 1.0);
  vec3 ray = end.xyz / end.w;
  float full = length(ray);
  vec3 direction = ray / full;
  float length_ = min(full, REACH);
  float start = ditherInterleavedGradientNoise(gl_FragCoord.xy + air[6].x) * 0.5 + 0.5;
  float facing = dot(direction, air[3].xyz);
  // Most of the light goes on forwards, and a part of it everywhere.
  float phase = mix(henyeyGreenstein(facing, 0.76), 0.0796, 0.25);

  float light = 0.0;
  float passed = 0.0;
  float before = 0.0;
  for (int i = 0; i < uSteps; i++) {
    float share = (float(i) + start) / float(uSteps);
    // Shorter steps close to the camera, where details are visible.
    float distance = length_ * share * (0.35 + 0.65 * share);
    float size = distance - before;
    before = distance;
    vec3 place = uEye + direction * distance;
    float mist = air[1].w * exp(-max(place.y - air[9].x, 0.0) * air[2].w);
    mist *= 0.35 + 1.3 * mistNoise(place * vec3(0.09, 0.22, 0.09) + vec3(air[3].w * 0.12, 0.0, air[3].w * 0.05));
    float amount = (air[0].w + mist) * size;
    passed += amount;
    light += sunAt(place) * amount * exp(-passed);
  }
  // Beyond, there are no beams any more, but the glow goes on.
  light += 0.4 * exp(-passed) * (1.0 - exp(-max(airAmount(uEye.y, direction, min(full, 600.0)) - passed, 0.0)));
  gl_FragColor = vec4(air[5].rgb * light * phase * uStrength, 1.0);
}
