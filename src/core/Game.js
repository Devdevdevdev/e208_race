import { AssetLoader } from '@/core/AssetLoader.js';
import { EventBus } from '@/core/EventBus.js';
import { SceneManager } from '@/core/SceneManager.js';
import { Settings } from '@/core/Settings.js';
import { ChampionshipManager } from '@/systems/ChampionshipManager.js';
import { TrackManager } from '@/tracks/TrackManager.js';
import { FIXED_DT, MAX_FRAME_TIME } from '@/utils/constants.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';
import { SetupStore } from '@/vehicles/setup.js';

/** Owns the main loop, the systems, and the services shared by the scenes. */
export class Game {
  #frameId = null;
  #lastTime = null;
  #accumulator = 0;
  /** By id of a circuit car, made when they are needed. */
  #circuitSetups;

  /** `canvas` shows the 3D world; `ui` is the element above it that holds menus and the HUD. */
  constructor({ canvas, ui }) {
    this.canvas = canvas;
    this.ui = ui;
    this.systems = [];
    this.events = new EventBus();
    this.assets = new AssetLoader();
    this.scenes = new SceneManager(this);
    this.tracks = new TrackManager();
    this.settings = new Settings(this.events);
    /** Adjustments of the player's car. */
    this.setups = new SetupStore();
    /** What the last drive did to the car, see vehicles/Telemetry.js. Null before the first one. */
    this.lastDrive = null;
    this.#circuitSetups = new Map();
    this.career = new ChampionshipManager(this.tracks);
  }

  /** Adjustments of a circuit car, by its id in vehicles/CircuitCars.js, or of the rally car. */
  getSetups(car = null) {
    if (!car) return this.setups;
    if (!this.#circuitSetups.has(car)) {
      this.#circuitSetups.set(car, new SetupStore(CIRCUIT_CARS[car].kind));
    }
    return this.#circuitSetups.get(car);
  }

  get running() {
    return this.#frameId !== null;
  }

  /** Systems run in the order they are added. */
  addSystem(system) {
    this.systems.push(system);
    system.init(this);
    return this;
  }

  start() {
    if (this.running) return;
    this.#lastTime = null;
    this.#accumulator = 0;
    this.#frameId = requestAnimationFrame(this.#tick);
  }

  stop() {
    if (!this.running) return;
    cancelAnimationFrame(this.#frameId);
    this.#frameId = null;
  }

  #tick = (now) => {
    // Schedule first, so that calling stop() during this frame cancels the next one.
    this.#frameId = requestAnimationFrame(this.#tick);

    const elapsed = (now - (this.#lastTime ?? now)) / 1000;
    this.#lastTime = now;

    // Clamp long gaps (e.g. a background tab) so the game doesn't race to catch up.
    this.#accumulator += Math.min(elapsed, MAX_FRAME_TIME);

    while (this.#accumulator >= FIXED_DT) {
      this.#update(FIXED_DT);
      this.#accumulator -= FIXED_DT;
    }

    this.#render(this.#accumulator / FIXED_DT);
  };

  #update(dt) {
    this.scenes.applyPending();
    const scene = this.scenes.current;
    if (!scene) return;

    scene.savePrevious();
    const step = dt * scene.timeScale;
    for (const system of this.systems) {
      if (!scene.isReplay || !system.isSimulation) system.update(step, scene);
    }
    scene.update(step);
  }

  #render(alpha) {
    const scene = this.scenes.visible;
    if (!scene) return;

    scene.interpolate(alpha);
    for (const system of this.systems) system.render(alpha, scene);
  }
}
