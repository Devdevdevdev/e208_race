import { CircuitRules } from '@/circuit/CircuitRules.js';
import { PIT_STATES } from '@/circuit/PitStopSystem.js';
import { RaceEngineer } from '@/circuit/RaceEngineer.js';
import { getWearRate } from '@/circuit/strategy.js';
import { getCircuitCameras, TvCamera } from '@/circuit/TvCamera.js';
import { guessLaps, QUALIFYING_LAPS } from '@/circuit/WeekendFormat.js';
import { PitCrew } from '@/entities/PitCrew.js';
import { SafetyCar } from '@/entities/SafetyCar.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { CircuitHUD } from '@/ui/CircuitHUD.js';
import { clamp, lerp } from '@/utils/math.js';
import { placeOnboard } from '@/vehicles/onboard.js';
import { COMPOUND_IDS, createCircuitConfig, ROLLING_GAPS } from '@/vehicles/CircuitCars.js';

/** Key that asks for a pit stop, and the one that changes the camera, as KeyboardEvent.code. */
const PIT_KEY = 'KeyB';
const CAMERA_KEY = 'KeyC';
/** What the camera key goes through. */
const VIEWS = ['chase', 'bonnet', 'tv'];
/** Camera during a stop: distance and height (m), and how fast it goes around (radians per second). */
const STOP_VIEW = { distance: 6.5, height: 2.3, turn: 0.12 };
/** The crowd forgets a good moment in this time (s). */
const CALM = 6;

/**
 * What a stage on a circuit has more than a rally stage. The GameplayScene owns it.
 *
 * `options` are those of a stage, see CircuitScene.js:
 * - car: id of vehicles/CircuitCars.js; part: one of PARTS in WeekendFormat.js
 * - laps or seconds: length of the race; stops; start: 'standing', 'rolling' or 'lap'; driverChanges
 * - rivals: drivers, as options for AICars; grid: names in the order of the start, or null
 * - development: of the player's car; ballast: { name: kg }; applySkills(config): changes the player's car
 */
export class CircuitStage {
  rules;
  /** How long each part is, for the RaceManager: { lapCount, seconds, formation }. */
  length;
  view = VIEWS[0];
  #scene;
  #options;
  #engineer = null;
  #tv;
  #safetyCar = null;
  #stopTime = 0;
  #joy = 0;
  #position = null;
  /** The compound for the next stop. */
  #compound;

  constructor(scene, options) {
    this.#scene = scene;
    this.#options = options;
    const { part, laps, seconds, start = 'standing' } = options;
    const isRace = part === 'race';
    const isTimed = isRace && Boolean(seconds);
    this.length = {
      lapCount: { practice: Infinity, race: isTimed ? Infinity : laps }[part] ?? QUALIFYING_LAPS,
      seconds: isTimed ? seconds : null,
      formation: isRace && start !== 'standing' ? start : null,
    };
    this.#tv = new TvCamera(getCircuitCameras(scene.track.circuit));
  }

  get isRace() {
    return this.#options.part === 'race';
  }

  /** Every driver at the start, the first one in front. The player's has no `profile`. */
  getStartOrder(name, setup) {
    const { car, rivals, grid, development, ballast = {}, applySkills } = this.#options;
    const { length } = this.#scene.track.circuit;
    const laps = this.length.seconds
      ? guessLaps(this.length.seconds, length)
      : this.length.lapCount;
    const tyreWear = this.isRace ? getWearRate((laps * length) / 1000) : 1;
    const createConfig = (driver, own, parts) => {
      const config = createCircuitConfig(car, own, parts);
      return { ...config, mass: config.mass + (ballast[driver] ?? 0), tyreWear };
    };
    this.#compound = setup.compound;
    const player = { name, config: createConfig(name, setup, development) };
    applySkills?.(player.config);
    if (!this.isRace) return [player];
    const level = Math.round(
      Object.values(development ?? {}).reduce((sum, value) => sum + value, 0) / 4,
    );
    const parts = { power: level, grip: level, aero: level, weight: level };
    const wet = this.#scene.track.weather === 'rain' ? { compound: 'wet' } : {};
    const others = rivals.map((driver) => ({
      ...driver,
      config: createConfig(driver.name, wet, parts),
    }));
    const place = (driver) => (grid?.includes(driver.name) ? grid.indexOf(driver.name) : Infinity);
    return [...others, player].sort((a, b) => place(a) - place(b) || 0);
  }

  /** Where a car starts: { position, heading }. */
  getStart(index, count) {
    const { course } = this.#scene;
    if (this.length.formation !== 'short') return course.gridPlace(index, count);
    const { from, gap, side } = ROLLING_GAPS;
    return course.at(-from - index * gap, index % 2 ? -side : side);
  }

  createRules(events) {
    const { stops, laps, seconds, driverChanges } = this.#options;
    this.rules = new CircuitRules({
      track: this.#scene.track,
      events,
      format: {
        isRace: this.isRace,
        laps: this.length.seconds ? null : laps,
        seconds,
        stops: stops ?? 0,
        driverChanges: Boolean(driverChanges),
      },
    });
    return this.rules;
  }

  /** Once the race is ready. `getTimes` gives those of the rivals in qualifying. */
  prepare({ events, signal, getTimes }) {
    const scene = this.#scene;
    const { race } = scene;
    if (this.length.formation === 'short') this.#roll();
    this.#engineer = new RaceEngineer({ race, rules: this.rules, events, signal });
    this.#safetyCar = scene.add(new SafetyCar(this.rules, scene.track.circuit));
    scene.add(new PitCrew(race));
    window.addEventListener(
      'keydown',
      (event) => {
        if (scene.active && !event.repeat && !event.metaKey && !event.ctrlKey) this.#onKey(event);
      },
      { signal },
    );
    return new CircuitHUD({
      race,
      rules: this.rules,
      part: this.#options.part,
      drivers: this.#options.drivers,
      places: this.#options.places,
      getTimes,
      getPlans: () => this.#engineer.plans,
      getCompound: () => this.#compound,
      events,
      signal,
    });
  }

  setReflections(texture) {
    this.#safetyCar?.setReflections(texture);
  }

  /** Call at each step of the game, once the race is updated. */
  update(dt) {
    const { race, track, player } = this.#scene;
    this.#engineer.update(dt);
    const [entry] = race.entries.filter(({ isPlayer }) => isPlayer);
    this.#stopTime = entry.pit.state === PIT_STATES.BOX ? this.#stopTime + dt : 0;
    // Any change of position near the player is worth a cheer.
    if (this.#position !== null && entry.position < this.#position) this.#joy = 1;
    this.#position = entry.position;
    if (race.state === RACE_STATES.FINISHED) this.#joy = 1;
    this.#joy = Math.max(this.#joy - dt / CALM, 0);
    const fight = race.entries.some(
      ({ car }) => car !== player && car.position.distanceTo(player.position) < 25,
    );
    track.show.excitement = clamp(this.#joy + (fight ? 0.25 : 0), 0, 1);
    const { controls } = player;
    if (controls.pit > 0 && !this.wasAsking) this.#toggleStop(entry);
    this.wasAsking = controls.pit > 0;
  }

  setCamera(camera) {
    this.#safetyCar.setCamera(camera);
  }

  /** Points the camera, if it is not behind the car. Returns whether it did. */
  placeCamera(camera, dt) {
    const { player, race } = this.#scene;
    const { object3D: body } = player;
    const { position } = body;
    if (this.#stopTime > 0.15) {
      const angle = player.heading + 2.2 + this.#stopTime * STOP_VIEW.turn;
      const { distance, height } = STOP_VIEW;
      const from = lerp(distance * 1.25, distance, Math.min(this.#stopTime, 1));
      camera.position.set(
        position.x + Math.sin(angle) * from,
        position.y + height,
        position.z + Math.cos(angle) * from,
      );
      camera.lookAt(position.x, position.y + 0.6, position.z);
      camera.fov = 58;
      camera.updateProjectionMatrix();
      return true;
    }
    if (this.view === 'tv' || race.state === RACE_STATES.FINISHED) {
      this.#tv.place(camera, body, dt);
      return true;
    }
    if (this.view !== 'bonnet') return false;
    placeOnboard(camera, player);
    return true;
  }

  /** The cars already drive when a rolling start begins. */
  #roll() {
    const { speed } = ROLLING_GAPS;
    for (const car of this.#scene.cars) {
      car.velocity.set(Math.sin(car.heading) * speed, 0, Math.cos(car.heading) * speed);
      for (const tyre of car.physics.tyres) tyre.spin = speed / car.config.wheelRadius;
    }
  }

  #onKey({ code }) {
    const { race } = this.#scene;
    if (code === CAMERA_KEY) {
      this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length];
      return;
    }
    const entry = race.player;
    if (code === PIT_KEY) {
      this.#toggleStop(entry);
      return;
    }
    const compound = COMPOUND_IDS[Number(code.match(/^(?:Digit|Numpad)([1-5])$/)?.[1]) - 1];
    if (!compound) return;
    this.#compound = compound;
    // On the grid, the mechanics can still change the tyres.
    const isOnGrid = race.state === RACE_STATES.COUNTDOWN && !race.isRolling;
    if (isOnGrid) entry.car.fitTyres(compound);
    else if (entry.pit.request) this.rules.pits.request(entry, compound);
  }

  #toggleStop(entry) {
    this.rules.pits.request(entry, entry.pit.request ? null : this.#compound);
  }
}
