import { glide } from '@/audio/Mixer.js';
import { clamp, lerp, smoothstep } from '@/utils/math.js';
import { MOTOR_LIMIT } from '@/vehicles/ElectricDrivetrain.js';

const VOLUME = 0.5;
/** The other cars, when they are right next to the player. */
const RIVAL_VOLUME = 0.8;

/** Speed of sound in m/s, for the change of pitch of a car that goes past. */
const SOUND_SPEED = 340;

/**
 * Notes that ring with the motor. `order` is how many times per turn: the magnets pass the coils 8 times,
 * and the teeth of the two gears meet at other rates. `volumes` are for full power, for braking with the
 * motor, and for neither. Without `isMain`, only the player's car has it.
 */
const TONES = {
  /** The body of the sound: a low hum that shakes the floor. */
  hum: { order: 2, wave: 'triangle', volumes: [0.5, 0.3, 0.1], isMain: true },
  coils: { order: 8, wave: 'triangle', volumes: [0.34, 0.12, 0.03], isMain: true },
  /** Only when braking: its odd rate makes it a different note. */
  regen: { order: 11, wave: 'triangle', volumes: [0, 0.3, 0], isMain: true },
  overtone: { order: 24, wave: 'sine', volumes: [0.06, 0.03, 0] },
  /** Straight-cut gears whine all the time, more under load. */
  gears: { order: 5.4, wave: 'sawtooth', volumes: [0.075, 0.05, 0.022] },
};

/** Highest note: above, it would only hurt (Hz). */
const HIGHEST = 7500;

/**
 * The inverter cuts the current thousands of times per second (Hz): it sings when the car pulls away,
 * and fades as the motor turns faster. Its second note moves away with the speed of the motor.
 */
const INVERTER = { frequency: 3300, spread: 4, volume: 0.05, fades: [2500, 9000] };

/**
 * Motor, gears and electronics of a car. The notes are generated while it plays, from what the
 * ElectricDrivetrain does.
 *
 * The player's car is heard from everywhere. Other cars are heard from where they are, and only
 * between start() and stop().
 */
export class MotorSound {
  #mixer;
  #output;
  #isPlayer;
  /** Audio nodes, or null when silent. */
  #nodes = null;

  constructor({ mixer, output, car, isPlayer = false }) {
    this.#mixer = mixer;
    this.#output = output;
    this.#isPlayer = isPlayer;
    this.car = car;
  }

  get isPlaying() {
    return this.#nodes !== null;
  }

  start() {
    if (this.isPlaying) return;
    const mixer = this.#mixer;
    const output = mixer.createGain(this.#output);
    const place = this.#isPlayer ? null : mixer.createPlace(output, this.car.position);
    const filter = mixer.createFilter(place ?? output, 'lowpass', 2000);
    const tones = Object.entries(TONES)
      .filter(([, { isMain }]) => isMain || this.#isPlayer)
      .map(([, tone]) => ({ ...tone, ...this.#createTone(tone.wave, filter) }));
    const inverter = this.#isPlayer
      ? [this.#createTone('sine', filter), this.#createTone('sine', filter)]
      : [];
    this.#nodes = { output, place, filter, tones, inverter };
    glide(mixer.context, output.gain, 1, 0.1);
  }

  stop() {
    if (!this.isPlaying) return;
    const { output, tones, inverter } = this.#nodes;
    const { currentTime } = this.#mixer.context;
    output.gain.setTargetAtTime(0, currentTime, 0.08);
    for (const { source } of [...tones, ...inverter]) source.stop(currentTime + 0.5);
    this.#nodes = null;
  }

  /** Call once per frame. `listener` is { position, velocity }. */
  render(listener) {
    if (!this.isPlaying) return;
    const { context } = this.#mixer;
    const { motorSpeed, load } = this.car.drivetrain;
    const { filter, place, tones, inverter } = this.#nodes;
    const share = clamp(motorSpeed / MOTOR_LIMIT, 0, 1.2);
    const pulling = clamp(load, 0, 1.4);
    // The motor only brakes with half of its strength.
    const braking = clamp(-load * 2, 0, 1);

    let shift = 1;
    let clarity = 1;
    let volume = VOLUME;
    if (place) {
      this.#mixer.placeSource(place, this.car.position);
      shift = this.#getDoppler(listener);
      // The air takes away the high notes first.
      clarity = 1 / (1 + listener.position.distanceTo(this.car.position) / 45);
      volume = RIVAL_VOLUME;
    }
    // Silent when it doesn't turn, except for the hum of the current.
    const presence = lerp(0.35 * pulling, 1, smoothstep(share, 0, 0.12));

    for (const { source, gain, order, volumes } of tones) {
      const pitch = Math.max((motorSpeed / 60) * order, 38);
      const [full, regen, idle] = volumes;
      const level = idle + (full - idle) * pulling + (regen - idle) * braking;
      const audible = 1 - smoothstep(pitch, HIGHEST * 0.6, HIGHEST);
      glide(context, source.frequency, Math.min(pitch, HIGHEST) * shift, 0.02);
      glide(context, gain.gain, Math.max(level, 0) * presence * audible * volume);
    }
    const singing = 1 - smoothstep(motorSpeed, ...INVERTER.fades);
    inverter.forEach(({ source, gain }, i) => {
      const spread = i * INVERTER.spread * (motorSpeed / 60) * 2;
      glide(context, source.frequency, INVERTER.frequency + spread, 0.02);
      const effort = Math.sqrt(Math.min(pulling + braking, 1));
      glide(context, gain.gain, INVERTER.volume * effort * singing * volume);
    });
    glide(context, filter.frequency, (1400 + 3800 * Math.min(pulling, 1) + 2600 * share) * clarity);
  }

  #createTone(type, output) {
    const source = this.#mixer.context.createOscillator();
    source.type = type;
    const gain = this.#mixer.createGain(output);
    source.connect(gain);
    source.start();
    return { source, gain };
  }

  /** Higher when the car comes closer, lower when it goes away. */
  #getDoppler({ position, velocity }) {
    const away = this.car.position.clone().sub(position).normalize();
    const closing = velocity.dot(away) - this.car.velocity.dot(away);
    return SOUND_SPEED / (SOUND_SPEED - clamp(closing, -120, 120));
  }
}
