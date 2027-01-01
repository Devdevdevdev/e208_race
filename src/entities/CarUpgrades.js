import { DEFAULT_CAR } from '@/entities/Car.js';

export const MAX_LEVEL = 3;

const percent = (share) => `${share > 0 ? '+' : '−'}${Math.abs(Math.round(share * 100))}%`;

const MOTOR = { speed: [0.04, 0.08, 0.12], torque: [0.1, 0.2, 0.3] };
/** Extra grip on each surface. The better tyres are good on more of them. */
const TYRES = [
  { dirt: 0.06, gravel: 0.06 },
  { dirt: 0.08, gravel: 0.08, mud: 0.12, grass: 0.12, water: 0.12 },
  { dirt: 0.11, gravel: 0.11, mud: 0.16, grass: 0.16, water: 0.16, asphalt: 0.08 },
];
const SUSPENSION = {
  bars: [0.15, 0.3, 0.45],
  steering: [0.12, 0.24, 0.36],
  grip: [0.01, 0.02, 0.03],
  rearGrip: [0.01, 0.02, 0.03],
};
const BRAKES = { force: [0.12, 0.24, 0.36], bite: [0.06, 0.12, 0.18] };
const DIFFERENTIAL = { traction: [0.05, 0.1, 0.15], vectoring: [0.2, 0.4, 0.6] };
const WEIGHT = { mass: [0.05, 0.1, 0.14], rearGrip: [0.012, 0.024, 0.036] };

/**
 * Parts of the car that can be improved, from level 0 (standard) to MAX_LEVEL.
 * - prices: of each level
 * - effects: what each level says it does, compared with the standard car
 * - apply: changes a car's configuration. `i` is the level minus one
 */
export const UPGRADES = {
  engine: {
    name: 'Motor',
    prices: [4000, 9000, 18000],
    effects: MOTOR.speed.map(
      (speed, i) => `top speed ${percent(speed)}, torque ${percent(MOTOR.torque[i])}`,
    ),
    apply(config, i) {
      config.motorSpeed *= 1 + MOTOR.speed[i];
      config.motorTorque *= 1 + MOTOR.torque[i];
    },
  },
  tyres: {
    name: 'Tyres',
    prices: [5000, 11000, 22000],
    effects: TYRES.map(({ gravel, mud, asphalt }) =>
      [
        `grip ${percent(gravel)} on dirt and gravel`,
        mud && `${percent(mud)} on mud and grass`,
        asphalt && `${percent(asphalt)} on asphalt`,
      ]
        .filter(Boolean)
        .join(', '),
    ),
    apply(config, i) {
      for (const [surface, extra] of Object.entries(TYRES[i])) {
        config.surfaceGrip[surface] = (config.surfaceGrip[surface] ?? 1) * (1 + extra);
      }
    },
  },
  suspension: {
    name: 'Suspension',
    prices: [3000, 6500, 13000],
    effects: SUSPENSION.bars.map(
      (bars, i) =>
        `stiffer against roll ${percent(bars)}, steering ${percent(SUSPENSION.steering[i])}, more stable`,
    ),
    apply(config, i) {
      config.barStiffness *= 1 + SUSPENSION.bars[i];
      config.steerSpeed *= 1 + SUSPENSION.steering[i];
      // The wheels stay on the ground better.
      config.tyreGrip *= 1 + SUSPENSION.grip[i];
      config.rearGrip *= 1 + SUSPENSION.rearGrip[i];
    },
  },
  brakes: {
    name: 'Brakes',
    prices: [2500, 5500, 11000],
    effects: BRAKES.bite.map((bite) => `stopping distance ${percent(1 / (1 + bite) - 1)}`),
    apply(config, i) {
      config.brakeForce *= 1 + BRAKES.force[i];
      config.brakeBite *= 1 + BRAKES.bite[i];
    },
  },
  differential: {
    name: 'Torque vectoring',
    prices: [2500, 5500, 11000],
    effects: DIFFERENTIAL.traction.map(
      (traction, i) =>
        `traction ${percent(traction)}, turns under power ${percent(DIFFERENTIAL.vectoring[i])}`,
    ),
    apply(config, i) {
      config.traction *= 1 + DIFFERENTIAL.traction[i];
      config.vectoring *= 1 + DIFFERENTIAL.vectoring[i];
    },
  },
  weight: {
    name: 'Weight reduction',
    prices: [3500, 7500, 15000],
    effects: WEIGHT.mass.map(
      (mass) =>
        `weight ${percent(-mass)}, acceleration ${percent(1 / (1 - mass) - 1)}, less stable`,
    ),
    apply(config, i) {
      config.mass *= 1 - WEIGHT.mass[i];
      config.rearGrip *= 1 - WEIGHT.rearGrip[i];
    },
  },
};

/** Configuration of a car, for `new Car({ config })`. `levels` is { [id of an upgrade]: level }. */
export function createCarConfig(levels = {}) {
  const config = { ...DEFAULT_CAR, surfaceGrip: { ...DEFAULT_CAR.surfaceGrip } };
  for (const [id, { apply }] of Object.entries(UPGRADES)) {
    const level = levels[id] ?? 0;
    if (level > 0) apply(config, level - 1);
  }
  return config;
}

/** The same level for every part, e.g. for the opponents. */
export const createLevels = (level) =>
  Object.fromEntries(Object.keys(UPGRADES).map((id) => [id, level]));
