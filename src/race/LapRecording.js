import { lerp } from '@/utils/math.js';

/** Numbers kept for each moment: time, distance, x, y, z, heading, pitch, roll. */
const SIZE = 8;
/** Seconds between moments. The car is placed between them when played back. */
const INTERVAL = 0.1;

const round = (value) => Math.round(value * 1000) / 1000;

/**
 * Where a car was at each moment of a lap. It is used to show it again as a ghost, and to compare
 * another lap with it at any point of the course.
 */
export class LapRecording {
  /** One long list of numbers, which is compact once saved. */
  constructor(values = []) {
    this.values = values;
  }

  get count() {
    return this.values.length / SIZE;
  }

  /** Call at every update. `time` is since the start of the lap, `distance` since the line. */
  record(time, distance, car) {
    if (this.count > 0 && time < this.#get(this.count - 1, 0) + INTERVAL - 0.001) return;
    this.finish(time, distance, car);
  }

  /** Adds the last moment, at the finish line. */
  finish(time, distance, { position, heading, pitch, roll }) {
    // Never goes back, so that each distance has one time.
    const furthest = this.count > 0 ? this.#get(this.count - 1, 1) : -Infinity;
    const { x, y, z } = position;
    const moment = [time, Math.max(distance, furthest), x, y, z, heading, pitch, roll];
    this.values.push(...moment.map(round));
  }

  /** Time at which the car got to a distance, or null before the recording starts. */
  timeAt(distance) {
    if (this.count === 0 || distance < this.#get(0, 1)) return null;
    const [index, share] = this.#find(1, distance);
    return this.#between(index, share, 0);
  }

  /** Places something as the car was at a time. Returns false once the lap is over. */
  placeAt(time, target) {
    if (this.count === 0 || time > this.#get(this.count - 1, 0)) return false;
    const [index, share] = this.#find(0, time);
    target.position.set(
      this.#between(index, share, 2),
      this.#between(index, share, 3),
      this.#between(index, share, 4),
    );
    target.heading = this.#between(index, share, 5);
    target.pitch = this.#between(index, share, 6);
    target.roll = this.#between(index, share, 7);
    return true;
  }

  #get(index, field) {
    return this.values[index * SIZE + field];
  }

  #between(index, share, field) {
    if (share === 0) return this.#get(index, field);
    return lerp(this.#get(index, field), this.#get(index + 1, field), share);
  }

  /** Last moment at which `field` was at most `value`, and how far it is towards the next one. */
  #find(field, value) {
    let low = 0;
    let high = this.count - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.#get(middle, field) <= value) low = middle;
      else high = middle - 1;
    }
    if (low === this.count - 1) return [low, 0];
    const from = this.#get(low, field);
    const to = this.#get(low + 1, field);
    return [low, Math.max((value - from) / (to - from), 0)];
  }
}
