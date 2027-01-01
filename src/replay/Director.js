/** A car stays on the screen for this long at least (s), unless something happens to another one. */
const PATIENCE = 7;
const LEAST = 2.5;
/** The director knows what is about to happen: this long before it, and until this long after (s). */
const BEFORE = 3;
const AFTER = 2;
/** Cars that are this close fight for their place (m). */
const FIGHT = 22;
/** Impacts below this speed are not worth a picture (m/s). */
const HARD_HIT = 6;

/** How much each kind of event is worth. */
const WORTH = { hit: 6, pass: 4, finish: 3, stop: 2 };

/** Chooses the car to show, as the director of a television programme. */
export class Director {
  #events;
  #course;
  #current = 0;
  #since = -Infinity;

  constructor({ events, course }) {
    this.#events = events.filter(
      ({ kind, car, speed }) =>
        kind in WORTH && car !== null && (kind !== 'hit' || speed > HARD_HIT),
    );
    this.#course = course;
  }

  /** Number of the car to show at a time. `entries` are those of the race, where they are now. */
  choose(time, entries) {
    // After a jump to another moment.
    if (time < this.#since) this.#since = -Infinity;
    const age = time - this.#since;
    if (age < LEAST) return this.#current;
    const scores = this.#measure(time, entries);
    const best = scores.indexOf(Math.max(...scores));
    const isUrgent = scores[best] >= scores[this.#current] + 3;
    if (best !== this.#current && (age > PATIENCE || isUrgent)) {
      this.#current = best;
      this.#since = time;
    }
    return this.#current;
  }

  #measure(time, entries) {
    const { length } = this.#course;
    const total = ({ lap, progress }) => (lap - 1 + progress) * length;
    const scores = entries.map((entry) => {
      if (entry.retired) return -1;
      // The front of the race matters more, and the player a little too.
      let score = 1.5 / entry.position + (entry.isPlayer ? 0.6 : 0);
      if (entry.finished) return score - 0.8;
      for (const other of entries) {
        if (other === entry || other.retired || other.finished) continue;
        const gap = Math.abs(total(other) - total(entry));
        if (gap < FIGHT) score += 1.2 * (1 - gap / FIGHT);
      }
      return score;
    });
    for (const { time: at, kind, car } of this.#events) {
      if (at - time < BEFORE && time - at < AFTER) scores[car] += WORTH[kind];
    }
    return scores;
  }
}
