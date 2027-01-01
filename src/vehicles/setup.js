import { readSaved, writeSaved } from '@/core/storage.js';
import { clamp } from '@/utils/math.js';
import { COMPOUNDS } from '@/vehicles/TyreModel.js';

/**
 * Everything that can be adjusted on the car, by tab of the setup screen. A number goes from `min` to
 * `max` by `step`; a choice has `options`. `less` and `more` say what each direction does.
 */
export const SETUP_TABS = {
  suspension: {
    name: 'Suspension',
    fields: {
      springFront: {
        label: 'Front springs',
        unit: 'N/mm',
        min: 20,
        max: 60,
        step: 1,
        value: 32,
        less: 'front grip on rough ground',
        more: 'quick reactions on a smooth road',
      },
      springRear: {
        label: 'Rear springs',
        unit: 'N/mm',
        min: 18,
        max: 56,
        step: 1,
        value: 29,
        less: 'stable rear',
        more: 'rear that turns in more easily',
      },
      damperFront: {
        label: 'Front dampers',
        unit: 'kNs/m',
        min: 1.5,
        max: 6,
        step: 0.1,
        value: 3.2,
        less: 'soft over bumps',
        more: 'body kept in check',
      },
      damperRear: {
        label: 'Rear dampers',
        unit: 'kNs/m',
        min: 1.5,
        max: 6,
        step: 0.1,
        value: 3,
        less: 'soft over bumps',
        more: 'body kept in check',
      },
      barFront: {
        label: 'Front anti-roll bar',
        unit: 'N/mm',
        min: 0,
        max: 40,
        step: 1,
        value: 10,
        less: 'more front grip and traction',
        more: 'calmer steering',
      },
      barRear: {
        label: 'Rear anti-roll bar',
        unit: 'N/mm',
        min: 0,
        max: 40,
        step: 1,
        value: 16,
        less: 'stable rear',
        more: 'less understeer',
      },
      camberFront: {
        label: 'Front camber',
        unit: '°',
        min: -4,
        max: 0,
        step: 0.1,
        value: -1,
        less: 'grip in corners',
        more: 'grip in a straight line',
      },
      camberRear: {
        label: 'Rear camber',
        unit: '°',
        min: -4,
        max: 0,
        step: 0.1,
        value: -0.8,
        less: 'grip in corners',
        more: 'looser rear',
      },
      toeFront: {
        label: 'Front toe-in',
        unit: '°',
        min: -0.5,
        max: 0.5,
        step: 0.05,
        value: -0.1,
        less: 'sharper turn-in',
        more: 'steadier in a straight line',
      },
      toeRear: {
        label: 'Rear toe-in',
        unit: '°',
        min: -0.5,
        max: 0.5,
        step: 0.05,
        value: 0.15,
        less: 'rear that helps to turn',
        more: 'stable rear',
      },
      rideHeight: {
        label: 'Ride height',
        unit: 'mm',
        min: 110,
        max: 210,
        step: 5,
        value: 160,
        less: 'less roll, but hits its bump stops',
        more: 'room for bumps and jumps, more roll',
      },
    },
  },
  drivetrain: {
    name: 'Drivetrain',
    fields: {
      finalDrive: {
        label: 'Reduction gear',
        unit: ': 1',
        min: 8.6,
        max: 13,
        step: 0.1,
        value: 10.4,
        less: 'higher top speed',
        more: 'stronger acceleration',
      },
      regen: {
        label: 'Regenerative braking',
        unit: '%',
        min: 0,
        max: 100,
        step: 5,
        value: 45,
        less: 'the car coasts',
        more: 'lifting off slows it and helps it turn',
      },
      vectoring: {
        label: 'Torque vectoring',
        unit: '%',
        min: 0,
        max: 100,
        step: 5,
        value: 60,
        less: 'pushes wide under power',
        more: 'the inside brake pulls it into corners',
      },
      traction: {
        label: 'Traction control',
        unit: '%',
        min: 0,
        max: 100,
        step: 5,
        value: 70,
        less: 'more wheelspin',
        more: 'less wheelspin',
      },
    },
  },
  aero: {
    name: 'Aero',
    fields: {
      splitter: {
        label: 'Front splitter',
        unit: '',
        min: 0,
        max: 10,
        step: 1,
        value: 5,
        less: 'less drag',
        more: 'front grip at speed',
      },
      spoiler: {
        label: 'Rear spoiler',
        unit: '',
        min: 0,
        max: 10,
        step: 1,
        value: 5,
        less: 'less drag',
        more: 'rear grip at speed',
      },
      activeSpoiler: {
        label: 'Active spoiler',
        value: 'off',
        options: { off: 'Fixed', on: 'Opens on straights' },
        help: 'Less drag at full throttle in a straight line. Not allowed in championships.',
      },
    },
  },
  tyres: {
    name: 'Tyres',
    fields: {
      compound: {
        label: 'Compound',
        value: 'medium',
        options: Object.fromEntries(Object.entries(COMPOUNDS).map(([id, { name }]) => [id, name])),
        help: 'Soft grips sooner and wears faster. Hard needs heat, and likes asphalt.',
      },
      pressureFront: {
        label: 'Front pressure, cold',
        unit: 'bar',
        min: 1.3,
        max: 2.6,
        step: 0.05,
        value: 1.7,
        less: 'better on mud and gravel',
        more: 'better on asphalt',
      },
      pressureRear: {
        label: 'Rear pressure, cold',
        unit: 'bar',
        min: 1.3,
        max: 2.6,
        step: 0.05,
        value: 1.7,
        less: 'better on mud and gravel',
        more: 'better on asphalt',
      },
    },
  },
  brakes: {
    name: 'Brakes',
    fields: {
      brakeBias: {
        label: 'Front share',
        unit: '%',
        min: 45,
        max: 80,
        step: 1,
        value: 64,
        less: 'the rear helps to turn in',
        more: 'stable under braking',
      },
      brakePressure: {
        label: 'Brake pressure',
        unit: '%',
        min: 60,
        max: 130,
        step: 5,
        value: 100,
        less: 'gentle pedal',
        more: 'strong pedal',
      },
      abs: {
        label: 'Anti-lock brakes',
        value: 'on',
        options: { on: 'On', off: 'Off' },
        help: 'Without them, the wheels lock when you brake too hard.',
      },
    },
  },
};

export const SETUP_FIELDS = Object.assign(
  {},
  ...Object.values(SETUP_TABS).map(({ fields }) => fields),
);

export const DEFAULT_SETUP = Object.fromEntries(
  Object.entries(SETUP_FIELDS).map(([id, { value }]) => [id, value]),
);

/** Places to start from. */
export const PRESETS = {
  standard: { name: 'All-round', setup: DEFAULT_SETUP },
  asphalt: {
    name: 'Asphalt',
    setup: {
      ...DEFAULT_SETUP,
      springFront: 46,
      springRear: 44,
      damperFront: 4.2,
      damperRear: 4,
      barFront: 18,
      barRear: 28,
      rideHeight: 125,
      camberFront: -1.4,
      camberRear: -1.2,
      splitter: 7,
      spoiler: 7,
      compound: 'hard',
      pressureFront: 1.75,
      pressureRear: 1.8,
    },
  },
  gravel: {
    name: 'Gravel and jumps',
    setup: {
      ...DEFAULT_SETUP,
      springFront: 28,
      springRear: 26,
      barFront: 6,
      barRear: 14,
      rideHeight: 185,
      camberFront: -0.5,
      camberRear: -0.5,
      pressureFront: 1.55,
      pressureRear: 1.6,
      brakeBias: 61,
    },
  },
  slippery: {
    name: 'Mud and snow',
    setup: {
      ...DEFAULT_SETUP,
      springFront: 24,
      springRear: 24,
      damperFront: 2.6,
      damperRear: 2.5,
      barFront: 2,
      barRear: 12,
      rideHeight: 185,
      camberFront: -0.3,
      camberRear: -0.3,
      regen: 30,
      traction: 80,
      compound: 'soft',
      pressureFront: 1.4,
      pressureRear: 1.45,
      brakeBias: 60,
    },
  },
};

const countSteps = ({ options, min, max, step }) =>
  options ? Object.keys(options).length : Math.round((max - min) / step) + 1;

/** Number of the step that a value is at. */
const toStep = (field, value) => {
  if (field.options) return Math.max(Object.keys(field.options).indexOf(value), 0);
  return Math.round((clamp(value, field.min, field.max) - field.min) / field.step);
};

const fromStep = (field, step) => {
  if (field.options) return Object.keys(field.options)[step];
  // Without the noise of binary fractions.
  return Math.round((field.min + step * field.step) * 1000) / 1000;
};

/**
 * What can be adjusted on a type of car: `tabs`, all their `fields`, `defaults`, `presets`, the `key` of its
 * saved setups, and the first letter of its share codes, which has to change when the fields do.
 */
export const RALLY_KIND = {
  tabs: SETUP_TABS,
  fields: SETUP_FIELDS,
  defaults: DEFAULT_SETUP,
  presets: PRESETS,
  key: 'setups',
  version: 'E',
};

/** A setup with only valid values, whatever is given. */
export function cleanSetup(setup, { fields, defaults } = RALLY_KIND) {
  return Object.fromEntries(
    Object.entries(fields).map(([id, field]) => {
      const value = setup?.[id];
      const isKnown = field.options ? Object.hasOwn(field.options, value) : Number.isFinite(value);
      return [id, isKnown ? fromStep(field, toStep(field, value)) : defaults[id]];
    }),
  );
}

export const isSameSetup = (a, b, { fields } = RALLY_KIND) =>
  Object.keys(fields).every((id) => a[id] === b[id]);

export const formatField = ({ options, unit, step }, value) => {
  if (options) return options[value];
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return `${value.toFixed(digits).replace('-', '−')}${unit === '°' ? '' : ' '}${unit}`.trim();
};

/** Letters and digits that can't be mistaken for one another. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const BASE = BigInt(ALPHABET.length);
/** A prime number: the remainder tells most typing mistakes. */
const CHECK = 32749n;

/** A short text that holds a setup, to send to someone. */
export function encodeSetup(setup, { fields, version } = RALLY_KIND) {
  let number = 0n;
  for (const [id, field] of Object.entries(fields)) {
    number = number * BigInt(countSteps(field)) + BigInt(toStep(field, setup[id]));
  }
  number = number * CHECK + (number % CHECK);
  let text = '';
  for (; number > 0n; number /= BASE) text = ALPHABET[Number(number % BASE)] + text;
  return (version + text).replace(/.{5}(?=.)/g, '$&-');
}

/** The setup in a code, or null if it isn't one. */
export function decodeSetup(code, { fields, version } = RALLY_KIND) {
  const text = code.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (text.length < 2 || text.length > 80 || text[0] !== version) return null;
  let number = 0n;
  for (const letter of text.slice(1)) {
    const digit = ALPHABET.indexOf(letter);
    if (digit < 0) return null;
    number = number * BASE + BigInt(digit);
  }
  const check = number % CHECK;
  number /= CHECK;
  if (number % CHECK !== check) return null;
  const setup = {};
  for (const [id, field] of Object.entries(fields).reverse()) {
    const count = BigInt(countSteps(field));
    setup[id] = fromStep(field, Number(number % count));
    number /= count;
  }
  return number === 0n ? setup : null;
}

/** Most setups with a name. */
export const MAX_SAVED = 12;

/** The setup in use and those that the player named, kept in the browser. */
export class SetupStore {
  /** Of the player's car. */
  current;
  /** [{ name, setup }] */
  saved;
  /** See RALLY_KIND. */
  kind;

  constructor(kind = RALLY_KIND) {
    this.kind = kind;
    const data = readSaved(kind.key);
    this.current = cleanSetup(data?.current, kind);
    this.saved = (Array.isArray(data?.saved) ? data.saved : [])
      .filter((entry) => typeof entry?.name === 'string')
      .slice(0, MAX_SAVED)
      .map(({ name, setup }) => ({ name, setup: cleanSetup(setup, kind) }));
  }

  use(setup) {
    this.current = cleanSetup(setup, this.kind);
    this.#write();
  }

  /** Replaces the one with the same name. Returns false if there are too many. */
  save(name, setup) {
    const others = this.saved.filter((entry) => entry.name !== name);
    if (others.length >= MAX_SAVED) return false;
    this.saved = [...others, { name, setup: cleanSetup(setup, this.kind) }];
    this.#write();
    return true;
  }

  remove(name) {
    this.saved = this.saved.filter((entry) => entry.name !== name);
    this.#write();
  }

  #write() {
    writeSaved(this.kind.key, { current: this.current, saved: this.saved });
  }
}
