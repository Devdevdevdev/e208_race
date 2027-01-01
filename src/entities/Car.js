import { Box3, Euler, Quaternion, Vector3 } from 'three';
import { Entity } from '@/core/Entity.js';
import { CarModel } from '@/entities/CarModel.js';
import { FormulaWing, RaceKit } from '@/entities/RaceKit.js';
import { SURFACES } from '@/tracks/surfaces.js';
import { degToRad, lerp, wrapAngle } from '@/utils/math.js';
import { getCarShape } from '@/vehicles/carShapes.js';
import { DEFAULT_COLOR, getCarColor } from '@/vehicles/CarColorSystem.js';
import { getRoadSpeed, MOTOR_LIMIT } from '@/vehicles/ElectricDrivetrain.js';
import { DEFAULT_SETUP } from '@/vehicles/setup.js';
import { VehiclePhysics } from '@/vehicles/VehiclePhysics.js';

const UP = new Vector3(0, 1, 0);
const tilt = new Quaternion();
const tiltAngles = new Euler();

/** Joules that make the discs of an axle glow, and how fast they cool: standing still, and in the wind. */
const BRAKE_CAPACITY = 420_000;
const BRAKE_COOLING = 0.25;
const BRAKE_WIND = 0.25;

/** Handling of the default car. Pass overrides to the Car constructor to make variants. */
export const DEFAULT_CAR = {
  /** kg, with the driver */
  mass: 1420,
  /** Distance from the middle of the car to each axle, in metres. */
  axleDistance: 1.25,
  /** How far the centre of mass is in front of the middle (m): motor and driver are at the front. */
  massOffset: 0.16,
  /** m */
  wheelRadius: 0.325,

  /** Nm. The rest of the motor is in vehicles/ElectricDrivetrain.js. */
  motorTorque: 345,
  /** Multiplies the highest speed of the motor. */
  motorSpeed: 1,
  /** N, over all four wheels at full pressure */
  brakeForce: 21000,
  /** N, rear wheels only: enough to lock them */
  handbrakeForce: 22000,

  /** Tyre grip on asphalt, in g. Multiplied by the grip of the surface. */
  tyreGrip: 1.6,
  /** Multiplies the grip on some surfaces, e.g. { mud: 1.1 }. */
  surfaceGrip: {},
  /** The same, only for braking and for accelerating. */
  brakeBite: 1,
  traction: 1.2,
  /** Sideways grip of the rear tyres relative to the front ones. Above 1, the car resists spinning. */
  rearGrip: 1.04,
  /** Multiplies the stiffness of the anti-roll bars, and the strength of the torque vectoring. */
  barStiffness: 1,
  vectoring: 1,
  /** Help against spins, from 0 to 1. */
  stability: 0.6,
  /** Fades out rotation, per second. */
  spinDamping: 0.6,
  /** Largest angle a handbrake drift can reach, so that it doesn't end in a spin. */
  driftAngleLock: degToRad(50),

  /** Furthest that the front wheels turn. They turn less at speed, see getSteerLimit. */
  maxSteer: degToRad(35),
  /** How fast they turn, in radians per second. */
  steerSpeed: degToRad(150),
  /**
   * How much the front wheels turn into a slide by themselves when the steering is released, as
   * they do on a real car. 0 = not at all, 1 = fully.
   */
  selfSteer: 0.7,

  /** Seconds of boost in a full tank, and seconds regained per second when not in use. */
  boostCapacity: 3,
  boostRecharge: 0.12,
  /** Extra motor speed behind another car, as a share. */
  slipstreamSpeed: 0.07,

  /** What can be adjusted, see vehicles/setup.js. */
  setup: DEFAULT_SETUP,
  /** What it looks like, see vehicles/carShapes.js. */
  shape: 'hatchback',

  /** True where the active spoiler is not allowed. */
  fixedSpoiler: false,
};

/** Grip of a car on a surface, in g. */
export const getGrip = ({ tyreGrip, surfaceGrip }, { name, grip }) =>
  tyreGrip * grip * (surfaceGrip[name] ?? 1);

/** Top speed on a flat road, in m/s: that of the motor. */
const getTopSpeed = (config) => getRoadSpeed(MOTOR_LIMIT * config.motorSpeed, config);

/** A rally car. The PhysicsSystem moves it according to `controls`. */
export class Car extends Entity {
  #model;
  /** Wing and splitter of the circuit cars. */
  #kit = null;
  #previousAltitude = 0;

  /**
   * `paint` is one of the colors of vehicles/CarColorSystem.js, and `livery` the decals over it:
   * { number, seed }. Without `spotlights`, the headlights shine but don't light the road: each one
   * is costly.
   */
  constructor({
    position,
    heading = 0,
    config,
    paint = DEFAULT_COLOR,
    livery = null,
    spotlights = true,
  } = {}) {
    super({ position });
    this.config = { ...DEFAULT_CAR, ...config };
    this.config.maxSpeed = getTopSpeed(this.config);
    /** Of the body, for the map. */
    this.color = getCarColor(paint).hex;
    this.paint = paint;
    this.livery = livery;
    /** Every dent so far: [{ amount, point }]. */
    this.dents = [];
    /** True if a recording says how hot the brakes are, and all the rest. */
    this.isReplayed = false;

    /**
     * Set by the InputSystem or the AI. All go from 0 to 1, except steer: -1 (left) to 1 (right).
     * `reset` asks to be put back on the road.
     */
    this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: 0, reset: 0 };
    /** True on the starting grid: the engine runs, but the car stays where it is. */
    this.held = false;

    /** m/s, in world space */
    this.velocity = new Vector3();
    /** Radians. 0 faces +Z; positive turns left. */
    this.heading = heading;
    /** Lean of the whole car with the ground, in radians: nose up, and left side up. */
    this.pitch = 0;
    this.roll = 0;
    /** The same for the ground under the car. */
    this.groundPitch = 0;
    this.groundRoll = 0;
    /** True when the wheels don't touch the ground: no grip, no drive, no steering. */
    this.airborne = false;
    /** Height above the ground, in metres. */
    this.altitude = 0;
    /** How fast the car hit the ground in the last step, in m/s. 0 except when landing. */
    this.landingSpeed = 0;
    /** Radians per second */
    this.angularVelocity = 0;
    /** Current angle of the front wheels; positive is right. */
    this.steerAngle = 0;
    /** Speed along the car's heading; negative in reverse. */
    this.forwardSpeed = 0;
    this.surface = SURFACES.dirt;
    /** Help from the car in front, which breaks the wind, from 0 to 1. */
    this.slipstream = 0;
    /** Share of the downforce lost behind another car, on circuits. */
    this.dirtyAir = 0;
    /** Whether the rules let the driver open the rear wing now, see circuit/CircuitRules.js. */
    this.canUseDrs = false;
    /** Highest speed allowed by the limiter of the pits (m/s), or null when it is off. */
    this.speedLimiter = null;

    /** Seconds left in the tank. */
    this.boost = this.config.boostCapacity;
    this.boosting = false;

    /** Angle between where the car points and where it goes; positive when sliding right. */
    this.slipAngle = 0;
    this.drifting = false;
    /** True from the pull of the handbrake until the car is straight again. */
    this.angleLocked = false;
    this.driftScore = 0;

    /** How fast the tyres slip over the ground on each axle, in m/s. Used for effects. */
    this.tyreSlip = { front: 0, rear: 0 };
    /** Extra speed of the front wheels when they spin, in m/s. */
    this.wheelspin = 0;
    /** Temperature of the brake discs, from 0 (cold) to 1 (they glow). */
    this.brakeHeat = { front: 0, rear: 0 };

    /** From 100 (new) to 0 (wrecked). */
    this.health = 100;

    const { width, height, length } = this.size;
    this.hitbox = new Box3(
      new Vector3(-width / 2, 0, -length / 2),
      new Vector3(width / 2, height, length / 2),
    );
    this.#model = new CarModel({
      color: paint,
      livery,
      axleDistance: this.config.axleDistance,
      shape: this.config.shape,
      spotlights,
    });
    this.object3D.add(this.#model.root);
    if (this.config.shape === 'formula') this.#kit = new FormulaWing(this.#model.paint);
    else if (this.config.wing) this.#kit = new RaceKit(this.config.wing);
    if (this.#kit) this.#model.addToBody(this.#kit.root);
    /** Tyres, suspension, motor and air. */
    this.physics = new VehiclePhysics(this.config, this.wheels);
    this.syncRotation();
    this.savePrevious();
  }

  /** Grip of the tyres on the ground under the car, in g. */
  get grip() {
    return getGrip(this.config, this.surface);
  }

  /** Motor, gear and battery. */
  get drivetrain() {
    return this.physics.drivetrain;
  }

  /** Of the box around it, in metres: { width, height, length }. */
  get size() {
    return getCarShape(this.config.shape).size;
  }

  /** Over the ground, in m/s */
  get speed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Resistance to rotation, as for a flat plate of the same size. */
  get inertia() {
    const { width, length } = this.size;
    return (this.config.mass * (width ** 2 + length ** 2)) / 12;
  }

  /** Changes the setup, see vehicles/setup.js. The mechanics also fit new tyres. */
  setSetup(setup) {
    this.config.setup = setup;
    this.config.maxSpeed = getTopSpeed(this.config);
    this.physics.configure();
    this.physics.renew();
  }

  /** Other tyres, new and warm, during a pit stop. */
  fitTyres(compound) {
    this.config.setup = { ...this.config.setup, compound };
    this.physics.configure();
    for (const tyre of this.physics.tyres) tyre.renew();
  }

  /** As good as new, but for the dents. */
  repair() {
    this.health = 100;
  }

  /** Puts the car somewhere else, stopped and on its wheels. */
  place(position, heading) {
    this.position.copy(position);
    // The same direction, without the full turns: the camera follows this angle.
    this.heading += wrapAngle(heading - this.heading);
    this.velocity.set(0, 0, 0);
    this.angularVelocity = 0;
    this.forwardSpeed = 0;
    this.slipAngle = 0;
    this.steerAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.airborne = false;
    this.altitude = 0;
    this.angleLocked = false;
    this.physics.stop();
    this.syncRotation();
    this.savePrevious();
  }

  /** Copies the angles to the entity's rotation. Call after changing `heading`, `pitch` or `roll`. */
  syncRotation() {
    tilt.setFromEuler(tiltAngles.set(-this.pitch, 0, this.roll));
    this.quaternion.setFromAxisAngle(UP, this.heading).multiply(tilt);
  }

  savePrevious() {
    super.savePrevious();
    this.#previousAltitude = this.altitude;
  }

  interpolate(alpha) {
    super.interpolate(alpha);
    this.#model.placeShadow(
      lerp(this.#previousAltitude, this.altitude, alpha),
      this.groundPitch - this.pitch,
      this.groundRoll - this.roll,
    );
  }

  /** Changes the color, to one of vehicles/CarColorSystem.js. */
  setPaint(paint) {
    this.color = getCarColor(paint).hex;
    this.paint = paint;
    this.#model.setColor(paint);
  }

  /** What the paint and the windows reflect. */
  setReflections(texture) {
    this.#model.setReflections(texture);
  }

  /** Draws the car as finely as can be seen from the camera. Call it once per frame. */
  setCamera({ position }) {
    this.#model.setDistance(this.object3D.position.distanceTo(position));
  }

  get headlights() {
    return this.#model.headlights;
  }

  set headlights(on) {
    this.#model.headlights = on;
  }

  /** Where each wheel touches the ground, relative to the car: front left, front right, rear... */
  get wheels() {
    return this.#model.wheelPositions;
  }

  /** Converts a point relative to the car into world space, and stores it in `target`. */
  toWorld(point, target) {
    return target.copy(point).applyQuaternion(this.quaternion).add(this.position);
  }

  /** Takes health away and dents the body around `point`, which is relative to the car. */
  applyDamage(amount, point) {
    this.health = Math.max(this.health - amount, 0);
    this.dent(amount, point);
  }

  /** Only what is seen of the damage. */
  dent(amount, point) {
    this.dents.push({ amount, point });
    this.#model.dent(point, amount);
  }

  /** Takes the dents out. */
  straighten() {
    this.dents = [];
    this.#model.straighten();
  }

  update(dt) {
    if (!this.isReplayed) this.#updateBrakes(dt);
    const { suspension, tyres, bumps, spoiler } = this.physics;
    if (this.#kit) this.#kit.open = this.config.drs ? spoiler : 0;
    this.#model.update(dt, {
      steerAngle: this.steerAngle,
      heave: suspension.heave,
      pitch: suspension.pitch,
      roll: suspension.roll,
      bumps,
      spins: tyres.map(({ spin }) => spin),
      shaking: this.airborne ? 0 : this.surface.roughness * Math.min(this.speed / 20, 1),
      braking: this.controls.brake > 0 && this.forwardSpeed > 0,
      brakeHeat: this.brakeHeat,
    });
  }

  /** The discs turn the speed that they take away into heat, and the wind cools them. */
  #updateBrakes(dt) {
    const { brakes, tyres } = this.physics;
    const speed = Math.max(this.forwardSpeed, 0) / this.config.maxSpeed;
    const cooling = Math.exp(-(BRAKE_COOLING + BRAKE_WIND * speed) * dt);
    const { discs } = this.physics;
    if (discs) {
      this.brakeHeat.front = discs.getGlow('front');
      this.brakeHeat.rear = discs.getGlow('rear');
      return;
    }
    for (const [axle, first] of [
      ['front', 0],
      ['rear', 2],
    ]) {
      let power = 0;
      for (const i of [first, first + 1]) power += brakes[i] * Math.abs(tyres[i].spin);
      const added = this.held ? 0 : (power / BRAKE_CAPACITY) * dt;
      this.brakeHeat[axle] = Math.min(this.brakeHeat[axle] * cooling + added, 1);
    }
  }
}
