// From the light of the scene to the picture on the screen, see rendering/PostProcess.js. In this order:
// drops on the lens, motion blur and color fringes, depth of field, light in the air, glow, flare,
// tone mapping, colors, dark corners and grain.
#include "lygia/color/tonemap/aces.glsl"
#include "lygia/color/dither/interleavedGradientNoise.glsl"
#include "lygia/color/space/linear2gamma.glsl"
#include "lygia/color/luma.glsl"
#include "lygia/generative/random.glsl"
#define LUT_FLIP_Y
#include "lygia/color/lut.glsl"

const int TAPS = 16;
/** Longest blur, and strength of the one from the centre at full speed. Shares of the screen. */
const float MAX_BLUR = 0.045;
const float RADIAL_BLUR = 0.06;
/** Distance between red and blue in the corners. */
const float ABERRATION = 0.012;
const float LINES = 140.0;

uniform sampler2D tPicture;
uniform sampler2D tMotion;
uniform sampler2D tAir;
uniform sampler2D tBloom;
uniform sampler2D tFocus;
uniform sampler2D tLut;
uniform vec2 uSize;
uniform vec3 uSunPlace;
uniform vec3 uSunColor;
uniform float uHasFocus;
uniform float uSpeed;
uniform float uAberration;
uniform float uVignette;
uniform float uBloom;
uniform float uGrain;
uniform float uDrops;
uniform float uTime;
// Changes the patterns of dots in each frame.
uniform float uDots;
// How bright the surroundings are, from 0 to 1.
uniform float uLight;
varying vec2 vUv;
varying float vSun;

/** Streaks that rush from the centre of the screen to its edges. */
float speedLines(vec2 place, float radius) {
  // Each line has its own slice of the circle around the centre.
  float slice = (atan(place.y, place.x) / 6.2831853 + 0.5) * LINES;
  float seed = random(floor(slice) + 1.0);
  float across = 1.0 - smoothstep(0.0, 0.1 + 0.3 * seed, abs(fract(slice) - 0.5));
  float along = fract(radius * 0.7 - uTime * (1.8 + seed) + seed * 13.0);
  float streak = smoothstep(0.55, 0.95, along) * (1.0 - smoothstep(0.95, 1.0, along));
  return across * streak * smoothstep(0.5, 1.25, radius);
}

/** Drops of rain on the lens bend what is behind them. They dry up and others fall. */
vec2 lensDrops(vec2 place, float aspect) {
  vec2 bend = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 grid = vec2(aspect, 1.0) * (i == 0 ? 6.0 : 13.0);
    vec2 point = place * grid + float(i) * 3.7;
    vec2 cell = floor(point);
    float seed = random(cell + float(i) * 31.0);
    float life = uTime * (0.22 + 0.2 * seed) + seed * 17.0;
    float turn = random(cell + floor(life));
    if (turn > uDrops * 0.4) continue;
    vec2 center = vec2(0.25) + 0.5 * random2(cell + floor(life) * 7.0);
    vec2 away = (fract(point) - center) * vec2(1.0, 0.85);
    float size = 0.1 + 0.13 * seed;
    float inside = 1.0 - smoothstep(size * 0.7, size, length(away));
    bend -= away * inside * (1.0 - fract(life)) * 0.9 / grid.y;
  }
  return bend;
}

float ghost(vec2 place, vec2 center, float size, float edge) {
  float away = length(place - center) / size;
  return (1.0 - smoothstep(1.0 - edge, 1.0, away)) * (0.35 + 0.65 * away * away);
}

/** Reflections between the glasses of the lens, on the line from the sun through the middle. */
vec3 lensFlare(vec2 place, float aspect) {
  vec2 wide = vec2(aspect, 1.0);
  vec2 point = (place - 0.5) * wide;
  vec2 sun = (uSunPlace.xy - 0.5) * wide;
  vec3 flare = vec3(0.55, 0.8, 0.5) * ghost(point, -sun * 0.35, 0.05, 0.3) * 0.05;
  flare += vec3(0.9, 0.55, 0.3) * ghost(point, -sun * 0.7, 0.11, 0.2) * 0.03;
  flare += vec3(0.4, 0.5, 0.95) * ghost(point, -sun * 1.25, 0.17, 0.12) * 0.025;
  flare += vec3(0.9, 0.8, 0.6) * ghost(point, sun * 0.45, 0.025, 0.4) * 0.05;
  // A thin streak from side to side, as with the lenses of films.
  vec2 away = abs(point - sun);
  flare += vec3(0.5, 0.65, 1.0) * exp(-away.y * 160.0) * exp(-away.x * 3.2) * 0.16;
  flare += vec3(1.0) * exp(-length(point - sun) * 7.0) * 0.1;
  // Strong when the sun is in the picture, and gone when it leaves it.
  return flare * uSunColor * vSun;
}

void main() {
  float aspect = uSize.x / uSize.y;
  vec2 place = vUv;
  if (uDrops > 0.01) place += lensDrops(vUv, aspect);
  vec2 center = place * 2.0 - 1.0;
  // 1 at the middle of each side of the screen.
  float radius = length(center);

  vec3 motion = texture2D(tMotion, place).xyz;
  float isCar = step(0.5, motion.z);
  vec2 streak = motion.xy;
  streak += center * RADIAL_BLUR * uSpeed * smoothstep(0.35, 1.3, radius) * (1.0 - isCar);
  float reach = length(streak * vec2(aspect, 1.0));
  streak *= min(1.0, MAX_BLUR / max(reach, 0.0001));
  vec2 split = center * radius * radius * ABERRATION * uAberration * 0.5;

  // A different start for each pixel turns the steps between the taps into a fine grain.
  float start = ditherInterleavedGradientNoise(gl_FragCoord.xy + uDots) * 0.5 + 0.5;
  vec3 color;
  float splitPixels = length(split * uSize);
  float streakPixels = length(streak * uSize);
  if (streakPixels < 0.7 && splitPixels < 0.35) {
    color = texture2D(tPicture, place).rgb;
  } else {
    // Short streaks need fewer.
    int count = int(clamp(ceil(max(streakPixels, splitPixels * 2.0) * 0.8), 5.0, float(TAPS)));
    float isSplit = smoothstep(0.35, 1.0, splitPixels);
    vec3 sum = vec3(0.0);
    vec3 total = vec3(0.0);
    for (int i = 0; i < TAPS; i++) {
      if (i >= count) break;
      float share = (float(i) + start) / float(count) - 0.5;
      // From red (1) to blue (-1), in an order that has nothing to do with the blur.
      float hue = fract((float(i) + 0.5) * 0.7) * 2.0 - 1.0;
      vec3 weight = mix(vec3(1.0), max(vec3(hue, 1.0 - 1.6 * abs(hue), -hue), 0.0), isSplit);
      vec2 tap = place + streak * share + split * hue;
      // Cars don't leave traces on what is behind them.
      weight *= 1.0 - 0.999 * step(0.5, texture2D(tMotion, tap).z) * (1.0 - isCar);
      // Very bright points would hide everything else on their way.
      sum += min(texture2D(tPicture, tap).rgb, vec3(16.0)) * weight;
      total += weight;
    }
    color = sum / max(total, 0.0001);
  }
  if (uHasFocus > 0.5) {
    vec4 soft = texture2D(tFocus, place);
    color = mix(color, soft.rgb, soft.a);
  }

  // The picture of the air is small and grainy: average a few places around.
  vec2 pixel = 2.0 / uSize;
  float turn = start * 1.5707963;
  vec2 side = vec2(cos(turn), sin(turn)) * pixel;
  vec3 air = texture2D(tAir, place + side).rgb + texture2D(tAir, place - side).rgb
    + texture2D(tAir, place + vec2(-side.y, side.x) * 1.8).rgb
    + texture2D(tAir, place - vec2(-side.y, side.x) * 1.8).rgb;
  color += air * 0.25;
  color += texture2D(tBloom, place).rgb * uBloom;
  color += lensFlare(vUv, aspect);

  float lines = speedLines(center * vec2(aspect, 1.0) / max(aspect, 1.0), radius) * uSpeed;
  color = mix(color, vec3(0.9) * (uLight + 0.06), lines * 0.07);
  color *= 1.0 - uVignette * smoothstep(0.35, 1.45, radius);

  // The film: from any brightness to what a screen can show.
  color = linear2gamma(tonemapACES(color * EXPOSURE));
  color = lut(tLut, color);
  // More grain in the dark, where film is less sensitive.
  float grain = random(vec3(gl_FragCoord.xy * 0.713, fract(uTime * 7.31) * 100.0)) - 0.5;
  color += grain * uGrain * (1.0 - 0.7 * luma(color));
  color += (start - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}
