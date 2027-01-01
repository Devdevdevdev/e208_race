import { CircuitRules } from '@/circuit/CircuitRules.js';
import { EventBus } from '@/core/EventBus.js';
import { AICar } from '@/entities/AICar.js';
import { AISystem } from '@/systems/AISystem.js';
import { PhysicsSystem } from '@/systems/PhysicsSystem.js';
import { RaceManager } from '@/systems/RaceManager.js';
import { FIXED_DT } from '@/utils/constants.js';

/** A driver who needs longer than this gets no time (s). */
const MAX_TIME = 900;
/** Updates between two looks at the clock. */
const BATCH = 60;

/** Best valid lap of an entry of the RaceManager, or null. */
export function getBestLap({ laps }) {
  const times = laps.filter(({ valid }) => valid).map(({ time }) => time);
  return times.length > 0 ? Math.min(...times) : null;
}

/**
 * Lap times of the rivals in qualifying. Each one really drives, alone on the track, with the same
 * physics as in a race but much faster than in real time, and without being seen. Trees are left
 * out: knocking one down would change the player's track.
 */
export class QualifyingSimulation {
  /** [{ name, time }] of those who are done. */
  times = [];

  #ai = new AISystem();
  #physics = new PhysicsSystem();
  #queue;
  #options;
  #stage = null;

  /** `drivers` are options for AICars, without their places. */
  constructor({ course, track, drivers, lapCount }) {
    this.#queue = [...drivers];
    this.#options = { course, track, lapCount };
  }

  get isDone() {
    return this.#queue.length === 0 && !this.#stage;
  }

  /** Works for some milliseconds. Call it at each update, not to freeze the game. */
  run(milliseconds) {
    const end = performance.now() + milliseconds;
    while (!this.isDone && performance.now() < end) this.#advance();
  }

  /** Does all that is left. Returns `times`. */
  finish() {
    while (!this.isDone) this.#advance();
    return this.times;
  }

  #advance() {
    this.#stage ??= this.#prepare(this.#queue.shift());
    const { race, cars } = this.#stage;
    const [entry] = race.entries;
    for (let i = 0; i < BATCH; i += 1) {
      race.update(FIXED_DT);
      if (entry.finished || race.time > MAX_TIME) {
        this.times.push({ name: cars[0].name, time: getBestLap(entry) });
        this.#stage = null;
        return;
      }
      this.#ai.update(FIXED_DT, this.#stage);
      this.#physics.update(FIXED_DT, this.#stage);
    }
  }

  /** What the systems need from a scene. */
  #prepare(driver) {
    const { course, track, lapCount } = this.#options;
    const cars = [new AICar({ ...driver, ...course.gridPlace(0, 1) })];
    const events = new EventBus();
    const rules = track.circuit
      ? new CircuitRules({ track, events, format: { isRace: false } })
      : null;
    const race = new RaceManager({ course, cars, lapCount, events, rules });
    return { track, course, cars, race, entities: new Set(cars) };
  }
}
