// Kerbs of circuits: red and white stones, with rubber where the cars run over them. Goes into a material
// of Three.js, see tracks/CircuitModel.js.
#include "lygia/generative/random.glsl"
#include "lygia/generative/fbm.glsl"

// Metres along the kerb, share of its width, and 1 for sausage kerbs.
varying vec3 vKerb;

const float STONE = 1.0;

vec4 kerbColor(vec3 kerb) {
  float stone = floor(kerb.x / STONE);
  float isRed = mod(stone, 2.0);
  vec3 color = mix(vec3(0.78, 0.78, 0.75), vec3(0.56, 0.035, 0.03), isRed);
  color = mix(color, vec3(0.86, 0.52, 0.03), kerb.z);
  // Each stone fades in its own way, and they have joints.
  color *= 0.84 + 0.2 * random(stone);
  float edge = abs(fract(kerb.x / STONE) - 0.5) * 2.0;
  float blur = clamp(fwidth(kerb.x) * 2.0, 0.02, 1.0);
  color *= 1.0 - 0.4 * smoothstep(1.0 - 0.04 - blur, 1.0, edge) * (1.0 - smoothstep(0.3, 1.0, blur));
  // Black lines, mostly on the side of the road.
  float rubber = fbm(vec2(kerb.x * 0.18, kerb.y * 5.0)) * 0.5 + 0.5;
  color *= 1.0 - 0.62 * smoothstep(0.42, 0.75, rubber) * (1.0 - kerb.y * 0.75);
  return vec4(color, mix(0.62, 0.42, rubber));
}
