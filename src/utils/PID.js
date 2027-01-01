import { clamp } from '@/utils/math.js';

/**
 * PID controller: turns an error into a correction.
 * - p: reacts to the error
 * - i: adds up over time, to remove an error that stays; `iLimit` is the most it can add
 * - d: reacts to how fast the error changes, which avoids overshooting
 */
export class PID {
  #sum = 0;
  #last = null;

  constructor({ p, i = 0, d = 0, iLimit = Infinity }) {
    this.gains = { p, i, d, iLimit };
  }

  update(error, dt) {
    const { p, i, d, iLimit } = this.gains;
    this.#sum = clamp(this.#sum + error * i * dt, -iLimit, iLimit);
    const change = this.#last === null ? 0 : (error - this.#last) / dt;
    this.#last = error;
    return p * error + this.#sum + d * change;
  }

  reset() {
    this.#sum = 0;
    this.#last = null;
  }
}
