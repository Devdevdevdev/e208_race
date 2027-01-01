import { clamp } from '@/utils/math.js';

/** Furthest that the camera moves (m) and turns (radians). */
const MOVE = 0.3;
const TURN = 0.035;
/** Seconds for the strongest shake to fade out. */
const LENGTH = 0.9;

/** Looks random, but is smooth. From -1 to 1. */
const wobble = (time, seed) =>
  0.6 * Math.sin(time * 41 + seed * 7.1) + 0.4 * Math.sin(time * 67 + seed * 3.7);

/** Shakes the camera after a hit. Several in a row add up. */
export class CameraShake {
  /** From 0 to 1. The movement is its square, so small hits are discreet. */
  #strength = 0;

  /** Always there, like the vibration of a rough road. From 0 to 1. */
  rumble = 0;

  add(strength) {
    this.#strength = clamp(this.#strength + strength, 0, 1);
  }

  update(dt) {
    this.#strength = Math.max(this.#strength - dt / LENGTH, 0);
  }

  /** Call once the camera is in place. `time` is in seconds. */
  apply(camera, time) {
    const amount = Math.max(this.#strength, this.rumble) ** 2;
    if (amount === 0) return;
    camera.translateX(wobble(time, 1) * MOVE * amount);
    camera.translateY(wobble(time, 2) * MOVE * amount);
    camera.rotateX(wobble(time, 3) * TURN * amount);
    camera.rotateY(wobble(time, 4) * TURN * amount);
    camera.rotateZ(wobble(time, 5) * TURN * amount);
  }
}
