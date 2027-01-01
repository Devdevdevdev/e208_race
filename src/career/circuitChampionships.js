/**
 * Championships on circuits, and those that mix both. They have what the others have, see
 * race/championships.js, and:
 * - discipline: 'circuit' or 'mixed'; licence: the one it asks for, see licences.js
 * - car: id of vehicles/CircuitCars.js; isSpec: nobody can develop it; hasBalance: the winners carry
 *   more weight; cars: how many there are
 * - about: one line
 * An event on a circuit is { circuit, distance or seconds, stops, start, driverChanges, changes }:
 * - circuit: id of tracks/circuits.js; changes: other options for it; distance: km
 * - the rest: see circuit/CircuitStage.js
 */
export const CIRCUIT_CHAMPIONSHIPS = [
  {
    id: 'gtiCup',
    name: 'e-208 GTI Cup',
    about: 'the same car for everyone: only the driver counts',
    licence: 'club',
    car: 'cup',
    isSpec: true,
    cars: 10,
    skills: [0.52, 0.66],
    prize: 5000,
    bonus: 10000,
    seasons: [0.2, 1.8],
    events: [
      { circuit: 'birch-park', distance: 7 },
      { circuit: 'larch-short', distance: 7 },
      { circuit: 'granite-cross', distance: 6 },
      { circuit: 'pinewood-ring', distance: 9 },
      { circuit: 'harbour-streets', distance: 7 },
    ],
  },
  {
    id: 'gt4',
    name: 'GT4 European',
    about: 'R-GT cars, with rolling starts',
    licence: 'national',
    car: 'rgt',
    cars: 10,
    skills: [0.64, 0.78],
    prize: 9000,
    bonus: 20000,
    seasons: [0.4, 2],
    events: [
      { circuit: 'heather-hills', distance: 13, start: 'short' },
      { circuit: 'pinewood-ring', distance: 12, start: 'short' },
      { circuit: 'lagoon-city', distance: 11, start: 'short' },
      { circuit: 'monsoon-raceway', distance: 12, start: 'short' },
      { circuit: 'grand-forest', distance: 16, start: 'short' },
      { circuit: 'birch-park', distance: 12, start: 'short', changes: { timeOfDay: 'dusk' } },
    ],
  },
  {
    id: 'tcr',
    name: 'TCR Europe',
    about: 'touring cars: those who win carry more weight at the next race',
    licence: 'national',
    car: 'tcr',
    hasBalance: true,
    cars: 14,
    skills: [0.68, 0.82],
    prize: 10000,
    bonus: 22000,
    seasons: [0.4, 2.2],
    events: [
      { circuit: 'pinewood-ring', distance: 12 },
      { circuit: 'birch-park', distance: 12 },
      { circuit: 'harbour-streets', distance: 12 },
      { circuit: 'heather-hills', distance: 13, changes: { weather: 'rain' } },
      { circuit: 'larch-short', distance: 12 },
      { circuit: 'grand-forest', distance: 16 },
    ],
  },
  {
    id: 'gt3',
    name: 'GT3 Masters',
    about: 'endurance against the clock: two stops, and driver changes',
    licence: 'international',
    car: 'timeAttack',
    cars: 14,
    skills: [0.78, 0.92],
    prize: 18000,
    bonus: 45000,
    seasons: [0.5, 2.4],
    events: [
      { circuit: 'grand-forest', seconds: 720, stops: 1, start: 'lap', driverChanges: true },
      { circuit: 'heather-hills', seconds: 720, stops: 1, start: 'lap', driverChanges: true },
      { circuit: 'monsoon-raceway', seconds: 720, stops: 1, start: 'lap', driverChanges: true },
      { circuit: 'cedar-speedway', seconds: 720, stops: 1, start: 'lap', driverChanges: true },
      {
        circuit: 'pinewood-ring',
        seconds: 1200,
        stops: 2,
        start: 'lap',
        driverChanges: true,
        changes: { timeOfDay: 'night' },
      },
    ],
  },
  {
    id: 'formulaElectric',
    name: 'Formula Electric',
    about: 'electric single-seaters, mostly between the walls of a city',
    licence: 'super',
    car: 'formula',
    cars: 14,
    skills: [0.86, 1],
    prize: 25000,
    bonus: 70000,
    seasons: [0.2, 2.6],
    events: [
      { circuit: 'harbour-streets', distance: 14 },
      { circuit: 'lagoon-city', distance: 14 },
      { circuit: 'grand-forest', distance: 18, stops: 1 },
      { circuit: 'cedar-speedway', distance: 18, start: 'short' },
      { circuit: 'harbour-streets', distance: 14, changes: { weather: 'rain' } },
      { circuit: 'lagoon-city', distance: 16, stops: 1, changes: { timeOfDay: 'night' } },
    ],
  },
];

const random = (name, options) => ({ name, random: { trackLength: 'short', ...options } });

/** Rallies and circuits, one after the other. */
export const MIXED_CHAMPIONSHIPS = [
  {
    id: 'driverOfTheYear',
    name: 'Driver of the Year',
    about: 'twelve events, one after the other in the forest and on a circuit',
    licence: 'national',
    car: 'tcr',
    cars: 10,
    skills: [0.64, 0.82],
    rivalLevel: 1,
    prize: 12000,
    bonus: 50000,
    seasons: [0, 3],
    events: [
      { track: 'meadow-loop' },
      { circuit: 'birch-park', distance: 10 },
      { track: 'pine-forest-sprint' },
      { circuit: 'granite-cross', distance: 6 },
      random('Clover Trail', { difficulty: 'medium', theme: 'mixed_woods', seed: 6 }),
      { circuit: 'pinewood-ring', distance: 12 },
      { track: 'quarry-run' },
      { circuit: 'monsoon-raceway', distance: 12 },
      { track: 'muddy-hollow' },
      { circuit: 'harbour-streets', distance: 10 },
      { track: 'midnight-ridge' },
      { circuit: 'grand-forest', distance: 16, stops: 1 },
    ],
  },
];
