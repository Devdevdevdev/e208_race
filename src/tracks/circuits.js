import { generateCircuit } from './CircuitGenerator.js';

/**
 * The circuits of the game: options of generateCircuit(). The same seed always gives the same track, so
 * they are only made when they are needed. `car` is the one that suits them, see vehicles/CircuitCars.js.
 */
export const CIRCUITS = {
  'pinewood-ring': {
    name: 'Pinewood Ring',
    car: 'tcr',
    options: {
      circuitType: 'permanent',
      trackLength: 4,
      flowType: 'flowing',
      theme: 'pine_forest',
      seed: 1,
    },
  },
  'birch-park': {
    name: 'Birch Park',
    car: 'cup',
    options: {
      circuitType: 'club',
      trackLength: 2.4,
      facilities: 'national',
      theme: 'mixed_woods',
      seed: 1,
    },
  },
  'harbour-streets': {
    name: 'Harbour Streets',
    car: 'tcr',
    options: {
      circuitType: 'street',
      trackLength: 3,
      timeOfDay: 'night',
      theme: 'mixed_woods',
      seed: 2,
    },
  },
  'cedar-speedway': {
    name: 'Cedar Speedway',
    car: 'timeAttack',
    options: { circuitType: 'oval', trackLength: 3, theme: 'mixed_woods', seed: 1 },
  },
  'granite-cross': {
    name: 'Granite Cross',
    car: 'cup',
    options: { circuitType: 'rallycross', trackLength: 1.2, theme: 'boreal', seed: 2 },
  },
  'grand-forest': {
    name: 'Grand Forest Circuit',
    car: 'timeAttack',
    options: {
      circuitType: 'permanent',
      trackLength: 5.4,
      flowType: 'high-speed',
      theme: 'pine_forest',
      seed: 3,
    },
  },
  'lagoon-city': {
    name: 'Lagoon City',
    car: 'rgt',
    options: {
      circuitType: 'street',
      trackLength: 3.5,
      timeOfDay: 'dusk',
      theme: 'tropical',
      seed: 5,
    },
  },
  'heather-hills': {
    name: 'Heather Hills',
    car: 'rgt',
    options: {
      circuitType: 'permanent',
      trackLength: 4.4,
      flowType: 'stop-go',
      theme: 'mixed_woods',
      seed: 4,
    },
  },
  'monsoon-raceway': {
    name: 'Monsoon Raceway',
    car: 'tcr',
    options: {
      circuitType: 'permanent',
      trackLength: 4,
      weather: 'rain',
      theme: 'tropical',
      seed: 5,
    },
  },
  'larch-short': {
    name: 'Larch Short Circuit',
    car: 'cup',
    options: {
      circuitType: 'club',
      trackLength: 2,
      flowType: 'stop-go',
      cornerDensity: 'high',
      theme: 'boreal',
      seed: 3,
    },
  },
};

const made = new Map();

/** One of CIRCUITS as a track file. `changes` are other options, for the weather and the time of day. */
export function getCircuit(id, changes = {}) {
  const key = JSON.stringify([id, changes]);
  if (!made.has(key)) {
    const { name, options } = CIRCUITS[id];
    made.set(key, { ...generateCircuit({ ...options, ...changes }), name });
  }
  return made.get(key);
}
