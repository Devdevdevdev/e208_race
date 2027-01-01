// Half the size of the picture before. The first time, only keeps what is brighter than a white surface.
#include "lygia/color/luma.glsl"

uniform sampler2D tPicture;
uniform vec2 uPixel;
uniform bool uIsFirst;
varying vec2 vUv;

/** From here on (1 is white), with a soft start. */
const float THRESHOLD = 0.95;
const float KNEE = 0.45;

vec3 take(vec2 offset) {
  vec3 color = min(texture2D(tPicture, vUv + offset * uPixel).rgb, vec3(24.0));
  if (!uIsFirst) return color;
  float bright = max(color.r, max(color.g, color.b));
  float soft = clamp(bright - THRESHOLD + KNEE, 0.0, 2.0 * KNEE);
  float share = max(soft * soft / (4.0 * KNEE), bright - THRESHOLD) / max(bright, 0.0001);
  // Single bright pixels would flicker.
  return color * share / (1.0 + luma(color) * 0.12);
}

void main() {
  vec3 color = take(vec2(0.0)) * 0.125;
  color += (take(vec2(-2, -2)) + take(vec2(2, -2)) + take(vec2(-2, 2)) + take(vec2(2, 2))) * 0.03125;
  color += (take(vec2(0, -2)) + take(vec2(-2, 0)) + take(vec2(2, 0)) + take(vec2(0, 2))) * 0.0625;
  color += (take(vec2(-1, -1)) + take(vec2(1, -1)) + take(vec2(-1, 1)) + take(vec2(1, 1))) * 0.125;
  gl_FragColor = vec4(color, 1.0);
}
