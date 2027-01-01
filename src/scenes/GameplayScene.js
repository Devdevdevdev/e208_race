import { CircuitStage } from '@/circuit/CircuitStage.js';
import { EVENTS } from '@/core/events.js';
import { ScreenEffects } from '@/effects/ScreenEffects.js';
import { AICar } from '@/entities/AICar.js';
import { Car } from '@/entities/Car.js';
import { CheckpointFlags } from '@/entities/CheckpointFlags.js';
import { GhostCar } from '@/entities/GhostCar.js';
import { Track } from '@/entities/Track.js';
import { CoDriver } from '@/race/CoDriver.js';
import { Course } from '@/race/Course.js';
import { pickOpponents } from '@/race/drivers.js';
import { createPaceNotes } from '@/race/paceNotes.js';
import { getBestLap, QualifyingSimulation } from '@/race/QualifyingSimulation.js';
import { getTrackKey, loadBestLap, saveBestLap } from '@/race/records.js';
import { createCarConfig, createLevels } from '@/entities/CarUpgrades.js';
import { Atmosphere, TIME_SPEEDS } from '@/rendering/Atmosphere.js';
import { WeatherSystem } from '@/rendering/WeatherSystem.js';
import { RaceRecorder } from '@/replay/RaceRecorder.js';
import { StageScene } from '@/scenes/StageScene.js';
import { PLAYER, SESSIONS } from '@/systems/ChampionshipManager.js';
import { RACE_STATES, RaceManager } from '@/systems/RaceManager.js';
import { TestGround } from '@/tracks/TestGround.js';
import { Dashboard } from '@/ui/Dashboard.js';
import { HUD } from '@/ui/HUD.js';
import { Minimap } from '@/ui/Minimap.js';
import { TelemetryPanel } from '@/ui/TelemetryPanel.js';
import { CAMERA, SCENES, TEST_GROUND } from '@/utils/constants.js';
import { clamp, lerp, smoothstep } from '@/utils/math.js';
import { getRivalColor } from '@/vehicles/CarColorSystem.js';
import { createCircuitConfig } from '@/vehicles/CircuitCars.js';
import { DriveLog } from '@/vehicles/Telemetry.js';

/** How quickly the camera swings behind the car, per second. */
const CAMERA_SWING = 4;
/** How quickly it follows the car up and down. Slower than the car, so that jumps are visible. */
const CAMERA_LIFT = 5;

/** The view widens from the first speed to the second (m/s), and the camera stays further behind. */
const SPEED_VIEW = [4, 40];
const FAST_FOV = 80;
/** The blur and the streaks come later (m/s). The car goes up to about 43 m/s, or 75 on circuits. */
const SPEED_EFFECT = [18, 42];
const CIRCUIT_EFFECT = [32, 78];
/** Distance to the car when stopped and at speed (m), and how quickly it changes, per second. */
const CAMERA_DISTANCE = [7, 8.4];
const CAMERA_FOLLOW = 3;
/** The car pulls away from the camera when it accelerates, and comes closer when it brakes (m per g). */
const CAMERA_SURGE = 1.8;

/** Cars driven by the AI in a race. MAX_OPPONENTS in race/drivers.js is the most there can be. */
const OPPONENTS = 5;

/** Timed laps in qualifying. */
const QUALIFYING_LAPS = 2;
/** Laps of the rivals on a circuit: one to warm the tyres, and a fast one. */
const RIVAL_LAPS = 2;
/** Milliseconds of each update spent on the rivals' qualifying laps. */
const QUALIFYING_WORK = 2;

/** A drive shorter than this says little about the setup (m). */
const MIN_LOG = 200;

/** Time to enjoy the finish before the results are shown (s). */
const FINISH_DELAY = 3.5;

/**
 * A stage being driven. `stage` says which: { track, session }. `track` is the id of a track or
 * TEST_GROUND. `session` is one of SESSIONS in a championship, and missing for a single race. On a circuit,
 * `circuit` has the options of a CircuitStage, and `weekend` is the Weekend it belongs to, if any.
 */
export class GameplayScene extends StageScene {
  #previousTime = 0;
  #lastFrame = 0;

  /** The rules of the race, or null on the test ground. */
  race = null;
  /** What is shown over the game. */
  #panels = [];
  /** Pits, flags and the rest of a circuit, or null in a rally. */
  #circuit = null;
  /** How fast it feels, from 0 to 1. */
  #rush = 0;
  #ghost = null;
  #flags = null;
  #coDriver = null;
  /** Remembers the race, to show it again. */
  #recorder = null;
  /** What the drive does to the car. */
  #log;
  #hasRecord = false;
  #hasEnded = false;
  /** The rivals' laps, in qualifying. */
  #rivalLaps = null;

  #cameraHeading = 0;
  #previousCameraHeading = 0;
  #cameraDistance = CAMERA_DISTANCE[0];
  #previousCameraDistance = CAMERA_DISTANCE[0];
  /** How wide the view is, from 0 to 1. */
  #widening = 0;
  #cameraHeight = 0;
  #previousCameraHeight = 0;

  enter(game, stage) {
    super.enter(game);
    this.stage = stage;
    const { signal } = this;

    game.events.on(EVENTS.RACE_OVER, () => this.#end(), { signal });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code === 'Escape' && !event.repeat) this.#pause();
      },
      { signal },
    );
    // Don't let the clock run while the player is in another tab.
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.#pause();
      },
      { signal },
    );

    const hasRace = stage.track !== TEST_GROUND;
    const definition = hasRace && { ...game.tracks.get(stage.track), ...this.#getSeason() };
    this.track = this.add(hasRace ? new Track(definition) : new TestGround());
    /** Distances along the track, or null on the test ground. */
    this.course = hasRace ? new Course(this.track) : null;
    if (stage.circuit) this.#circuit = new CircuitStage(this, stage.circuit);
    /** Every car, in grid order. */
    this.cars = hasRace
      ? this.#createGrid()
      : [
          new Car({
            ...this.track.start,
            paint: game.settings.get('paint'),
            config: { setup: game.setups.current },
          }),
        ];
    for (const car of this.cars) this.add(car);
    /** The car driven by the player. */
    this.player = this.cars.find((car) => !(car instanceof AICar));
    this.#cameraHeading = this.player.heading;

    this.prepareStage(this.#createAtmosphere(definition));
    if (hasRace) this.#prepareRace(definition);
    this.#addPanel(new Dashboard(this.player));
    this.#addPanel(new TelemetryPanel({ car: this.player, settings: game.settings, signal }));
    this.#log = new DriveLog(this.track.name ?? 'Test ground', this.player);

    this.screen = new ScreenEffects({
      scene: this,
      cars: this.#ghost ? [...this.cars, this.#ghost] : this.cars,
      isCalm: game.settings.get('effects') !== 'full',
    });
  }

  setReflections(texture) {
    super.setReflections(texture);
    this.#ghost?.setReflections(texture);
    this.#circuit?.setReflections(texture);
  }

  /** The time of day and the weather of the stage, which can both change. */
  #createAtmosphere(definition) {
    const { events, settings } = this.game;
    const stage = definition || { weather: this.track.weather, timeOfDay: this.track.timeOfDay };
    const weather = new WeatherSystem({
      weather: stage.weather,
      isChanging: this.#hasChangingWeather,
      events,
    });
    return new Atmosphere(
      { ...stage, season: this.track.season },
      { weather, timeSpeed: TIME_SPEEDS[settings.get('time')] },
    );
  }

  /** The events of a championship have the weather of its calendar. */
  get #hasChangingWeather() {
    return !this.stage.session && this.game.settings.get('weather') === 'changing';
  }

  update(dt) {
    // Before the entities: the ghost follows the race's clock.
    this.race?.update(dt);
    if (this.race) this.#coDriver?.update(dt, this.race);
    this.#circuit?.update(dt);
    this.#rivalLaps?.run(QUALIFYING_WORK);
    if (this.#flags) this.#flags.next = this.race.nextGate(this.race.player);
    super.update(dt);
    this.atmosphere.update(dt, this.player.position);
    this.followWeather();
    this.#recorder?.update(dt);
    this.#logDrive(dt);
    this.time += dt;
    if (this.race?.timeSinceFinish > FINISH_DELAY && this.active) {
      this.game.events.emit(EVENTS.RACE_OVER);
    }
    const swing = 1 - Math.exp(-CAMERA_SWING * dt);
    this.#cameraHeading = lerp(this.#cameraHeading, this.player.heading, swing);
    const lift = 1 - Math.exp(-CAMERA_LIFT * dt);
    this.#cameraHeight = lerp(this.#cameraHeight, this.player.position.y, lift);
    this.#widening = smoothstep(this.player.speed, ...SPEED_VIEW);
    const surge = clamp(this.player.physics.acceleration.forward, -1, 1) * CAMERA_SURGE;
    const distance = lerp(...CAMERA_DISTANCE, this.#widening) + surge;
    const follow = 1 - Math.exp(-CAMERA_FOLLOW * dt);
    this.#cameraDistance = lerp(this.#cameraDistance, distance, follow);
    this.#rush = smoothstep(this.player.speed, ...(this.#circuit ? CIRCUIT_EFFECT : SPEED_EFFECT));
    this.screen.update(dt, this.#rush);
  }

  savePrevious() {
    super.savePrevious();
    this.#previousCameraHeading = this.#cameraHeading;
    this.#previousCameraHeight = this.#cameraHeight;
    this.#previousCameraDistance = this.#cameraDistance;
    this.#previousTime = this.time;
  }

  interpolate(alpha) {
    super.interpolate(alpha);
    this.drawnTime = lerp(this.#previousTime, this.time, alpha);
    this.#placeCamera(alpha);
    this.followCamera();
    this.#circuit?.setCamera(this.camera);
    for (const panel of this.#panels) panel.update();
  }

  /** The setup screen tells about the last drive. A new one counts once it has measured something. */
  #logDrive(dt) {
    this.#log.update(dt);
    if (this.#log.distance > MIN_LOG) this.game.lastDrive = this.#log;
  }

  /** Shows something with an `element`, and an `update` for each frame. */
  #addPanel(panel) {
    this.#panels.push(panel);
    this.addUI(panel.element);
  }

  /** That of the settings or, in a championship, of its calendar. Otherwise the track has its own. */
  #getSeason() {
    const { settings, career } = this.game;
    const season = settings.get('season');
    if (season !== 'auto') return { season };
    return this.stage.session ? { season: career.timeOfYear } : {};
  }

  /** Every car at its place. */
  #createGrid() {
    const drivers = this.#getStartOrder();
    const own = this.game.settings.get('paint');
    return drivers.map((driver, i) => {
      // No rival has the player's color.
      const paint = driver.profile ? getRivalColor(driver.paint, own) : own;
      const place = this.#circuit
        ? this.#circuit.getStart(i, drivers.length)
        : this.course.gridPlace(i, drivers.length);
      const options = { ...driver, paint, ...place };
      return driver.profile ? new AICar(options) : new Car(options);
    });
  }

  /** Options of the cars, the first one at the front. The player's has no `profile`. */
  #getStartOrder() {
    const { career, settings, setups, tracks } = this.game;
    const { session, track, circuit } = this.stage;
    if (circuit) {
      const setup = this.game.getSetups(circuit.car).current;
      return this.#circuit.getStartOrder(PLAYER, setup);
    }
    if (!session) {
      const { difficulty } = tracks.get(track);
      const opponents = pickOpponents(OPPONENTS, difficulty, settings.get('opponents'))
        .map((driver) => ({ driver, order: Math.random() }))
        .sort((a, b) => a.order - b.order)
        .map(({ driver }) => driver);
      return [...opponents, { config: { setup: setups.current } }];
    }
    const config = {
      ...career.applySkills(createCarConfig(career.upgrades), 'rally'),
      setup: setups.current,
      fixedSpoiler: true,
    };
    const player = { name: PLAYER, config };
    if (session !== SESSIONS.RACE) return [player];
    // In the order of qualifying. A driver who is not in it, after an update of the game, is last.
    const { grid } = career.season;
    const place = ({ name }) => (grid.includes(name) ? grid.indexOf(name) : Infinity);
    return [...this.#getRivals(), player].sort((a, b) => place(a) - place(b) || 0);
  }

  /** Options of the cars of the championship's other drivers. */
  #getRivals() {
    const { career, settings } = this.game;
    const config = createCarConfig(createLevels(career.championship.rivalLevel));
    return career.getRivals(settings.get('opponents')).map((driver) => ({ ...driver, config }));
  }

  #getLapCount() {
    const { session } = this.stage;
    if (session === SESSIONS.PRACTICE) return Infinity;
    return session === SESSIONS.QUALIFYING ? QUALIFYING_LAPS : this.track.lapCount;
  }

  #prepareRace(place) {
    const { events } = this.game;
    const { course, signal } = this;
    const definition = this.game.tracks.get(this.stage.track);
    const circuit = this.#circuit;
    // Each car has its own best lap on a circuit.
    const car = this.stage.circuit ? `${this.stage.circuit.car}:` : '';
    const key = car + getTrackKey(definition, this.#hasChangingWeather);
    this.race = new RaceManager({
      course,
      cars: this.cars,
      player: this.player,
      lapCount: this.#getLapCount(),
      record: loadBestLap(key),
      events,
      signal,
      ...(circuit && { ...circuit.length, rules: circuit.createRules(events) }),
    });
    events.on(
      EVENTS.RACE_LAP,
      ({ isRecord }) => {
        if (!isRecord) return;
        this.#hasRecord = true;
        saveBestLap(key, this.race.record);
      },
      { signal },
    );

    this.#recorder = new RaceRecorder(this, {
      definition: place,
      isChanging: this.#hasChangingWeather,
    });

    if (this.stage.circuit?.part === 'q1') {
      this.#rivalLaps = new QualifyingSimulation({
        course,
        track: this.track,
        drivers: this.stage.circuit.rivals.map((driver) => ({
          ...driver,
          config: createCircuitConfig(this.stage.circuit.car, this.#getRivalSetup()),
        })),
        lapCount: RIVAL_LAPS,
      });
    } else if (this.stage.session === SESSIONS.QUALIFYING) {
      this.#rivalLaps = new QualifyingSimulation({
        course,
        track: this.track,
        drivers: this.#getRivals(),
        lapCount: QUALIFYING_LAPS,
      });
    }

    // On a circuit, everyone knows the corners.
    if (!circuit && this.game.settings.get('coDriver') !== 'off') {
      const notes = createPaceNotes(course, this.track);
      this.#coDriver = new CoDriver({ course, notes, events });
    }

    if (this.game.settings.get('ghost')) this.#ghost = this.add(new GhostCar(this.race));
    if (!this.track.circuit) {
      this.#flags = this.add(
        new CheckpointFlags({
          gates: course.gates,
          track: this.track,
          atmosphere: this.atmosphere,
        }),
      );
    }
    this.#addPanel(new HUD({ race: this.race, events, signal }));
    if (circuit) {
      const getTimes = () => this.#rivalLaps?.times ?? this.stage.circuit.times ?? [];
      this.#addPanel(circuit.prepare({ events, signal, getTimes }));
    }
    this.#addPanel(new Minimap({ definition, race: this.race, ghost: this.#ghost }));
  }

  /** What has been driven so far, for a ReplayScene, or null if there is nothing to see yet. */
  get recording() {
    const recording = this.#recorder?.recording;
    return recording?.isUseful ? recording : null;
  }

  #pause() {
    if (this.active)
      this.game.scenes.push(SCENES.PAUSE, {
        stage: this.stage,
        race: this.race,
        car: this.player,
        recording: this.recording,
      });
  }

  #end() {
    // A championship must not count it twice.
    if (this.#hasEnded) return;
    this.#hasEnded = true;
    const { race, stage } = this;
    const isFinished = race?.state === RACE_STATES.FINISHED;
    if (stage.weekend) {
      this.#endPart(isFinished);
      return;
    }
    if (stage.session) {
      this.#endSession(isFinished);
      return;
    }
    // A single race that isn't finished is left from the pause menu.
    if (isFinished)
      this.game.scenes.change(SCENES.GAME_OVER, {
        stage,
        results: this.#getResults(),
        recording: this.recording,
      });
  }

  /** Slicks don't work in the rain. */
  #getRivalSetup() {
    return this.track.weather === 'rain' ? { compound: 'wet' } : {};
  }

  /** Tells the weekend on a circuit how one of its parts ended. */
  #endPart(isFinished) {
    const { scenes } = this.game;
    const { circuit, weekend } = this.stage;
    if (circuit.part === 'practice') {
      weekend.skipPractice();
      scenes.change(SCENES.WEEKEND, { weekend });
      return;
    }
    if (circuit.part === 'race') {
      const results = this.#getResults();
      const own = results.classification.find(({ isPlayer }) => isPlayer);
      if (!isFinished) {
        own.retired = true;
        const { classification } = results;
        classification.push(...classification.splice(classification.indexOf(own), 1));
      }
      weekend.onRace(results);
      scenes.change(SCENES.WEEKEND, { weekend, results, recording: this.recording });
      return;
    }
    const times = this.#rivalLaps?.finish() ?? circuit.times;
    const own = { name: PLAYER, time: getBestLap(this.race.player) };
    scenes.change(SCENES.WEEKEND, { weekend, part: weekend.onQualifying([...times, own]) });
  }

  /** Tells the championship how a session ended, and shows it. */
  #endSession(isFinished) {
    const { career, scenes } = this.game;
    const { session } = this.stage;
    if (session === SESSIONS.PRACTICE) {
      scenes.change(SCENES.CAREER);
      return;
    }

    const { championship, round } = career;
    const event = {
      session,
      title: `${championship.name} championship · event ${round + 1} of ${championship.events.length}`,
      track: this.game.tracks.get(this.stage.track).name,
    };
    if (session === SESSIONS.QUALIFYING) {
      // Laps that were completed count, even if the player didn't drive all of them.
      const own = { name: PLAYER, time: getBestLap(this.race.player) };
      const order = career.finishQualifying([...this.#rivalLaps.finish(), own]);
      scenes.change(SCENES.SESSION_RESULT, { ...event, order });
      return;
    }

    const results = this.#getResults();
    const player = results.classification.find(({ isPlayer }) => isPlayer);
    player.retired = !isFinished;
    // Those who retire come last.
    const order = results.classification.filter((driver) => driver !== player || isFinished);
    if (!isFinished) order.push(player);
    const reward = career.finishRace(order);
    const { standings } = career;
    const { recording } = this;
    scenes.change(SCENES.SESSION_RESULT, { ...event, order, reward, standings, recording });
  }

  #getResults() {
    const { player } = this.race;
    const { time, laps, penalties } = player;
    const classification = this.race.classify();
    return {
      position: classification.findIndex(({ entry }) => entry === player) + 1,
      classification: classification.map(({ entry, total, isEstimate }) => ({
        name: entry.isPlayer ? PLAYER : entry.car.name,
        isPlayer: entry.isPlayer,
        total,
        isEstimate,
        retired: entry.retired,
        stops: entry.pit?.stops.length,
        behind: this.race.rules && entry.finished ? this.race.lapCount - entry.laps.length : 0,
        bestLap: entry.laps.length > 0 ? Math.min(...entry.laps.map((lap) => lap.time)) : null,
      })),
      time,
      penaltyTime: this.race.penaltyTime(player),
      laps,
      penalties,
      isRecord: this.#hasRecord,
    };
  }

  /** Behind the car. It turns a little late, so that slides are visible. */
  #placeCamera(alpha) {
    const frame = this.drawnTime - this.#lastFrame;
    this.#lastFrame = this.drawnTime;
    if (this.#circuit?.placeCamera(this.camera, Math.max(frame, 0))) return;
    const { position } = this.player.object3D;
    const heading = lerp(this.#previousCameraHeading, this.#cameraHeading, alpha);
    const height = lerp(this.#previousCameraHeight, this.#cameraHeight, alpha);
    const distance = lerp(this.#previousCameraDistance, this.#cameraDistance, alpha);
    this.camera.position.set(
      position.x - Math.sin(heading) * distance,
      height + 3.5,
      position.z - Math.cos(heading) * distance,
    );
    this.camera.lookAt(position.x, (height + position.y) / 2 + 1.2, position.z);
    this.screen.shake(this.camera, this.drawnTime);
    this.camera.fov = lerp(CAMERA.fov, FAST_FOV, this.#widening);
    this.camera.updateProjectionMatrix();
  }
}
