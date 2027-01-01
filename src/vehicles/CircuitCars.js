import { DEFAULT_CAR } from '@/entities/Car.js';
import { getRoadSpeed, MOTOR_LIMIT } from '@/vehicles/ElectricDrivetrain.js';
import { CIRCUIT_TABS } from '@/vehicles/circuitSetup.js';
import { CIRCUIT_COMPOUNDS } from '@/vehicles/TyreModel.js';

const FIELDS = Object.assign({}, ...Object.values(CIRCUIT_TABS).map(({ fields }) => fields));
const DEFAULTS = Object.fromEntries(Object.entries(FIELDS).map(([id, { value }]) => [id, value]));

/** Cars with a strict balance of performance only let these be adjusted. */
const CUP_FIELDS = [
  'barFront',
  'barRear',
  'camberFront',
  'camberRear',
  'toeFront',
  'toeRear',
  'compound',
  'pressureFront',
  'pressureRear',
  'brakeBias',
  'brakePressure',
  'abs',
];

/** All of them have this. */
const CIRCUIT_CONFIG = {
  surfaceGrip: {},
  boostCapacity: 0,
  boostRecharge: 0,
  slipstreamSpeed: 0,
  selfSteer: 0.6,
  traction: 1.08,
  stability: 0.75,
  massHeight: 0.25,
  stopRoom: -0.012,
  brakeBite: 1.06,
  spinDamping: 0.75,
  fixedSpoiler: true,
};

/**
 * Cars for the circuits. They share the body of the e-208, but for the single-seater.
 * - config: what changes from DEFAULT_CAR; with DRS, the air limits the speed, not the motor; aero: multiplies the drag and the downforce of AeroModel.js
 * - setup: what they start with, over the values of circuitSetup.js; fields: those that can be adjusted
 * - stop: seconds for four tyres, or how long the crew takes to do everything
 * - wing: size of the rear wing (m): { width, height }
 */
const CARS = {
  cup: {
    name: 'e-208 GTI Cup',
    detail: 'one spec for all, limited setup',
    config: {
      mass: 1290,
      motorTorque: 330,
      tyreGrip: 1.5,
      brakeForce: 24000,
      aero: { down: 0.42, drag: 1.22 },
    },
    setup: {
      finalDrive: 8,
      splitter: 5,
      spoiler: 5,
      rideHeight: 74,
      heaveSpringFront: 0,
      heaveSpringRear: 0,
    },
    fields: CUP_FIELDS,
    stop: 13,
    wing: { width: 1.45, height: 0.2 },
  },
  rgt: {
    name: 'e-208 R-GT',
    detail: 'four-wheel drive, most of it at the back',
    config: {
      mass: 1270,
      motorTorque: 450,
      motorSpeed: 1.3,
      frontDrive: 0.3,
      vectoring: 0.6,
      stability: 0.95,
      rearGrip: 1.13,
      tyreGrip: 1.55,
      brakeForce: 29000,
      carbonBrakes: true,
      drs: true,
      aero: { down: 0.68, drag: 1.42 },
    },
    setup: { finalDrive: 7, splitter: 5, spoiler: 6 },
    stop: 12,
    wing: { width: 1.65, height: 0.34 },
  },
  tcr: {
    name: 'e-208 TCR',
    detail: 'front-wheel drive, wide body, balanced after each race',
    config: {
      mass: 1265,
      motorTorque: 490,
      motorSpeed: 1.3,
      tyreGrip: 1.6,
      traction: 1.16,
      brakeForce: 30000,
      carbonBrakes: true,
      drs: true,
      aero: { down: 0.76, drag: 1.18 },
    },
    setup: { finalDrive: 6.4, splitter: 6, spoiler: 5 },
    stop: 12,
    wing: { width: 1.75, height: 0.36 },
  },
  timeAttack: {
    name: 'e-208 Time Attack',
    detail: 'four-wheel drive, huge wings',
    config: {
      mass: 1080,
      motorTorque: 660,
      motorSpeed: 1.3,
      frontDrive: 0.4,
      tyreGrip: 1.72,
      traction: 1.12,
      brakeForce: 36000,
      carbonBrakes: true,
      drs: true,
      aero: { down: 1.3, drag: 1.42 },
    },
    setup: {
      finalDrive: 6,
      splitter: 8,
      spoiler: 8,
      springFront: 135,
      springRear: 130,
      heaveSpringFront: 45,
      heaveSpringRear: 45,
    },
    stop: 3,
    wing: { width: 1.85, height: 0.55 },
  },
  formula: {
    name: 'Volt E-01',
    detail: 'electric single-seater, open wheels',
    config: {
      shape: 'formula',
      mass: 870,
      axleDistance: 1.45,
      massOffset: -0.12,
      wheelRadius: 0.345,
      massHeight: 0.2,
      rearSuspension: 'doubleWishbone',
      motorTorque: 640,
      motorSpeed: 1.3,
      frontDrive: 0.28,
      rearGrip: 1.07,
      stability: 1,
      tyreGrip: 1.82,
      traction: 1.12,
      brakeForce: 34000,
      carbonBrakes: true,
      drs: true,
      aero: { down: 1.5, drag: 0.98 },
    },
    setup: {
      finalDrive: 5.4,
      splitter: 7,
      spoiler: 7,
      springFront: 130,
      springRear: 120,
      heaveSpringFront: 45,
      heaveSpringRear: 45,
      brakeBias: 56,
    },
    stop: 3,
  },
};

/** Differences with the setup that a car starts with. */
const PRESETS = {
  standard: { name: 'All-round', setup: {} },
  lowDrag: { name: 'Long straights', setup: { splitter: 3, spoiler: 2, rake: 8 } },
  highDownforce: {
    name: 'Tight corners',
    setup: { splitter: 9, spoiler: 9, rake: 14, brakeBias: 58 },
  },
  bumpy: {
    name: 'Streets and kerbs',
    setup: {
      rideHeight: 82,
      springFront: 85,
      springRear: 80,
      fastDamperFront: 2.4,
      fastDamperRear: 2.4,
    },
  },
  rain: {
    name: 'Rain',
    setup: {
      compound: 'wet',
      springFront: 80,
      springRear: 76,
      barFront: 14,
      barRear: 20,
      splitter: 8,
      spoiler: 9,
      brakeBias: 57,
      traction: 100,
    },
  },
};

/** What can be adjusted on a car, see RALLY_KIND in vehicles/setup.js. */
function createKind(id, { setup, fields: allowed }) {
  const defaults = { ...DEFAULTS, ...setup };
  const isAllowed = (field) => !allowed || allowed.includes(field);
  const keep = (list) => Object.fromEntries(Object.entries(list).filter(([key]) => isAllowed(key)));
  const tabs = Object.entries(CIRCUIT_TABS)
    .map(([key, tab]) => [key, { ...tab, fields: keep(tab.fields) }])
    .filter(([, { fields }]) => Object.keys(fields).length > 0);
  return {
    tabs: Object.fromEntries(tabs),
    fields: keep(FIELDS),
    defaults,
    presets: Object.fromEntries(
      Object.entries(PRESETS).map(([key, preset]) => [
        key,
        { name: preset.name, setup: { ...defaults, ...keep(preset.setup) } },
      ]),
    ),
    key: `setups:${id}`,
    version: { cup: 'C', rgt: 'G', tcr: 'T', timeAttack: 'A', formula: 'F' }[id],
  };
}

export const CIRCUIT_CARS = Object.fromEntries(
  Object.entries(CARS).map(([id, car]) => [id, { id, ...car, kind: createKind(id, car) }]),
);

/**
 * Configuration of a circuit car, for `new Car({ config })`. `setup` can only have some of the values.
 * `development` has the levels of the car's parts in a career: { power, grip, aero, weight }.
 */
export function createCircuitConfig(id, setup = {}, development = {}) {
  const { config, kind, wing } = CIRCUIT_CARS[id];
  const { power = 0, grip = 0, aero = 0, weight = 0 } = development;
  const result = { ...DEFAULT_CAR, ...CIRCUIT_CONFIG, ...config, id, wing };
  result.motorTorque *= 1 + 0.02 * power;
  result.tyreGrip *= 1 + 0.008 * grip;
  result.mass *= 1 - 0.012 * weight;
  const { down, drag } = result.aero;
  result.aero = { down: down * (1 + 0.04 * aero), drag: drag * (1 - 0.01 * aero) };
  return { ...result, setup: { ...kind.defaults, ...setup } };
}

/** Speed that a car can't reach in any gear (m/s). */
export const getGearLimit = (config) => getRoadSpeed(MOTOR_LIMIT * config.motorSpeed, config);

/** Where the cars are before a rolling start (m from the line, m between two), and their speed (m/s). */
export const ROLLING_GAPS = { from: 260, gap: 8, side: 3, speed: 22 };

export const COMPOUND_IDS = Object.keys(CIRCUIT_COMPOUNDS);
export const isSlick = (compound) => compound.startsWith('slick');
