import { System } from '@/core/System.js';
import { Car } from '@/entities/Car.js';
import { clamp, degToRad, lerp, moveTowards, radToDeg, smoothstep } from '@/utils/math.js';

const GRAVITY = 9.81;

/** How firmly the angle lock holds: share of the excess corrected at each step. */
const LOCK_STRENGTH = 0.3;

/** Slipstream: how far behind another car it works, and how far to the side (m). */
const SLIPSTREAM = { from: 26, to: 6, side: 1.8, minSpeed: 15 };
/** Wake of circuit cars: seconds behind at which it ends, and its width (m), wider with the distance. */
const WAKE = { end: 2.4, side: 2, spread: 0.05, tow: [0.25, 1.3] };

/** The car is in the air once it is this far above the ground, in metres. */
const AIR_GAP = 0.03;
/** Distances from the middle of the car at which the ground is felt, to lean with it (m). */
const LEAN_REACH = { length: 1.25, width: 0.82 };
/** How quickly the car leans: on the ground, and in the air, where the nose slowly drops. */
const GROUND_LEAN_SPEED = 18;
const AIR_LEAN_SPEED = 1.6;

/** A drift needs at least this speed (m/s) and this slip angle. */
const DRIFT_MIN_SPEED = 6;
const DRIFT_MIN_ANGLE = degToRad(12);
/** A handbrake drift is over once the slip angle is back under this. */
const LOCK_RELEASE_ANGLE = degToRad(5);

/**
 * Turning the wheels past what makes the most of the front tyres only wears them: a little is allowed.
 * The tightest turn takes this share of the grip: tyres never work together at their very best.
 */
const STEER_MARGIN = 1.1;
const TURNING_SHARE = 0.82;

/**
 * Largest angle that the front wheels can turn to at a speed, when steering in a direction. It is what
 * the tightest turn at that speed takes, plus the slip at which the tyres grip best on this ground.
 */
export function getSteerLimit(car, speed, steer) {
  const { config, slipAngle, physics, surface } = car;
  const { best, drive } = physics.getGrip(surface);
  // More with the weight of the air on the wheels.
  const [front, rear] = physics.downforce;
  const press = config.aero ? 1 + Math.max(front + rear, 0) / (config.mass * GRAVITY) : 1;
  const tightest =
    (physics.wheelbase * drive.across * press * TURNING_SHARE * GRAVITY) / Math.max(speed ** 2, 1);
  const limit = Math.min(tightest + best.angle * STEER_MARGIN, config.maxSteer);
  // More when steering into a slide, to be able to catch it.
  return steer * slipAngle > 0 ? limit + Math.abs(slipAngle) : limit;
}

/**
 * Moves the cars: see vehicles/VehiclePhysics.js for what happens between them and the ground. The rest
 * is here: steering, boost, slipstream, jumps and the measure of drifts.
 *
 * A car follows the height of the ground until the ground drops faster than the car can fall. It then
 * flies, and nothing but gravity acts on it until it lands.
 *
 * Inside a step, the velocity is split into `forward` (along the car) and `side` (to its right).
 */
export class PhysicsSystem extends System {
  isSimulation = true;
  update(dt, scene) {
    const cars = [...scene.entities].filter((entity) => entity instanceof Car);
    for (const car of cars) {
      if (car.config.aero) this.#feelWake(car, cars);
      else car.slipstream = this.#getSlipstream(car, cars);
    }
    for (const entity of cars) {
      if (scene.track) entity.surface = scene.track.surfaceAt(entity.position);
      this.#step(entity, dt, scene.track);
    }
  }

  /** The strongest slipstream from the cars in front, from 0 to 1. */
  #getSlipstream(car, cars) {
    if (car.speed < SLIPSTREAM.minSpeed) return 0;
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    let strongest = 0;
    for (const other of cars) {
      if (other === car || other.speed < SLIPSTREAM.minSpeed) continue;
      const dx = other.position.x - car.position.x;
      const dz = other.position.z - car.position.z;
      const ahead = dx * sin + dz * cos;
      const aside = Math.abs(dx * cos - dz * sin);
      if (ahead <= 0 || ahead > SLIPSTREAM.from || aside > SLIPSTREAM.side) continue;
      const closeness = 1 - smoothstep(ahead, SLIPSTREAM.to, SLIPSTREAM.from);
      strongest = Math.max(strongest, closeness * (1 - (aside / SLIPSTREAM.side) ** 2));
    }
    return strongest;
  }

  /**
   * On circuits, the wake is longer: less drag on the straights, and less downforce in the corners. It is
   * measured in seconds, as drivers do.
   */
  #feelWake(car, cars) {
    car.slipstream = 0;
    car.dirtyAir = 0;
    if (car.speed < SLIPSTREAM.minSpeed) return;
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    for (const other of cars) {
      if (other === car || other.speed < SLIPSTREAM.minSpeed) continue;
      const dx = other.position.x - car.position.x;
      const dz = other.position.z - car.position.z;
      const ahead = (dx * sin + dz * cos) / car.speed;
      if (ahead <= 0 || ahead > WAKE.end) continue;
      const aside = Math.abs(dx * cos - dz * sin);
      // It gets wider, and also follows the corners.
      const reach = WAKE.side + ahead * car.speed * WAKE.spread;
      if (aside > reach) continue;
      const share = 1 - (aside / reach) ** 2;
      const tow = 1 - smoothstep(ahead, WAKE.tow[0], WAKE.tow[1]);
      const dirt = ahead < 1 ? lerp(0.4, 0.3, ahead) : 0.3 * (1 - (ahead - 1) / (WAKE.end - 1));
      car.slipstream = Math.max(car.slipstream, tow * share);
      car.dirtyAir = Math.max(car.dirtyAir, dirt * share);
    }
  }

  #step(car, dt, track) {
    const { velocity } = car;
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    const motion = {
      forward: velocity.x * sin + velocity.z * cos,
      side: -velocity.x * cos + velocity.z * sin,
      spin: car.angularVelocity,
    };

    if (car.held) {
      this.#hold(car, motion, dt);
      return;
    }
    this.#updateBoost(car, dt);
    this.#updateSteering(car, motion, dt);

    car.physics.update(dt, car, motion, track);
    this.#applyAngleLock(car, motion, dt);
    this.#updateWheels(car, motion);

    // The new heading, for the new velocity.
    car.heading += motion.spin * dt;
    const turnedSin = Math.sin(car.heading);
    const turnedCos = Math.cos(car.heading);
    const { forward, side } = motion;
    velocity.x = forward * turnedSin - side * turnedCos;
    velocity.z = forward * turnedCos + side * turnedSin;
    const groundBefore = track?.heightAt(car.position) ?? 0;
    car.position.x += velocity.x * dt;
    car.position.z += velocity.z * dt;
    car.angularVelocity = motion.spin;
    car.forwardSpeed = forward;
    if (track) this.#followGround(car, track, groundBefore, dt);
    car.syncRotation();

    this.#updateDrift(car, dt);
  }

  /** Waiting for the start: the motor pulls against the brakes. */
  #hold(car, motion, dt) {
    this.#updateSteering(car, motion, dt);
    car.velocity.set(0, 0, 0);
    car.physics.wait(car.controls.throttle);
    this.#updateWheels(car, motion);
  }

  /** What the wheels do, for effects and sounds. */
  #updateWheels(car, { forward }) {
    const { physics, config, controls, tyreSlip } = car;
    const spin = Math.max(physics.tyres[0].spin, physics.tyres[1].spin) * config.wheelRadius;
    car.wheelspin = controls.throttle > 0 ? Math.max(spin - Math.max(forward, 0), 0) : 0;
    tyreSlip.front = physics.getSliding('front');
    tyreSlip.rear = physics.getSliding('rear');
  }

  /** Height and lean of the car, on the ground or in the air. */
  #followGround(car, track, groundBefore, dt) {
    const { position, velocity } = car;
    const ground = track.heightAt(position);
    const climb = (ground - groundBefore) / dt;
    const before = velocity.y;
    const fall = before - GRAVITY * dt;
    const height = position.y + fall * dt;

    const wasAirborne = car.airborne;
    car.airborne = height > ground + (wasAirborne ? 0 : AIR_GAP);
    car.landingSpeed = wasAirborne && !car.airborne ? Math.max(climb - fall, 0) : 0;
    if (height > ground) {
      position.y = height;
      velocity.y = fall;
    } else {
      position.y = ground;
      velocity.y = climb;
    }
    car.altitude = position.y - ground;
    // The ground pushes the wheels, and the body follows on its springs.
    if (!car.airborne) car.physics.suspension.lift(velocity.y - (wasAirborne ? fall : before));

    const { length, width } = LEAN_REACH;
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    const heightAt = (along, left) =>
      track.heightAt({
        x: position.x + sin * along + cos * left,
        z: position.z + cos * along - sin * left,
      });
    car.groundPitch = Math.atan2(heightAt(length, 0) - heightAt(-length, 0), length * 2);
    car.groundRoll = Math.atan2(heightAt(0, width) - heightAt(0, -width), width * 2);

    // In the air, the nose follows the path of the car.
    const flight = Math.atan2(velocity.y, Math.max(car.speed, 5)) * Math.sign(car.forwardSpeed);
    const pitch = car.airborne ? flight : car.groundPitch;
    const roll = car.airborne ? 0 : car.groundRoll;
    const speed = car.airborne ? AIR_LEAN_SPEED : GROUND_LEAN_SPEED;
    const amount = 1 - Math.exp(-speed * dt);
    car.pitch = lerp(car.pitch, pitch, amount);
    car.roll = lerp(car.roll, roll, amount);
  }

  #updateBoost(car, dt) {
    const { config, controls } = car;
    car.boosting = controls.boost > 0 && controls.throttle > 0 && car.boost > 0;

    if (car.boosting) {
      car.boost = Math.max(car.boost - dt, 0);
    } else if (controls.boost === 0) {
      // Not while the button is held, or an empty tank would sputter.
      car.boost = Math.min(car.boost + config.boostRecharge * dt, config.boostCapacity);
    }
  }

  #updateSteering(car, { forward }, dt) {
    const { config, controls } = car;
    const limit = getSteerLimit(car, forward, controls.steer);

    const released = 1 - Math.abs(controls.steer);
    const target = clamp(
      controls.steer * limit + released * config.selfSteer * car.slipAngle,
      -config.maxSteer,
      config.maxSteer,
    );
    car.steerAngle = moveTowards(car.steerAngle, target, config.steerSpeed * dt);
  }

  /** Stops a handbrake drift from turning past the maximum angle. */
  #applyAngleLock(car, motion, dt) {
    const { controls, config } = car;
    const slipAngle = Math.atan2(motion.side, motion.forward);
    const fastEnough =
      motion.forward > 0 && Math.hypot(motion.forward, motion.side) > DRIFT_MIN_SPEED;

    if (!fastEnough) car.angleLocked = false;
    else if (controls.handbrake > 0) car.angleLocked = true;
    else if (Math.abs(slipAngle) < LOCK_RELEASE_ANGLE) car.angleLocked = false;
    if (!car.angleLocked) return;

    // Turning left makes the car slide to its right, and the other way round.
    const next = slipAngle + motion.spin * dt;
    const excess = next - clamp(next, -config.driftAngleLock, config.driftAngleLock);
    motion.spin -= (excess / dt) * LOCK_STRENGTH;
  }

  #updateDrift(car, dt) {
    const { velocity, heading, speed } = car;
    const side = -velocity.x * Math.cos(heading) + velocity.z * Math.sin(heading);
    const forward = velocity.x * Math.sin(heading) + velocity.z * Math.cos(heading);

    // Going slowly or backwards is not a drift, and the angle would mean little.
    car.slipAngle = forward > 1 ? Math.atan2(side, forward) : 0;
    car.drifting =
      !car.airborne && speed > DRIFT_MIN_SPEED && Math.abs(car.slipAngle) > DRIFT_MIN_ANGLE;
    // Wider and faster drifts are worth more: 30 degrees at 20 m/s earns 60 points per second.
    if (car.drifting) car.driftScore += (radToDeg(Math.abs(car.slipAngle)) * speed * dt) / 10;
  }
}
