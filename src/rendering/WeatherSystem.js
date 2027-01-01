import { EVENTS } from '@/core/events.js';
import { lerp, moveTowards, smoothstep } from '@/utils/math.js';

/**
 * What the weather is made of.
 * - clouds: how much of the sky they cover, from 0 to 1. They also hide the sun
 * - rain, snow: how much of it falls, from 0 to 1
 * - air: share of the light lost per metre, everywhere; mist: the same, added close to the ground
 * - wet: how wet the ground gets, from 0 to 1
 * - wind: from 0 to 1
 */
const KINDS = {
  clear: { clouds: 0.3, rain: 0, snow: 0, air: 0.0011, mist: 0.0012, wet: 0, wind: 0.5 },
  overcast: { clouds: 0.95, rain: 0, snow: 0, air: 0.0026, mist: 0.003, wet: 0.15, wind: 0.7 },
  rain: { clouds: 1, rain: 1, snow: 0, air: 0.0036, mist: 0.006, wet: 1, wind: 1 },
  fog: { clouds: 0.72, rain: 0, snow: 0, air: 0.013, mist: 0.011, wet: 0.3, wind: 0.2 },
  snow: { clouds: 1, rain: 0, snow: 1, air: 0.0085, mist: 0.006, wet: 0, wind: 0.75 },
  flurries: { clouds: 0.8, rain: 0, snow: 0.3, air: 0.0035, mist: 0.003, wet: 0, wind: 0.5 },
  cold: { clouds: 0.25, rain: 0, snow: 0, air: 0.0015, mist: 0.003, wet: 0, wind: 0.35 },
};

/** What can come after each kind. It never snows on a stage without snow on the ground. */
const NEXT = {
  clear: ['overcast', 'rain', 'fog'],
  overcast: ['rain', 'clear'],
  rain: ['overcast', 'clear', 'fog'],
  fog: ['clear', 'overcast'],
  snow: ['flurries', 'cold'],
  flurries: ['snow', 'cold'],
  cold: ['snow', 'flurries'],
};
const WARNINGS = {
  clear: 'The sky is clearing',
  overcast: 'Clouds are moving in',
  rain: 'Rain is coming',
  fog: 'Fog is coming',
  snow: 'Snow is coming',
  flurries: 'The snow is easing off',
  cold: 'The sky is clearing',
};

/** A front is this wide (m), and crosses the forest at this speed (m/s). */
const FRONT_WIDTH = 260;
const FRONT_SPEED = 11;
/** The same weather stays between two fronts for this long (s). */
const CALM = [35, 70];
/** How quickly the ground gets wet and dries, per second. */
const SOAKING = 1 / 22;
const DRYING = 1 / 75;

/** The weather around the player. It can change during the stage: fronts move across the track. */
export class WeatherSystem {
  /** As in KINDS, but `wet` is how wet the ground is now. */
  values;

  #events;
  #isChanging;
  #kind;
  #front = null;
  #calm;

  /** `weather` is that at the start. With `isChanging`, others follow. */
  constructor({ weather, isChanging = false, events = null }) {
    this.#kind = weather;
    this.#isChanging = isChanging;
    this.#events = events;
    this.#calm = CALM[0] * 0.6;
    this.values = { ...KINDS[weather] };
  }

  get isChanging() {
    return this.#isChanging;
  }

  /** Whether any of this can fall on this stage. */
  canHave(precipitation) {
    const possible = new Set([this.#kind]);
    // Everything that can come later too, one front after the other.
    if (this.#isChanging)
      for (const kind of possible) for (const next of NEXT[kind]) possible.add(next);
    return [...possible].some((kind) => KINDS[kind][precipitation] > 0);
  }

  /** The clearest it can get, as the share of the light lost per metre. */
  get thinnestAir() {
    return this.#isChanging ? KINDS.clear.air : KINDS[this.#kind].air;
  }

  /** `position` is that of the player: fronts reach each place at a different moment. */
  update(dt, position) {
    if (!this.#isChanging) return;
    const now = KINDS[this.#kind];
    let target = now;
    if (this.#front) {
      const { kind, direction } = this.#front;
      this.#front.distance += FRONT_SPEED * dt;
      const passed = this.#front.distance - position.x * direction.x - position.z * direction.z;
      const share = smoothstep(passed, 0, FRONT_WIDTH);
      const next = KINDS[kind];
      target = Object.fromEntries(
        Object.keys(now).map((name) => [name, lerp(now[name], next[name], share)]),
      );
      // Clouds come before the rain, and leave after it.
      target.clouds = Math.max(target.clouds, Math.min(target.rain * 3, 1));
      if (passed > FRONT_WIDTH) {
        this.#kind = kind;
        this.#front = null;
        this.#calm = lerp(...CALM, Math.random());
      }
    } else {
      this.#calm -= dt;
      if (this.#calm <= 0) this.#start(position);
    }
    const { wet } = this.values;
    const change = target.wet > wet ? SOAKING : DRYING;
    this.values = { ...target, wet: moveTowards(wet, target.wet, change * dt) };
  }

  /** A new front, which is about to reach the player. */
  #start({ x, z }) {
    const choices = NEXT[this.#kind];
    const kind = choices[Math.floor(Math.random() * choices.length)];
    const angle = Math.random() * Math.PI * 2;
    const direction = { x: Math.sin(angle), z: Math.cos(angle) };
    this.#front = { kind, direction, distance: x * direction.x + z * direction.z };
    this.#events?.emit(EVENTS.WEATHER_FRONT, { text: WARNINGS[kind] });
  }
}
