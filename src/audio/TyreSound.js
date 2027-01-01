import { glide } from '@/audio/Mixer.js';
import { clamp, smoothstep } from '@/utils/math.js';

/**
 * What each surface sounds like: loops, each { name, volume, slip, from }.
 * - volume: when driving fast; slip: how much louder when the tyres slide
 * - from: how hard the tyres have to work before it is heard, from 0 to 1
 */
const SURFACE_LOOPS = {
  gravel: [
    { name: 'gravel', volume: 0.6, slip: 0.1, from: 0 },
    { name: 'gravelHeavy', volume: 0.5, slip: 0.5, from: 0.3 },
  ],
  dirt: [
    { name: 'dirt', volume: 0.65, slip: 0.2, from: 0 },
    { name: 'gravelHeavy', volume: 0.12, slip: 0.4, from: 0.4 },
  ],
  mud: [{ name: 'mud', volume: 0.9, slip: 0.4, from: 0 }],
  asphalt: [
    { name: 'asphalt', volume: 0.5, slip: 0, from: 0 },
    { name: 'squeal', volume: 0, slip: 0.4, from: 0.35 },
  ],
  kerb: [
    { name: 'kerb', volume: 0.95, slip: 0, from: 0 },
    { name: 'squeal', volume: 0, slip: 0.3, from: 0.35 },
  ],
  grass: [{ name: 'grass', volume: 0.7, slip: 0.2, from: 0 }],
  water: [{ name: 'spray', volume: 0.9, slip: 0.1, from: 0 }],
};
/** Rain adds spray to every surface; snow covers the ground, and muffles it. */
const WET_SPRAY = 0.22;
const SNOW_BRIGHTNESS = 1700;

/** The sounds reach their full volume at this speed, and full sliding at this one (m/s). */
const FULL_SPEED = 32;
const FULL_SLIP = 11;

/** Slower than this, water doesn't splash (m/s), and hits after a jump are not heard. */
const MIN_SPLASH_SPEED = 4;
const MIN_LANDING_SPEED = 1.2;

/** Tyres of the player's car on the ground, splashes and landings. */
export class TyreSound {
  #mixer;
  #output;
  #loops = new Map();
  #surface = null;
  #weather;

  /** `weather` is a WeatherSystem. */
  constructor({ mixer, output, car, weather, isSnowy }) {
    this.#mixer = mixer;
    this.car = car;
    this.#weather = weather;
    this.#output = mixer.createFilter(output, 'lowpass', isSnowy ? SNOW_BRIGHTNESS : 16000);
    const names = Object.values(SURFACE_LOOPS).flatMap((loops) => loops.map(({ name }) => name));
    for (const name of new Set(names)) {
      this.#loops.set(name, mixer.createLoop(name, this.#output));
    }
  }

  /** Call at each step of the game. */
  update() {
    const { car } = this;
    const { name } = car.surface;
    if (name !== this.#surface) {
      if (name === 'water' && car.speed > MIN_SPLASH_SPEED && !car.airborne) {
        const volume = 0.35 + 0.65 * clamp(car.speed / FULL_SPEED, 0, 1);
        this.#mixer.playVariant('splash', 2, { output: this.#output, volume });
      }
      this.#surface = name;
    }
    if (car.landingSpeed > MIN_LANDING_SPEED) {
      const volume = clamp(car.landingSpeed / 7, 0.2, 1);
      this.#mixer.play('landing', { output: this.#output, volume, rate: 1.15 - volume * 0.25 });
    }
  }

  /** Call once per frame. */
  render() {
    const { context } = this.#mixer;
    const { car } = this;
    const speed = clamp(car.speed / FULL_SPEED, 0, 1);
    const slip = clamp(Math.max(car.tyreSlip.front, car.tyreSlip.rear) / FULL_SLIP, 0, 1);
    const effort = clamp(speed * 0.75 + slip * 0.6, 0, 1);

    const volumes = new Map();
    const add = (name, volume) => volumes.set(name, (volumes.get(name) ?? 0) + volume);
    if (!car.airborne) {
      for (const { name, volume, slip: slipVolume, from } of SURFACE_LOOPS[car.surface.name]) {
        const presence = from === 0 ? 1 : smoothstep(effort, from, from + 0.4);
        add(name, presence * (volume * speed ** 0.8 + slipVolume * slip));
      }
      add('spray', WET_SPRAY * speed * smoothstep(this.#weather.values.wet, 0.35, 1));
    }
    for (const [name, { gain, source }] of this.#loops) {
      glide(context, gain.gain, volumes.get(name) ?? 0, 0.05);
      // A squeal has a pitch of its own. Everything else is lower when slow.
      let rate = 0.65 + effort * 0.55;
      if (name === 'squeal') rate = 0.9 + slip * 0.2;
      // The stones of a kerb come as fast as the car goes.
      else if (name === 'kerb') rate = 0.4 + car.speed / 45;
      glide(context, source.playbackRate, rate, 0.08);
    }
  }

  stop(time) {
    for (const { source } of this.#loops.values()) source.stop(time);
  }
}
