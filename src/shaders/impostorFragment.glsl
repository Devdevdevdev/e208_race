#include <common>
#include <fog_pars_fragment>

// The same pictures in the light of the sky and in that of the sun, see environment/ImpostorAtlas.js.
uniform sampler2D uSkyAtlas;
uniform sampler2D uSunAtlas;
uniform vec3 uSkylight;
uniform vec3 uSunlight;

varying vec2 vUv;
varying float vTint;
varying vec2 vShown;

void main() {
  vec4 picture = texture2D(uSkyAtlas, vUv);
  if (picture.a < 0.38) discard;
  // Fades with a pattern of dots, which needs no sorting.
  vec2 pixel = gl_FragCoord.xy;
  #ifdef USE_FOG
    pixel += air[6].x;
  #endif
  float dots = fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
  if (dots >= vShown.x || dots < vShown.y) discard;
  // Far away trees have no shadow from the others: they are a little darker instead.
  vec3 light = picture.rgb * uSkylight + texture2D(uSunAtlas, vUv).rgb * uSunlight * 0.8;
  // Around the edges, the color was averaged with the empty (black) background.
  gl_FragColor = vec4(light / picture.a * vTint * RECIPROCAL_PI, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
