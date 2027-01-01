import { CONTRACTS, getFee, getReputationChange, MAX_REPUTATION } from '@/career/contracts.js';
import { CIRCUIT_CHAMPIONSHIPS, MIXED_CHAMPIONSHIPS } from '@/career/circuitChampionships.js';
import {
  getDevelopmentPoints,
  getDevelopmentPrice,
  MAX_DEVELOPMENT,
  PARTS,
} from '@/career/development.js';
import { getLicence, hasLicence, LICENCES, RALLY_SHARE } from '@/career/licences.js';
import {
  applySkills,
  getDriverLevel,
  getExperience,
  MAX_SKILL,
  PRICE_SKILL,
  PRIZE_SKILL,
  SKILLS,
} from '@/career/skills.js';
import { balance, getRacePoints } from '@/circuit/WeekendFormat.js';
import { readSaved, writeSaved } from '@/core/storage.js';
import { MAX_LEVEL, UPGRADES } from '@/entities/CarUpgrades.js';
import {
  BONUS_SHARES,
  CHAMPIONSHIPS,
  POINTS,
  PRIZE_SHARES,
  UNLOCK_POSITION,
} from '@/race/championships.js';
import { getCircuitRivals, getRivals } from '@/race/drivers.js';
import { forgetSomeBestLaps } from '@/race/records.js';
import { getCircuit } from '@/tracks/circuits.js';
import { generateRandomTrack } from '@/tracks/ProceduralTrackGenerator.js';
import { clamp, lerp } from '@/utils/math.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';

const KEY = 'career';
/** Change it when old saves can't be read anymore: they are then ignored. */
const VERSION = 1;

/** The parts of an event, in order. Practice can be skipped. */
export const SESSIONS = { PRACTICE: 'practice', QUALIFYING: 'qualifying', RACE: 'race' };

/** Every championship: `discipline` is 'rally', 'circuit' or 'mixed'. */
const ALL = [
  ...CHAMPIONSHIPS.map((championship) => ({ discipline: 'rally', ...championship })),
  ...CIRCUIT_CHAMPIONSHIPS.map((championship) => ({ discipline: 'circuit', ...championship })),
  ...MIXED_CHAMPIONSHIPS.map((championship) => ({ discipline: 'mixed', ...championship })),
];
/** Most drivers in a championship. */
const MAX_DRIVERS = 20;

/** The player, among the names of the drivers. */
export const PLAYER = 'You';

/**
 * The player's career: championships, points, money and car. Everything is saved in the browser as
 * soon as it changes. It knows nothing about driving: scenes tell it how each session ended.
 *
 * The championship being driven is the `season`:
 * - championship: its id
 * - results: for each race so far, [{ name, points }], in order of arrival
 * - grid: names from qualifying for the next race, or null before it
 * - ballast: { name: kg }, only with a balance of performance
 * - contract: key of CONTRACTS, except in rallies
 */
export class ChampionshipManager {
  #tracks;
  #state;

  constructor(tracks) {
    this.#tracks = tracks;
    this.#state = readState(readSaved(KEY));
  }

  get money() {
    return this.#state.money;
  }

  /** { [id of an upgrade]: level }, see createCarConfig(). */
  get upgrades() {
    return { ...this.#state.upgrades };
  }

  get season() {
    return this.#state.season;
  }

  /**
   * Every championship, with `isUnlocked`, or else `condition` to unlock it, and the player's best final
   * position, or null.
   */
  get championships() {
    return ALL.map((championship) => {
      const best = this.#state.best[championship.id] ?? null;
      const condition = this.#getCondition(championship);
      return { ...championship, best, isUnlocked: condition === null, condition };
    });
  }

  /** What is still needed for a championship, or null. */
  #getCondition({ id, licence }) {
    if (licence) {
      if (hasLicence(this.#state.licencePoints, licence)) return null;
      return `needs the ${LICENCES.find((one) => one.id === licence).name}`;
    }
    const previous = CHAMPIONSHIPS[CHAMPIONSHIPS.findIndex((one) => one.id === id) - 1];
    if (!previous || this.#state.best[previous.id] <= UNLOCK_POSITION) return null;
    return `finish in the top ${UNLOCK_POSITION} of ${previous.name}`;
  }

  // Driver

  get licencePoints() {
    return this.#state.licencePoints;
  }

  get reputation() {
    return this.#state.reputation;
  }

  /** { level, share, points }: `points` are those left to learn something. */
  get driver() {
    const { level, share } = getDriverLevel(this.#state.experience);
    const spent = Object.values(this.#state.skills).reduce((sum, value) => sum + value, 0);
    return { level, share, points: level - 1 - spent };
  }

  /** { [id of a skill]: level } */
  get skills() {
    return { ...this.#state.skills };
  }

  canLearn(id) {
    return this.#state.skills[id] < MAX_SKILL && this.driver.points > 0;
  }

  learn(id) {
    if (!this.canLearn(id)) throw new Error(`Skill "${id}" can't be learnt`);
    this.#state.skills[id] += 1;
    this.#save();
  }

  /** What the driver knows changes the car a little. `on` is 'rally' or 'circuit'. */
  applySkills(config, on) {
    return applySkills(config, on, this.#state.skills);
  }

  // Circuit cars

  get developmentPoints() {
    return this.#state.developmentPoints;
  }

  /** Levels of the parts of a circuit car: { [id of PARTS]: level }. */
  getDevelopment(car) {
    return { ...this.#state.development[car] };
  }

  canDevelop(car, part) {
    const price = getDevelopmentPrice(this.#state.development[car][part]);
    return price !== null && price <= this.#state.developmentPoints;
  }

  develop(car, part) {
    if (!this.canDevelop(car, part)) throw new Error(`"${part}" can't be developed`);
    this.#state.developmentPoints -= getDevelopmentPrice(this.#state.development[car][part]);
    this.#state.development[car][part] += 1;
    this.#save();
  }

  /** The contracts for a championship: [{ id, ...CONTRACTS, cost, isOffered }]. */
  getContracts(championship) {
    return Object.entries(CONTRACTS).map(([id, contract]) => {
      const cost = getFee(id, championship);
      const isOffered = this.reputation >= contract.reputation && this.money >= cost;
      return { id, ...contract, cost, isOffered };
    });
  }

  // Season

  /** The championship being driven, or null. */
  get championship() {
    return ALL.find(({ id }) => id === this.season?.championship) ?? null;
  }

  /** Number of the next event, from 0. */
  get round() {
    return this.season.results.length;
  }

  get isSeasonOver() {
    return this.round >= this.championship.events.length;
  }

  /** Begins a championship, for a team of CONTRACTS on circuits. One that was not finished is lost. */
  start(id, contract = 'privateer') {
    const championship = this.championships.find((candidate) => candidate.id === id);
    if (!championship?.isUnlocked) throw new Error(`Championship "${id}" is not unlocked`);
    const offer = this.getContracts(championship).find((one) => one.id === contract);
    if (!offer?.isOffered) throw new Error(`There is no contract "${contract}"`);
    this.#state.money -= offer.cost;
    this.#state.season = { championship: id, results: [], grid: null, ballast: {}, contract };
    this.#save();
  }

  /** Leaves the championship: a finished one after its results, or one that is given up. */
  leave() {
    this.#state.season = null;
    this.#save();
  }

  /** Track of an event: { id, definition }. Random ones are made the first time. */
  getTrack(round = this.round) {
    const { id: championship, events } = this.championship;
    const { track, name, random, lapCount, circuit, changes } = events[round];
    if (circuit) {
      const id = `circuit:${circuit}:${Object.values(changes ?? {}).join('-')}`;
      const definition = getCircuit(circuit, changes);
      if (!this.#tracks.has(id)) this.#tracks.add(id, definition, { hidden: true });
      return { id, definition };
    }
    if (track && !lapCount) return { id: track, definition: this.#tracks.get(track) };
    const id = `career:${championship}:${round + 1}`;
    if (!this.#tracks.has(id)) {
      const definition = track ? this.#tracks.get(track) : generateRandomTrack(random);
      const changes = { name: name ?? definition.name, lapCount: lapCount ?? definition.lapCount };
      this.#tracks.add(id, { ...definition, ...changes }, { hidden: true });
    }
    return { id, definition: this.#tracks.get(id) };
  }

  /** Time of the year of the next event, from 0 (spring) to 3 (winter): the championship goes through it. */
  get timeOfYear() {
    const { seasons, events } = this.championship;
    return lerp(...seasons, this.round / Math.max(events.length - 1, 1));
  }

  /** The other drivers: [{ name, color, profile }]. `level` is the "opponents" setting. */
  getRivals(level) {
    const { skills, cars, discipline } = this.championship;
    if (discipline === 'rally') return getRivals(skills, level);
    return getCircuitRivals(cars - 1, skills, level);
  }

  /** True if the next event is on a circuit: it is driven as a weekend, see getWeekend(). */
  get isOnCircuit() {
    return !this.isSeasonOver && Boolean(this.championship.events[this.round].circuit);
  }

  /** What a CircuitEvent needs for the next event. `level` is the "opponents" setting. */
  getWeekend(level) {
    const { championship, season, round } = this;
    const {
      distance,
      seconds = null,
      stops = 0,
      start,
      driverChanges,
    } = championship.events[round];
    const { id, definition } = this.getTrack();
    const { car, isSpec, name } = championship;
    const { parts } = CONTRACTS[season.contract];
    const development = this.getDevelopment(car);
    if (isSpec) for (const part of Object.keys(PARTS)) development[part] = 0;
    else for (const part of Object.keys(PARTS)) development[part] += parts;
    const laps = distance ? Math.max(Math.round(distance / definition.length), 2) : null;
    return {
      track: id,
      title: `${name} · event ${round + 1} of ${championship.events.length}`,
      car,
      rivals: this.getRivals(level),
      race: { laps, seconds, stops, start, driverChanges },
      development,
      ballast: season.ballast,
      grid: season.grid,
      applySkills: (config) => this.applySkills(config, 'circuit'),
      onGrid: (grid) => {
        season.grid = grid;
        this.#save();
      },
      onRace: ({ classification }) => {
        const reward = this.finishRace(classification);
        return { ...reward, standings: this.standings };
      },
    };
  }

  /** Points of everyone so far: [{ name, points, places }], the leader first. */
  get standings() {
    const drivers = new Map(
      [PLAYER, ...this.getRivals().map(({ name }) => name)].map((name) => [
        name,
        { name, points: 0, places: Array(MAX_DRIVERS).fill(0) },
      ]),
    );
    for (const result of this.season.results) {
      result.forEach(({ name, points }, place) => {
        const driver = drivers.get(name);
        // Someone from an old save, who doesn't drive anymore.
        if (!driver) return;
        driver.points += points;
        driver.places[place] += 1;
      });
    }
    // With the same points, the one with more wins is ahead, then more second places...
    const compare = (a, b) => {
      const place = a.places.findIndex((count, i) => count !== b.places[i]);
      return b.points - a.points || (place < 0 ? 0 : b.places[place] - a.places[place]);
    };
    return [...drivers.values()].sort(compare);
  }

  /** Can this session be driven now? Qualifying is done once, and has to come before the race. */
  canDrive(session) {
    if (this.isSeasonOver) return false;
    if (session === SESSIONS.QUALIFYING) return this.season.grid === null;
    if (session === SESSIONS.RACE) return this.season.grid !== null;
    return true;
  }

  /**
   * Ends qualifying. `times` are [{ name, time }] for everyone; `time` is null without a valid lap,
   * and these start last. Returns them in the order of the grid.
   */
  finishQualifying(times) {
    if (!this.canDrive(SESSIONS.QUALIFYING)) throw new Error('Qualifying is not possible now');
    const order = [...times].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || 0);
    this.season.grid = order.map(({ name }) => name);
    this.#save();
    return order;
  }

  /**
   * Ends a race. `order` is [{ name, retired }], in order of arrival; those who retired get nothing.
   * Returns { points, prize, xp, notes, pointsOf, position, bonus, unlocked }: what the player earned.
   * `pointsOf` has the points of everyone, by name, and `notes` other news. The last three are the final
   * position, the bonus and the name of the next championship, after the last race only.
   */
  finishRace(order) {
    if (!this.canDrive(SESSIONS.RACE)) throw new Error('The race is not possible now');
    const { season, championship } = this;
    const isCircuit = this.isOnCircuit;
    // Only races on circuits have a point for the fastest lap.
    const pointsOf = getRacePoints(
      order.map(({ name, retired = false, bestLap = null }) => ({
        name,
        retired,
        bestLap: isCircuit ? bestLap : null,
      })),
      POINTS,
    );
    const result = order.map(({ name }) => ({ name, points: pointsOf[name] }));
    season.results.push(result);
    season.grid = null;

    const place = order.findIndex(({ name }) => name === PLAYER);
    const isRetired = Boolean(order[place].retired);
    const contract = CONTRACTS[season.contract];
    const bargain = 1 + PRIZE_SKILL * this.#state.skills.negotiation;
    const won = isRetired ? 0 : championship.prize * (PRIZE_SHARES[place] ?? 0);
    const prize = (won * contract.share + championship.prize * contract.salary) * bargain;
    const reward = {
      points: result[place].points,
      pointsOf,
      xp: getExperience(place, order.length, isRetired),
      notes: [],
      prize: Math.round(prize),
      position: null,
      bonus: 0,
      unlocked: null,
    };
    if (championship.hasBalance) {
      season.ballast = balance(
        order.map(({ name }) => name),
        season.ballast,
      );
      const own = season.ballast[PLAYER];
      if (own > 0) reward.notes.push(`Balance of performance: +${own} kg at the next race`);
    }
    this.#learnFrom(reward, { place, isRetired, isCircuit, contract });
    if (this.isSeasonOver) this.#endSeason(reward);
    this.#state.money += reward.prize + reward.bonus;
    this.#save();
    return reward;
  }

  /** Experience, reputation, licence and development after a race. */
  #learnFrom({ points, xp, notes }, { place, isRetired, isCircuit, contract }) {
    const state = this.#state;
    const before = { level: this.driver.level, licence: getLicence(state.licencePoints) };
    state.experience += xp;
    state.licencePoints += isCircuit ? points : Math.round(points * RALLY_SHARE);
    const change = getReputationChange(place, isRetired);
    state.reputation = clamp(state.reputation + change, 0, MAX_REPUTATION);
    if (isCircuit) {
      const earned = Math.round(getDevelopmentPoints(place, isRetired) * contract.points);
      state.developmentPoints += earned;
      if (earned > 0) {
        notes.push(`+${earned} development point${earned > 1 ? 's' : ''} for your circuit cars`);
      }
    }
    const { level } = this.driver;
    if (level > before.level) notes.push(`Driver level ${level}: you can learn a new skill`);
    const licence = getLicence(state.licencePoints);
    if (licence !== before.licence) notes.push(`New licence: ${licence.name}`);
  }

  #endSeason(reward) {
    const { id, bonus, discipline } = this.championship;
    const isRally = discipline === 'rally';
    const wasUnlocked = this.championships.filter(({ isUnlocked }) => isUnlocked).length;
    reward.position = this.standings.findIndex(({ name }) => name === PLAYER) + 1;
    reward.bonus = Math.round(bonus * (BONUS_SHARES[reward.position - 1] ?? 0));
    this.#state.best[id] = Math.min(this.#state.best[id] ?? Infinity, reward.position);
    const unlocked = this.championships.filter(({ isUnlocked }) => isUnlocked);
    if (isRally && unlocked.length > wasUnlocked) {
      reward.unlocked = unlocked.filter((one) => one.discipline === 'rally').at(-1).name;
    }
    if (isRally) return;
    const { goal, success, failure, name } = CONTRACTS[this.season.contract];
    if (goal !== null) {
      const isHappy = reward.position <= goal;
      const { reputation } = this.#state;
      this.#state.reputation = clamp(reputation + (isHappy ? success : failure), 0, MAX_REPUTATION);
      reward.notes.push(
        isHappy
          ? `${name}: goal reached`
          : `${name}: they wanted the top ${goal}, and are not happy`,
      );
    }
    reward.notes.unshift(
      reward.position === 1
        ? 'You are the champion!'
        : `You finish the championship in position ${reward.position}`,
    );
    if (reward.bonus > 0) reward.notes.push(`Bonus of the championship: $${reward.bonus}`);
  }

  // Car

  /** Price of the next level of an upgrade, or null at the last one. */
  getPrice(id) {
    const price = UPGRADES[id].prices[this.#state.upgrades[id]];
    if (!price) return null;
    return Math.round((price * (1 - PRICE_SKILL * this.#state.skills.engineering)) / 50) * 50;
  }

  canBuy(id) {
    const price = this.getPrice(id);
    return price !== null && price <= this.money;
  }

  /** Buys the next level of an upgrade. */
  buy(id) {
    if (!this.canBuy(id)) throw new Error(`Upgrade "${id}" can't be bought`);
    this.#state.money -= this.getPrice(id);
    this.#state.upgrades[id] += 1;
    this.#save();
  }

  /** Forgets everything: money, car and championships. */
  reset() {
    this.#state = readState(null);
    this.#save();
  }

  #save() {
    const data = { version: VERSION, ...this.#state };
    if (writeSaved(KEY, data)) return;
    // Storage may be full. The career matters more than the ghosts.
    forgetSomeBestLaps();
    writeSaved(KEY, data);
  }
}

/** Keeps what makes sense in a save, which may be missing, old or damaged. */
function readState(saved) {
  const data = saved?.version === VERSION ? saved : {};
  const isCount = (value, max = Infinity) => Number.isInteger(value) && value >= 0 && value <= max;
  const upgrades = Object.keys(UPGRADES).map((id) => {
    const level = data.upgrades?.[id];
    return [id, isCount(level, MAX_LEVEL) ? level : 0];
  });
  const best = ALL.filter(({ id }) => isCount(data.best?.[id]) && data.best[id] > 0);
  return {
    money: isCount(data.money) ? data.money : 0,
    upgrades: Object.fromEntries(upgrades),
    best: Object.fromEntries(best.map(({ id }) => [id, data.best[id]])),
    licencePoints: isCount(data.licencePoints) ? data.licencePoints : 0,
    experience: isCount(data.experience) ? data.experience : 0,
    reputation: isCount(data.reputation, MAX_REPUTATION) ? data.reputation : 0,
    developmentPoints: isCount(data.developmentPoints) ? data.developmentPoints : 0,
    skills: readLevels(Object.keys(SKILLS), data.skills, MAX_SKILL),
    development: Object.fromEntries(
      Object.keys(CIRCUIT_CARS).map((car) => [
        car,
        readLevels(Object.keys(PARTS), data.development?.[car], MAX_DEVELOPMENT),
      ]),
    ),
    // Saves from before the circuits don't have the last two.
    season: isSeason(data.season) ? { ballast: {}, contract: 'privateer', ...data.season } : null,
  };
}

/** { [id]: level } for a list of ids. */
const readLevels = (ids, saved, max) =>
  Object.fromEntries(
    ids.map((id) => {
      const level = saved?.[id];
      return [id, Number.isInteger(level) && level >= 0 && level <= max ? level : 0];
    }),
  );

function isSeason(season) {
  const championship = ALL.find(({ id }) => id === season?.championship);
  if (!championship || !Array.isArray(season.results)) return false;
  const isName = (name) => typeof name === 'string';
  const { results, grid, contract = 'privateer', ballast = {} } = season;
  if (!CONTRACTS[contract] || !Object.values(ballast).every(Number.isFinite)) return false;
  return (
    results.length <= championship.events.length &&
    results.every(
      (result) =>
        Array.isArray(result) &&
        result.length <= MAX_DRIVERS &&
        result.every((entry) => isName(entry?.name) && Number.isFinite(entry.points)) &&
        result.some(({ name }) => name === PLAYER),
    ) &&
    (grid === null || (Array.isArray(grid) && grid.every(isName) && grid.includes(PLAYER)))
  );
}
