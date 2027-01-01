// Rain on the ground, for trackSurface.glsl.

uniform sampler2D uSky;

float groundRandom(vec2 cell) {
  return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
}

float groundNoise(vec2 point) {
  vec2 cell = floor(point);
  vec2 t = fract(point);
  t = t * t * (3.0 - 2.0 * t);
  return mix(
    mix(groundRandom(cell), groundRandom(cell + vec2(1.0, 0.0)), t.x),
    mix(groundRandom(cell + vec2(0.0, 1.0)), groundRandom(cell + vec2(1.0, 1.0)), t.x),
    t.y
  );
}

/** Where water collects: 0 for just wet, 1 for a puddle. `share`: how much of it stays there. */
float puddleAt(vec2 place, float share) {
  float hollow = groundNoise(place * 0.21) * 0.62 + groundNoise(place * 0.67 + 9.0) * 0.38;
  float level = air[4].x * share;
  return smoothstep(1.0 - level * 0.46, 1.06 - level * 0.46, hollow);
}

/** Rings where drops fall: the slope of the water. */
vec2 ripples(vec2 place, float time) {
  vec2 slope = vec2(0.0);
  for (int i = 0; i < 3; i++) {
    vec2 point = place * (2.6 + float(i) * 0.7) + float(i) * 5.3;
    vec2 cell = floor(point);
    float seed = groundRandom(cell + float(i) * 17.0);
    float age = fract(time * (1.1 + seed * 0.5) + seed * 9.0);
    vec2 center = vec2(0.3) + 0.4 * vec2(groundRandom(cell + 3.0), groundRandom(cell + 8.0));
    vec2 out_ = fract(point) - center;
    float distance = length(out_);
    float ring = sin((distance - age * 0.42) * 60.0) * smoothstep(0.07, 0.0, abs(distance - age * 0.42));
    slope += out_ / max(distance, 0.001) * ring * (1.0 - age);
  }
  return slope;
}

/** What water reflects: the sky, and the trees along the road. */
vec3 reflection(vec3 direction, vec2 place) {
  vec3 sky = readSky(uSky, direction);
  float edge = 0.3 + 0.12 * groundNoise(direction.xz * 9.0 + place * 0.03);
  vec3 trees = vec3(0.05, 0.065, 0.045) * (air[5].w + 0.03);
  return mix(trees, sky, smoothstep(edge - 0.07, edge + 0.07, direction.y));
}
