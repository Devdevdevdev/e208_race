import { clamp, moveTowards, smoothstep } from '@/utils/math.js';

/** The torque is flat up to this motor speed (rpm), then falls by this power of the speed. */
export const FLAT_SPEED = 4000;
const TAPER = 0.72;
/** Fastest that the motor turns, normally and with boost (rpm). */
export const MOTOR_LIMIT = 13_500;
export const BOOST_LIMIT = 15_600;
/** End of the rev counter. */
export const MAX_MOTOR_SPEED = 16_000;
/** The torque fades out over these last turns before the limit. */
const LIMIT_FADE = 700;

/** Share of the torque in reverse, and top speed (m/s). */
const REVERSE_TORQUE = 0.55;
const REVERSE_SPEED = 12;
/** Extra torque with boost, and the battery it takes. */
const BOOST_TORQUE = 0.45;
/** Strongest braking by the motor, as a share of its torque, and the speeds at which it fades (m/s). */
const REGEN_TORQUE = 0.5;
const REGEN_FADE = [1.5, 6];
/** What reaches the wheels, and what goes back to the battery. */
const EFFICIENCY = 0.92;
/** kWh */
export const BATTERY_CAPACITY = 51;

/** Seconds that the pedal takes to act: next to nothing, but it avoids a jolt. */
const RESPONSE = 0.04;

const RPM = 60 / (Math.PI * 2);

/** Torque of the motor at a speed in rpm, as a share of the highest. */
export function getTorqueShare(rpm, limit = MOTOR_LIMIT) {
  const share = rpm <= FLAT_SPEED ? 1 : (FLAT_SPEED / rpm) ** TAPER;
  return share * (1 - clamp((rpm - (limit - LIMIT_FADE)) / LIMIT_FADE, 0, 1));
}

/** Speed of a car (m/s) when its motor turns at `rpm`. */
export const getRoadSpeed = (rpm, { wheelRadius, setup }) =>
  (rpm / RPM / setup.finalDrive) * wheelRadius;

/**
 * Motor, reduction gear and battery. There is one speed forward, and one backward; the torque is there
 * at once, and goes to the front wheels.
 * - motorSpeed: rpm; gear: 1 or -1
 * - torque: of the motor (Nm), negative when it brakes; power: kW, the same way
 * - load: how hard it works, from -1 (all the braking it can do) to 1, or more with boost
 */
export class ElectricDrivetrain {
  motorSpeed = 0;
  gear = 1;
  torque = 0;
  power = 0;
  load = 0;
  /** Share of the torque that the traction control takes away. */
  cut = 0;
  /** kWh used, and won back by braking, since the start. */
  used = 0;
  recovered = 0;

  #pedal = 0;

  get isRecovering() {
    return this.load < -0.02;
  }

  /** Share of the battery that is left, from 0 to 1. It lasts for far longer than a race. */
  get charge() {
    return clamp(0.9 - (this.used - this.recovered) / BATTERY_CAPACITY, 0, 1);
  }

  stop() {
    this.motorSpeed = 0;
    this.torque = 0;
    this.power = 0;
    this.load = 0;
    this.cut = 0;
    this.#pedal = 0;
  }

  /**
   * Torque at the wheels, both together (Nm). `wheelSpin` is their average speed (rad/s), `speed` that of
   * the car (m/s), and `limitShare` raises the highest motor speed.
   */
  drive(dt, { config, controls, wheelSpin, speed, boosting, limitShare, limiter = null }) {
    const { finalDrive, regen } = config.setup;
    const rpm = Math.abs(wheelSpin) * finalDrive * RPM;
    this.motorSpeed = rpm;
    const isReverse = this.gear < 0;
    const pedal = isReverse ? controls.brake : controls.throttle;
    // The limiter of the pits.
    const allowed = limiter === null || isReverse ? 1 : clamp((limiter - speed) * 0.8, 0, 1);
    this.#pedal = moveTowards(this.#pedal, Math.min(pedal, allowed), dt / RESPONSE);

    const boost = boosting ? 1 + BOOST_TORQUE : 1;
    const limit = (boosting ? BOOST_LIMIT : MOTOR_LIMIT) * config.motorSpeed * limitShare;
    let share = this.#pedal * getTorqueShare(rpm, limit) * boost;
    if (isReverse) {
      share *= -REVERSE_TORQUE * (1 - smoothstep(-speed, REVERSE_SPEED * 0.8, REVERSE_SPEED));
    } else if (rpm > limit) {
      share = Math.min(share, 0);
    }
    // Off the pedal, the motor becomes a generator. Never more than its power allows.
    const released = 1 - clamp(this.#pedal * 5, 0, 1);
    const braking = released * (regen / 100) * REGEN_TORQUE * smoothstep(speed, ...REGEN_FADE);
    if (!isReverse) share -= braking * Math.min(getTorqueShare(rpm, Infinity) * 1.3, 1);

    share *= 1 - this.cut;
    this.load = share;
    this.torque = share * config.motorTorque;
    this.power = (this.torque * rpm) / RPM / 1000;
    const energy = (this.power * dt) / 3600;
    if (energy > 0 !== isReverse) this.used += Math.abs(energy) / EFFICIENCY;
    else this.recovered += Math.abs(energy) * EFFICIENCY;
    return this.torque * finalDrive * EFFICIENCY;
  }
}
