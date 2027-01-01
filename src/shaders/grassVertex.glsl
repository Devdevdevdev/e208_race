// Places a blade of grass, see environment/GroundCover.js.

attribute vec3 aPart;
// x, z, rotation and height of the tuft.
attribute vec4 iPlace;
// Tint, and color of the flower. Its red is negative without one.
attribute vec4 iLook;
// Height of the ground (m).
attribute float iGround;

uniform vec3 uGrass;
uniform vec2 uReach;

varying vec3 vGrass;

#include "wind.glsl"

vec3 placeGrass() {
  float distance = distance(iPlace.xy, cameraPosition.xz);
  float size = iPlace.w * (1.0 - smoothstep(uReach.x, uReach.y, distance));
  bool isFlower = aPart.z > 0.5;
  if (isFlower && iLook.y < 0.0) size = 0.0;

  mat2 around = mat2(cos(iPlace.z), -sin(iPlace.z), sin(iPlace.z), cos(iPlace.z));
  vec3 place = vec3(around * position.xz, position.y).xzy;
  // Blades are never thinner than what a screen can show well.
  place.xz *= size * (1.0 + 0.6 * smoothstep(6.0, uReach.y, distance));
  place.y *= size;

  float gust = windGust(iPlace.xy);
  float swing = sin(time * 3.4 + iPlace.x * 1.3 + iPlace.y * 1.7);
  place.xz += windDirection * aPart.x * aPart.x * size * gust * (0.55 + 0.3 * swing);
  vGrass = isFlower
    ? iLook.yzw * aPart.y
    : uGrass * iLook.x * aPart.y * mix(0.72, 1.25, aPart.x);
  return place + vec3(iPlace.x, iGround, iPlace.y);
}
