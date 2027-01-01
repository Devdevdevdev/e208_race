import { PIT_STATES, PitStopSystem, steerTo } from '@/circuit/PitStopSystem.js';
import {
  getCompoundGrip,
  getPitLoss,
  learnWear,
  pickCompounds,
  planStops,
} from '@/circuit/strategy.js';
import { EVENTS } from '@/core/events.js';
import { clamp } from '@/utils/math.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';

/** Drivers only choose the second best strategy if it is not slower than this (s). */
const CLOSE_PLANS = 7;

export const FLAGS = {
  GREEN: 'green',
  VSC: 'vsc',
  SAFETY_CAR: 'safetyCar',
  RED: 'red',
  CHEQUERED: 'chequered',
};

/** Seconds behind the car in front at which the DRS can be used, and first lap of it. */
const DRS_GAP = 1;
const DRS_FROM_LAP = 2;
/** Water from which it is not allowed. */
const DRS_WATER = 0.25;

/** The third time past the white lines, the lap is deleted and there is a penalty. */
const STRIKES = 3;
const LIMITS_PENALTY = { label: 'Track limits', seconds: 5 };
const MISSED_STOP = { label: 'Missing pit stop', seconds: 30 };
const MISSED_JOKER = { label: 'No joker lap', seconds: 30 };
const TOO_FAST = { label: 'Too fast behind the safety car', seconds: 5 };
/** Below this speed (m/s), a car past the lines doesn't gain anything. */
const LIMITS_SPEED = 12;

/** Share of the usual speed under the virtual safety car, and speed of the real one (m/s). */
const VSC_SHARE = 0.6;
const SAFETY_CAR_SPEED = 28;
/** Metres that the leader keeps behind it, and at which it drives off in front of them. */
const SAFETY_CAR_GAP = 16;
const PICK_UP = 130;
/** Seconds that a neutralisation lasts at least. */
const NEUTRAL_TIME = { vsc: 14, safetyCar: 18 };
/** Seconds that the player can be too fast, and how much is tolerated (m/s). */
const SPEEDING = { time: 3, margin: 4 };

/** A car that stops for this long is in the way (s). This many at once stop the race. */
const STOPPED = { speed: 1.5, time: 5, player: 9 };
const RED_FLAG_CARS = 3;
/** Marshals take a broken car away in this time (s). */
const RECOVERY = 10;
/** They stop this far from the road, if they can (m). */
const PULL_OFF = 3.5;
/** Health at which a car can't go on, and chance that one of the others breaks down in a race. */
const BROKEN = 6;
const FAILURE = 0.035;

/** Speed of the field before a rolling start (m/s). */
export const ROLLING_SPEED = 24;
/** How fast bits of rubber gather next to the line, for each km driven by a car. */
const MARBLES = 0.006;

/** Drivers stop for other tyres when these have this much more grip, and at this wear. */
const BETTER_TYRES = 0.13;
const WORN = 0.8;

/**
 * Rules of the races on circuits, on top of those of the RaceManager: track limits, DRS, pit stops, joker lap,
 * safety car, virtual safety car and red flag. It also decides when the other drivers stop.
 *
 * `format` comes from circuit/WeekendFormat.js: { isRace, laps, seconds, stops, driverChanges }.
 */
export class CircuitRules {
  flag = FLAGS.GREEN;
  /** The safety car: { state: 'waiting' | 'leading' | 'in', at, side, speed }, or null. */
  safetyCar = null;
  pits;
  #race;
  #track;
  #layout;
  #events;
  #format;
  #random;
  /** Last car at the detection point of each DRS zone: { entry, time }. */
  #detections;
  #neutralTime = 0;
  #speeding = 0;

  constructor({ track, format, events, random = Math.random }) {
    this.#track = track;
    this.#layout = track.circuit;
    this.#format = format;
    this.#events = events;
    this.#random = random;
    this.#detections = this.#layout.drsZones.map(() => null);
  }

  /** The RaceManager calls it once its entries are ready. */
  attach(race) {
    this.#race = race;
    const { isRace, laps, driverChanges } = this.#format;
    for (const entry of race.entries) {
      entry.strikes = 0;
      entry.jokers = 0;
      entry.drs = null;
      entry.stopped = 0;
      entry.isLaneCounted = false;
      const isUnlucky = isRace && !entry.isPlayer && this.#random() < FAILURE;
      entry.failsAt = isUnlucky ? 1 + Math.floor(this.#random() * Math.max(laps ?? 6, 1)) : null;
      // When to take the longer way: not all at once.
      entry.jokerLap = 1 + Math.floor(this.#random() * Math.max(laps ?? 4, 1));
    }
    this.pits = new PitStopSystem({
      race,
      layout: this.#layout,
      events: this.#events,
      hasDriverChanges: driverChanges,
      random: this.#random,
    });
    if (isRace) for (const entry of race.entries) this.#plan(entry);
    // Before a rolling start, nobody can go faster than the others.
    if (race.isRolling) for (const { car } of race.entries) car.speedLimiter = ROLLING_SPEED;
  }

  get format() {
    return this.#format;
  }

  get layout() {
    return this.#layout;
  }

  get track() {
    return this.#track;
  }

  /** No overtaking now. */
  get isNeutral() {
    return this.flag !== FLAGS.GREEN && this.flag !== FLAGS.CHEQUERED;
  }

  /** Is a car on the pit lane or on the joker lap? */
  isOnLane(place) {
    const { pits, joker } = this.#layout;
    return this.#layout.isOnLane(pits, place) || this.#layout.isOnLane(joker, place);
  }

  /** Does something else than its driver drive this car now? */
  drives(entry) {
    return entry.retired || this.pits.drives(entry);
  }

  drive(entry, dt) {
    if (!entry.retired) {
      this.pits.drive(entry, dt);
      return;
    }
    // A broken car rolls to the side of the road, if there is no wall.
    const { car, place } = entry;
    const { controls, speed } = car;
    const isFar = place.offset > place.width / 2 + 2;
    const brake = isFar || this.#layout.type === 'street' ? 0.5 : 0.06;
    Object.assign(controls, { throttle: 0, brake, steer: 0, handbrake: 0, boost: 0, reset: 0 });
    if (speed < 1) {
      controls.brake = 0;
      return;
    }
    const reach = 9 + speed * 0.7;
    const side = Math.sign(place.side || 1) * (place.width / 2 + PULL_OFF);
    const target = this.#layout.placeAt(place.distance + reach, side);
    steerTo(entry, target, { reach, dt });
  }

  /** Where a driver of the AI has to be (metres to the left), or null for their own line. */
  getWantedSide(entry, distance) {
    const { pits, joker } = this.#layout;
    if (entry.pit.request && this.pits.getDistance(entry) < 150) {
      return this.#layout.getLaneSide(pits, pits.entry);
    }
    if (this.#takesJoker(entry) && this.#layout.isAlong(joker, distance, 20)) {
      return this.#layout.getLaneSide(joker, distance);
    }
    return null;
  }

  /** Highest speed that the rules allow (m/s). `usual` is what the driver would do. */
  getSpeedLimit(entry, usual) {
    const { joker } = this.#layout;
    let limit = Infinity;
    if (this.#race.isRolling) limit = ROLLING_SPEED;
    if (entry.pit.request && this.pits.getDistance(entry) < 260) {
      limit = this.pits.getApproachSpeed(entry);
    }
    if (this.#takesJoker(entry) && this.#layout.isAlong(joker, entry.place.distance, 25)) {
      limit = Math.min(limit, usual * 0.82, 21);
    }
    if (this.flag === FLAGS.VSC) limit = Math.min(limit, usual * VSC_SHARE);
    if (this.flag === FLAGS.SAFETY_CAR) limit = Math.min(limit, this.#getFieldSpeed(entry, usual));
    return limit;
  }

  /** Behind the safety car: the leader follows it, and the others catch up. */
  #getFieldSpeed(entry, usual) {
    const { safetyCar } = this;
    if (!safetyCar || safetyCar.state === 'waiting') return usual * VSC_SHARE;
    const isFirst =
      this.#race.standings.find(({ retired, finished }) => !retired && !finished) === entry;
    if (!isFirst) return Math.max(usual * 0.9, 12);
    if (safetyCar.state === 'in') return Math.min(usual, SAFETY_CAR_SPEED + 2);
    const gap = this.#layout.gap(entry.place.distance, safetyCar.at);
    if (gap > this.#layout.length / 2) return safetyCar.speed * 0.8;
    return Math.min(usual * 0.85, safetyCar.speed + (gap - SAFETY_CAR_GAP) * 0.35);
  }

  /** Call after the race has followed the cars. */
  update(dt) {
    const race = this.#race;
    this.pits.update(dt);
    if (race.isRolling) return;
    for (const entry of race.entries) {
      if (entry.finished || entry.retired) continue;
      this.#watchDrs(entry);
      this.#watchJoker(entry);
      this.#watchTrouble(entry, dt);
      if (this.#format.isRace && !entry.isPlayer) this.#decide(entry);
    }
    if (this.#format.isRace) this.#updateFlags(dt);
    if (!this.#format.isRace) return;
    let travelled = 0;
    for (const { car } of race.entries) travelled += car.speed * dt;
    const { marbles, water } = this.#track;
    this.#track.marbles = clamp(marbles + (travelled / 1000) * MARBLES - water * dt * 0.02, 0, 1);
  }

  /** The car is past the white line, with all of its wheels. */
  onLimits(entry) {
    if (
      this.#race.isRolling ||
      entry.car.speed < LIMITS_SPEED ||
      entry.pit.state !== PIT_STATES.OUT
    ) {
      return;
    }
    // Pushed out by a crash.
    if (this.#race.time - entry.lastHit < 2 || !entry.isPlayer) return;
    entry.strikes += 1;
    const isDeleted = entry.strikes >= STRIKES;
    if (isDeleted) {
      entry.strikes = 0;
      this.#race.deleteLap(entry);
      if (this.#format.isRace) this.#race.penalize(entry, LIMITS_PENALTY);
    }
    this.#events.emit(EVENTS.TRACK_LIMITS, { entry, strikes: entry.strikes, isDeleted });
  }

  /** A car completed a lap. */
  onLap(entry) {
    if (!this.#format.isRace) return;
    if (entry.failsAt !== null && entry.lap > entry.failsAt) this.retire(entry, 'broke down');
  }

  /** What was not done costs time. */
  onFinish(entry) {
    if (!this.#format.isRace) return;
    if (this.flag !== FLAGS.CHEQUERED) this.#setFlag(FLAGS.CHEQUERED, 'Chequered flag');
    const { stops = 0 } = this.#format;
    for (let i = entry.pit.stops.length; i < stops; i += 1) this.#race.penalize(entry, MISSED_STOP);
    if (this.#layout.joker && entry.jokers === 0) this.#race.penalize(entry, MISSED_JOKER);
    entry.car.canUseDrs = false;
    entry.car.speedLimiter = null;
  }

  retire(entry, reason) {
    if (entry.retired || entry.finished) return;
    entry.retired = true;
    entry.stopped = 0;
    entry.car.canUseDrs = false;
    this.#events.emit(EVENTS.RACE_RETIRED, { entry, reason });
  }

  // DRS

  #watchDrs(entry) {
    const { car, place, lap } = entry;
    const { drsZones } = this.#layout;
    const { isRace } = this.#format;
    const isAllowed =
      car.config.drs &&
      !this.isNeutral &&
      this.#track.water < DRS_WATER &&
      (!isRace || lap >= DRS_FROM_LAP);
    let zone = null;
    drsZones.forEach((candidate, i) => {
      const { detection, start, end } = candidate;
      const since = this.#layout.gap(detection, place.distance);
      if (since < 30 && entry.detected !== i) {
        entry.detected = i;
        const last = this.#detections[i];
        const { time } = this.#race;
        entry.drsGap = last && last.entry !== entry ? time - last.time : null;
        // Alone on the track, everyone can use it.
        entry.drs = !isRace || (entry.drsGap !== null && entry.drsGap < DRS_GAP) ? i : null;
        this.#detections[i] = { entry, time };
      }
      const into = this.#layout.gap(start, place.distance);
      if (into < this.#layout.gap(start, end)) zone = i;
    });
    if (zone === null && entry.drs !== null && entry.detected !== entry.drs) entry.drs = null;
    entry.drsZone = zone;
    const canUse = Boolean(isAllowed && zone !== null && entry.drs === zone);
    if (canUse && !car.canUseDrs) this.#events.emit(EVENTS.DRS, { entry });
    car.canUseDrs = canUse;
  }

  // Joker lap

  #takesJoker(entry) {
    const { joker } = this.#layout;
    return Boolean(joker) && !entry.isPlayer && entry.jokers === 0 && entry.lap >= entry.jokerLap;
  }

  #watchJoker(entry) {
    const { joker } = this.#layout;
    if (!joker) return;
    const isThere = this.#layout.isOnLane(joker, entry.place);
    if (isThere && !entry.isLaneCounted) {
      const into = this.#layout.gap(joker.entry, entry.place.distance);
      if (into > this.#layout.gap(joker.entry, joker.exit) * 0.4) {
        entry.isLaneCounted = true;
        entry.jokers += 1;
        this.#events.emit(EVENTS.JOKER, { entry });
      }
    }
    if (!isThere && !this.#layout.isAlong(joker, entry.place.distance)) entry.isLaneCounted = false;
  }

  // Trouble and flags

  #watchTrouble(entry, dt) {
    const { car, pit, isPlayer } = entry;
    const isStopped =
      car.speed < STOPPED.speed && pit.state === PIT_STATES.OUT && this.#race.time > 12;
    entry.stopped = isStopped ? entry.stopped + dt : 0;
    if (!isPlayer && car.health <= BROKEN && this.#format.isRace) this.retire(entry, 'is out');
  }

  #updateFlags(dt) {
    const race = this.#race;
    if (this.flag === FLAGS.CHEQUERED) return;
    this.#neutralTime += dt;
    const inTheWay = race.entries.filter((entry) => {
      if (entry.finished || entry.isRecovered) return false;
      if (entry.retired) {
        if (entry.car.speed < STOPPED.speed) entry.recovery = (entry.recovery ?? 0) + dt;
        if (entry.recovery > RECOVERY) this.#recover(entry);
        return true;
      }
      return entry.stopped > (entry.isPlayer ? STOPPED.player : STOPPED.time);
    });
    const isOnRoad = inTheWay.some(({ place }) => place.offset < place.width / 2 + 1);

    if (inTheWay.length >= RED_FLAG_CARS && this.flag !== FLAGS.RED) {
      this.#stopRace();
      return;
    }
    // Not at the very end.
    const isEnding = race.lapCount !== Infinity && race.leader.lap >= race.lapCount;
    if (this.flag === FLAGS.GREEN && inTheWay.length > 0 && !isEnding) {
      if (isOnRoad) this.callSafetyCar();
      else this.#setFlag(FLAGS.VSC, 'Virtual safety car: slow down');
    } else if (this.flag === FLAGS.VSC) {
      if (isOnRoad) this.callSafetyCar();
      else if (inTheWay.length === 0 && this.#neutralTime > NEUTRAL_TIME.vsc) this.#restart();
    }
    if (this.safetyCar) this.#moveSafetyCar(dt, inTheWay.length === 0);
    this.#watchPlayerSpeed(dt);
  }

  /** Neutralises the race. Also for tests. */
  callSafetyCar() {
    const { pits } = this.#layout;
    this.#setFlag(FLAGS.SAFETY_CAR, 'Safety car');
    const at = this.#layout.gap(0, pits.exit - pits.ramp - 6);
    this.safetyCar = { state: 'waiting', at, side: this.#layout.getLaneSide(pits, at), speed: 0 };
  }

  #setFlag(flag, text) {
    this.flag = flag;
    this.#neutralTime = 0;
    this.#speeding = 0;
    this.#events.emit(EVENTS.RACE_FLAG, { flag, text });
  }

  #restart() {
    this.safetyCar = null;
    this.#detections.fill(null);
    this.#setFlag(FLAGS.GREEN, 'Green flag');
  }

  #moveSafetyCar(dt, isClear) {
    const { safetyCar } = this;
    const race = this.#race;
    const layout = this.#layout;
    const { pits } = layout;
    const first = race.standings.find(({ retired, finished }) => !retired && !finished);
    if (!first) return;
    if (safetyCar.state === 'waiting') {
      const gap = layout.gap(first.place.distance, safetyCar.at);
      if (gap < PICK_UP && first.pit.state === PIT_STATES.OUT) safetyCar.state = 'leading';
      return;
    }
    const isIn = safetyCar.state === 'in';
    const inLane = layout.isAlong(pits, safetyCar.at);
    const wanted = isIn && inLane ? pits.speedLimit / 3.6 : SAFETY_CAR_SPEED;
    safetyCar.speed += clamp(wanted - safetyCar.speed, -7 * dt, 5 * dt);
    safetyCar.at = layout.gap(0, safetyCar.at + safetyCar.speed * dt);
    // On the way out of the pits at first, then in the middle of the road, and into them at the end.
    const lane = layout.getLaneSide(pits, safetyCar.at);
    const isLeaving = !isIn && inLane && this.#neutralTime < 60 && !safetyCar.hasLeft;
    if (!isLeaving) safetyCar.hasLeft = true;
    const side = isLeaving || (isIn && layout.isAlong(pits, safetyCar.at, 60)) ? lane : 0;
    safetyCar.side += clamp(side - safetyCar.side, -4 * dt, 4 * dt);

    if (!isIn) {
      const toPits = layout.gap(safetyCar.at, pits.entry);
      const isReady =
        isClear && this.#neutralTime > NEUTRAL_TIME.safetyCar && this.#isFieldTogether();
      if (isReady && toPits > 120 && toPits < layout.length * 0.6) {
        safetyCar.state = 'in';
        this.#events.emit(EVENTS.RACE_FLAG, {
          flag: FLAGS.SAFETY_CAR,
          text: 'Safety car in this lap',
        });
      }
      return;
    }
    // Racing again when the leader crosses the line.
    const { distance } = first.place;
    if (inLane) safetyCar.isGone = true;
    if (safetyCar.isGone && distance < layout.length / 4 && !this.#isBefore(first)) this.#restart();
  }

  /** Is the leader still in front of the line? */
  #isBefore({ place }) {
    return place.distance > this.#layout.length / 2;
  }

  #isFieldTogether() {
    const field = this.#race.standings.filter(
      ({ retired, finished, pit }) => !retired && !finished && pit.state === PIT_STATES.OUT,
    );
    const { distance } = field[0].place;
    const most = field.length * 24 + 40;
    const last = Math.max(...field.map(({ place }) => this.#layout.gap(place.distance, distance)));
    return last < most || this.#neutralTime > 60;
  }

  /** The player is not slowed down by force, but pays for it. */
  #watchPlayerSpeed(dt) {
    const { player } = this.#race;
    if (!player || player.finished || !this.isNeutral || this.pits.drives(player)) {
      this.#speeding = 0;
      return;
    }
    const limit = this.getPlayerLimit();
    const isFast = limit !== null && player.car.speed > limit + SPEEDING.margin;
    // A moment to slow down first.
    this.#speeding = isFast && this.#neutralTime > 4 ? this.#speeding + dt : 0;
    if (this.#speeding < SPEEDING.time) return;
    this.#speeding = -4;
    this.#race.penalize(player, TOO_FAST);
  }

  /** What the player can drive now (m/s), or null without a limit. For the HUD. */
  getPlayerLimit() {
    const { player } = this.#race;
    if (!player || !this.isNeutral || this.flag === FLAGS.RED) return null;
    const plan = this.usualSpeed?.(player.place.distance) ?? 45;
    const limit = this.getSpeedLimit(player, plan);
    return limit === Infinity ? null : Math.max(limit, 10);
  }

  /** A broken car goes back to its garage. */
  #recover(entry) {
    const { pits } = this.#layout;
    entry.isRecovered = true;
    const { at } = entry.pit.box;
    const spot = this.#layout.placeAt(at, pits.side * (pits.garages - 1.4));
    entry.car.place(
      entry.car.position.clone().set(spot.x, this.#layout.heightAt(spot), spot.z),
      spot.heading,
    );
    entry.car.held = true;
  }

  /** Red flag: everyone goes back to the grid, in the order of the race, and starts again. */
  #stopRace() {
    this.#setFlag(FLAGS.RED, 'Red flag: the race starts again from the grid');
    this.safetyCar = null;
    for (const entry of this.#race.entries) {
      if (entry.retired && !entry.isRecovered) this.#recover(entry);
      entry.stopped = 0;
      if (entry.retired || entry.finished) continue;
      // Work on the cars is allowed.
      if (entry.car.health < 60) entry.car.repair();
      entry.pit.state = PIT_STATES.OUT;
      entry.pit.left = 0;
      entry.car.speedLimiter = null;
    }
    this.#race.startAgain();
  }

  /** The race starts, or starts again after a red flag. */
  onStart() {
    for (const { car } of this.#race.entries) car.speedLimiter = null;
    if (this.flag === FLAGS.RED) this.#restart();
  }

  // Strategy of the other drivers

  /** What strategy.js needs to know, for the laps that a driver has left. */
  getStrategyOptions(entry) {
    const race = this.#race;
    const { car, laps, pit } = entry;
    const kilometres = this.#layout.length / 1000;
    const times = laps.map(({ time }) => time);
    const lapTime = times.length > 0 ? Math.min(...times) : (kilometres * 1000) / 38;
    const done = entry.lap - 1 + clamp(entry.progress, 0, 1);
    const total =
      race.lapCount === Infinity && this.#format.seconds
        ? Math.ceil(this.#format.seconds / lapTime)
        : race.lapCount;
    const wear = Math.max(...car.physics.tyres.map((tyre) => tyre.wear));
    const { compound } = car.config.setup;
    const wearRate = car.config.tyreWear ?? 1;
    // What these tyres told so far, or those before them.
    const last = pit.stops.at(-1);
    const driven = done - (last ? last.done : 0);
    if (driven >= 0.8) {
      entry.wearShare = learnWear({ compound, wear, laps: driven, kilometres, wearRate });
    }
    const { stop } = CIRCUIT_CARS[car.config.id];
    return {
      laps: Math.max(Math.ceil(total - done), 1),
      lapTime,
      kilometres,
      wearRate: wearRate * (entry.wearShare ?? 1),
      water: this.#track.water,
      pitLoss: getPitLoss(this.#layout, { stopTime: stop, speed: (kilometres * 1000) / lapTime }),
      minStops: Math.max((this.#format.stops ?? 0) - pit.stops.length, 0),
      current: { compound, wear },
    };
  }

  /** Before the start: which tyres, and when to change them. */
  #plan(entry) {
    if (entry.isPlayer) return;
    const { config } = entry.car;
    const options = { ...this.getStrategyOptions(entry), current: null };
    if (!Number.isFinite(options.laps)) return;
    const plans = planStops(options);
    if (plans.length === 0) return;
    // Not everyone does the same.
    const hasChoice = plans.length > 1 && plans[1].time - plans[0].time < CLOSE_PLANS;
    const plan = plans[hasChoice && this.#random() < 0.4 ? 1 : 0];
    const [first] = plan.stints;
    if (first.compound !== config.setup.compound) entry.car.fitTyres(first.compound);
    this.#follow(entry, plan);
  }

  /** `done` laps are complete when the first stint of the plan begins. */
  #follow(entry, { stints }, done = 0) {
    let lap = done;
    const stops = stints.slice(0, -1).map(({ laps }, i) => {
      lap += laps;
      return { lap, compound: stints[i + 1].compound };
    });
    // A lap sooner or later, as they feel.
    for (const stop of stops) {
      stop.lap = Math.max(stop.lap + Math.round(this.#random() * 2 - 1), done + 1);
    }
    entry.stints = stops;
  }

  /** Once a lap, on the way to the pits: stop now? */
  #decide(entry) {
    const { pit, car } = entry;
    if (pit.state !== PIT_STATES.OUT || pit.request) return;
    const left = this.pits.getDistance(entry);
    if (left > 420 || left < 270 || entry.decided === entry.lap) return;
    entry.decided = entry.lap;
    const race = this.#race;
    if (race.lapCount !== Infinity && entry.lap >= race.lapCount) return;

    const { water } = this.#track;
    const { compound } = car.config.setup;
    const [best] = pickCompounds(water);
    const isWrong = getCompoundGrip(best, water) - getCompoundGrip(compound, water) > BETTER_TYRES;
    const options = this.getStrategyOptions(entry);
    // The lap that ends in the pits is not one of the next stint.
    const after = Math.max(options.laps - 1, 1);
    const isWorn = car.physics.tyres.some(({ wear }) => wear > WORN) && after > 1;
    const next = entry.stints?.[0];
    const isDue = next && entry.lap >= next.lap;
    // A stop costs less while the others are slow; and new tyres can pass the car in front.
    const isCheap =
      next && this.isNeutral && this.safetyCar?.state !== 'in' && next.lap - entry.lap < 6;
    const isUndercut =
      next && next.lap - entry.lap === 1 && this.#getGapAhead(entry) < 1.3 && this.#random() < 0.5;
    if (!(isWrong || isWorn || isDue || isCheap || isUndercut || car.health < 45)) return;

    const plans = planStops({ ...options, current: null, laps: after, minStops: 0, maxStops: 2 });
    const plan = plans[0] ?? { stints: [{ compound: best, laps: after }] };
    pit.request = { compound: isWrong ? best : plan.stints[0].compound };
    this.#follow(entry, plan, entry.lap);
  }

  /** Seconds to the car in front. */
  #getGapAhead(entry) {
    const ahead = this.#race.entries.find(({ position }) => position === entry.position - 1);
    if (!ahead) return Infinity;
    const gap = this.#layout.gap(entry.place.distance, ahead.place.distance);
    return gap / Math.max(entry.car.speed, 10);
  }
}
