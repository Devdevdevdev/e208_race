// Wind for everything that grows.

#ifndef WIND
#define WIND

#define FBM_OCTAVES 2
#include "lygia/math/const.glsl"
#include "lygia/generative/fbm.glsl"

// In seconds.
uniform float time;
// Where it blows to, and how hard, from 0 to 1.
uniform vec2 windDirection;
uniform float windSpeed;

/** Gusts that cross the forest: how hard the wind blows at a place, from 0 to about 1. */
float windGust(vec2 ground) {
  vec2 place = ground * 0.014 - windDirection * time * 0.12;
  return windSpeed * clamp(0.45 + 0.75 * fbm(place), 0.0, 1.2);
}

/** How far a trunk leans at a height, in metres. */
vec2 windLean(float gust, float height, float phase) {
  float swing = 0.75 + 0.25 * sin(time * 1.1 + phase * TAU);
  return windDirection * gust * swing * height * height * 0.0014;
}

#endif
