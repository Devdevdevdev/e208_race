// Places a vertex of a tree, see environment/treeShapes.js and TreeInstancer.js.

#include "wind.glsl"
#include "treeSeason.glsl"

// One of these for each tree: x, y, z, rotation, then width, height, age, health, then tint, phase.
attribute vec4 iPlace;
attribute vec4 iForm;
attribute vec2 iShade;

// The vertices of every variant of the species, and where those of each one start, and end.
uniform highp usampler2D treeVertices;
uniform ivec2 treeVariants[9];

// Place in the pictures of leaves and bark.
varying vec2 vTreeUv;
// How much light gets there, whether it is a leaf, height from 0 to 1, and rank of the leaf.
varying vec4 vTreeLook;
// Health from 0 to 1, a random number, how light the tree is, and distance to the camera.
varying vec4 vTree;

vec3 readNormal(uint packed) {
  vec2 flat_ = unpackSnorm2x16(packed);
  vec3 normal = vec3(flat_, 1.0 - abs(flat_.x) - abs(flat_.y));
  float below = max(-normal.z, 0.0);
  normal.xy -= vec2(normal.x < 0.0 ? -below : below, normal.y < 0.0 ? -below : below);
  return normalize(normal);
}

void placeTree(out vec3 place, out vec3 direction) {
  ivec2 variant = treeVariants[int(iForm.z) * 3 + int(iForm.w)];
  int index = variant.x + gl_VertexID;
  vTreeUv = vec2(0.0);
  vTreeLook = vec4(0.0);
  vTree = vec4(0.0);
  if (index >= variant.y) {
    // This variant has fewer vertices than others: the rest are all at the same point.
    place = iPlace.xyz;
    direction = vec3(0.0, 1.0, 0.0);
    return;
  }
  int columns = textureSize(treeVertices, 0).x / 2;
  ivec2 cell = ivec2((index % columns) * 2, index / columns);
  uvec4 a = texelFetch(treeVertices, cell, 0);
  uvec4 b = texelFetch(treeVertices, cell + ivec2(1, 0), 0);
  place = uintBitsToFloat(a.xyz) * iForm.xyx;
  direction = readNormal(a.w);
  vec2 uv = unpackHalf2x16(b.x);
  // How far the wind moves it with its branch, how much its leaf flutters, when, and its rank.
  vec4 bend = vec4(unpackHalf2x16(b.y), unpackUnorm2x16(b.z));
  // How much light gets there, and whether it is a leaf.
  vec2 look = unpackUnorm2x16(b.w);

  float chance = fract(iShade.y * 7.31);
  float health = iForm.w * 0.5;
  // Leaves that fell show the bare twig, which is in the lower half of the picture.
  float isBare = look.y * step(leafAmount(treeSeason(chance, health)), bend.w);
  vTreeUv = look.y > 0.5 ? vec2(uv.x, (uv.y + 1.0 - isBare) * 0.5) : uv;
  vTreeLook = vec4(look, clamp(place.y / 14.0, 0.0, 1.0), bend.w);
  vTree = vec4(health, chance, iShade.x, distance(iPlace.xz, cameraPosition.xz));

  float turn = iPlace.w;
  mat2 around = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
  float height = max(place.y, 0.0);
  place.xz = around * place.xz;
  direction.xz = around * direction.xz;

  // The trunk leans a little, its branches swing more, and the leaves flutter.
  float gust = windGust(iPlace.xz);
  float swing = time * 2.3 + (bend.z + iShade.y) * TAU;
  place.xz += windLean(gust, height, iShade.y);
  place += vec3(windDirection.x, 0.35, windDirection.y) * bend.x * iForm.x * gust * (0.7 + sin(swing)) * 1.3;
  float shiver = time * 9.0 + bend.w * 40.0 + bend.z * 20.0;
  place += vec3(sin(shiver), cos(shiver * 0.8), sin(shiver * 1.3)) * bend.y * gust * 0.05;
  place += iPlace.xyz;
}
