import { EVENTS } from '@/core/events.js';
import { LapRecording } from '@/race/LapRecording.js';
import { pointInPolygon } from '@/utils/geometry.js';

export const RACE_STATES = {
  COUNTDOWN: 'countdown',
  RACING: 'racing',
  FINISHED: 'finished',
};

/** The count goes from 3 to 1, after a moment to look at the road (s). */
const COUNT_FROM = 3;
const COUNT_DELAY = 0.8;

/** Seconds added to the race time. */
export const PENALTIES = {
  /** Shortening the course: this, and the time that the missing metres would have taken. */
  cut: { label: 'Corner cut', seconds: 1, speed: 20 },
  /** Going past the posts. */
  limits: { label: 'Track limits', seconds: 2 },
  collision: { label: 'Collision', seconds: 2 },
};
/** Metres that can be gained off the road without a penalty. */
const CUT_TOLERANCE = 10;
/** Only hits at this speed (m/s) are penalized, and one at most in this time (s). */
const HIT_SPEED = 6;
const HIT_INTERVAL = 3;

/** A car is off the road once its middle is this far past the edge, in metres. */
const OFF_ROAD = 0.9;
/** Metres past a checkpoint at which it is missed. */
const MISSED_AFTER = 3;
/** Longest move between two updates that can go through a gate, in metres. More is a jump. */
const MAX_STEP = 10;

/**
 * The rules of a race: countdown, laps, checkpoints, penalties and positions, for any number of
 * cars. It only needs their positions, so it makes no difference who drives them.
 *
 * Each car has an entry in `entries`:
 * - lap (from 1), sector (from 0) and progress: how far around the lap it is, from 0 to 1. A little
 *   under 0 on the starting grid. It stops at a missed checkpoint, so cutting doesn't gain places
 * - position: 1 for the leader
 * - laps: those completed, [{ time, sectors, valid }]. A lap with a cut is not valid as best lap
 * - lapTime, sectors: the current lap so far
 * - penalties: [{ reason, seconds, lap }]
 * - missed: true from a missed checkpoint until the car goes back to it
 * - finished, time: race time at the finish line, without penalties
 *
 * `record` is the best lap ever on this track, { time, sectors, recording }. It is replaced when the
 * player beats it. `delta` compares the player's current lap with it, in seconds.
 */
export class RaceManager {
  #course;
  #events;
  #seconds;
  /** Kind of rolling start, and whether the leader is on the second half of the lap before it. */
  #formation;
  #isComing = false;
  /** True once the winner has arrived, on circuits: the others then finish at the end of their lap. */
  #isFlagOut = false;

  state = RACE_STATES.COUNTDOWN;
  /** Seconds left before the start. */
  countdown = COUNT_FROM + COUNT_DELAY;
  /** Seconds since the start, and since the end. */
  time = 0;
  timeSinceFinish = 0;
  delta = null;

  /**
   * `cars` are in grid order. `player` is one of them, or null. On circuits:
   * - rules: a CircuitRules; seconds: length of a race that isn't counted in laps
   * - formation: 'short' or 'lap' for a rolling start, or null for one from the grid
   */
  constructor({
    course,
    cars,
    player = null,
    lapCount,
    record = null,
    events,
    signal,
    rules = null,
    seconds = null,
    formation = null,
  }) {
    this.#course = course;
    this.#events = events;
    this.lapCount = lapCount;
    this.record = record;
    this.entries = cars.map((car, i) => this.#createEntry(car, i, car === player));
    this.player = this.entries.find(({ isPlayer }) => isPlayer) ?? null;
    for (const { car } of this.entries) car.held = !formation;
    this.rules = rules;
    this.#seconds = seconds;
    this.#formation = formation;
    rules?.attach(this);
    events.on(EVENTS.COLLISION, (collision) => this.#onCollision(collision), { signal });
  }

  /** The entries, from first to last. */
  get standings() {
    return [...this.entries].sort((a, b) => a.position - b.position);
  }

  get leader() {
    return this.entries.find(({ position }) => position === 1);
  }

  /** The cars drive to a rolling start. */
  get isRolling() {
    return this.state === RACE_STATES.COUNTDOWN && this.#formation !== null;
  }

  /** The checkpoint that a car has to go to, or the finish line. */
  nextGate(entry) {
    return this.#course.gates[entry.next];
  }

  penaltyTime(entry) {
    return entry.penalties.reduce((sum, { seconds }) => sum + seconds, 0);
  }

  /**
   * Final order: [{ entry, total, isEstimate }], with penalties in `total`. For cars that are still
   * driving, it is the time they would need at the pace they had so far.
   */
  classify() {
    const { length } = this.#course;
    const classification = this.entries.map((entry) => {
      const penalties = this.penaltyTime(entry);
      if (entry.finished) return { entry, total: entry.time + penalties, isEstimate: false };
      const covered = Math.max((entry.lap - 1 + entry.progress) * length, 1);
      const left = this.lapCount * length - covered;
      // Always after now: they have not arrived.
      const total = this.time + (this.time / covered) * left + penalties;
      return { entry, total, isEstimate: true };
    });
    // On circuits, cars can be some laps behind.
    const behind = ({ entry }) => (this.rules ? this.lapCount - entry.laps.length : 0);
    const isOut = ({ entry }) => Number(entry.retired);
    return classification.sort(
      (a, b) =>
        isOut(a) - isOut(b) ||
        (a.entry.finished && b.entry.finished ? behind(a) - behind(b) : 0) ||
        a.total - b.total,
    );
  }

  /** Call after the cars have moved. */
  update(dt) {
    if (this.isRolling) {
      this.#roll();
      this.rules?.update(dt);
      return;
    }
    if (this.state === RACE_STATES.COUNTDOWN) {
      this.#count(dt);
      return;
    }
    if (this.state === RACE_STATES.FINISHED) this.timeSinceFinish += dt;
    this.time += dt;
    for (const entry of this.entries) if (!entry.finished) this.#follow(entry, dt);
    this.#rank();
    this.rules?.update(dt);
    this.#compare();

    const isOver = this.player
      ? this.player.finished
      : this.entries.every((e) => e.finished || e.retired);
    if (isOver) this.state = RACE_STATES.FINISHED;
  }

  /** Where reset() would put a car: { position, heading }. */
  getResetPlace(entry) {
    const isFirst = entry.lap === 1 && entry.next === 0;
    return isFirst ? entry.gridPlace : this.#course.at(this.#getLastDistance(entry));
  }

  /** Puts a car back on the road, stopped, at the last checkpoint it went through. */
  reset(entry) {
    const lastDistance = this.#getLastDistance(entry);
    const { position, heading } = this.getResetPlace(entry);
    entry.car.place(position, heading);
    entry.place = this.#course.locate(position);
    entry.lastPosition.copy(position);
    const travel = this.#course.between(lastDistance, entry.place.distance);
    entry.total += travel - entry.travel;
    entry.travel = travel;
    entry.missed = false;
    entry.excursion = null;
  }

  /** The lap in progress doesn't count as best lap. */
  deleteLap(entry) {
    entry.isCut = true;
  }

  penalize(entry, penalty) {
    this.#penalize(entry, penalty);
  }

  /** Puts the cars back on the grid in the order of the race, for a new start after a red flag. */
  startAgain() {
    const field = this.standings.filter(({ finished, retired }) => !finished && !retired);
    field.forEach((entry, i) => {
      const { position, heading } = this.#course.gridPlace(i, field.length);
      entry.car.place(position, heading);
      entry.car.held = true;
      Object.assign(entry, {
        place: this.#course.locate(position),
        gridPlace: { position, heading },
        next: 0,
        sector: 0,
        sectors: [],
        lapStart: this.time,
        sectorStart: this.time,
        missed: false,
        excursion: null,
      });
      entry.lastPosition.copy(position);
      entry.travel = this.#course.between(0, entry.place.distance);
    });
    this.state = RACE_STATES.COUNTDOWN;
    this.#formation = null;
    this.countdown = COUNT_FROM + COUNT_DELAY;
  }

  /** Before a rolling start: the race begins when the first car crosses the line. */
  #roll() {
    for (const entry of this.entries) {
      entry.place = this.#course.locate(entry.car.position, entry.place.index);
      entry.lastPosition.copy(entry.car.position);
    }
    const [first] = this.entries;
    const { distance } = first.place;
    const { length } = this.#course;
    if (distance > length * 0.5) this.#isComing = true;
    const left = this.#isComing && distance > length * 0.5 ? length - distance : Infinity;
    const before = Math.ceil(this.countdown);
    this.countdown = left / Math.max(first.car.speed, 8);
    const count = Math.ceil(this.countdown);
    if (count < before && count <= COUNT_FROM && count > 0) {
      this.#events.emit(EVENTS.RACE_COUNTDOWN, { count });
    }
    if (!this.#isComing || distance > length * 0.5) return;
    for (const entry of this.entries) entry.travel = this.#course.between(0, entry.place.distance);
    this.countdown = 0;
    this.#start();
  }

  #start() {
    this.state = RACE_STATES.RACING;
    for (const { car, retired } of this.entries) if (!retired) car.held = false;
    this.rules?.onStart();
    this.#events.emit(EVENTS.RACE_STARTED);
  }

  /** Distance of the last checkpoint that a car went through, or of the start line. */
  #getLastDistance({ next }) {
    return next === 0 ? 0 : this.#course.gates[next - 1].distance;
  }

  #createEntry(car, index, isPlayer) {
    const place = this.#course.locate(car.position);
    return {
      car,
      isPlayer,
      lap: 1,
      sector: 0,
      progress: 0,
      position: index + 1,
      laps: [],
      lapTime: 0,
      sectors: [],
      penalties: [],
      missed: false,
      finished: false,
      /** Out of the race, on circuits. */
      retired: false,
      time: 0,

      // The rest is for the RaceManager only.
      /** Where it is on the course, see Course.locate(). */
      place,
      gridPlace: { position: car.position.clone(), heading: car.heading },
      lastPosition: car.position.clone(),
      /** Number of the next gate, and metres covered since the last one, and since the start. */
      next: 0,
      travel: this.#course.between(0, place.distance),
      total: 0,
      lapStart: 0,
      sectorStart: 0,
      isCut: false,
      /** Since the car left the road, or null: { total, driven, outside }. */
      excursion: null,
      lastHit: -Infinity,
      wasResetting: false,
      recording: isPlayer ? new LapRecording() : null,
    };
  }

  #count(dt) {
    // Adding up time steps leaves a tiny error, which must not make it last one step longer.
    const getCount = () => Math.ceil(this.countdown - 1e-6);
    const before = getCount();
    this.countdown = Math.max(this.countdown - dt, 0);
    const count = getCount();
    if (count === before) return;
    if (count > 0) {
      this.#events.emit(EVENTS.RACE_COUNTDOWN, { count });
      return;
    }
    this.#start();
  }

  /** Follows a car along the course after a step. */
  #follow(entry, dt) {
    const { car } = entry;
    const isResetting = car.controls.reset > 0 && !entry.retired && !this.rules?.drives(entry);
    if (isResetting && !entry.wasResetting) this.reset(entry);
    entry.wasResetting = isResetting;

    const place = this.#course.locate(car.position, entry.place.index);
    const step = this.#course.between(entry.place.distance, place.distance);
    entry.place = place;
    entry.travel += step;
    entry.total += step;

    this.#checkGate(entry, step, dt);
    this.#checkRoad(entry, step);
    entry.lastPosition.copy(car.position);
    if (entry.finished) return;

    const gate = this.nextGate(entry);
    const distance = gate.distance - gate.gap + Math.min(entry.travel, gate.gap);
    entry.progress = distance / this.#course.length;
    entry.lapTime = this.time - entry.lapStart;
    entry.recording?.record(entry.lapTime, distance, car);
  }

  /** Did the car go through the next gate, or past it? */
  #checkGate(entry, step, dt) {
    const gate = this.nextGate(entry);
    const before = entry.travel - step;
    const forwards = before < gate.gap && entry.travel >= gate.gap;
    // After missing it, a car can also come back through it from the other side.
    const backwards = !gate.finish && before > gate.gap && entry.travel <= gate.gap;

    // The pits and the joker lap also go through it.
    const isThrough = entry.place.offset <= gate.radius || this.rules?.isOnLane(entry.place);
    if ((forwards || backwards) && Math.abs(step) < MAX_STEP && isThrough) {
      // Between two updates, to be precise to the thousandth of a second.
      const share = (gate.gap - before) / step;
      this.#passGate(entry, gate, this.time - dt * (1 - share));
      return;
    }
    const missed = entry.travel > gate.gap + MISSED_AFTER;
    if (missed && !entry.missed) this.#events.emit(EVENTS.RACE_MISSED, { entry });
    entry.missed = missed;
  }

  #passGate(entry, gate, time) {
    entry.travel -= gate.gap;
    entry.next = (entry.next + 1) % this.#course.gates.length;
    entry.missed = false;
    this.#events.emit(EVENTS.RACE_CHECKPOINT, { entry, gate });
    if (gate.endsSector) this.#endSector(entry, time);
    if (!gate.finish) return;
    // A last corner cut on the way to the line belongs to this lap.
    if (entry.excursion) this.#endExcursion(entry);
    this.#endLap(entry, time);
  }

  #endSector(entry, time) {
    const { sector } = entry;
    const best = entry.isPlayer ? this.record?.sectors[sector] : undefined;
    entry.sectors.push(time - entry.sectorStart);
    entry.sectorStart = time;
    entry.sector += 1;
    this.#events.emit(EVENTS.RACE_SECTOR, {
      entry,
      sector,
      time: entry.sectors[sector],
      delta: best === undefined ? null : entry.sectors[sector] - best,
    });
  }

  #endLap(entry, time) {
    const lap = { time: time - entry.lapStart, sectors: entry.sectors, valid: !entry.isCut };
    entry.laps.push(lap);

    const isRecord = entry.isPlayer && lap.valid && (!this.record || lap.time < this.record.time);
    const previous = this.record?.time ?? null;
    if (entry.isPlayer) {
      entry.recording.finish(lap.time, this.#course.length, entry.car);
      if (isRecord) this.record = { ...lap, recording: entry.recording };
      entry.recording = new LapRecording();
    }

    // A race of some minutes ends with the lap that the leader is on.
    const isLast = this.#seconds && this.time >= this.#seconds && this.lapCount === Infinity;
    if (isLast && entry.position === 1) this.lapCount = entry.laps.length;
    entry.finished = entry.laps.length >= this.lapCount || this.#isFlagOut;
    if (entry.finished) {
      entry.time = time;
      if (this.rules) {
        this.#isFlagOut = true;
        this.rules.onFinish(entry);
      }
      entry.lapTime = lap.time;
      entry.progress = 1;
    } else {
      entry.lap += 1;
      entry.sector = 0;
      entry.sectors = [];
      entry.lapStart = time;
      entry.isCut = false;
      this.rules?.onLap(entry);
    }
    this.#events.emit(EVENTS.RACE_LAP, { entry, lap, isRecord, previous });
    if (entry.finished) this.#events.emit(EVENTS.RACE_FINISHED, { entry });
  }

  /** Watches a car that leaves the road, until it comes back. */
  #checkRoad(entry, step) {
    const { car, place } = entry;
    const isOff = place.offset > place.width / 2 + OFF_ROAD && !this.rules?.isOnLane(place);
    if (!isOff && !entry.excursion) return;
    if (isOff && !entry.excursion) this.rules?.onLimits(entry);

    entry.excursion ??= { total: entry.total - step, driven: 0, outside: false };
    const { excursion } = entry;
    excursion.driven += entry.lastPosition.distanceTo(car.position);
    if (isOff) {
      const point = { x: car.position.x, y: car.position.z };
      if (!excursion.outside && !pointInPolygon(point, this.#course.boundaries)) {
        excursion.outside = true;
        this.#penalize(entry, PENALTIES.limits);
      }
      return;
    }
    this.#endExcursion(entry);
  }

  /** Was the way off the road shorter than the road? */
  #endExcursion(entry) {
    const { excursion } = entry;
    entry.excursion = null;
    const gained = entry.total - excursion.total - excursion.driven;
    // With a missed checkpoint, the car has to go back anyway.
    if (gained < CUT_TOLERANCE || entry.missed) return;
    const { seconds, speed } = PENALTIES.cut;
    entry.isCut = true;
    this.#penalize(entry, PENALTIES.cut, Math.round((seconds + gained / speed) * 10) / 10);
  }

  #onCollision({ car, speed, solid, type }) {
    const entry = this.entries.find((candidate) => candidate.car === car);
    if (!entry || entry.finished || this.state === RACE_STATES.COUNTDOWN) return;
    if (!solid || speed < HIT_SPEED || this.time - entry.lastHit < HIT_INTERVAL) return;
    entry.lastHit = this.time;
    // Walls are a penalty by themselves.
    if (this.rules && type !== 'car') return;
    this.#penalize(entry, PENALTIES.collision);
  }

  #penalize(entry, { label, seconds }, amount = seconds) {
    if (entry.finished) return;
    const penalty = { reason: label, seconds: amount, lap: entry.lap };
    entry.penalties.push(penalty);
    this.#events.emit(EVENTS.RACE_PENALTY, { entry, penalty });
  }

  /** Those who finished come first, by time. The others are ordered by how far they are. */
  #rank() {
    const total = (entry) => entry.time + this.penaltyTime(entry);
    const order = [...this.entries].sort((a, b) => {
      if (a.finished && b.finished) return b.laps.length - a.laps.length || total(a) - total(b);
      return (
        a.retired - b.retired ||
        b.finished - a.finished ||
        b.lap - a.lap ||
        b.sector - a.sector ||
        b.progress - a.progress
      );
    });
    order.forEach((entry, i) => {
      entry.position = i + 1;
    });
  }

  #compare() {
    const { player, record } = this;
    if (!player || player.finished) return;
    const best = record?.recording.timeAt(player.progress * this.#course.length) ?? null;
    this.delta = best === null ? null : player.lapTime - best;
  }
}
