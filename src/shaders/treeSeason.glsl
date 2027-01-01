// The leaves of a species through the year, for treeVertex.glsl and treeFragment.glsl.

#ifndef TREE_SEASON
#define TREE_SEASON

// From 0 (spring) to 1 (winter): summer is at 1/3, and autumn at 2/3.
uniform float season;
uniform vec4 leafAmounts;

/** Season of a tree, from 0 to 3. Some turn earlier than others, and sick ones first. */
float treeSeason(float chance, float health) {
  return min(season * 3.0 + (chance - 0.4) * 0.34 + health * 0.14, 3.0);
}

/** The season before, the one after, and how far it is between them. */
vec3 seasonStep(float at) {
  float from = clamp(floor(at), 0.0, 3.0);
  return vec3(from, min(from + 1.0, 3.0), smoothstep(0.15, 0.85, at - from));
}

/** Share of the leaves that are on the tree. */
float leafAmount(float at) {
  vec3 between = seasonStep(at);
  return mix(leafAmounts[int(between.x)], leafAmounts[int(between.y)], between.z);
}

#endif
