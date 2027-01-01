import { System } from '@/core/System.js';
import { AICar } from '@/entities/AICar.js';
import { RacingLine } from '@/race/RacingLine.js';
import { getSteerLimit } from '@/systems/PhysicsSystem.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { clamp, degToRad, lerp, moveTowards, smoothstep, wrapAngle } from '@/utils/math.js';

const GRAVITY = 9.81;

/** Share of the grip used in corners by the worst and the best drivers. */
const CORNERING = [0.5, 0.8];
/** Share of their cornering that remains on loose ground for those who don't adapt at all. */
const LOOSE_CORNERING = 0.75;
/** Share of the grip used for braking by the calmest and the most aggressive drivers. */
const BRAKING = [0.5, 0.8];
/** The same on circuits: slicks and downforce are easier to trust. */
const CIRCUIT_CORNERING = [0.58, 0.83];
const CIRCUIT_BRAKING = [0.56, 0.78];
/** They also know every corner by heart, and make fewer mistakes: a wall is never far. */
const CIRCUIT_MISTAKES = 0.4;
/** The usual pace, for the speed limits of the safety car. */
const USUAL = { adherence: 1, cornering: 0.75, looseCornering: 0.6, braking: 0.65 };
/** Seconds between two looks at the grip, and by how much it has to change. */
const REPLAN_TIME = 2.5;
const REPLAN_CHANGE = 0.03;
/** How much of its cornering a driver without consistency can lose in a bad lap. */
const BAD_LAP = 0.35;
/** Most metres of wandering around the racing line, for the worst drivers. */
const WANDERING = 0.9;

/** Distance ahead that drivers steer towards: at a standstill, and for each m/s (m). */
const LOOKAHEAD = { base: 5, perSpeed: 0.42, max: 26 };

/** Damaged cars are driven more slowly, from this health down, and by this share at 0. */
const CAREFUL_HEALTH = 75;
const CAREFUL_SLOWDOWN = 0.3;

/** Corners that are entered sideways: loose ground, tight, and fast enough (m/s). */
const DRIFT = { grip: 0.62, radius: 42, turn: 0.6, speed: 11 };
/** Share of the grip that a corner has to need: below that, a drift would turn the car too much. */
const DRIFT_NEED = 0.5;
/** The driver catches the car when it turns in this much more than wanted (radians). */
const DRIFT_CATCH = 0.14;
/** Angle of a drift, for the calmest and the most aggressive drivers (radians). */
const DRIFT_ANGLES = [degToRad(16), degToRad(28)];
/** How early the handbrake is pulled before a corner, and how long at most (s). */
const DRIFT_EARLY = 0.4;
const DRIFT_PULL = 0.8;
/** How strongly the steering keeps the angle of a drift. */
const DRIFT_HOLD = 1.2;
/** Share of a corner after which the car is straightened. */
const DRIFT_END = 0.55;
/** Angle that the rear reaches when a driver loses it (radians). */
const MISTAKE_ANGLE = degToRad(20);
/** The same with slicks: they don't forgive more. */
const CIRCUIT_MISTAKE_ANGLE = degToRad(7);

/** On slicks, a driver eases off the pedals between these angles of the car (radians). */
const CATCHING = [degToRad(6), degToRad(14)];

/** Share of the speed given up in corners for each metre away from the racing line. */
const OFF_LINE = 0.045;

/** Chance of a mistake in a corner, for a driver without any consistency. */
const MISTAKE_CHANCE = 0.3;

/** Metres between the middles of two cars side by side, and nose to tail. */
const CAR_WIDTH = 2.15;
const CAR_LENGTH = 4.6;
/** Room kept from the edge of the road when overtaking, from the middle of the car (m). */
const EDGE = 1.2;
/** Around cars slower than this (m/s), drivers also use this much of the grass (m). */
const STOPPED_SPEED = 3;
const GRASS = 1.8;
/** Share of the grip that drivers count on to slow down behind another car. */
const FOLLOW_BRAKING = 0.45;
/** Seconds after which a driver gives up overtaking. */
const OVERTAKING_TIME = 8;

/**
 * A car is stuck when it is slower than `speed` (m/s) and gains less than `gain` (m/s²). After `time`
 * seconds the driver reverses for a while. After some attempts, or `lost` seconds away from the
 * track, they ask for a reset.
 */
const STUCK = { speed: 1.2, gain: 0.3, time: 1.2, reverse: 1.3, attempts: 2, lost: 3 };

const target = { x: 0, z: 0 };

/** Between two values, for a skill from 0.5 to 1. */
const bySkill = ([worst, best], { skill }) => lerp(worst, best, (skill - 0.5) * 2);

/**
 * Drives the AICars of a race, by setting their `controls` as a player would. At each update, a
 * driver: looks at the other cars, decides where to be on the road, steers towards a point ahead,
 * and compares the speed with the highest one that is safe there.
 */
export class AISystem extends System {
  isSimulation = true;
  #lines = new WeakMap();
  /** Where each car is on the course. */
  #places = new WeakMap();

  update(dt, scene) {
    const { race, course, cars } = scene;
    if (!race) return;
    if (!cars.some((car) => car instanceof AICar)) {
      this.#drivePits(race, dt);
      return;
    }
    if (!this.#lines.has(course)) {
      const line = new RacingLine(course, scene.track);
      this.#lines.set(course, line);
      scene.track.wearLine(line);
      if (race.rules) {
        const { speeds } = line.plan({ ...USUAL, car: cars[0].config });
        race.rules.usualSpeed = (distance) => speeds[line.indexAt(distance)];
      }
    }
    const line = this.#lines.get(course);

    for (const car of cars) {
      this.#places.set(car, course.locate(car.position, this.#places.get(car)?.index));
    }
    this.#drivePits(race, dt);
    for (const entry of race.entries) {
      if (race.rules?.drives(entry)) continue;
      if (entry.car instanceof AICar) this.#drive(entry, { line, race, course, cars, dt });
    }
  }

  /** In the pits, all the cars are driven for their drivers. */
  #drivePits({ rules, entries }, dt) {
    if (!rules) return;
    for (const entry of entries) {
      if (!rules.drives(entry)) continue;
      rules.drive(entry, dt);
      // The driver takes over from wherever the car is then.
      const { mind } = entry.car;
      if (mind) Object.assign(mind, { side: undefined, overtaking: null, stuck: 0, lost: 0 });
    }
  }

  #drive(entry, stage) {
    const { car } = entry;
    const { mind, controls } = car;
    const { race, dt } = stage;
    mind.place = this.#places.get(car);
    Object.assign(controls, { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: 0, reset: 0 });

    // On the grid: rev the engine, then react to the start.
    if (race.state !== RACE_STATES.COUNTDOWN) mind.started += dt;
    if (mind.started < car.reactionTime && !race.isRolling) {
      controls.throttle = 0.4 + 0.4 * Math.sin(race.countdown * 5 + mind.phases[0]);
      return;
    }

    if (!mind.plan || mind.planLap !== entry.lap || this.#hasOtherGrip(car, dt)) {
      this.#planLap(entry, stage);
    }
    if (this.#recover(entry, stage)) return;
    this.#watchTraffic(car, stage);
    this.#prepareCorner(car, stage);
    this.#steer(entry, stage);
    this.#usePedals(entry, stage);
  }

  /** On circuits: is it time to drive in another way, with the tyres and the rain? */
  #hasOtherGrip({ config, mind, physics }, dt) {
    if (!config.aero) return false;
    mind.sincePlan = (mind.sincePlan ?? 0) + dt;
    return mind.sincePlan > REPLAN_TIME && Math.abs(physics.tyreState - mind.tyres) > REPLAN_CHANGE;
  }

  /** Line and speeds for a lap. Some laps are better than others. */
  #planLap({ car, lap }, { line }) {
    const { mind, profile } = car;
    const { aggression, consistency, surfaceAdaptation } = profile;
    // The average of two dice: often close to the middle, rarely very bad.
    const luck = (Math.random() + Math.random()) / 2;
    const isCircuit = Boolean(car.config.aero);
    // The same luck when only the tyres are different.
    if (mind.planLap !== lap) mind.luck = luck;
    const bad = mind.luck * (1 - consistency) * (isCircuit ? BAD_LAP * 0.35 : BAD_LAP);
    const cornering = bySkill(isCircuit ? CIRCUIT_CORNERING : CORNERING, profile) * (1 - bad);
    mind.tyres = isCircuit ? car.physics.tyreState : 1;
    mind.sincePlan = 0;
    mind.planLap = lap;
    mind.plan = line.plan({
      adherence: bySkill([0.55, 1], profile),
      cornering,
      looseCornering: cornering * lerp(LOOSE_CORNERING, 1, surfaceAdaptation),
      braking: lerp(...(isCircuit ? CIRCUIT_BRAKING : BRAKING), (aggression - 0.3) / 0.6),
      car: car.config,
      tyres: mind.tyres,
    });
  }

  // Traffic

  /** Metres from a car to another along the course: negative if the other one is behind. */
  #gap(car, other, course) {
    return course.between(this.#places.get(car).distance, this.#places.get(other).distance);
  }

  /** Looks for a car to follow or to overtake, as often as the driver's reactions allow. */
  #watchTraffic(car, { line, course, cars, dt, race }) {
    const { mind, profile } = car;
    if (mind.overtaking) this.#continueOvertaking(car, { line, course, dt });

    mind.lookAgain -= dt;
    if (mind.lookAgain > 0) return;
    mind.lookAgain = car.reactionTime * (0.8 + Math.random() * 0.4);

    const { side } = mind.place;
    let ahead = null;
    let closest = Infinity;
    for (const other of cars) {
      if (other === car) continue;
      const gap = this.#gap(car, other, course);
      const aside = Math.abs(this.#places.get(other).side - side);
      // Those next to it are not in the way.
      const visible = 14 + car.speed * 1.3 + this.#getBrakingDistance(car, other);
      if (
        gap <= 0 ||
        gap > Math.min(closest, visible) ||
        (gap < CAR_LENGTH && aside > CAR_WIDTH * 0.9)
      )
        continue;
      closest = gap;
      ahead = other;
    }
    mind.traffic = ahead;
    if (race.rules?.isNeutral || race.isRolling) {
      mind.overtaking = null;
      return;
    }
    if (!ahead || mind.overtaking?.car === ahead) return;

    // Is there an opportunity?
    const closing = car.speed - ahead.speed;
    const wanted = mind.plan.speeds[line.indexAt(mind.place.distance + 10)];
    const isFaster = closing > 0.5 || wanted > ahead.speed + 1.5 || car.slipstream > 0.35;
    const reach = 5 + car.speed * lerp(0.25, 0.5, profile.aggression) + Math.max(closing, 0) * 2;
    if (!isFaster || closest > reach || car.health < 25) return;
    const direction = this.#chooseSide(car, ahead, line);
    if (direction !== 0) mind.overtaking = { car: ahead, direction, time: OVERTAKING_TIME };
  }

  #getDeceleration({ grip }) {
    return FOLLOW_BRAKING * grip * GRAVITY;
  }

  /** Metres needed to slow down to the speed of another car. */
  #getBrakingDistance(car, other) {
    if (other.speed >= car.speed) return 0;
    return (car.speed ** 2 - other.speed ** 2) / (2 * this.#getDeceleration(car));
  }

  /** How far a car reaches from its middle across the road: more when it is sideways. */
  #getHalfWidth(car, line) {
    const { heading } = line.points[line.indexAt(this.#places.get(car).distance)];
    const angle = car.heading - heading;
    const { width, length } = car.size;
    return (Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * length) / 2;
  }

  /** Room between the middles of two cars when overtaking: brave drivers need less. */
  #getRoom({ profile, size }, other, line) {
    const own = CAR_WIDTH - size.width / 2;
    return own + this.#getHalfWidth(other, line) + 0.6 * (1 - profile.aggression);
  }

  /** How far to the side the middle of a car can go to get past another one. */
  #getLimit(other, width) {
    return width / 2 + (other.speed < STOPPED_SPEED ? GRASS : -EDGE);
  }

  /** 1 to overtake on the left, -1 on the right, 0 if there is no room. */
  #chooseSide(car, other, line) {
    const { distance } = this.#places.get(other);
    const { side } = this.#places.get(other);
    const { aggression } = car.profile;
    const room = this.#getRoom(car, other, line);
    let halfWidth = Infinity;
    for (let ahead = 0; ahead <= 36; ahead += 6) {
      const { width } = line.points[line.indexAt(distance + ahead)];
      halfWidth = Math.min(halfWidth, this.#getLimit(other, width));
    }
    const corner = this.#findCorner(line, distance, 10 + car.speed * 1.2);
    const rate = (direction) => {
      const left = halfWidth - direction * side - room;
      if (left < 0) return -Infinity;
      // The inside of the next corner is the place to be. The outside takes courage.
      const isInside = corner && corner.turn * direction > 0;
      if (corner && !isInside && aggression < 0.6) return -Infinity;
      const isClose = Math.abs(this.#places.get(car).side - (side + direction * room));
      return left + (isInside ? 3 : 0) - isClose * 0.5;
    };
    const [onLeft, onRight] = [rate(1), rate(-1)];
    if (onLeft === -Infinity && onRight === -Infinity) return 0;
    return onLeft >= onRight ? 1 : -1;
  }

  /** Ends an overtaking once it is done, or when it doesn't work out. */
  #continueOvertaking(car, { line, course, dt }) {
    const { mind } = car;
    const { overtaking } = mind;
    const gap = this.#gap(car, overtaking.car, course);
    overtaking.time -= dt;
    const { side, distance } = this.#places.get(overtaking.car);
    const wanted = side + overtaking.direction * this.#getRoom(car, overtaking.car, line);
    const halfWidth = this.#getLimit(overtaking.car, line.points[line.indexAt(distance)].width);
    const isBlocked = Math.abs(wanted) > halfWidth + 0.5 && gap > CAR_LENGTH;
    if (gap < -CAR_LENGTH - 1 || gap > 45 || isBlocked || overtaking.time <= 0) {
      mind.overtaking = null;
    } else {
      overtaking.side = clamp(wanted, -halfWidth, halfWidth);
    }
  }

  // Corners

  #findCorner(line, distance, reach) {
    const length = line.count * line.spacing;
    return line.corners.find(({ from }) => (from - distance + length) % length < reach);
  }

  /** Before each corner, decides how to take it. Then does it at the right time. */
  #prepareCorner(car, { line, dt }) {
    const { mind, profile, speed } = car;
    const { distance } = mind.place;
    const next = this.#findCorner(line, distance, 25 + speed * 2);
    if (next && next !== mind.corner?.corner && this.#hasLeft(mind.corner, distance, line)) {
      mind.corner = this.#planCorner(next, car);
    }

    const plan = mind.corner;
    if (!plan) return;
    const { from, to, turn } = plan.corner;
    const into = wrapDistance(distance - from, line.count * line.spacing);
    const share = into / (to - from);
    if (mind.slide) {
      this.#continueSlide(car, share, dt);
    } else if (speed > DRIFT.speed && !car.airborne) {
      const slide = { direction: Math.sign(turn), pulling: true, time: 0 };
      if (plan.drift && into > -speed * DRIFT_EARLY && share < 0.2) {
        plan.drift = false;
        if (this.#getNeed(car, plan.corner) < DRIFT_NEED) return;
        const angle = lerp(...DRIFT_ANGLES, (profile.aggression - 0.3) / 0.6);
        mind.slide = { ...slide, angle, hold: true };
      } else if (plan.slip && share > 0.4 && share < 1) {
        plan.slip = false;
        const angle = car.config.aero ? CIRCUIT_MISTAKE_ANGLE : MISTAKE_ANGLE;
        mind.slide = { ...slide, angle, hold: false };
      }
    }
  }

  #planCorner(corner, { config, profile }) {
    const { aggression, consistency, skill } = profile;
    const isSlippery = corner.grip <= DRIFT.grip && corner.radius < DRIFT.radius;
    // Never on a circuit, where the wheels grip too well for it: the car would spin.
    const isDrift = !config.aero && isSlippery && Math.abs(corner.turn) > DRIFT.turn;
    const chance = MISTAKE_CHANCE * (1 - consistency) + 0.03 * aggression + 0.03 * (1 - skill);
    const isMistake = Math.random() < chance * (config.aero ? CIRCUIT_MISTAKES : 1);
    const isLate = isMistake && Math.random() < 0.6;
    return {
      corner,
      drift: isDrift && !isMistake && Math.random() < 0.3 + aggression * 0.6,
      /** Metres by which the braking comes too late. */
      late: isLate ? 4 + Math.random() * 8 : 0,
      /** Whether the rear steps out in the middle of the corner. */
      slip: isMistake && !isLate,
    };
  }

  /** Share of the grip that a car needs for a corner at its current speed. */
  #getNeed({ speed, config }, { radius, grip }) {
    return speed ** 2 / radius / (grip * config.tyreGrip * GRAVITY);
  }

  /** Handbrake until the car is at the angle, then the steering and the throttle hold it there. */
  #continueSlide(car, share, dt) {
    const { mind, slipAngle, speed } = car;
    const { slide } = mind;
    slide.time += dt;
    const angle = slipAngle * slide.direction;
    // Negative when the car already goes more into the corner than it should.
    const turnsInMore = (mind.error ?? 0) * slide.direction < -DRIFT_CATCH;
    if (slide.hold && turnsInMore) {
      mind.slide = null;
      return;
    }
    if (slide.pulling && (angle > slide.angle * 0.8 || slide.time > DRIFT_PULL)) {
      slide.pulling = false;
    }
    if (slide.pulling) return;
    const isOver = !slide.hold || share > DRIFT_END || speed < DRIFT.speed * 0.6;
    if (isOver || car.airborne) mind.slide = null;
  }

  #hasLeft(plan, distance, line) {
    if (!plan) return true;
    const length = line.count * line.spacing;
    return wrapDistance(distance - plan.corner.to, length) > 0;
  }

  // Controls

  #steer(entry, { line, course, cars, dt, race }) {
    const { car } = entry;
    const { mind, profile, controls, speed } = car;
    const { distance } = mind.place;
    const reach = Math.min(LOOKAHEAD.base + speed * LOOKAHEAD.perSpeed, LOOKAHEAD.max);
    const index = line.indexAt(distance + reach);

    // Slow waves around the line, of two lengths so that they don't look regular.
    const [a, b] = mind.phases;
    const wave = Math.sin(distance / 31 + a) * 0.6 + Math.sin(distance / 13 + b) * 0.4;
    let wanted = mind.plan.sides[index] + wave * bySkill([WANDERING, 0.1], profile);
    if (mind.overtaking?.side !== undefined) wanted = mind.overtaking.side;
    // Leave room to those alongside.
    for (const other of cars) {
      if (other === car || Math.abs(this.#gap(car, other, course)) > CAR_LENGTH + 0.6) continue;
      const { side } = this.#places.get(other);
      const room = CAR_WIDTH + 0.1 + this.#getHalfWidth(other, line) - car.size.width / 2;
      if (side > mind.place.side) wanted = Math.min(wanted, side - room);
      else wanted = Math.max(wanted, side + room);
    }
    const { width } = line.points[index];
    const limit = mind.overtaking ? this.#getLimit(mind.overtaking.car, width) : width / 2 - EDGE;
    wanted = clamp(wanted, -limit, limit);
    // To the pits, or to the joker lap.
    const forced = race.rules?.getWantedSide(entry, distance + reach) ?? null;
    if (forced !== null) wanted = forced;
    mind.side ??= mind.place.side;
    mind.side = moveTowards(mind.side, wanted, (2 + speed * (forced === null ? 0.12 : 0.3)) * dt);

    if (car.airborne) return;
    line.placeAt(distance + reach, mind.side, target);
    const aim = Math.atan2(target.x - car.position.x, target.z - car.position.z);
    // In a slide, what matters is where the car goes, not where it points.
    const slip = speed > 4 ? car.slipAngle : 0;
    const error = wrapAngle(aim - (car.heading - slip));
    mind.error = error;
    // Positive is right for the wheels, and left for headings.
    let angle = slip - mind.steering.update(error, dt);
    const { slide } = mind;
    if (slide?.pulling) {
      controls.handbrake = 1;
      controls.steer = -slide.direction;
      return;
    }
    // Turning the wheels more into the corner opens the angle, and less closes it.
    if (slide) angle -= (slide.direction * slide.angle - slip) * DRIFT_HOLD;
    controls.steer = this.#getSteering(car, angle);
  }

  /** The steering that turns the front wheels to an angle. The car also steers by itself. */
  #getSteering(car, angle) {
    const own = car.config.selfSteer * car.slipAngle;
    const direction = Math.sign(angle - own);
    const limit = getSteerLimit(car, car.forwardSpeed, direction);
    return clamp((angle - own) / Math.max(limit - direction * own, 0.05), -1, 1);
  }

  #usePedals(entry, { line, course, dt, race }) {
    const { car, finished } = entry;
    const { mind, controls, speed, health, profile } = car;
    const { distance } = mind.place;

    const late = mind.corner?.late ?? 0;
    let wanted = mind.plan.speeds[line.indexAt(distance + speed * dt * 2 - late)];
    wanted *= 1 - CAREFUL_SLOWDOWN * clamp(1 - health / CAREFUL_HEALTH, 0, 1);
    // Pointing the wrong way, or off the line: slower.
    wanted *= 1 - clamp(Math.abs(mind.error ?? 0) - 0.25, 0, 0.6);
    // So is a corner that is not taken on the racing line, or on the grass next to the road.
    const index = line.indexAt(distance);
    const away = Math.abs(mind.place.side - mind.plan.sides[index]);
    if (wanted < car.config.maxSpeed * 0.9) wanted *= 1 - clamp(away - 0.8, 0, 3) * OFF_LINE;
    const grip = car.surface.grip / line.grips[index];
    if (grip < 1) wanted *= Math.max(Math.sqrt(grip), 0.6);
    if (finished) wanted = Math.min(wanted, race.rules ? 32 : 20);

    // Don't run into the car in front, unless there is room to go past.
    const { traffic } = mind;
    if (traffic) {
      const gap = this.#gap(car, traffic, course);
      const aside = Math.abs(this.#places.get(traffic).side - mind.place.side);
      const reach = (car.size.width / 2 + this.#getHalfWidth(traffic, line)) * 1.12;
      if (gap > 0 && aside < reach) {
        const margin = CAR_LENGTH + 0.4 + speed * 0.12 * (1.4 - profile.aggression);
        const left = Math.max(gap - margin, 0);
        const safe = Math.sqrt(traffic.speed ** 2 + 2 * this.#getDeceleration(car) * left);
        // Too close: drop back a little.
        wanted = Math.min(wanted, gap < margin ? traffic.speed * 0.9 : safe);
      }
    }

    if (race.rules) {
      wanted = Math.min(wanted, race.rules.getSpeedLimit(entry, wanted));
      if (car.canUseDrs) controls.boost = 1;
    }

    const difference = wanted - speed;
    let throttle = clamp(0.4 + difference * 0.6, 0, 1);
    let brake = difference < -0.6 ? clamp(-difference * 0.4, 0, 1) : 0;
    if (car.config.aero && speed > 8) {
      const ease = 1 - 0.75 * smoothstep(Math.abs(car.slipAngle), ...CATCHING);
      brake *= ease;
      throttle *= ease;
    }
    if (brake > 0) throttle = 0;
    if (mind.slide?.hold && !mind.slide.pulling) throttle = Math.max(throttle, 0.5);
    // Feet take a moment to move.
    const step = dt / (0.05 + car.reactionTime * 0.3);
    mind.throttle = moveTowards(mind.throttle ?? 0, throttle, step);
    mind.brake = moveTowards(mind.brake ?? 0, brake, step);
    controls.throttle = mind.throttle;
    controls.brake = mind.brake;
  }

  // Trouble

  /** Gets the car out of where it is stuck. Returns true while it does. */
  #recover(entry, { race, course, cars, dt }) {
    const { car, missed } = entry;
    const { mind, controls, speed } = car;
    const { offset, width } = mind.place;
    if (speed > 8) mind.attempts = 0;

    if (mind.reversing > 0) {
      mind.reversing -= dt;
      controls.brake = 1;
      controls.steer = clamp((mind.error ?? 0) * 3, -1, 1);
      return true;
    }
    const isWaiting = mind.traffic && this.#gap(car, mind.traffic, course) < CAR_LENGTH + 3;
    // On slippery ground, it takes a while to pick up speed, or to go from reverse to forward.
    const isGaining = car.forwardSpeed - mind.lastSpeed > STUCK.gain * dt;
    mind.lastSpeed = car.forwardSpeed;
    const isStuck = speed < STUCK.speed && !isWaiting && !isGaining;
    const isLost = (missed || offset > width / 2 + 6) && !race.rules?.isOnLane(mind.place);
    mind.stuck = isStuck ? mind.stuck + dt : 0;
    mind.lost = isLost ? mind.lost + dt : 0;

    if (mind.lost > STUCK.lost || mind.attempts >= STUCK.attempts) {
      // Not in front of someone.
      const { position } = race.getResetPlace(entry);
      const isFree = cars.every(
        (other) => other === car || other.position.distanceTo(position) > 14,
      );
      if (!isFree) return false;
      controls.reset = 1;
      Object.assign(mind, {
        stuck: 0,
        lost: 0,
        attempts: 0,
        side: 0,
        overtaking: null,
        corner: null,
        slide: null,
      });
      mind.steering.reset();
      return true;
    }
    if (mind.stuck > STUCK.time) {
      mind.stuck = 0;
      mind.attempts += 1;
      mind.reversing = STUCK.reverse;
    }
    return false;
  }
}

/** A distance around a loop, between minus and plus half of its length. */
function wrapDistance(distance, length) {
  return distance - Math.round(distance / length) * length;
}
