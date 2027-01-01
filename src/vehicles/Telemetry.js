import { radToDeg } from '@/utils/math.js';
import { getTorqueShare, MOTOR_LIMIT, getRoadSpeed } from '@/vehicles/ElectricDrivetrain.js';
import { getCompound, SURFACE_CURVES } from '@/vehicles/TyreModel.js';

const RPM = 60 / (Math.PI * 2);

/** Seconds between two readings of a drive, and the slowest speed that says something (m/s). */
const INTERVAL = 0.1;
const MIN_SPEED = 5;

/** The wheels, in the order of everything that has one value for each. */
export const CORNERS = ['Front left', 'Front right', 'Rear left', 'Rear right'];

/** How warm a tyre is for its rubber: 'cold', 'good' or 'hot'. */
export function getHeatState({ compound }, temperature) {
  const [low, high] = getCompound(compound).window;
  if (temperature < low) return 'cold';
  return temperature > high ? 'hot' : 'good';
}

/**
 * Everything that is measured on a car, as numbers to show:
 * - corners, for each wheel: temperature (°C), heat (see getHeatState), pressure (bar), wear (0 to 1),
 *   load (N), travel (mm, positive when pushed up), isOnStop, slipAngle (°), slipRatio, use (above 1,
 *   the tyre slides), surface
 * - acceleration (g): forward, side (to the right); yawRate and slipAngle in degrees, positive to the right
 * - motor: speed (rpm), torque (Nm), power (kW), cut (share taken by the traction control), charge
 * - vectoring: torque of the brakes on each front wheel to help turning (Nm)
 * - air: front, rear, drag (N), isOpen
 */
export function readTelemetry({ physics, config, angularVelocity, slipAngle }) {
  const { tyres, suspension, drivetrain, surfaces, acceleration, vectoring } = physics;
  return {
    corners: tyres.map((tyre, i) => ({
      temperature: tyre.temperature,
      heat: getHeatState(config.setup, tyre.temperature),
      pressure: tyre.pressure,
      wear: tyre.wear,
      load: suspension.loads[i],
      travel: suspension.travel[i] * 1000,
      isOnStop: suspension.stops[i],
      slipAngle: radToDeg(tyre.slipAngle),
      slipRatio: tyre.slipRatio,
      use: tyre.use,
      surface: surfaces[i],
    })),
    acceleration: { ...acceleration },
    yawRate: -radToDeg(angularVelocity),
    slipAngle: radToDeg(slipAngle),
    motor: {
      speed: drivetrain.motorSpeed,
      torque: drivetrain.torque,
      power: drivetrain.power,
      cut: drivetrain.cut,
      charge: drivetrain.charge,
    },
    vectoring: [...vectoring],
    air: {
      front: physics.downforce[0],
      rear: physics.downforce[1],
      drag: physics.drag,
      isOpen: physics.spoiler > 0.5,
    },
  };
}

/** What the motor gives at full power: [{ rpm, speed (m/s), torque (Nm, at the wheels), power (kW) }]. */
export function getMotorCurve(config, count = 41) {
  const limit = MOTOR_LIMIT * config.motorSpeed;
  return Array.from({ length: count }, (_, i) => {
    const rpm = (i / (count - 1)) * limit;
    const torque = config.motorTorque * getTorqueShare(rpm, limit);
    return {
      rpm,
      speed: getRoadSpeed(rpm, config),
      torque: torque * config.setup.finalDrive,
      power: (torque * rpm) / RPM / 1000,
    };
  });
}

const createAxle = () => ({ temperature: 0, hottest: 0, pressure: 0, wear: 0, stops: 0 });

/** What a drive did to the car, in short: for the setup screen. */
export class DriveLog {
  /** Seconds of driving that were measured, and metres. */
  time = 0;
  distance = 0;
  /** m/s, and g in each direction */
  topSpeed = 0;
  cornering = 0;
  braking = 0;
  #front = createAxle();
  #rear = createAxle();
  /** Seconds on each kind of ground. */
  #grounds = new Map();
  #wait = 0;

  /** `name` is that of the track. */
  constructor(name, car) {
    this.name = name;
    this.car = car;
  }

  /** Call at each update. */
  update(dt) {
    const { car } = this;
    if (car.held || car.speed < MIN_SPEED) return;
    this.time += dt;
    this.distance += car.speed * dt;
    this.#wait -= dt;
    if (this.#wait > 0) return;
    this.#wait = INTERVAL;
    this.#read(car);
  }

  #read({ physics, speed, airborne }) {
    const { tyres, suspension, acceleration, surfaces } = physics;
    this.topSpeed = Math.max(this.topSpeed, speed);
    this.cornering = Math.max(this.cornering, Math.abs(acceleration.side));
    this.braking = Math.max(this.braking, -acceleration.forward);
    for (const [axle, first] of [
      [this.#front, 0],
      [this.#rear, 2],
    ]) {
      axle.count = (axle.count ?? 0) + 1;
      axle.wear = Math.max(tyres[first].wear, tyres[first + 1].wear);
      let isOnStop = false;
      for (const i of [first, first + 1]) {
        axle.temperature += tyres[i].temperature / 2;
        axle.pressure += tyres[i].pressure / 2;
        axle.hottest = Math.max(axle.hottest, tyres[i].temperature);
        isOnStop ||= suspension.stops[i];
      }
      if (isOnStop && !airborne) axle.stops += 1;
    }
    const ground = surfaces[0]?.tyre;
    if (ground) this.#grounds.set(ground, (this.#grounds.get(ground) ?? 0) + 1);
  }

  /**
   * { front, rear, ground, bestPressure }, or null when nothing was measured. Temperatures and pressures
   * are averages; `stops` is the share of the time on the bump stops. `ground` is what most of the
   * drive was on, and `bestPressure` the one for it, when warm.
   */
  get summary() {
    if (this.#grounds.size === 0) return null;
    const summarize = ({ count, temperature, pressure, stops, ...rest }) => ({
      ...rest,
      temperature: temperature / count,
      pressure: pressure / count,
      stops: stops / count,
    });
    const [[ground]] = [...this.#grounds].sort((a, b) => b[1] - a[1]);
    return {
      front: summarize(this.#front),
      rear: summarize(this.#rear),
      ground,
      bestPressure: SURFACE_CURVES[ground].pressure,
    };
  }
}
