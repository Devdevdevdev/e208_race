import { Vector3 } from 'three';
import { Car } from '@/entities/Car.js';
import { PhysicsSystem } from '@/systems/PhysicsSystem.js';
import { SURFACES, WEATHER_GRIP } from '@/tracks/surfaces.js';
import { FIXED_DT } from '@/utils/constants.js';

/** Warmth of the tyres in the tests, as in the middle of a race: front and rear (°C). */
const WARM = [72, 50];
const WARM_ASPHALT = [84, 66];

/** Places to test on. `target` is the speed to reach and to stop from: 100 km/h takes too long on some. */
export const TEST_GROUNDS = {
  asphalt: { name: 'Asphalt', surface: SURFACES.asphalt, target: 100 },
  dirt: { name: 'Dirt', surface: SURFACES.dirt, target: 100 },
  gravel: { name: 'Gravel', surface: SURFACES.gravel, target: 100 },
  mud: { name: 'Mud', surface: SURFACES.mud, target: 60 },
  snow: {
    name: 'Snow',
    surface: {
      ...SURFACES.dirt,
      tyre: 'snow',
      grip: SURFACES.dirt.grip * WEATHER_GRIP.snow.dirt,
    },
    target: 60,
  },
};

/** Longest test, in seconds. */
const MAX_TIME = 25;
/** Speeds of the slow and the fast corner (km/h), and seconds before they are measured, and during. */
const CORNERS = { slow: 60, fast: 110, settle: 1, measure: 1.2 };
/** The same for circuit cars, with the speed to reach and to stop from, and their tyres (°C). */
const CIRCUIT_CORNERS = { ...CORNERS, slow: 80, fast: 180 };
const CIRCUIT_TARGET = 150;
const WARM_SLICKS = [94, 92];

const PEDALS = { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: 0, reset: 0 };
const START = new Vector3();

/** Drives a car on an endless flat ground, much faster than real time, to measure what a setup does. */
export class SetupTest {
  #physics = new PhysicsSystem();
  #car;
  #scene;

  /** `config` is that of the car, whose setup will change. */
  constructor(config) {
    this.#car = new Car({ config, spotlights: false });
    this.#scene = { entities: new Set([this.#car]), track: null };
  }

  /**
   * - acceleration: seconds to get to the target speed, or null; braking: metres to stop from it
   * - topSpeed (km/h)
   * - slow, fast: cornering in g; power: the same out of a slow corner at full throttle
   * - balance: above 0, the front slides first (understeer); below, the rear
   */
  measure(setup, ground) {
    const { surface } = TEST_GROUNDS[ground];
    const target = this.getTarget(ground);
    this.#scene.track = { surfaceAt: () => surface, heightAt: () => 0 };
    this.#car.surface = surface;
    this.#car.setSetup(setup);
    const slow = this.#corner(surface, this.speeds.slow);
    const fast = this.#corner(surface, this.speeds.fast);
    return {
      ...this.#accelerate(surface, target),
      braking: this.#brake(surface, target),
      slow: slow.grip,
      fast: fast.grip,
      balance: (slow.balance + fast.balance) / 2,
      power: this.#corner(surface, 45, 1).grip,
    };
  }

  /** Speed to reach and to stop from on a ground (km/h). */
  getTarget(ground) {
    return this.#car.config.aero ? CIRCUIT_TARGET : TEST_GROUNDS[ground].target;
  }

  /** Speeds of the slow and the fast corner (km/h). */
  get speeds() {
    return this.#car.config.aero ? CIRCUIT_CORNERS : CORNERS;
  }

  /** At a speed in km/h, on new and warm tyres. */
  #prepare(surface, speed) {
    const car = this.#car;
    car.place(START, 0);
    car.velocity.z = speed / 3.6;
    car.forwardSpeed = speed / 3.6;
    let warm = surface.tyre === 'asphalt' ? WARM_ASPHALT : WARM;
    if (car.config.aero) warm = WARM_SLICKS;
    car.physics.tyres.forEach((tyre, i) => {
      tyre.renew(warm[i < 2 ? 0 : 1]);
      tyre.spin = speed / 3.6 / car.config.wheelRadius;
    });
  }

  #run(seconds, controls, onStep) {
    const steps = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < steps; i += 1) {
      Object.assign(this.#car.controls, PEDALS, controls());
      this.#physics.update(FIXED_DT, this.#scene);
      if (onStep((i + 1) * FIXED_DT, i + 1) === false) return;
    }
  }

  #accelerate(surface, target) {
    const car = this.#car;
    this.#prepare(surface, 0);
    let acceleration = null;
    let last = 0;
    this.#run(
      MAX_TIME,
      () => ({ throttle: 1 }),
      (time, step) => {
        const speed = car.speed * 3.6;
        if (acceleration === null && speed >= target) acceleration = time;
        // Once a second: is it still gaining?
        if (step % 60 > 0) return true;
        const isDone = time > 3 && speed - last < 0.4;
        last = speed;
        return !isDone;
      },
    );
    return { acceleration, topSpeed: car.speed * 3.6 };
  }

  #brake(surface, target) {
    const car = this.#car;
    this.#prepare(surface, target);
    this.#run(
      MAX_TIME,
      () => ({ brake: 1 }),
      () => car.forwardSpeed > 0.4,
    );
    return Math.hypot(car.position.x, car.position.z);
  }

  /** Turns as hard as it can. Without `throttle`, it keeps its speed. */
  #corner(surface, speed, throttle) {
    const car = this.#car;
    this.#prepare(surface, speed);
    const hold = () => (car.speed * 3.6 < speed ? 0.6 : 0.2);
    let [grip, front, rear, count] = [0, 0, 0, 0];
    this.#run(
      CORNERS.settle + CORNERS.measure,
      () => ({ steer: 1, throttle: throttle ?? hold() }),
      (time) => {
        if (time < CORNERS.settle) return;
        const { tyres, acceleration } = car.physics;
        grip += Math.abs(acceleration.side);
        // The outside wheels do the work.
        front += Math.max(tyres[0].use, tyres[1].use);
        rear += Math.max(tyres[2].use, tyres[3].use);
        count += 1;
      },
    );
    return { grip: grip / count, balance: (front - rear) / count };
  }
}
