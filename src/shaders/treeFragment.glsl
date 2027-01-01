// Colors of a tree, see environment/treeMaterial.js.

#include "lygia/sampler.glsl"
#include "lygia/color/luma.glsl"
#include "lygia/color/space/rgb2hsv.glsl"
#include "lygia/color/space/hsv2rgb.glsl"
#include "treeSeason.glsl"

uniform sampler2D foliage;
uniform sampler2D barkPicture;
uniform vec3 barkPattern;
uniform vec3 barkDark;
uniform vec3 barkLight;
uniform vec3 barkTop;
uniform vec3 leafColors[4];
uniform vec3 lateColor;
uniform vec3 sickColor;
// From 0 to 1.
uniform float snow;
// Where it appears, and disappears: distances at the start and at the end of both (m).
uniform vec4 range;
uniform bool isPicture;

varying vec2 vTreeUv;
varying vec4 vTreeLook;
varying vec4 vTree;

/** Bare twigs are in the lower half of the picture. */
bool isBareTwig() {
  return vTreeUv.y < 0.5;
}

/** How much of the pixel the leaf covers. Small leaves are thickened, or they would vanish. */
float leafCover(vec4 leaf) {
  if (isBareTwig()) return leaf.a;
  vec2 dx = dFdx(vTreeUv) * vec2(textureSize(foliage, 0));
  vec2 dy = dFdy(vTreeUv) * vec2(textureSize(foliage, 0));
  float level = max(0.5 * log2(max(dot(dx, dx), dot(dy, dy))), 0.0);
  return leaf.a * (1.0 + level * 0.2);
}

/** Color of a leaf, by season and health. */
vec3 leafColor() {
  float rank = vTreeLook.w;
  float health = vTree.x;
  float at = treeSeason(vTree.y, health);
  vec3 between = seasonStep(at);
  vec3 color = mix(leafColors[int(between.x)], leafColors[int(between.y)], between.z);
  float isAutumn = max(1.0 - abs(at - 2.0) * 1.6, 0.0);
  color = mix(color, lateColor, isAutumn * fract(vTree.y * 2.7 + rank * 0.45) * 0.9);
  color = mix(color, sickColor, health * (0.32 + 0.52 * fract(rank * 7.3)));
  // No two trees, or twigs, have quite the same color.
  vec3 hsv = rgb2hsv(color);
  hsv.x = fract(hsv.x + (vTree.y - 0.5) * 0.022 + (fract(rank * 3.7) - 0.5) * 0.022);
  hsv.y *= 0.72 + 0.18 * fract(vTree.y * 5.3);
  return hsv2rgb(hsv);
}

/** `up`: normal, in the world. `facing`: 0 for a leaf that is seen from its edge, 1 from its front. */
vec4 getTreeColor(vec3 up, float facing) {
  // Fades with a pattern of dots, which needs no sorting.
  vec2 pixel = gl_FragCoord.xy;
  #ifdef USE_FOG
    pixel += air[6].x;
  #endif
  float dots = fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
  if (dots >= smoothstep(range.x, range.y, vTree.w)) discard;
  if (dots < smoothstep(range.z, range.w, vTree.w)) discard;

  // Before any choice is made, so that the size of the picture is right on every edge.
  vec4 leaf = SAMPLER_FNC(foliage, vTreeUv);
  float bark = dot(SAMPLER_FNC(barkPicture, vTreeUv).rgb, barkPattern);
  float cover = leafCover(leaf);
  float edge = max(fwidth(cover), 0.02);
  vec3 wood = mix(barkDark, mix(barkLight, barkTop, smoothstep(0.3, 0.75, vTreeLook.z)), bark);
  // Bark gets grey on dying trees.
  wood = mix(wood, vec3(luma(wood)) * 1.1, vTree.x * 0.6);

  vec3 color = wood;
  float alpha = 1.0;
  float white = smoothstep(0.5, 0.9, up.y) * 0.5;
  if (vTreeLook.y > 0.5) {
    alpha = clamp((cover - 0.42) / edge + 0.5, 0.0, 1.0);
    // Twigs are finer than a pixel from a few metres away: the sky shows between them.
    bool isTwig = isBareTwig();
    if (isTwig) alpha = isPicture ? step(dots, cover) : cover;
    // Flat leaves look like lines from the side.
    alpha *= smoothstep(0.06, 0.3, facing);
    if (alpha < (isPicture ? 0.5 : 0.02)) discard;
    vec2 paint = leaf.rg / max(leaf.a, 0.01);
    vec3 green = leafColor() * (0.3 + 1.15 * paint.x);
    vec3 twig = mix(barkDark, barkLight, isTwig ? 0.2 : 0.45) * (0.5 + 0.5 * paint.x);
    color = mix(green, twig, paint.y);
    white = smoothstep(0.05, 0.95, up.y + (vTreeLook.w - 0.5) * 0.6) * (0.2 + 0.7 * paint.x);
  }
  color *= vTreeLook.x * vTree.z;
  color = mix(color, vec3(0.86, 0.9, 0.95) * (0.55 + 0.45 * vTreeLook.x), white * snow);
  return vec4(color, isPicture ? 1.0 : alpha);
}
