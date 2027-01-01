// Flat pictures of trees, and of groups of trees, see environment/ImpostorAtlas.js.

#include <common>
#include <fog_pars_vertex>

// x, y, z, and the distance where it starts to appear.
attribute vec4 aPlace;
// Width, height, tint, and the distance where it is gone.
attribute vec4 aLook;
// Place of the first picture in the texture, and size of each one.
attribute vec4 aArea;


varying vec2 vUv;
varying float vTint;
varying vec2 vShown;

#include "wind.glsl"

void main() {
  vec2 view = cameraPosition.xz - aPlace.xz;
  float distance = length(view);
  view /= max(distance, 0.001);
  // Turns to the camera, but stays upright.
  vec3 place = aPlace.xyz;
  place.xz += vec2(view.y, -view.x) * position.x * aLook.x;
  place.y += position.y * aLook.y;
  float phase = abs(sin(aPlace.x * 1.7 + aPlace.z * 2.3));
  place.xz += windLean(windGust(aPlace.xz), max(place.y, 0.0), phase);

  // The picture that was taken from the closest angle.
  float angle = floor(atan(view.x, view.y) / PI2 * VIEW_COUNT + 0.5);
  vUv = aArea.xy + (vec2(mod(angle, VIEW_COUNT), 0.0) + uv) * aArea.zw;
  vTint = aLook.z;
  vShown = vec2(
    smoothstep(aPlace.w, aPlace.w + 8.0, distance),
    smoothstep(aLook.w - 8.0, aLook.w, distance)
  );

  vec4 mvPosition = viewMatrix * vec4(place, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
