import { EVENTS } from '@/core/events.js';
import { readSaved, writeSaved } from '@/core/storage.js';
import { CAR_COLORS } from '@/vehicles/CarColorSystem.js';

const KEY = 'settings';

/**
 * What the player can choose: [value, text]. Until they do, it is what `getDefault` returns, or else
 * the first one.
 */
export const SETTINGS = {
  volume: {
    label: 'Sound',
    options: [
      [1, 'normal'],
      [0.5, 'quiet'],
      [0, 'off'],
      [1.6, 'loud'],
    ],
  },
  music: {
    label: 'Music',
    options: [
      [1, 'normal'],
      [0.5, 'quiet'],
      [0, 'off'],
    ],
  },
  coDriver: {
    label: 'Co-driver',
    options: [
      ['voice', 'voice and text'],
      ['text', 'text only'],
      ['off', 'off'],
    ],
  },
  paint: {
    label: 'Color of your car',
    options: Object.entries(CAR_COLORS).map(([id, { name }]) => [id, name]),
  },
  season: {
    label: 'Season',
    options: [
      ['auto', 'as planned'],
      ['spring', 'spring'],
      ['summer', 'summer'],
      ['autumn', 'autumn'],
      ['winter', 'winter'],
    ],
  },
  forest: {
    label: 'Forest',
    options: [
      ['full', 'full detail'],
      ['light', 'lighter, for slower computers'],
    ],
  },
  lighting: {
    label: 'Lighting',
    options: [
      ['full', 'full detail'],
      ['light', 'lighter, for slower computers'],
    ],
  },
  time: {
    label: 'Time of day',
    options: [
      ['natural', 'goes by during the race'],
      ['fast', 'a whole day in a few minutes'],
      ['still', 'stands still'],
    ],
  },
  weather: {
    label: 'Weather',
    options: [
      ['planned', 'as planned'],
      ['changing', 'changes during single races'],
    ],
  },
  effects: {
    label: 'Screen effects',
    options: [
      ['full', 'full'],
      ['reduced', 'no blur or shake'],
    ],
    // As set in the preferences of the computer.
    getDefault: () =>
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full',
  },
  opponents: {
    label: 'Opponents',
    options: [
      ['normal', 'normal'],
      ['easier', 'easier'],
      ['harder', 'harder'],
    ],
  },
  telemetry: {
    label: 'Telemetry (T while driving)',
    options: [
      ['tyres', 'tyres'],
      ['full', 'everything'],
      ['off', 'off'],
    ],
  },
  ghost: {
    label: 'Ghost of your best lap',
    options: [
      [true, 'shown'],
      [false, 'hidden'],
    ],
  },
};

/** The player's choices, kept from one visit to the next. */
export class Settings {
  #values = {};
  #events;

  constructor(events) {
    this.#events = events;
    const saved = readSaved(KEY);
    for (const [name, { options, getDefault }] of Object.entries(SETTINGS)) {
      const isKnown = options.some(([value]) => value === saved?.[name]);
      this.#values[name] = isKnown ? saved[name] : (getDefault?.() ?? options[0][0]);
    }
  }

  get(name) {
    return this.#values[name];
  }

  set(name, value) {
    this.#values[name] = value;
    writeSaved(KEY, this.#values);
    this.#events.emit(EVENTS.SETTING_CHANGED, { name, value });
  }
}
