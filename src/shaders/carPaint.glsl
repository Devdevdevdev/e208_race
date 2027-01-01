// Paint of a car, for a MeshPhysicalMaterial, see vehicles/CarColorSystem.js: a color with flakes of
// aluminium, under a layer of varnish.
#include "lygia/generative/fbm.glsl"
#include "lygia/generative/random.glsl"
#include "lygia/lighting/common/ggx.glsl"
#include "lygia/lighting/common/kelemen.glsl"
#include "lygia/lighting/fresnel.glsl"

// Flakes per metre, and share of the paint that they cover (0-1).
uniform float flakeScale;
uniform float flakeAmount;

/** Slope of the varnish: never quite flat, like the skin of an orange. `place` is in metres. */
vec2 varnishSlope(vec2 place) {
  vec2 point = place * 42.0;
  const float STEP = 0.35;
  float height = snoise(point);
  return vec2(snoise(point + vec2(STEP, 0.0)) - height, snoise(point + vec2(0.0, STEP)) - height);
}

/** Large and soft differences in the color of the base. */
float paintDepth(vec2 place) {
  return fbm(place * 1.7);
}

/**
 * Light that the flakes send to the eye. Each one is a tiny mirror with a tilt of its own: it sparkles when it
 * is just between the eye and the light. `size`: metres for each pixel. Far away, they even out.
 */
vec3 sparkle(vec2 place, float size, vec3 normal, vec3 tangent, vec3 view, vec3 light, vec3 tint) {
  vec3 result = vec3(0.0);
  vec3 middle = normalize(view + light);
  float facing = max(dot(normal, light), 0.0);
  float visible = facing * flakeAmount;
  if (visible <= 0.0) return result;
  vec3 side = normalize(cross(normal, tangent));
  float LoH = max(dot(light, middle), 0.1);
  for (int i = 0; i < 2; i++) {
    float scale = flakeScale * (i == 0 ? 1.0 : 0.47);
    vec2 cell = floor(place * scale + float(i) * 19.0);
    float detail = 1.0 - smoothstep(0.35, 1.3, size * scale);
    if (detail <= 0.0) continue;
    vec2 tilt = (random2(cell) - 0.5) * 0.75;
    vec3 flake = normalize(normal + tangent * tilt.x + side * tilt.y);
    float shine = GGX(max(dot(flake, middle), 0.0), 0.02) * kelemen(LoH);
    // Not all of them are silver.
    vec3 color = mix(tint, vec3(1.0), 0.35 + 0.4 * random(cell + 5.0));
    result += color * fresnel(vec3(0.9), LoH) * min(shine, 14.0) * detail * step(random(cell + 9.0), 0.4);
  }
  return result * visible;
}
