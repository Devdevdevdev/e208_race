// Shadows of the sun, from 4 maps (see rendering/CascadedShadows.js): the closest ones are the sharpest.
// They get softer further from what casts them (PCSS), as the sun is not a point.
// The maps can only tell whether something is above a height, not how high it is. So they are asked at
// several heights: the share of the light blocked above each one, added up, gives the average height.

float shadowNoise(vec2 pixel) {
  #ifdef USE_FOG
    pixel += air[6].x;
  #endif
  return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
}

vec2 shadowDisk(int index, float count, float turn) {
  float angle = float(index) * 2.399963 + turn;
  return vec2(cos(angle), sin(angle)) * sqrt((float(index) + 0.5) / count);
}

/** `size`: side of the area of the map (m). `spread`: metres of blur for each metre of height. */
float softShadow(sampler2DShadow map, vec3 place, float size, float bias, float spread) {
  float turn = shadowNoise(gl_FragCoord.xy) * 6.2831853;
  place.z += bias;
  const float DEPTH = SHADOW_DEPTH;
  float pixel = 1.4 / float(textureSize(map, 0).x);

  // Up to 1, 4, 10 and 24 m above: each question is asked in the middle of a layer.
  float height = 0.0;
  float touched = 0.0;
  float most = 0.0;
  float search = spread * 7.0 / size + pixel;
  for (int i = 0; i < 4; i++) {
    float above = i == 0 ? 0.0 : (i == 1 ? 2.2 : (i == 2 ? 6.5 : 15.0));
    float layer = i == 0 ? 1.0 : (i == 1 ? 3.0 : (i == 2 ? 6.0 : 14.0));
    vec2 near = shadowDisk(i, 8.0, turn) * search;
    float blocked = 1.0 - 0.5 * (texture(map, vec3(place.xy + near, place.z - above / DEPTH))
      + texture(map, vec3(place.xy - near.yx * vec2(1.0, -1.0) * 0.7, place.z - above / DEPTH)));
    touched += blocked;
    most = max(most, blocked);
    height += blocked * layer;
  }
  float radius = max(spread * height / max(most, 0.5) / size, pixel);
  // Most places are fully in the sun: a look at the center is enough.
  int count = touched < 0.01 ? 2 : 7;
  float light = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= count) break;
    light += texture(map, vec3(place.xy + shadowDisk(i, float(count), turn) * radius, place.z));
  }
  return light / float(count);
}

/** Far away, how soft they are hardly shows. */
float farShadow(sampler2DShadow map, vec3 place, float size, float bias, float spread) {
  float turn = shadowNoise(gl_FragCoord.xy) * 6.2831853;
  float radius = max(spread * 7.0 / size, 1.2 / float(textureSize(map, 0).x));
  float light = 0.0;
  for (int i = 0; i < 3; i++) {
    light += texture(map, vec3(place.xy + shadowDisk(i, 3.0, turn) * radius, place.z + bias));
  }
  return light / 3.0;
}

/** Whether a place on a map is inside of it. Maps blend into each other with a pattern of dots. */
bool isOnMap(vec3 place, float dots) {
  vec2 edge = abs(place.xy * 2.0 - 1.0);
  return max(edge.x, edge.y) < 0.9 + 0.08 * dots && place.z < 1.0;
}
