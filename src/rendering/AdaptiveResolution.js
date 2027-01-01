/** Frames that take longer than this on average are too slow (s): a little more than those of 60 per second. */
const SLOW_FRAME = 1 / 55;
/** Share of the pixels that is left each time, and the least there can be. */
const STEP = 0.8;
const MIN_SHARE = 0.4;
/** Below this share, see isLow. */
const LOW_SHARE = 0.7;
/** It has to be slow for this long (s), and scenes are left alone while they open. */
const PATIENCE = 1.5;
const OPENING = 2.5;
/** With frames this short for this long, there is room for more pixels again (s). */
const FAST_FRAME = 1 / 75;
const CONFIDENCE = 5;
/** Longer than this, it is not the drawing: the page was hidden, or something was loading. */
const PAUSE = 0.15;

/**
 * Draws fewer pixels when the computer can't keep up, so that the game stays fluid, and more again when it
 * is clearly fast enough: something else may have slowed it down. A size that was too much twice is
 * not tried again, or the picture would keep changing.
 */
export class AdaptiveResolution {
  /** Share of the pixels to draw, from MIN_SHARE to 1. */
  share = 1;

  #last = 0;
  #average = 0;
  #slowTime = 0;
  #fastTime = 0;
  /** How often each share was too slow. */
  #failures = new Map();
  #wait = OPENING;

  /** Whether drawing fewer pixels was not enough: the picture on the screen should be smaller too. */
  get isLow() {
    return this.share < LOW_SHARE;
  }

  /** Call when a scene opens. */
  restart() {
    this.#average = 0;
    this.#slowTime = 0;
    this.#fastTime = 0;
    this.#wait = OPENING;
  }

  /** Call once per frame. `now` is in seconds. */
  update(now) {
    const length = now - this.#last;
    this.#last = now;
    if (length > PAUSE) return;
    this.#wait -= length;
    if (this.#wait > 0) return;
    this.#average = this.#average === 0 ? length : this.#average + (length - this.#average) * 0.05;
    this.#slowTime = this.#average > SLOW_FRAME ? this.#slowTime + length : 0;
    this.#fastTime = this.#average < FAST_FRAME ? this.#fastTime + length : 0;
    if (this.#slowTime >= PATIENCE && this.share > MIN_SHARE) {
      this.#failures.set(this.share, (this.#failures.get(this.share) ?? 0) + 1);
      this.#change(Math.max(this.share * STEP, MIN_SHARE));
    } else if (this.#fastTime >= CONFIDENCE && this.share < 1) {
      const more = [...this.#failures.keys()].filter((share) => share > this.share);
      const next = more.length > 0 ? Math.min(...more) : 1;
      if ((this.#failures.get(next) ?? 0) < 2) this.#change(next);
    }
  }

  #change(share) {
    this.share = share;
    this.restart();
  }
}
