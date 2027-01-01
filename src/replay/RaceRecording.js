import { lerp } from '@/utils/math.js';

/** Moments kept per second, of the 60 steps of the game. The cars are placed between them. */
const RATE = 15;
const STEPS = 60 / RATE;
/** Moments in a block of memory: a minute. */
const BLOCK = 60 * RATE;
/** Most memory used, in numbers of 4 bytes. After that, the first minute is forgotten, and so on. */
const CAPACITY = 24_000_000;

/** A longer move than this between two moments, for the speed of the car, is a jump (m). */
const JUMP = 3;

/**
 * What is kept of a car, besides where it is: how to read it from the car, and how to give it back. All that
 * can be seen or heard comes from these.
 */
const LINES = [
  [(car) => car.heading, (car, value) => (car.heading = value)],
  [(car) => car.pitch, (car, value) => (car.pitch = value)],
  [(car) => car.roll, (car, value) => (car.roll = value)],
  [(car) => car.groundPitch, (car, value) => (car.groundPitch = value)],
  [(car) => car.groundRoll, (car, value) => (car.groundRoll = value)],
  [(car) => car.altitude, (car, value) => (car.altitude = value)],
  [(car) => car.forwardSpeed, (car, value) => (car.forwardSpeed = value)],
  [(car) => car.steerAngle, (car, value) => (car.steerAngle = value)],
  ...[0, 1, 2, 3].flatMap((i) => [
    [
      ({ physics }) => physics.tyres[i].spin,
      ({ physics }, value) => (physics.tyres[i].spin = value),
    ],
    [({ physics }) => physics.bumps[i], ({ physics }, value) => (physics.bumps[i] = value)],
  ]),
  ...['heave', 'pitch', 'roll'].map((name) => [
    ({ physics }) => physics.suspension[name],
    ({ physics }, value) => (physics.suspension[name] = value),
  ]),
  [({ physics }) => physics.spoiler, ({ physics }, value) => (physics.spoiler = value)],
  [(car) => car.drivetrain.motorSpeed, (car, value) => (car.drivetrain.motorSpeed = value)],
  [(car) => car.drivetrain.load, (car, value) => (car.drivetrain.load = value)],
  [(car) => car.tyreSlip.front, (car, value) => (car.tyreSlip.front = value)],
  [(car) => car.tyreSlip.rear, (car, value) => (car.tyreSlip.rear = value)],
  [(car) => car.wheelspin, (car, value) => (car.wheelspin = value)],
  [(car) => car.brakeHeat.front, (car, value) => (car.brakeHeat.front = value)],
  [(car) => car.brakeHeat.rear, (car, value) => (car.brakeHeat.rear = value)],
  [(car) => car.controls.brake, (car, value) => (car.controls.brake = value)],
  [(car) => car.health, (car, value) => (car.health = value)],
];

/** What is either true or false for a car. */
const FLAGS = [
  [({ car }) => car.airborne, ({ car }, value) => (car.airborne = value)],
  [({ car }) => car.boosting, ({ car }, value) => (car.boosting = value)],
  [
    ({ car }) => car.physics.suspension.stops.includes(true),
    ({ car }, value) => car.physics.suspension.stops.fill(value),
  ],
  [(entry) => entry.finished, (entry, value) => (entry.finished = value)],
  [(entry) => entry.retired, (entry, value) => (entry.retired = value)],
];

/** Position and velocity come first; then LINES, and then what doesn't change little by little. */
const PATH = 6;
const STATES = ['lap', 'progress', 'position'];
const CAR_SIZE = PATH + LINES.length + 1 + STATES.length + 3;

/** The same for everyone: light, weather and safety car. */
const WEATHER = ['clouds', 'rain', 'snow', 'air', 'mist', 'wet', 'wind'];
const SAFETY_CAR = ['at', 'side', 'speed'];
const WORLD_SIZE = 2 + WEATHER.length + 1 + SAFETY_CAR.length;

/** Seconds left of a stop, for a car that isn't stopped at its box. */
const NOT_STOPPED = -1;

/**
 * All that is needed to show a race again: where every car was, fifteen times per second, with its wheels, its
 * suspension and its motor, and what happened. See scenes/ReplayScene.js.
 *
 * An `entry` is that of a car in the RaceManager, or one with the same fields: lap, progress, position,
 * finished, retired, and `pit` on circuits.
 */
export class RaceRecording {
  /** What happened: [{ time, kind, ... }], in order. */
  events = [];
  #entries;
  #compounds;
  #blocks = [];
  #size;
  /** Moments forgotten at the start, and moments kept in all. */
  #first = 0;
  #count = 0;
  #steps = 0;

  /**
   * `stage` is what the ReplayScene needs to build the place again. `drivers` has what makes each car, in
   * the order of the entries: { name, isPlayer, options }. `compounds` are the names of the tyres.
   */
  constructor({ stage, drivers, compounds = [] }) {
    this.stage = stage;
    this.drivers = drivers;
    this.#compounds = compounds;
    this.#size = WORLD_SIZE + drivers.length * CAR_SIZE;
  }

  /** Seconds since the scene opened, at the first and at the last moment. */
  get from() {
    return this.#first / RATE;
  }

  get to() {
    return Math.max(this.#count - 1, 0) / RATE;
  }

  /** Time of the next step to be recorded. */
  get now() {
    return this.#steps / 60;
  }

  /** True once there is something to see. */
  get isUseful() {
    return this.to - this.from > 2;
  }

  /** Call at each step of the game. `safetyCar` is that of the CircuitRules, or null. */
  record({ entries, atmosphere, safetyCar = null }) {
    this.#entries = entries;
    this.#steps += 1;
    if ((this.#steps - 1) % STEPS > 0) return;
    const [block, offset] = this.#open(this.#count);
    let at = offset;
    const write = (value) => {
      block[at] = value;
      at += 1;
    };
    write(atmosphere.hour);
    write(atmosphere.snowCover);
    for (const name of WEATHER) write(atmosphere.weather.values[name]);
    write(safetyCar && !safetyCar.isGone ? 1 : 0);
    for (const name of SAFETY_CAR) write(safetyCar?.[name] ?? 0);

    for (const entry of entries) {
      const { car, pit } = entry;
      const { position, velocity } = car;
      for (const value of [position.x, position.y, position.z]) write(value);
      for (const value of [velocity.x, velocity.y, velocity.z]) write(value);
      for (const [get] of LINES) write(get(car));
      write(FLAGS.reduce((sum, [get], i) => sum + (get(entry) ? 2 ** i : 0), 0));
      for (const name of STATES) write(entry[name]);
      write(pit?.state === 'box' ? pit.left : NOT_STOPPED);
      write(pit?.duration ?? 0);
      write(this.#compounds.indexOf(pit?.request?.compound ?? car.config.setup.compound));
    }
    this.#count += 1;
  }

  /** Something that happened now. `car` and `other` are kept as their numbers. */
  addEvent(kind, { car = null, other = null, ...details } = {}) {
    const number = (one) => (one ? this.#entries.findIndex((entry) => entry.car === one) : null);
    this.events.push({
      time: this.now,
      kind,
      ...details,
      car: number(car),
      other: number(other),
    });
  }

  /**
   * Gives everything back as it was at a time. `entries` are in the same order as those that were
   * recorded. Returns { hour, snowCover, weather, safetyCar }.
   */
  placeAt(time, entries) {
    const moment = Math.min(Math.max(time * RATE, this.#first), this.#count - 1);
    const index = Math.min(Math.floor(moment), Math.max(this.#count - 2, this.#first));
    const share = moment - index;
    const [a, start] = this.#open(index);
    const [b, end] = this.#open(Math.min(index + 1, this.#count - 1));
    entries.forEach((entry, i) => {
      const offset = WORLD_SIZE + i * CAR_SIZE;
      this.#placeCar(entry, a, start + offset, b, end + offset, share);
    });

    const between = (field) => lerp(a[start + field], b[end + field], share);
    const near = share < 0.5 ? [a, start] : [b, end];
    const safetyField = 2 + WEATHER.length;
    const hasSafetyCar = near[0][near[1] + safetyField] > 0;
    return {
      hour: near[0][near[1]],
      snowCover: between(1),
      weather: Object.fromEntries(WEATHER.map((name, i) => [name, between(2 + i)])),
      safetyCar: hasSafetyCar
        ? Object.fromEntries(
            // Not between the end of a lap and the start of the next one.
            SAFETY_CAR.map((name, i) => {
              const field = safetyField + 1 + i;
              const isFar = Math.abs(a[start + field] - b[end + field]) > 50;
              return [name, isFar ? near[0][near[1] + field] : between(field)];
            }),
          )
        : null,
    };
  }

  #placeCar(entry, a, start, b, end, share) {
    const { car } = entry;
    const [near, offset] = share < 0.5 ? [a, start] : [b, end];
    const gap = Math.hypot(...[0, 1, 2].map((i) => b[end + i] - a[start + i]));
    const speed = Math.hypot(a[start + 3], a[start + 4], a[start + 5]);
    // Put back on the road, or on the grid.
    const isJump = gap > (speed * 2) / RATE + JUMP;
    if (isJump) {
      car.position.fromArray(near, offset);
      car.velocity.fromArray(near, offset + 3);
    } else {
      const curve = getCurve(share);
      ['x', 'y', 'z'].forEach((axis, i) => {
        const [p, q] = [a[start + i], b[end + i]];
        const [v, w] = [a[start + 3 + i], b[end + 3 + i]];
        // The height of the ground changes without a vertical speed.
        car.position[axis] =
          axis === 'y'
            ? lerp(p, q, share)
            : curve[0] * p + curve[1] * q + (curve[2] * v + curve[3] * w) / RATE;
        car.velocity[axis] = lerp(v, w, share);
      });
    }
    LINES.forEach(([, set], i) => {
      const field = PATH + i;
      set(car, isJump ? near[offset + field] : lerp(a[start + field], b[end + field], share));
    });
    let at = offset + PATH + LINES.length;
    FLAGS.forEach(([, set], i) => set(entry, Math.floor(near[at] / 2 ** i) % 2 === 1));
    for (const name of STATES) entry[name] = near[(at += 1)];
    const left = near[(at += 1)];
    const { pit } = entry;
    pit.state = left === NOT_STOPPED ? 'out' : 'box';
    pit.left = left;
    pit.duration = near[(at += 1)];
    pit.request = { compound: this.#compounds[near[(at += 1)]] };
  }

  /** The block of memory of a moment, and where it starts there. */
  #open(moment) {
    const number = Math.floor(moment / BLOCK);
    if (!this.#blocks[number]) {
      this.#blocks[number] = new Float32Array(this.#size * BLOCK);
      const oldest = this.#first / BLOCK;
      if ((number - oldest + 1) * this.#size * BLOCK > CAPACITY) {
        this.#blocks[oldest] = null;
        this.#first += BLOCK;
      }
    }
    return [this.#blocks[number], (moment % BLOCK) * this.#size];
  }
}

/** Shares of two places and of two speeds, for a smooth curve from one to the other. */
function getCurve(t) {
  const u = 1 - t;
  return [u * u * (1 + 2 * t), t * t * (3 - 2 * t), t * u * u, -t * t * u];
}
