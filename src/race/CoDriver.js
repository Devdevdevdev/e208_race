import { EVENTS } from '@/core/events.js';
import { RACE_STATES } from '@/systems/RaceManager.js';

/** Time left to react once a note has been read (s). */
const REACTION_TIME = 2;
/** Seconds to start reading, and for each word, pause and long number, at the speed of the Voice. */
const READING = { start: 0.2, word: 0.27, comma: 0.35, number: 0.8 };
/** A note is read at least this far ahead (m). */
const MIN_AHEAD = 35;
/** More than this between two updates is a reset, not driving (m). */
const MAX_STEP = 10;

function getReadingTime(text) {
  const count = (pattern) => text.match(pattern)?.length ?? 0;
  return (
    READING.start +
    READING.word * count(/\S+/g) +
    READING.comma * count(/,/g) +
    READING.number * count(/\d{3}/g)
  );
}

/**
 * Announces the road ahead to the player: emits PACE_NOTE early enough for the speed of the car.
 * `notes` come from createPaceNotes().
 */
export class CoDriver {
  #course;
  #notes;
  #events;
  /** Number of the next note to read, or null to look for it. */
  #next = null;
  #lastDistance = 0;
  /** Seconds left before the last note has been read. */
  #reading = 0;
  #hasStarted = false;

  constructor({ course, notes, events }) {
    this.#course = course;
    this.#notes = notes;
    this.#events = events;
  }

  /** Call after the race has been updated. */
  update(dt, { state, player, lapCount }) {
    this.#reading = Math.max(this.#reading - dt, 0);
    if (this.#notes.length === 0 || state === RACE_STATES.FINISHED) return;
    const { distance } = player.place;
    if (Math.abs(this.#course.between(this.#lastDistance, distance)) > MAX_STEP) this.#next = null;
    this.#lastDistance = distance;
    this.#next ??= this.#findNext(distance);

    const note = this.#notes[this.#next];
    const gap = this.#getGap(distance, note);
    if (gap > this.#course.length / 2) {
      // Too late for this one: it is behind.
      this.#advance();
      return;
    }
    const length = getReadingTime(note.text);
    const ahead = player.car.speed * (REACTION_TIME + length);
    // One thing at a time, and only the first note before the start.
    if (this.#reading > 0 || (state === RACE_STATES.COUNTDOWN && this.#hasStarted)) return;
    if (gap > Math.max(ahead, MIN_AHEAD) && this.#hasStarted) return;
    this.#hasStarted = true;
    this.#reading = length;
    this.#advance();
    // Nothing matters after the finish line.
    const isPastFinish = player.lap === lapCount && distance + gap >= this.#course.length;
    const isOnGrid = player.lap === 1 && player.progress <= 0;
    if (!isPastFinish || isOnGrid) this.#events.emit(EVENTS.PACE_NOTE, { text: note.text });
  }

  #advance() {
    this.#next = (this.#next + 1) % this.#notes.length;
  }

  /** Metres left before a note, always forwards. */
  #getGap(distance, note) {
    const { length } = this.#course;
    return (note.distance - distance + length) % length;
  }

  #findNext(distance) {
    const gaps = this.#notes.map((note) => this.#getGap(distance, note));
    return gaps.indexOf(Math.min(...gaps));
  }
}
