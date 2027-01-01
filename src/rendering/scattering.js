/**
 * How sunlight scatters in the air, to know the color of the light on a stage. The graphics card does
 * the same for the picture of the sky, see shaders/scattering.glsl. Distances are in kilometres, and
 * colors are lists of red, green and blue.
 */
const GROUND = 6371;
const AIR = 6471;
const RAYLEIGH = [5.8e-3, 13.5e-3, 33.1e-3];
const OZONE = [0.65e-3, 1.88e-3, 0.085e-3];
const MIE = 4e-3;
const MIE_G = 0.76;
const STEPS = 14;
const LIGHT_STEPS = 5;

/** Light that is scattered more than once is not worked out: the sky gets this much brighter from it. */
const AGAIN = 1.4;

const COLORS = [0, 1, 2];

/** From a point at `height` above the ground, in a direction that goes up by `rise` (-1 to 1). */
const toEdge = (radius, rise) => {
  const b = radius * rise;
  return -b + Math.sqrt(Math.max(b * b - radius * radius + AIR * AIR, 0));
};
const hitsGround = (radius, rise) =>
  rise < 0 && (radius * rise) ** 2 - radius * radius + GROUND * GROUND > 0;

/** Adds what a piece of the way goes through: air molecules, dust and ozone. */
const addAir = (total, radius, length) => {
  const height = radius - GROUND;
  total[0] += Math.exp(-height / 8) * length;
  total[1] += Math.exp(-height / 1.2) * length;
  total[2] += Math.max(1 - Math.abs(height - 25) / 15, 0) * length;
};

const through = (amount, haze) =>
  COLORS.map((i) =>
    Math.exp(-(RAYLEIGH[i] * amount[0] + MIE * haze * 1.1 * amount[1] + OZONE[i] * amount[2])),
  );

/** Share of the light that comes straight from a sun at this height (its y, from -1 to 1). */
export function getSunlight(rise, haze) {
  const start = GROUND + 0.1;
  if (hitsGround(start, rise)) return [0, 0, 0];
  const amount = [0, 0, 0];
  const reach = toEdge(start, rise);
  let before = 0;
  for (let i = 1; i <= 24; i += 1) {
    const after = reach * (i / 24) ** 2;
    const middle = (before + after) / 2;
    const radius = Math.sqrt(start * start + middle * middle + 2 * start * middle * rise);
    addAir(amount, radius, after - before);
    before = after;
  }
  return through(amount, haze);
}

/** Light of the sky in a direction, for a sun with a strength of 1. Both are { x, y, z }. */
export function getSkyColor(direction, sun, haze) {
  const reach = toEdge(GROUND + 0.1, direction.y);
  const facing = direction.x * sun.x + direction.y * sun.y + direction.z * sun.z;
  const passed = [0, 0, 0];
  const rayleigh = [0, 0, 0];
  const mie = [0, 0, 0];
  let before = 0;
  for (let i = 1; i <= STEPS; i += 1) {
    const after = reach * (i / STEPS) ** 2;
    const size = after - before;
    const middle = before + size / 2;
    before = after;
    const [x, z] = [direction.x * middle, direction.z * middle];
    const y = GROUND + 0.1 + direction.y * middle;
    const radius = Math.hypot(x, y, z);
    const amount = [0, 0, 0];
    addAir(amount, radius, size);
    COLORS.forEach((j) => (passed[j] += amount[j]));
    const rise = (x * sun.x + y * sun.y + z * sun.z) / radius;
    if (hitsGround(radius, rise)) continue;
    const lit = [...passed];
    const length = toEdge(radius, rise) / LIGHT_STEPS;
    for (let j = 0; j < LIGHT_STEPS; j += 1) {
      const way = length * (j + 0.5);
      addAir(lit, Math.sqrt(radius ** 2 + way ** 2 + 2 * radius * way * rise), length);
    }
    const light = through(lit, haze);
    COLORS.forEach((j) => {
      rayleigh[j] += light[j] * amount[0];
      mie[j] += light[j] * amount[1];
    });
  }
  const around = (3 / (16 * Math.PI)) * (1 + facing ** 2);
  const g2 = MIE_G ** 2;
  const forward =
    ((3 / (8 * Math.PI)) * (1 - g2) * (1 + facing ** 2)) /
    ((2 + g2) * (1 + g2 - 2 * MIE_G * facing) ** 1.5);
  return COLORS.map(
    (i) => (rayleigh[i] * RAYLEIGH[i] * around + mie[i] * MIE * haze * forward) * AGAIN,
  );
}
