import { findStageCameras, getCircuitCameras } from '@/circuit/TvCamera.js';
import { EVENTS } from '@/core/events.js';
import { Car } from '@/entities/Car.js';
import { PitCrew } from '@/entities/PitCrew.js';
import { SafetyCar } from '@/entities/SafetyCar.js';
import { Track } from '@/entities/Track.js';
import { Course } from '@/race/Course.js';
import { RacingLine } from '@/race/RacingLine.js';
import { Atmosphere } from '@/rendering/Atmosphere.js';
import { WeatherSystem } from '@/rendering/WeatherSystem.js';
import { Director } from '@/replay/Director.js';
import { REPLAY_VIEWS, ReplayCamera } from '@/replay/ReplayCamera.js';
import { StageScene } from '@/scenes/StageScene.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { Minimap } from '@/ui/Minimap.js';
import { ReplayPanel } from '@/ui/ReplayPanel.js';
import { FIXED_DT } from '@/utils/constants.js';
import { clamp } from '@/utils/math.js';

/** Speeds of the replay. */
export const PACES = [0.1, 0.25, 0.5, 1, 2, 4];
/** Arrow keys move by this much (s), and a moment starts this long before it happens. */
const SKIP = 5;
const LEAD = 3;
/** Going back to the last moment again soon after it started goes to the one before (s). */
const AGAIN = LEAD + 1.5;

/** Only impacts above this speed are among the moments (m/s). */
const HARD_HIT = 6;
/** Two equal events closer than this are one moment (s). */
const SAME_MOMENT = 4;
/** Lens in slow motion: only the car is sharp. See `focus` in effects/ScreenEffects.js. */
const APERTURE = 1.4;
const VIGNETTE = 0.2;
/** Motors sound lower in slow motion: by this power of the speed. */
const PITCH = 0.35;

const KEYS = {
  Space: (scene) => scene.toggle(),
  ArrowLeft: (scene) => scene.seek(scene.now - SKIP),
  ArrowRight: (scene) => scene.seek(scene.now + SKIP),
  ArrowDown: (scene) => scene.changePace(-1),
  ArrowUp: (scene) => scene.changePace(1),
  KeyP: (scene) => scene.goToMoment(-1),
  KeyN: (scene) => scene.goToMoment(1),
  KeyC: (scene) => scene.changeView(),
  KeyV: (scene) => scene.changeCar(),
  KeyH: (scene) => scene.panel.toggle(),
};

/**
 * Shows a race again from its RaceRecording, from any side and at any speed. It opens on top of another scene,
 * and goes back to it.
 */
export class ReplayScene extends StageScene {
  isReplay = true;
  isPlaying = true;
  pace = 1;
  /** Time in the recording (s). */
  now = 0;
  /** What is worth seeing, for the player: [{ time, label }]. */
  moments = [];
  /** Number of the car that is shown, and whether the director chooses it. */
  shown = 0;
  isDirected = false;

  #entries;
  #director;
  #view;
  #minimap;
  #safetyCar = null;
  /** What the SafetyCar follows. */
  #rules = { safetyCar: null };
  #nextEvent = 0;
  #lastFrame = null;
  #hidden = [];

  enter(game, { recording }) {
    super.enter(game);
    this.recording = recording;
    this.#hideOthers();
    const { definition, isChanging } = recording.stage;
    this.track = this.add(new Track(definition));
    this.course = new Course(this.track);
    const { circuit } = this.track;
    if (circuit) this.track.wearLine(new RacingLine(this.course, this.track));

    this.cars = recording.drivers.map(({ options, isPlayer }) => {
      // Lamps that light the road are costly: only one car has them.
      const car = this.add(new Car({ ...options, spotlights: isPlayer }));
      car.isReplayed = true;
      return car;
    });
    this.#entries = recording.drivers.map(({ name, isPlayer }, i) => ({
      name,
      isPlayer,
      car: this.cars[i],
      pit: {},
    }));
    this.shown = Math.max(
      recording.drivers.findIndex(({ isPlayer }) => isPlayer),
      0,
    );
    /** What the map, the sounds and the mechanics know of a race. */
    this.race = {
      entries: this.#entries,
      player: this.#entries[this.shown],
      state: RACE_STATES.RACING,
      lapCount: Infinity,
      nextGate: () => null,
    };
    this.now = recording.from;
    const weather = new WeatherSystem({ weather: definition.weather, isChanging });
    const atmosphere = new Atmosphere({ ...definition, season: this.track.season }, { weather });
    this.#show(atmosphere);
    this.prepareStage(atmosphere);

    if (circuit) {
      this.#safetyCar = this.add(new SafetyCar(this.#rules, circuit));
      this.add(new PitCrew(this.race));
    }
    this.screen = {
      speed: 0,
      vignette: VIGNETTE,
      aberration: 0,
      drops: 0,
      focus: null,
      cars: this.#safetyCar ? [...this.cars, this.#safetyCar] : this.cars,
    };
    this.#director = new Director({ events: recording.events, course: this.course });
    this.#view = new ReplayCamera({
      cameras: circuit ? getCircuitCameras(circuit) : findStageCameras(this.course, this.track),
      track: this.track,
      canvas: game.canvas,
      signal: this.signal,
    });
    this.moments = this.#findMoments();

    this.panel = new ReplayPanel(this, { views: REPLAY_VIEWS, paces: PACES });
    this.addUI(this.panel.element);
    this.#minimap = new Minimap({ definition, race: this.race });
    this.addUI(this.#minimap.element);
    this.panel.focus();
    window.addEventListener('keydown', (event) => this.#onKey(event), { signal: this.signal });
  }

  exit() {
    for (const element of this.#hidden) element.style.display = '';
    super.exit();
  }

  /** The car that is shown. The sounds, the lights and the weather are about it. */
  get player() {
    return this.cars[this.shown];
  }

  get entry() {
    return this.#entries[this.shown];
  }

  get view() {
    return this.#view.view;
  }

  /** The TV cameras hear the cars go past. Elsewhere, the sound goes with the car. */
  get isOutside() {
    return this.view === 'tv';
  }

  setReflections(texture) {
    super.setReflections(texture);
    this.#safetyCar?.setReflections(texture);
  }

  // What the player can do

  toggle() {
    // At the end, it starts again.
    if (!this.isPlaying && this.now >= this.recording.to) this.seek(this.recording.from);
    this.isPlaying = !this.isPlaying;
  }

  changePace(way) {
    const index = PACES.indexOf(this.pace) + way;
    this.pace = PACES[clamp(index, 0, PACES.length - 1)];
  }

  changeView(view = null) {
    const ids = Object.keys(REPLAY_VIEWS);
    this.#view.view = view ?? ids[(ids.indexOf(this.view) + 1) % ids.length];
    this.#view.restart();
  }

  /** Shows a car, the next one of the race without a number, or the choice of the director. */
  changeCar(choice = null) {
    this.isDirected = choice === 'director';
    if (this.isDirected) return;
    const next = (this.entry.position % this.cars.length) + 1;
    const index = choice ?? this.#entries.findIndex(({ position }) => position === next);
    this.#showCar(Math.max(index, 0));
  }

  /** Goes to another moment of the race. */
  seek(time) {
    const { recording } = this;
    const last = this.now;
    this.now = clamp(time, recording.from, recording.to);
    const { events } = recording;
    const next = events.findIndex((event) => event.time > this.now);
    this.#nextEvent = next < 0 ? events.length : next;
    // The dents that the cars have by then, and the trees that lie on the ground.
    if (this.now < last) for (const car of this.cars) if (car.dents.length > 0) car.straighten();
    for (const event of events.slice(0, this.#nextEvent)) {
      if (event.time > last || (event.kind === 'dent' && this.now < last)) this.#leaveMark(event);
    }
    this.#show();
    for (const entity of this.entities) entity.savePrevious();
    this.#view.restart();
  }

  goToMoment(way) {
    const moment =
      way > 0
        ? this.moments.find(({ time }) => time - LEAD > this.now + 0.2)
        : this.moments.findLast(({ time }) => time < this.now + LEAD - AGAIN);
    this.seek(moment ? moment.time - LEAD : way > 0 ? this.recording.to : this.recording.from);
  }

  leave() {
    if (this.active) this.game.scenes.pop();
  }

  // Each step, and each frame

  update(dt) {
    this.now = Math.min(this.now + dt, this.recording.to);
    if (this.now >= this.recording.to) this.isPlaying = false;
    this.#show();
    if (dt > 0) this.#replayEvents();
    if (this.isDirected) {
      const choice = this.#director.choose(this.now, this.#entries);
      if (choice !== this.shown) this.#showCar(choice);
    }
    super.update(dt);
    this.followWeather();
    this.time += dt;
    this.drawnTime = this.time;
    this.timeScale = this.isPlaying ? this.pace : 0;
  }

  interpolate(alpha) {
    super.interpolate(alpha);
    // The cameras also move while the race is stopped.
    const frame = performance.now() / 1000;
    const elapsed = this.#lastFrame === null ? 0 : Math.min(frame - this.#lastFrame, 0.1);
    this.#lastFrame = frame;
    this.drawnTime = this.time - (1 - alpha) * this.timeScale * FIXED_DT;
    this.#view.place(this.camera, this.player, elapsed);
    this.followCamera();
    this.#safetyCar?.setCamera(this.camera);
    const isSlow = this.timeScale < 0.75 && this.view !== 'onboard' && this.view !== 'helicopter';
    this.screen.focus = isSlow
      ? {
          distance: this.camera.position.distanceTo(this.player.object3D.position),
          aperture: APERTURE,
        }
      : null;
    this.#minimap.update();
    this.panel.update();
  }

  /** Puts everything as it was at this moment. */
  #show(atmosphere = this.atmosphere) {
    const { hour, snowCover, weather, safetyCar } = this.recording.placeAt(this.now, this.#entries);
    atmosphere.show({ hour, snowCover, weather });
    this.#rules.safetyCar = safetyCar;
    for (const car of this.cars) {
      car.syncRotation();
      car.surface = this.track.surfaceAt(car.position);
      car.landingSpeed = 0;
      if (this.pace < 1) car.drivetrain.motorSpeed *= this.pace ** PITCH;
    }
  }

  #replayEvents() {
    const { events } = this.recording;
    while (events[this.#nextEvent]?.time <= this.now) {
      const event = events[this.#nextEvent];
      this.#nextEvent += 1;
      if (event.kind === 'hit') {
        const [car, other] = [event.car, event.other].map((i) => this.cars[i] ?? null);
        this.game.events.emit(EVENTS.COLLISION, { ...event, car, other });
      } else this.#leaveMark(event);
    }
  }

  /** What stays after an impact. */
  #leaveMark({ kind, car, amount, point, position, direction }) {
    if (kind === 'dent') this.cars[car].dent(amount, point);
    if (kind !== 'fall') return;
    for (const obstacle of this.track.obstaclesNear(position, 1)) {
      // It stays on the ground when the race goes back.
      if (obstacle.position.distanceTo(position) < 0.1) this.track.knockDown(obstacle, direction);
    }
  }

  #showCar(index) {
    if (index === this.shown) return;
    this.shown = index;
    this.race.player = this.#entries[index];
    this.weather.player = this.player;
    this.#view.restart();
  }

  #findMoments() {
    const { events, drivers } = this.recording;
    const own = drivers.findIndex(({ isPlayer }) => isPlayer);
    const name = (i) => drivers[i]?.name;
    const describe = ({ kind, car, other, speed, from, to, lap, type }) => {
      if (kind === 'start') return 'Start';
      if (kind === 'finish' && car === own) return 'Finish';
      if (car !== own) return null;
      if (kind === 'lap') return `End of lap ${lap}`;
      if (kind === 'stop') return 'Pit stop';
      if (kind === 'pass') return to < from ? `Up to P${to}` : `Down to P${to}`;
      if (kind !== 'hit' || speed < HARD_HIT) return null;
      return type === 'car' ? `Contact with ${name(other) ?? 'another car'}` : `Hit a ${type}`;
    };
    const moments = [];
    for (const event of events) {
      const { time } = event;
      const label = describe(event);
      if (label === null || time <= this.recording.from) continue;
      const last = moments.at(-1);
      // A car often hits the same thing a few times, and the last lap ends at the finish.
      const isSame = last && time - last.time < SAME_MOMENT;
      if (isSame && last.label === label) continue;
      if (isSame && label === 'Finish' && last.time === time) moments.pop();
      moments.push({ time, label });
    }
    return moments;
  }

  /** The screen that this one covers. */
  #hideOthers() {
    this.#hidden = [...this.game.ui.children].filter(({ style }) => style.display !== 'none');
    for (const element of this.#hidden) element.style.display = 'none';
  }

  #onKey(event) {
    const { code, repeat, metaKey, ctrlKey, altKey, target } = event;
    if (!this.active || metaKey || ctrlKey || altKey) return;
    if (code === 'Escape' && !repeat) {
      this.leave();
      return;
    }
    // The lists and the buttons have their own keys.
    if (target.matches?.('select') || (code === 'Space' && target.matches?.('button'))) return;
    const action = KEYS[code];
    if (!action || (repeat && !code.startsWith('Arrow'))) return;
    event.preventDefault();
    action(this);
  }
}
