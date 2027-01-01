import { EVENTS } from '@/core/events.js';
import { getSteerLimit } from '@/systems/PhysicsSystem.js';
import { clamp, moveTowards, smoothstep, wrapAngle } from '@/utils/math.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';

/** Metres before the pits at which the car is driven to them, and how hard it brakes (m/s²). */
const TAKE_OVER = 95;
const AI_TAKE_OVER = 60;
const BRAKING = 11;
/** In front of the box (m/s²), and metres over which the car moves to it, and away from it. */
const BOX_BRAKING = 4.5;
const BOX_ENTRY = 17;
const BOX_EXIT = 13;
/** Seconds: spread of the time of a stop, chance and length of a problem, change of driver. */
const STOP_SPREAD = 0.09;
const PROBLEM = { chance: 0.05, time: [1.5, 5] };
const DRIVER_CHANGE = 9;
/** Seconds of work for each point of health, and health from which it is worth it. */
const REPAIR_TIME = 0.09;
const REPAIR_FROM = 85;
/** Metres kept behind another car in the pits. */
const QUEUE = 8;

export const PIT_STATES = { OUT: 'out', IN: 'in', BOX: 'box', LEAVING: 'leaving' };

/** Steers a car to a point that is `reach` metres ahead, as the AISystem does. */
export function steerTo(entry, target, { reach, dt }) {
  const { car } = entry;
  const aim = Math.atan2(target.x - car.position.x, target.z - car.position.z);
  const error = wrapAngle(aim - (car.heading - (car.speed > 4 ? car.slipAngle : 0)));
  const curve = (2 * Math.sin(error)) / reach;
  const angle = Math.atan(-curve * car.physics.wheelbase);
  const limit = getSteerLimit(car, car.forwardSpeed, Math.sign(angle));
  const steer = clamp(angle / Math.max(limit, 0.05), -1, 1);
  entry.steer = moveTowards(entry.steer ?? 0, steer, 6 * dt);
  car.controls.steer = entry.steer;
}

/**
 * The pits. A car that has to stop is driven there, stopped at its box, and driven back to the road, for
 * the player too. Each entry of the race gets a `pit`:
 * - state: one of PIT_STATES; request: { compound } or null, for the next time it comes by
 * - left, duration: seconds of the stop; stops: [{ lap, compound, time, total }] so far
 */
export class PitStopSystem {
  #race;
  #layout;
  #events;
  #hasDriverChanges;
  #random;

  constructor({ race, layout, events, hasDriverChanges = false, random = Math.random }) {
    this.#race = race;
    this.#layout = layout;
    this.#events = events;
    this.#hasDriverChanges = hasDriverChanges;
    this.#random = random;
    race.entries.forEach((entry, i) => {
      entry.pit = {
        state: PIT_STATES.OUT,
        request: null,
        box: layout.getBox(i % layout.pits.boxes),
        left: 0,
        duration: 0,
        enteredAt: 0,
        stops: [],
        driver: 1,
      };
    });
  }

  /** Asks for a stop at the end of this lap, or cancels it with null. */
  request(entry, compound) {
    if (entry.pit.state !== PIT_STATES.OUT || entry.finished) return;
    entry.pit.request = compound ? { compound } : null;
  }

  /** Metres to the entry of the pits. */
  getDistance({ place }) {
    return this.#layout.gap(place.distance, this.#layout.pits.entry);
  }

  /** Highest speed on the way to the pits (m/s), for a car that is going to stop. */
  getApproachSpeed(entry) {
    const left = this.getDistance(entry) + 22;
    const { speedLimit } = this.#layout.pits;
    return Math.sqrt((speedLimit / 3.6) ** 2 + 2 * BRAKING * left);
  }

  /** Is the car driven by the pits now? */
  drives(entry) {
    return entry.pit.state !== PIT_STATES.OUT;
  }

  /** Call after the race has followed the cars. */
  update(dt) {
    const { pits } = this.#layout;
    for (const entry of this.#race.entries) {
      const { pit, car } = entry;
      if (entry.retired) continue;
      if (pit.state === PIT_STATES.OUT) {
        const reach = entry.isPlayer ? TAKE_OVER : AI_TAKE_OVER;
        if (!pit.request || entry.finished || this.getDistance(entry) > reach) continue;
        pit.state = PIT_STATES.IN;
        pit.enteredAt = this.#race.time;
        this.#events.emit(EVENTS.PIT_ENTRY, { entry });
      } else if (pit.state === PIT_STATES.BOX) {
        pit.left -= dt;
        if (pit.left > 0) continue;
        this.#release(entry);
      } else if (pit.state === PIT_STATES.LEAVING) {
        const into = this.#layout.gap(pits.entry, entry.place.distance);
        const size = this.#layout.gap(pits.entry, pits.exit);
        if (into < size - pits.ramp * 0.35 || into > size + 200) continue;
        pit.state = PIT_STATES.OUT;
        car.speedLimiter = null;
        this.#events.emit(EVENTS.PIT_EXIT, { entry, time: this.#race.time - pit.enteredAt });
      }
    }
  }

  /** Sets the controls of a car that is in the pits. */
  drive(entry, dt) {
    const { pit, car, place } = entry;
    const layout = this.#layout;
    const { pits } = layout;
    const { controls, speed } = car;
    Object.assign(controls, { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: 0, reset: 0 });
    if (pit.state === PIT_STATES.BOX) return;

    const limit = pits.speedLimit / 3.6;
    const isIn = layout.gap(pits.entry, place.distance) < layout.length / 2;
    let wanted = isIn ? limit * 0.985 : this.getApproachSpeed(entry);
    car.speedLimiter = isIn ? limit : null;

    const reach = 6 + speed * 0.42;
    const ahead = layout.gap(0, place.distance + reach);
    let side = layout.getLaneSide(pits, ahead);
    if (pit.state === PIT_STATES.IN) {
      const left = layout.gap(place.distance, pit.box.at);
      if (left > layout.length / 2 || (left < 0.5 && speed < 3)) {
        this.#stop(entry);
        return;
      }
      wanted = Math.min(wanted, Math.sqrt(2 * BOX_BRAKING * Math.max(left - 0.25, 0)) + 0.35);
      const near = 1 - smoothstep(left - reach, 0, BOX_ENTRY);
      side += (pit.box.side - side) * near;
    } else {
      const gone = layout.gap(pit.box.at, place.distance);
      if (gone < layout.length / 2) {
        side +=
          (pit.box.side - side) * (1 - smoothstep(gone + reach, reach * 0.6, BOX_EXIT + reach));
      }
    }
    wanted = Math.min(wanted, this.#getQueueSpeed(entry));

    steerTo(entry, layout.placeAt(ahead, side), { reach, dt });

    const difference = wanted - speed;
    controls.throttle = difference > 0 ? clamp(0.25 + difference * 0.5, 0, 1) : 0;
    controls.brake = difference < -0.25 ? clamp(-difference * 0.35, 0.04, 1) : 0;
  }

  /** Behind the cars that are in the same part of the pits. */
  #getQueueSpeed(entry) {
    let slowest = Infinity;
    for (const other of this.#race.entries) {
      if (other === entry || other.pit.state === PIT_STATES.OUT) continue;
      const gap = this.#layout.gap(entry.place.distance, other.place.distance);
      if (gap > 40 || Math.abs(other.place.side - entry.place.side) > 2.1) continue;
      const left = Math.max(gap - QUEUE, 0);
      slowest = Math.min(slowest, Math.sqrt(other.car.speed ** 2 + 2 * 4 * left));
    }
    return slowest;
  }

  #stop(entry) {
    const { pit, car } = entry;
    const random = this.#random;
    const { stop = 12 } = CIRCUIT_CARS[car.config.id] ?? {};
    let time = stop * (car.config.pitSpeed ?? 1) * (1 + (random() * 2 - 1) * STOP_SPREAD);
    if (random() < PROBLEM.chance) {
      time += PROBLEM.time[0] + random() * (PROBLEM.time[1] - PROBLEM.time[0]);
    }
    const damage = 100 - car.health;
    if (car.health < REPAIR_FROM) time += damage * REPAIR_TIME;
    if (this.#hasDriverChanges) time = Math.max(time, DRIVER_CHANGE);
    pit.state = PIT_STATES.BOX;
    pit.left = time;
    pit.duration = time;
    car.held = true;
    this.#events.emit(EVENTS.PIT_STOP, { entry, time });
  }

  #release(entry) {
    const { pit, car } = entry;
    const { compound } = pit.request ?? car.config.setup;
    if (car.health < REPAIR_FROM) car.repair();
    car.fitTyres(compound);
    car.held = false;
    if (this.#hasDriverChanges) pit.driver += 1;
    const done = entry.lap - 1 + clamp(entry.progress, 0, 1);
    pit.stops.push({ lap: entry.lap, done, compound, time: pit.duration });
    pit.request = null;
    pit.left = 0;
    pit.state = PIT_STATES.LEAVING;
    this.#events.emit(EVENTS.PIT_RELEASE, { entry, time: pit.duration, compound });
  }
}
