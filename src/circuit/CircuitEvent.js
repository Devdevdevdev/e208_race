import { Weekend } from '@/circuit/WeekendFormat.js';
import { PLAYER } from '@/systems/ChampionshipManager.js';

/**
 * A weekend on a circuit with everything that its stages need. Scenes go through it part by part.
 * - track: id in the TrackManager; title: shown above; car: id of vehicles/CircuitCars.js
 * - rivals: drivers, as options for AICars
 * - race: { laps, seconds, stops, start, driverChanges }, see CircuitStage.js
 * - development, ballast, applySkills: see CircuitStage.js
 * - grid: names in the order of the start if qualifying is already done, or null
 * - onGrid(names), onRace(results): told once each. `onRace` can return what to show, see WeekendScene.js
 * - exit: name of the scene that comes after
 */
export class CircuitEvent {
  #weekend;
  /** What onRace() returned. */
  reward = null;
  #times = null;

  constructor(options) {
    this.options = options;
    this.#weekend = new Weekend([...options.rivals.map(({ name }) => name), PLAYER]);
    this.grid = options.grid ?? null;
  }

  /** What comes next: one of PARTS in WeekendFormat.js, or null once the race is over. */
  get part() {
    if (this.reward) return null;
    return this.grid ? 'race' : this.#weekend.part;
  }

  skipPractice() {
    this.#weekend.skipPractice();
  }

  /** The `stage` of the GameplayScene for a part. */
  getStage(part = this.part) {
    const { track, car, rivals, race, development, ballast, applySkills } = this.options;
    if (part === 'q2' || part === 'q3') {
      this.#times ??= this.#weekend.createTimes(PLAYER, this.#getConsistency);
    }
    return {
      track,
      weekend: this,
      circuit: {
        ...race,
        car,
        rivals,
        development,
        ballast,
        applySkills,
        part,
        grid: this.grid,
        times: this.#times,
        places: part.startsWith('q') && part !== 'q3' ? this.#weekend.getPlaces(part) : null,
      },
    };
  }

  /** Ends a part of qualifying. Returns what Weekend.finishPart() does. */
  onQualifying(times) {
    const result = this.#weekend.finishPart(times);
    this.#times = null;
    const own = result.order.find(({ name }) => name === PLAYER);
    if (own.isOut) this.#weekend.finishWithout(this.#getConsistency);
    if (this.#weekend.grid) {
      this.grid = this.#weekend.grid;
      this.options.onGrid?.(this.grid);
    }
    return result;
  }

  onRace(results) {
    this.reward = this.options.onRace?.(results) ?? {};
  }

  #getConsistency = (name) =>
    this.options.rivals.find((driver) => driver.name === name)?.profile.consistency ?? 1;
}
