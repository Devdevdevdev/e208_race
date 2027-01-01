/** Levels of each skill, and experience for the first level of the driver; the next ones ask for more. */
export const MAX_SKILL = 3;
const FIRST_LEVEL = 100;
const MORE = 40;

const percent = (share, level) => `${Math.round(share * level * 100)}%`;

/**
 * What the driver can learn. The experience is the same for both disciplines.
 * - tree: where it is shown: 'rally', 'circuit' or 'both'
 * - describe(level): what it does
 * - apply(config, level): changes the configuration of the player's car, for `on` ('rally' or 'circuit')
 */
export const SKILLS = {
  looseSurfaces: {
    name: 'Loose surfaces',
    tree: 'rally',
    describe: (level) => `${percent(0.012, level)} more grip on dirt, gravel and mud`,
    on: 'rally',
    apply(config, level) {
      for (const surface of ['dirt', 'gravel', 'mud']) {
        config.surfaceGrip[surface] = (config.surfaceGrip[surface] ?? 1) * (1 + 0.012 * level);
      }
    },
  },
  leftFoot: {
    name: 'Left-foot braking',
    tree: 'rally',
    describe: (level) => `${percent(0.03, level)} stronger brakes, and a more stable car`,
    on: 'rally',
    apply(config, level) {
      config.brakeForce *= 1 + 0.03 * level;
      config.rearGrip *= 1 + 0.004 * level;
    },
  },
  tyreCare: {
    name: 'Tyre care',
    tree: 'circuit',
    describe: (level) => `tyres wear ${percent(0.06, level)} slower`,
    on: 'circuit',
    apply(config, level) {
      config.tyreWear = (config.tyreWear ?? 1) * (1 - 0.06 * level);
    },
  },
  pitDrill: {
    name: 'Pit stop training',
    tree: 'circuit',
    describe: (level) => `pit stops ${percent(0.05, level)} shorter`,
    on: 'circuit',
    apply(config, level) {
      config.pitSpeed = 1 - 0.05 * level;
    },
  },
  negotiation: {
    name: 'Negotiation',
    tree: 'both',
    describe: (level) => `${percent(0.06, level)} more prize money`,
  },
  engineering: {
    name: 'Engineering',
    tree: 'both',
    describe: (level) => `parts cost ${percent(0.06, level)} less`,
  },
};

export const PRIZE_SKILL = 0.06;
export const PRICE_SKILL = 0.06;

/** Level of the driver for an experience: { level, share } where `share` is the way to the next one. */
export function getDriverLevel(experience) {
  let level = 1;
  let left = experience;
  let needed = FIRST_LEVEL;
  while (left >= needed) {
    left -= needed;
    level += 1;
    needed += MORE;
  }
  return { level, share: left / needed };
}

/** Experience from a race, by position. */
export const getExperience = (place, count, isRetired) =>
  isRetired ? 15 : Math.round(40 + 60 * (1 - place / Math.max(count - 1, 1)));

/** Changes a configuration. `on` is 'rally' or 'circuit', and `levels` { [id]: level }. */
export function applySkills(config, on, levels) {
  for (const [id, skill] of Object.entries(SKILLS)) {
    if (skill.on === on && levels[id] > 0) skill.apply(config, levels[id]);
  }
  return config;
}
