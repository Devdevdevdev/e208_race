import { clamp } from '@/utils/math.js';

/** Parts of a weekend, in order. Practice can be skipped. */
export const PARTS = ['practice', 'q1', 'q2', 'q3', 'race'];
export const PART_NAMES = {
  practice: 'Practice',
  q1: 'Qualifying 1',
  q2: 'Qualifying 2',
  q3: 'Qualifying 3',
  race: 'Race',
};
/** Laps in each part of qualifying: one to warm the tyres, and the others to be fast. */
export const QUALIFYING_LAPS = 3;

/** Share of the drivers who stay after Q1 and after Q2. */
const STAY = { q1: 0.7, q2: 0.4 };
/** Slower than the best time by more than this in Q1, a driver only starts with a special permission. */
const TIME_LIMIT = 1.07;
/** The track gets faster with the rubber on it: share of the time gained in each part. */
const TRACK_GAIN = 0.0035;
/** How much the laps of a driver without any consistency can differ. */
const VARIATION = 0.012;

/** Speed used to guess how long a lap takes (m/s). */
const USUAL_SPEED = 36;

/** Points of the fastest lap, for those in the first ten. */
export const FASTEST_LAP_POINT = 1;

/** Laps of a race for a length in seconds, about. */
export const guessLaps = (seconds, lapLength) =>
  Math.max(Math.round((seconds * USUAL_SPEED) / lapLength), 2);

const byTime = (a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || 0;

/**
 * A weekend on a circuit: practice, qualifying in three parts, and the race. It knows nothing about
 * driving: scenes tell it the times. `names` are all the drivers, the player's included.
 */
export class Weekend {
  /** What comes next: one of PARTS, or null after the race. */
  part = 'practice';
  /** Names in the order of the grid, complete after Q3. */
  grid = null;
  /** Best time of each rival in Q1, which the other parts start from. */
  #base = new Map();
  #left;
  /** Those who are out, the best one first. */
  #out = [];

  constructor(names) {
    this.#left = [...names];
  }

  /** Those who drive in the part of qualifying that comes next. */
  get drivers() {
    return this.#left;
  }

  /** How many stay after a part. */
  getPlaces(part = this.part, count = this.#left.length + this.#out.length) {
    if (!STAY[part]) return this.#left.length;
    return Math.max(Math.round(count * STAY[part]), 1);
  }

  skipPractice() {
    if (this.part === 'practice') this.part = 'q1';
  }

  /**
   * Times of the rivals in Q2 and Q3, from those they really drove in Q1. `consistency` is a function of the
   * name of a driver.
   */
  createTimes(player, consistency, random = Math.random) {
    const step = PARTS.indexOf(this.part) - 1;
    return this.#left
      .filter((name) => name !== player)
      .map((name) => {
        const base = this.#base.get(name) ?? null;
        const luck = (random() - 0.35) * VARIATION * (1.15 - consistency(name));
        return { name, time: base && base * (1 - TRACK_GAIN * step + luck) };
      });
  }

  /**
   * Ends a part of qualifying. `times` are [{ name, time }], with null for no valid lap. Returns
   * { part, order, places, isLast }: `order` has everyone who drove, with `isOut` for those who stop there,
   * and `isSlow` for those who didn't make 107% of the best time.
   */
  finishPart(times) {
    const { part } = this;
    const order = [...times].sort(byTime);
    const best = order[0]?.time ?? null;
    const places = this.getPlaces();
    order.forEach((driver, i) => {
      if (part === 'q1') this.#base.set(driver.name, driver.time);
      driver.isOut = i >= places;
      driver.isSlow = part === 'q1' && (driver.time === null || driver.time > best * TIME_LIMIT);
    });
    // Those who were too slow start behind everyone else.
    const out = order.filter(({ isOut }) => isOut);
    this.#out = [...out.map(({ name }) => name), ...this.#out];
    this.#left = order.filter(({ isOut }) => !isOut).map(({ name }) => name);
    this.part = PARTS[PARTS.indexOf(part) + 1];
    const isLast = part === 'q3';
    if (isLast) this.grid = [...this.#left, ...this.#out];
    return { part, order, places, isLast };
  }

  /** Does what is left of qualifying without the player, who is out. */
  finishWithout(consistency, random) {
    while (this.part !== 'race') this.finishPart(this.createTimes(null, consistency, random));
  }
}

/**
 * Points of a race: { name: points }. `order` is [{ name, retired, bestLap }] in order of arrival, and
 * `scale` the points of each place.
 */
export function getRacePoints(order, scale) {
  const fastest = Math.min(...order.map(({ bestLap }) => bestLap ?? Infinity));
  return Object.fromEntries(
    order.map(({ name, retired, bestLap }, i) => {
      if (retired) return [name, 0];
      const isFastest = i < 10 && bestLap !== null && bestLap === fastest;
      return [name, (scale[i] ?? 0) + (isFastest ? FASTEST_LAP_POINT : 0)];
    }),
  );
}

/**
 * Balance of performance: kilograms for each car of the next race. The first ones carry more, and those
 * behind less. `last` has the order of the last race, and `ballast` what they had: { name: kg }.
 */
export function balance(last, ballast = {}) {
  const steps = [30, 20, 10];
  return Object.fromEntries(
    last.map((name, i) => {
      const change = steps[i] ?? (i > last.length / 2 ? -10 : 0);
      return [name, clamp((ballast[name] ?? 0) + change, 0, 60)];
    }),
  );
}
