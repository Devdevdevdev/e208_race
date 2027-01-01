import { clamp } from '@/utils/math.js';

const GRAVITY = 9.81;

/** Bump stops: rubber that catches the body at the end of the travel, harder and harder (N/m, N/m²). */
const STOP_STIFFNESS = 90_000;
const STOP_PROGRESSION = 6_000_000;
/** The springs get stiffer as they are pushed in: by this share for each metre. */
const PROGRESSION = 2.2;
/** How far the wheels hang down before the damper stops them (m), and how hard it does (N/m). */
const DROOP = 0.13;
const DROOP_STIFFNESS = 70_000;
/** Dampers resist more when the spring comes back than when it is pushed in. */
const REBOUND = 1.35;
const COMPRESSION = 0.65;
/** Dampers with two settings change from the first to the second at this speed (m/s). */
const FAST = 0.12;
/** Furthest that anything can go, whatever happens (m). */
const MAX_TRAVEL = 0.26;

/** Resistance of the body to pitch and roll, for each kg (m²). */
const PITCH_INERTIA = 1.55;
const ROLL_INERTIA = 0.42;

/**
 * What each type of suspension does with the wheel when the body moves.
 * - rollCentre: height of the point that the body rolls around (m)
 * - camberGain: how much the top of the wheel goes in when it is pushed up (rad per m)
 * - rollCamber: share of the body's lean that the wheel takes
 * - rollSteer: how much the wheel turns when it is pushed up (rad per m)
 * - bar: stiffness of its own against roll (N/m)
 */
const GEOMETRY = {
  /** Two arms hold each front wheel: it stays upright by itself. */
  doubleWishbone: { rollCentre: 0.09, camberGain: 0.42, rollCamber: 0.8, rollSteer: 0, bar: 0 },
  /** One beam joins the rear wheels: it twists, which resists roll and steers them a little. */
  torsionBeam: {
    rollCentre: 0.17,
    camberGain: 0.08,
    rollCamber: 0.62,
    rollSteer: 0.05,
    bar: 9000,
  },
};

/**
 * Springs, dampers and bars between the body and the four wheels. The body moves on them in three ways:
 * up and down, nose up, and left side up. From that comes the load of each tyre, which is what makes a
 * car change its balance when it brakes, accelerates or turns.
 *
 * Wheels are in this order: front left, front right, rear left, rear right.
 */
export class Suspension {
  /** Of the body, from where it rests (m, rad), and their speeds. */
  heave = 0;
  pitch = 0;
  roll = 0;
  #heaveSpeed = 0;
  #pitchSpeed = 0;
  #rollSpeed = 0;

  /** For each wheel: how far it is pushed up from where it rests (m), and the load on its tyre (N). */
  travel = [0, 0, 0, 0];
  loads = [0, 0, 0, 0];
  /** True for each wheel that is on its bump stop. */
  stops = [false, false, false, false];
  /** Speed of each damper (m/s). */
  speeds = [0, 0, 0, 0];
  /** Lean of each wheel over the ground, positive to the right; and its own steering, the same way. */
  camber = [0, 0, 0, 0];
  toe = [0, 0, 0, 0];

  #corners;
  #mass;
  #height;

  /**
   * - mass (kg), height of its centre (m), and where each wheel is from it: { x (left), z (front) }
   * - axles: for the front and the rear, { type, spring (N/m), damper (N s/m), bar (N/m), camber, toe
   *   (rad), room: travel before the bump stops (m) }. Optional: `fast`, the damper over bumps and
   *   kerbs, and `heaveSpring` (N/m), which only acts when both wheels move together
   */
  configure({ mass, height, places, axles }) {
    this.#mass = mass;
    this.#height = height;
    const wheelbase = places[0].z - places[2].z;
    this.#corners = places.map(({ x, z }, i) => {
      const axle = axles[i < 2 ? 0 : 1];
      const share = Math.abs(places[i < 2 ? 2 : 0].z) / wheelbase / 2;
      const geometry = GEOMETRY[axle.type];
      const rest = mass * GRAVITY * share;
      return { ...axle, ...geometry, bar: axle.bar + geometry.bar, x, z, rest, side: Math.sign(x) };
    });
    this.#updateWheels();
    if (this.loads[0] === 0) this.loads = this.#corners.map(({ rest }) => rest);
  }

  /** Back to rest. */
  reset() {
    this.heave = 0;
    this.pitch = 0;
    this.roll = 0;
    this.#heaveSpeed = 0;
    this.#pitchSpeed = 0;
    this.#rollSpeed = 0;
    this.travel.fill(0);
    this.speeds.fill(0);
    this.loads = this.#corners.map(({ rest }) => rest);
    this.#updateWheels();
  }

  /** The wheels just changed their speed up or down (m/s), with the ground. The body stays behind. */
  lift(change) {
    this.#heaveSpeed = clamp(this.#heaveSpeed - change, -7, 7);
  }

  /**
   * - bumps, bumpSpeeds: height of the ground under each wheel, over the flat (m), and how it changes
   * - forward, side: forces of all the tyres on each axle, [front, rear] (N, to the right)
   * - downforce: [front, rear] (N)
   * - isFlying: the wheels hang in the air
   */
  update(dt, { bumps, bumpSpeeds, forward, side, downforce, isFlying }) {
    const corners = this.#corners;
    const { travel, speeds, stops, loads } = this;
    for (let i = 0; i < 4; i += 1) {
      const { x, z } = corners[i];
      travel[i] = clamp(
        bumps[i] - this.heave - this.pitch * z - this.roll * x,
        -MAX_TRAVEL,
        MAX_TRAVEL,
      );
      speeds[i] = bumpSpeeds[i] - this.#heaveSpeed - this.#pitchSpeed * z - this.#rollSpeed * x;
    }

    let lift = 0;
    let pitching = 0;
    let rolling = 0;
    for (let i = 0; i < 4; i += 1) {
      const {
        spring,
        damper,
        fast,
        heaveSpring = 0,
        bar,
        room,
        rest,
        x,
        z,
        side: hand,
        rollCentre,
      } = corners[i];
      const push = travel[i];
      const over = push - room;
      stops[i] = over > 0;
      let force = rest + spring * push * (1 + PROGRESSION * Math.max(push, 0));
      if (over > 0) force += over * (STOP_STIFFNESS + STOP_PROGRESSION * over);
      force = Math.max(force, 0);
      force += damp(damper, fast, speeds[i]) * (speeds[i] > 0 ? COMPRESSION : REBOUND);
      // The other wheel of the axle.
      const other = i ^ 1;
      force += (heaveSpring * (push + travel[other])) / 2;
      force += (bar * (push - travel[other])) / 2;
      // The arms pass some of the weight directly, without the springs.
      const axle = i < 2 ? 0 : 1;
      const direct = isFlying ? 0 : (hand * side[axle] * rollCentre) / (2 * Math.abs(x));
      const load = isFlying ? 0 : Math.max(force + direct, 0);
      loads[i] = load;
      // A wheel that hangs can only pull at the end of its travel.
      const hanging = -DROOP - push;
      const pull = hanging > 0 ? -hanging * DROOP_STIFFNESS : 0;
      const onBody = load > 0 || isFlying ? force + pull : Math.min(force, 0) + pull;
      lift += onBody;
      pitching += onBody * z;
      rolling += onBody * x;
    }

    const mass = this.#mass;
    const rollArm = (axle) => this.#height - corners[axle * 2].rollCentre;
    pitching += (forward[0] + forward[1]) * this.#height;
    pitching -= downforce[0] * corners[0].z + downforce[1] * corners[2].z;
    rolling -= side[0] * rollArm(0) + side[1] * rollArm(1);
    // In the air, everything falls together: the springs push the wheels down.
    const weight = isFlying ? 0 : GRAVITY;
    this.#heaveSpeed += ((lift - downforce[0] - downforce[1]) / mass - weight) * dt;
    this.#pitchSpeed += (pitching / (mass * PITCH_INERTIA)) * dt;
    this.#rollSpeed += (rolling / (mass * ROLL_INERTIA)) * dt;
    this.heave = clamp(this.heave + this.#heaveSpeed * dt, -MAX_TRAVEL, MAX_TRAVEL);
    this.pitch = clamp(this.pitch + this.#pitchSpeed * dt, -0.16, 0.16);
    this.roll = clamp(this.roll + this.#rollSpeed * dt, -0.2, 0.2);
    this.#updateWheels();
  }

  /** Angles of the wheels, from where the body is. */
  #updateWheels() {
    for (let i = 0; i < 4; i += 1) {
      const { side, camber, toe, camberGain, rollCamber, rollSteer } = this.#corners[i];
      // Negative camber leans the top of both wheels towards the car: to the right for the left one.
      this.camber[i] = side * (camberGain * this.travel[i] - camber) + this.roll * rollCamber;
      this.toe[i] = side * (toe + rollSteer * this.travel[i]);
    }
  }
}

/** Force of a damper (N) at a speed. `fast` is its second setting, or undefined. */
function damp(slow, fast, speed) {
  if (fast === undefined || Math.abs(speed) <= FAST) return slow * speed;
  return Math.sign(speed) * (slow * FAST + fast * (Math.abs(speed) - FAST));
}
