// Adds the smaller picture, blurred, to the one that is twice its size: a glow that is wide and smooth.
#define GAUSSIANBLUR_2D
#include "lygia/filter/gaussianBlur.glsl"

uniform sampler2D tPicture;
uniform sampler2D tSmaller;
uniform vec2 uPixel;
uniform float uSpread;
varying vec2 vUv;

void main() {
  vec3 wide = gaussianBlur(tSmaller, vUv, uPixel, 3).rgb;
  gl_FragColor = vec4(mix(texture2D(tPicture, vUv).rgb, wide, uSpread), 1.0);
}
