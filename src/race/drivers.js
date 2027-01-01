import { lerp } from '@/utils/math.js';

/**
 * Opponents. `paint` is the color of their car, see vehicles/CarColorSystem.js. `talent` places a driver between the worst and the best of a race; the rest is their
 * style, see DEFAULT_PROFILE in entities/AICar.js.
 */
const DRIVERS = [
  {
    name: 'Aino',
    paint: 'elixirRed',
    number: 7,
    talent: 1,
    aggression: 0.55,
    consistency: 0.95,
    surface: 0.95,
  },
  {
    name: 'Bruno',
    paint: 'gtiYellow',
    number: 21,
    talent: 0.85,
    aggression: 0.9,
    consistency: 0.65,
    surface: 0.7,
  },
  {
    name: 'Celia',
    paint: 'pearlWhite',
    number: 4,
    talent: 0.75,
    aggression: 0.45,
    consistency: 1,
    surface: 0.8,
  },
  {
    name: 'Dario',
    paint: 'neraBlack',
    number: 66,
    talent: 0.6,
    aggression: 0.75,
    consistency: 0.8,
    surface: 0.55,
  },
  {
    name: 'Edda',
    paint: 'seleniumGrey',
    number: 12,
    talent: 0.5,
    aggression: 0.35,
    consistency: 0.9,
    surface: 0.9,
  },
  {
    name: 'Felix',
    paint: 'orangeQuartz',
    number: 38,
    talent: 0.35,
    aggression: 0.85,
    consistency: 0.6,
    surface: 0.6,
  },
  {
    name: 'Greta',
    paint: 'forestGreen',
    number: 9,
    talent: 0.2,
    aggression: 0.5,
    consistency: 0.75,
    surface: 0.75,
  },
  {
    name: 'Ines',
    paint: 'magneticBlue',
    number: 15,
    talent: 0.65,
    aggression: 0.6,
    consistency: 0.85,
    surface: 0.85,
  },
  {
    name: 'Hugo',
    paint: 'heatherPurple',
    number: 52,
    talent: 0,
    aggression: 0.3,
    consistency: 0.7,
    surface: 0.5,
  },
];

/** More drivers, who only race on circuits: there is room for up to twenty cars there. */
const CIRCUIT_DRIVERS = [
  ['Jonas', 'neraBlack', 3, 0.95, 0.7, 0.85],
  ['Mira', 'gtiYellow', 88, 0.9, 0.5, 0.95],
  ['Pablo', 'elixirRed', 23, 0.8, 0.95, 0.6],
  ['Katja', 'magneticBlue', 11, 0.7, 0.4, 0.9],
  ['Sven', 'seleniumGrey', 44, 0.55, 0.65, 0.75],
  ['Luca', 'orangeQuartz', 31, 0.45, 0.8, 0.7],
  ['Olga', 'forestGreen', 17, 0.4, 0.45, 0.9],
  ['Nils', 'heatherPurple', 5, 0.3, 0.55, 0.65],
  ['Rosa', 'pearlWhite', 77, 0.15, 0.6, 0.8],
  ['Tilda', 'gtiYellow', 99, 0.05, 0.35, 0.7],
].map(([name, paint, number, talent, aggression, consistency]) => ({
  name,
  paint,
  number,
  talent,
  aggression,
  consistency,
  surface: 0.75,
}));

/** Skill of the worst and the best driver, by difficulty of the track. */
const SKILLS = {
  easy: [0.5, 0.68],
  medium: [0.58, 0.8],
  hard: [0.68, 0.92],
  expert: [0.8, 1],
};

/** How the "opponents" setting changes their skill. */
const LEVELS = { easier: -0.12, normal: 0, harder: 0.08 };

export const MAX_OPPONENTS = DRIVERS.length;

/** What an AICar needs for each driver. `skills` are those of the worst and the best. */
const prepare = (drivers, [worst, best], level) =>
  drivers.map(({ name, paint, number, talent, aggression, consistency, surface }) => ({
    name,
    paint,
    livery: { number, seed: number },
    profile: {
      skill: lerp(worst, best, talent) + LEVELS[level],
      aggression,
      consistency,
      surfaceAdaptation: surface,
    },
  }));

/** Picks opponents at random: [{ name, paint, livery, profile }]. `level` is a key of LEVELS. */
export function pickOpponents(count, difficulty, level = 'normal') {
  const pool = [...DRIVERS];
  while (pool.length > count) pool.splice(Math.floor(Math.random() * pool.length), 1);
  return prepare(pool, SKILLS[difficulty], level);
}

/** Every driver, for a championship: they are the same at each event. */
export const getRivals = (skills, level = 'normal') => prepare(DRIVERS, skills, level);

/** The first `count` drivers of a race on a circuit. */
export function getCircuitRivals(count, skills, level = 'normal') {
  return prepare([...DRIVERS, ...CIRCUIT_DRIVERS].slice(0, count), skills, level);
}
export const MAX_CIRCUIT_RIVALS = DRIVERS.length + CIRCUIT_DRIVERS.length;
