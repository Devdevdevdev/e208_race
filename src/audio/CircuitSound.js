import { glide } from '@/audio/Mixer.js';
import { PIT_STATES } from '@/circuit/PitStopSystem.js';
import { clamp, smoothstep } from '@/utils/math.js';

/** Speeds between which the wind over the wing is heard (m/s), and how much louder it is with DRS. */
const WIND_SPEEDS = [25, 75];
const WIND_VOLUME = 0.55;
const OPEN_WIND = 1.35;
/** Carbon discs groan when they are braked hard: temperatures between which it comes (°C). */
const BRAKE_HEAT = [150, 450];
const BRAKE_VOLUME = 0.34;
/** Water lifts the tyres from these speeds (m/s). */
const FLOATING_SPEEDS = [22, 42];
/** Wheel guns: for each stop, when they come, as a share of its length. */
const GUNS = [0.08, 0.14, 0.62, 0.7];
/** Someone speaks on the loudspeakers every so many seconds, and as far as this from the stands (m). */
const ANNOUNCEMENTS = [16, 38];
const ANNOUNCER_REACH = 260;

const pickWait = () => ANNOUNCEMENTS[0] + Math.random() * (ANNOUNCEMENTS[1] - ANNOUNCEMENTS[0]);

/** What is only heard on circuits: wing, carbon brakes, aquaplaning, wheel guns and loudspeakers. */
export class CircuitSound {
  #mixer;
  #output;
  #car;
  #race;
  #loops;
  #stand;
  #wasOpen = false;
  #guns = new Map();
  #wait = 6;

  constructor({ mixer, output, car, race, course }) {
    this.#mixer = mixer;
    this.#output = output;
    this.#car = car;
    this.#race = race;
    this.#loops = Object.fromEntries(
      [
        ['air', 'wind'],
        ['brake', 'carbon'],
        ['floating', 'spray'],
      ].map(([id, name]) => [id, mixer.createLoop(name, output)]),
    );
    this.#stand = course.at(40, -20).position;
    this.#stand.y = 7;
  }

  /** Call at each step of the game. */
  update(dt) {
    const { config, physics } = this.#car;
    const isOpen = config.drs && physics.spoiler > 0.5;
    if (isOpen !== this.#wasOpen) {
      this.#mixer.play('clack', { output: this.#output, volume: 0.4, rate: isOpen ? 1.1 : 0.85 });
    }
    this.#wasOpen = isOpen;
    this.#updateGuns();

    this.#wait -= dt;
    if (this.#wait > 0) return;
    this.#wait = pickWait();
    if (this.#stand.distanceTo(this.#car.position) > ANNOUNCER_REACH) return;
    this.#mixer.playVariant('announcer', 2, {
      output: this.#output,
      volume: 1.1,
      position: this.#stand,
    });
  }

  /** The guns of every stop near the player. */
  #updateGuns() {
    for (const { car, pit } of this.#race.entries) {
      if (pit.state !== PIT_STATES.BOX) {
        this.#guns.delete(car);
        continue;
      }
      const next = this.#guns.get(car) ?? 0;
      if (next >= GUNS.length || 1 - pit.left / pit.duration < GUNS[next]) continue;
      this.#guns.set(car, next + 1);
      this.#mixer.play('wheelGun', {
        output: this.#output,
        volume: 0.7,
        rate: 0.94 + Math.random() * 0.12,
        position: car === this.#car ? undefined : car.position,
      });
    }
  }

  /** Call once per frame. */
  render() {
    const { speed, controls, physics } = this.#car;
    const { context } = this.#mixer;
    const set = (id, volume, rate) => {
      const { gain, source } = this.#loops[id];
      glide(context, gain.gain, volume, 0.06);
      glide(context, source.playbackRate, rate, 0.1);
    };
    const fast = smoothstep(speed, ...WIND_SPEEDS);
    const open = this.#wasOpen ? OPEN_WIND : 1;
    set('air', WIND_VOLUME * fast * open, 1 + fast * 0.7 * open);
    const heat = physics.discs?.temperatures.front ?? 0;
    const biting = clamp(controls.brake, 0, 1) * smoothstep(speed, 4, 14);
    set('brake', BRAKE_VOLUME * biting * smoothstep(heat, ...BRAKE_HEAT), 0.7 + speed / 90);
    const water = Math.max(...physics.water);
    const floating = smoothstep(water, 0.35, 0.9) * smoothstep(speed, ...FLOATING_SPEEDS);
    set('floating', 0.6 * floating, 0.75);
  }

  stop(time) {
    for (const { source } of Object.values(this.#loops)) source.stop(time);
  }
}
