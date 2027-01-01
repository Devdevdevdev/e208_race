/**
 * The championships, in the order they are unlocked.
 * - skills: of the worst and the best rival, see DEFAULT_PROFILE in entities/AICar.js
 * - rivalLevel: level of every part of the rivals' cars, see entities/CarUpgrades.js
 * - prize: money for winning a race; bonus: for winning the championship
 * - seasons: when the first and the last event are, from 0 (spring) to 3 (winter)
 * - events: a track of the game, { track }, or a random one with the settings of
 *   generateRandomTrack(), { name, random }. The same seed always gives the same track.
 *   `lapCount` replaces that of the track.
 */
export const CHAMPIONSHIPS = [
  {
    id: 'rookie',
    name: 'Rookie',
    skills: [0.5, 0.66],
    rivalLevel: 0,
    prize: 4000,
    bonus: 8000,
    seasons: [0, 1.4],
    events: [
      { track: 'meadow-loop' },
      {
        name: 'Birch Loop',
        random: {
          trackLength: 'short',
          difficulty: 'easy',
          theme: 'mixed_woods',
          timeOfDay: 'dusk',
          seed: 1,
        },
      },
      { track: 'pine-forest-sprint' },
      {
        name: 'Monsoon Trail',
        random: {
          trackLength: 'short',
          difficulty: 'easy',
          theme: 'tropical',
          weather: 'rain',
          seed: 4,
        },
      },
      {
        name: 'Taiga Trail',
        random: {
          trackLength: 'short',
          difficulty: 'medium',
          theme: 'boreal',
          weather: 'snow',
          seed: 1,
        },
      },
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    skills: [0.62, 0.84],
    rivalLevel: 1,
    prize: 9000,
    bonus: 18000,
    seasons: [1, 2.2],
    events: [
      { track: 'pine-forest-sprint' },
      { track: 'quarry-run' },
      {
        name: 'Maple Crossing',
        random: {
          trackLength: 'medium',
          difficulty: 'medium',
          theme: 'mixed_woods',
          weather: 'fog',
          seed: 4,
        },
      },
      { track: 'muddy-hollow' },
      {
        name: 'Jungle Run',
        random: {
          trackLength: 'short',
          difficulty: 'hard',
          theme: 'tropical',
          timeOfDay: 'night',
          seed: 3,
        },
      },
      {
        name: 'Needle Pass',
        random: {
          trackLength: 'medium',
          difficulty: 'hard',
          theme: 'pine_forest',
          weather: 'rain',
          timeOfDay: 'dusk',
          seed: 2,
        },
      },
    ],
  },
  {
    id: 'legend',
    name: 'Legend',
    skills: [0.76, 1],
    rivalLevel: 2,
    prize: 16000,
    bonus: 40000,
    seasons: [1.8, 2.9],
    events: [
      { track: 'quarry-run' },
      { track: 'midnight-ridge' },
      {
        name: 'Hazel Loop',
        random: {
          trackLength: 'short',
          difficulty: 'expert',
          theme: 'mixed_woods',
          weather: 'rain',
          seed: 3,
        },
      },
      { track: 'muddy-hollow' },
      {
        name: 'Elk Pass',
        random: {
          trackLength: 'medium',
          difficulty: 'expert',
          theme: 'boreal',
          weather: 'snow',
          timeOfDay: 'night',
          seed: 2,
        },
      },
      {
        name: 'Timber Crossing',
        random: {
          trackLength: 'medium',
          difficulty: 'hard',
          theme: 'pine_forest',
          timeOfDay: 'dusk',
          seed: 3,
        },
      },
      {
        name: 'Mango Pass',
        random: {
          trackLength: 'short',
          difficulty: 'hard',
          theme: 'tropical',
          timeOfDay: 'night',
          seed: 2,
        },
      },
      {
        name: 'Jungle Hollow',
        random: {
          trackLength: 'medium',
          difficulty: 'expert',
          theme: 'tropical',
          timeOfDay: 'dusk',
          seed: 3,
        },
      },
    ],
  },
];

/** Points for each position of a race. */
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

/** Share of the prize for each position. */
export const PRIZE_SHARES = [1, 0.8, 0.65, 0.55, 0.46, 0.38, 0.31, 0.25, 0.2, 0.15];
/** Share of the championship bonus for each final position. */
export const BONUS_SHARES = [1, 0.5, 0.25];

/** Final position needed in a championship to unlock the next one. */
export const UNLOCK_POSITION = 3;
