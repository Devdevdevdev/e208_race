// What is not at the distance of the focus gets blurred into discs, as with a large lens.
uniform sampler2D tPicture;
uniform sampler2D tDepth;
uniform vec2 uSize;
uniform vec2 uRange;
uniform float uFocus;
uniform float uAperture;
varying vec2 vUv;

/** Distance in metres. */
float distanceAt(vec2 place) {
  float depth = texture2D(tDepth, place).r * 2.0 - 1.0;
  return 2.0 * uRange.x * uRange.y / (uRange.y + uRange.x - depth * (uRange.y - uRange.x));
}

#define RESOLUTION uSize
#define SAMPLEDOF_BLUR_SIZE 9.0
#define SAMPLEDOF_RAD_SCALE 0.5
#define SAMPLEDOF_DEPTH_SAMPLE_FNC(TEX, UV) distanceAt(UV)
#define SAMPLEDOF_COLOR_SAMPLE_FNC(TEX, UV) min(texture2D(TEX, UV).rgb, vec3(12.0))
#include "lygia/sample/dof.glsl"

void main() {
  float blur = getBlurSize(distanceAt(vUv), uFocus, uAperture) / SAMPLEDOF_BLUR_SIZE;
  gl_FragColor = vec4(sampleDoF(tPicture, tDepth, vUv, uFocus, uAperture), smoothstep(0.02, 0.25, blur));
}
