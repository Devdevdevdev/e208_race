// How sunlight scatters in the air: the color of a clear sky. The same as rendering/scattering.js.
// Distances are in kilometres.

const float GROUND_RADIUS = 6371.0;
const float AIR_RADIUS = 6471.0;
const vec3 RAYLEIGH = vec3(5.8e-3, 13.5e-3, 33.1e-3);
const vec3 OZONE = vec3(0.65e-3, 1.88e-3, 0.085e-3);
const float MIE = 4.0e-3;
const float MIE_G = 0.76;
const float AGAIN = 1.4;

/** Distance from a point inside of a sphere to its edge. */
float toSphere(vec3 from, vec3 direction, float radius) {
  float b = dot(from, direction);
  return -b + sqrt(max(b * b - dot(from, from) + radius * radius, 0.0));
}

bool hitsGround(vec3 from, vec3 direction) {
  float b = dot(from, direction);
  return b < 0.0 && b * b - dot(from, from) + GROUND_RADIUS * GROUND_RADIUS > 0.0;
}

/** How much there is of air molecules, dust and ozone. */
vec3 airDensity(vec3 place) {
  float height = length(place) - GROUND_RADIUS;
  return vec3(exp(-height / 8.0), exp(-height / 1.2), max(1.0 - abs(height - 25.0) / 15.0, 0.0));
}

vec3 throughAir(vec3 amount, float haze) {
  return exp(-(RAYLEIGH * amount.x + MIE * haze * 1.1 * amount.y + OZONE * amount.z));
}

/** Light of the sky in a direction, for a sun with a strength of 1. */
vec3 scatterLight(vec3 direction, vec3 sun, float haze) {
  const int STEPS = 24;
  const int LIGHT_STEPS = 6;
  vec3 eye = vec3(0.0, GROUND_RADIUS + 0.1, 0.0);
  float reach = toSphere(eye, direction, AIR_RADIUS);
  vec3 passed = vec3(0.0);
  vec3 rayleigh = vec3(0.0);
  vec3 mie = vec3(0.0);
  float before = 0.0;
  for (int i = 0; i < STEPS; i++) {
    // Short steps first: most of the air is close to the ground.
    float share = (float(i) + 1.0) / float(STEPS);
    float after = reach * share * share;
    float size = after - before;
    vec3 place = eye + direction * (before + size * 0.5);
    before = after;
    vec3 amount = airDensity(place) * size;
    passed += amount;
    if (hitsGround(place, sun)) continue;
    float lightSize = toSphere(place, sun, AIR_RADIUS) / float(LIGHT_STEPS);
    vec3 lit = vec3(0.0);
    for (int j = 0; j < LIGHT_STEPS; j++) {
      lit += airDensity(place + sun * lightSize * (float(j) + 0.5)) * lightSize;
    }
    vec3 light = throughAir(passed + lit, haze);
    rayleigh += light * amount.x;
    mie += light * amount.y;
  }
  float facing = dot(direction, sun);
  float around = 3.0 / (16.0 * 3.14159265) * (1.0 + facing * facing);
  float g2 = MIE_G * MIE_G;
  float forward = 3.0 / (8.0 * 3.14159265) * (1.0 - g2) * (1.0 + facing * facing)
    / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * MIE_G * facing, 1.5));
  return (rayleigh * RAYLEIGH * around + mie * MIE * haze * forward) * AGAIN;
}
