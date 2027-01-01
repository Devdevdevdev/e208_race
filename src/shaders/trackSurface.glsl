// The ground of a track: six surfaces that blend into each other, worn by the cars, and wet or white with
// the weather. Goes into a material of Three.js, see rendering/TrackSurface.js.
//
// The mask tells how much there is of each surface: R asphalt, G dirt, B gravel, A mud. The rest is
// grass. The wear map has how much was driven on in R, and where there is water in G.
#define FBM_OCTAVES 3
#include "lygia/generative/fbm.glsl"
#include "lygia/color/brightnessContrast.glsl"
#include "lygia/color/vibrance.glsl"
#include "wetGround.glsl"

const int SURFACES = 5;

uniform sampler2D uMask;
uniform sampler2D uWear;
uniform sampler2DArray uDetail;
// Where the mask is: its corner, and one over its size (m).
uniform vec4 uArea;
// Of each surface: color, size of a repeat (m), and how much water and snow stay on it.
uniform vec3 uColors[SURFACES];
uniform float uRepeats[SURFACES];
uniform vec2 uCovers[SURFACES];
uniform vec3 uWaterColor;
// Bits of rubber next to the line of circuits, from 0 to 1.
uniform float uMarbles;

struct Ground {
  vec3 color;
  float roughness;
  // Height of the small bumps (m).
  float height;
  float puddle;
  float isWet;
  float snow;
};

/** The pattern of a surface, from the three sides: jumps have slopes. */
float detailAt(int layer, vec3 place, vec3 weights, vec3 dx, vec3 dy) {
  float size = uRepeats[layer];
  place /= size;
  dx /= size;
  dy /= size;
  float detail = textureGrad(uDetail, vec3(place.xz, layer), dx.xz, dy.xz).r * weights.y;
  if (weights.x > 0.01) detail += textureGrad(uDetail, vec3(place.zy, layer), dx.zy, dy.zy).r * weights.x;
  if (weights.z > 0.01) detail += textureGrad(uDetail, vec3(place.xy, layer), dx.xy, dy.xy).r * weights.z;
  return detail;
}

Ground readGround(vec3 place, vec3 normal) {
  vec3 dx = dFdx(place);
  vec3 dy = dFdy(place);
  vec3 weights = pow(abs(normal), vec3(6.0));
  weights /= weights.x + weights.y + weights.z;

  // Large spots, and edges that are not straight.
  float spots = fbm(place.xz * 0.045);
  vec2 ragged = vec2(groundNoise(place.xz * 1.1), groundNoise(place.xz * 1.1 + 31.0)) - 0.5;
  ragged += (vec2(groundNoise(place.xz * 4.7), groundNoise(place.xz * 4.7 + 17.0)) - 0.5) * 0.45;
  vec2 spot = (place.xz - uArea.xy) * uArea.zw;
#ifdef ONLY
  // A road with clean edges: all of it is the same.
  vec4 mask = vec4(0.0);
#if ONLY < 4
  mask[ONLY] = 1.0;
#endif
#else
  vec4 mask = texture2D(uMask, spot + ragged * 1.1 * uArea.zw);
#endif
  vec2 marks = texture2D(uWear, spot + ragged * 0.25 * uArea.zw).rg;
  float wear = marks.r;

  float shares[SURFACES];
  shares[0] = mask.r;
  shares[1] = mask.g;
  shares[2] = mask.b;
  shares[3] = mask.a;
  shares[4] = max(1.0 - mask.r - mask.g - mask.b - mask.a, 0.0);

  // Where two surfaces meet, the highest one shows: stones stick out of the mud.
  float details[SURFACES];
  float highest = 0.0;
  for (int i = 0; i < SURFACES; i++) {
    details[i] = 0.0;
    if (shares[i] < 0.01) continue;
    details[i] = detailAt(i, place, weights, dx, dy);
    shares[i] *= 0.35 + details[i];
    highest = max(highest, shares[i]);
  }

  Ground ground;
  ground.color = vec3(0.0);
  ground.roughness = 0.0;
  ground.height = 0.0;
  vec2 cover = vec2(0.0);
  float total = 0.0;
  for (int i = 0; i < SURFACES; i++) {
    float share = max(shares[i] - highest + 0.22, 0.0) * step(0.001, shares[i]);
    if (share <= 0.0) continue;
    float detail = details[i];
    vec3 color = uColors[i];
    float roughness = 0.96;
    float relief = 0.02;
    if (i == 0) {
      // Rubber stays on the line: darker and smoother.
      detail = mix(detail, 0.5, wear * 0.55);
      color *= 1.0 - 0.68 * wear;
      roughness = mix(0.92, 0.66, wear);
      relief = 0.006;
#ifdef ONLY
      float crumbs = smoothstep(0.7, 0.8, groundNoise(place.xz * 13.0)) * uMarbles;
      color = mix(color, vec3(0.02), crumbs * 0.75 * (1.0 - smoothstep(0.04, 0.3, wear)));
#endif
    } else if (i == 1 || i == 3) {
      // Cars press it flat, and dig up what is below: darker, with fewer stones.
      detail = mix(detail, 0.7, wear * 0.5);
      color = mix(color, color * vec3(0.66, 0.6, 0.54), wear);
      roughness = mix(0.96, 0.78, wear);
    } else if (i == 2) {
      // Stones are thrown to the sides. The ground shows.
      color = mix(color, uColors[1] * 0.92, wear * 0.55);
      detail = mix(detail, 0.68, wear * 0.4);
      relief = 0.035;
    } else {
      color = mix(color, uColors[1] * 0.8, smoothstep(0.12, 0.6, wear + (detail - 0.7) * 0.3));
      color *= 1.0 + 0.3 * spots;
      relief = 0.03;
    }
    ground.color += color * detail * share;
    ground.roughness += roughness * share;
    ground.height += detail * relief * share;
    cover += uCovers[i] * share;
    total += share;
  }
  ground.color /= total;
  ground.roughness /= total;
  ground.height /= total;
  cover /= total;

  // Never quite the same color twice.
  ground.color = vibrance(ground.color, spots * 0.35);
  ground.color = max(brightnessContrast(ground.color, spots * 0.018, 1.0 + spots * 0.12), 0.0);

  float water = smoothstep(0.35, 0.62, marks.g);
  // It doesn't rain in tunnels.
  cover.x *= 1.0 - tunnelShare(place);
  ground.isWet = max(air[4].x * step(0.001, cover.x), smoothstep(0.02, 0.4, marks.g));
  // Ruts fill up first.
  ground.puddle = max(puddleAt(place.xz, cover.x * (1.0 + wear * 0.12)) * step(0.001, cover.x), water);
  ground.color *= 1.0 - (0.2 + 0.32 * cover.x) * ground.isWet;
  vec3 under = mix(ground.color * vec3(0.5, 0.47, 0.42), uWaterColor * 0.45, water * 0.6);
  ground.color = mix(ground.color, under, ground.puddle);

  float drift = groundNoise(place.xz * 0.5) * 0.6 + groundNoise(place.xz * 2.3) * 0.4;
  float level = air[4].y * cover.y * (1.0 - 0.55 * wear);
  ground.snow = smoothstep(1.02 - level, 1.32 - level, drift + 0.18) * (1.0 - water);
  ground.color = mix(ground.color, vec3(0.82, 0.86, 0.92), ground.snow);
  ground.roughness = mix(ground.roughness, 0.5, ground.isWet * 0.8 * (1.0 - ground.snow));
  ground.height *= 1.0 - ground.puddle;
  return ground;
}

/** Tilts the normal with the bumps. `place` is relative to the camera, in the directions of the view. */
vec3 bump(vec3 normal, vec3 place, float height, float strength) {
  vec3 dx = dFdx(place);
  vec3 dy = dFdy(place);
  vec3 r1 = cross(dy, normal);
  vec3 r2 = cross(normal, dx);
  float size = dot(dx, r1);
  vec3 slope = sign(size) * (dFdx(height) * r1 + dFdy(height) * r2) * strength;
  return normalize(abs(size) * normal - slope);
}

/** Adds what a film of water or a puddle reflects. `ray` goes from the camera to the point. */
vec3 addWater(vec3 light, Ground ground, vec3 ray, vec2 place) {
  float film = max(ground.puddle, ground.isWet * 0.28);
  if (film < 0.01) return light;
  float distance = length(ray);
  vec3 toPoint = ray / distance;
  vec2 slope = vec2(0.0);
  float near = 1.0 - smoothstep(10.0, 34.0, distance);
  if (near > 0.0 && air[4].z > 0.02) slope = ripples(place, air[3].w) * air[4].z * near * 0.09;
  vec3 surface = normalize(vec3(slope.x, 1.0, slope.y));
  vec3 mirrored = reflect(toPoint, surface);
  mirrored.y = abs(mirrored.y);
  // From a low angle, water reflects more.
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(-toPoint, surface), 0.0), 5.0);
  // Rough ground under a thin film scatters most of it.
  float share = fresnel * mix(0.35, 1.0, ground.puddle) * film * (1.0 - ground.snow);
  return mix(light, reflection(mirrored, place), min(share, 0.9));
}
