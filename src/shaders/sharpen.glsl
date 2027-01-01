// The last step of rendering/TemporalUpscale.js: a little sharper, without halos, and the grain of the film.
#include "lygia/color/luma.glsl"
#include "lygia/generative/random.glsl"

uniform sampler2D tPicture;
uniform float uSharpness;
uniform float uGrain;
uniform float uTime;
varying vec2 vUv;

void main() {
  ivec2 place = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(tPicture, 0) - 1;
  vec3 color = texelFetch(tPicture, min(place, last), 0).rgb;
  vec3 up = texelFetch(tPicture, min(place + ivec2(0, 1), last), 0).rgb;
  vec3 down = texelFetch(tPicture, max(place - ivec2(0, 1), ivec2(0)), 0).rgb;
  vec3 right = texelFetch(tPicture, min(place + ivec2(1, 0), last), 0).rgb;
  vec3 left = texelFetch(tPicture, max(place - ivec2(1, 0), ivec2(0)), 0).rgb;
  vec3 low = min(color, min(min(up, down), min(left, right)));
  vec3 high = max(color, max(max(up, down), max(left, right)));
  // Less where there is already a strong edge.
  vec3 room = sqrt(clamp(min(low, 1.0 - high) / max(high, 0.0001), 0.0, 1.0));
  vec3 weight = -room * uSharpness;
  color = clamp((color + (up + down + left + right) * weight) / (1.0 + 4.0 * weight), low, high);

  float grain = random(vec3(gl_FragCoord.xy * 0.713, fract(uTime * 7.31) * 100.0)) - 0.5;
  color += grain * (uGrain * (1.0 - 0.7 * luma(color)) + 1.0 / 255.0);
  gl_FragColor = vec4(color, 1.0);
}
