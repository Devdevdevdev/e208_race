// People on the seats of a grandstand, drawn on its slope. They wave more when `uCheer` goes up. Goes into a
// material of Three.js, see tracks/CircuitModel.js.
#include "lygia/generative/random.glsl"
#include "lygia/color/space/hsv2rgb.glsl"

// Metres along the stand, and up its slope.
varying vec2 vSeat;
uniform float uTime;
uniform float uCheer;

const vec2 SEAT = vec2(0.62, 0.85);

vec3 crowdColor(vec2 place) {
  vec2 seat = floor(place / SEAT);
  vec2 inside = fract(place / SEAT);
  float who = random(seat);
  vec3 plastic = mix(vec3(0.05, 0.12, 0.3), vec3(0.5, 0.5, 0.52), step(0.5, fract(seat.x / 24.0)));
  if (who > 0.8) return plastic * (0.5 + 0.5 * inside.y);

  float mood = random(seat + 7.3);
  float jump = abs(sin(uTime * (3.0 + mood * 4.0) + who * 40.0)) * (0.06 + 0.24 * uCheer);
  vec2 body = vec2(inside.x - 0.5, inside.y - jump);
  vec3 color = plastic * 0.45;
  vec3 shirt = hsv2rgb(vec3(random(seat + 1.7), 0.25 + 0.6 * mood, 0.25 + 0.6 * random(seat + 3.1)));
  if (abs(body.x) < 0.33 && body.y > 0.02 && body.y < 0.46) color = shirt;
  // Arms in the air.
  float isWaving = step(1.0 - uCheer, mood);
  if (isWaving > 0.0 && abs(abs(body.x) - 0.33) < 0.06 && body.y > 0.3 && body.y < 0.8) color = shirt * 0.9;
  vec3 skin = mix(vec3(0.62, 0.4, 0.28), vec3(0.2, 0.1, 0.06), random(seat + 5.9));
  if (length((body - vec2(0.0, 0.58)) * vec2(1.0, 1.25)) < 0.17) color = skin;

  // Too small to be drawn one by one.
  float size = max(fwidth(place.x) / SEAT.x, fwidth(place.y) / SEAT.y);
  return mix(color, mix(shirt, plastic, 0.45) * 0.55, smoothstep(0.35, 1.1, size));
}
