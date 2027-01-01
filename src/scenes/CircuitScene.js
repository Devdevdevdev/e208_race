import { CircuitEvent } from '@/circuit/CircuitEvent.js';
import { guessLaps } from '@/circuit/WeekendFormat.js';
import { Scene } from '@/core/Scene.js';
import { getCircuitRivals } from '@/race/drivers.js';
import { generateCircuit } from '@/tracks/CircuitGenerator.js';
import {
  CIRCUIT_TYPES,
  CORNER_DENSITIES,
  FACILITIES,
  FLOW_TYPES,
  RELIEFS,
} from '@/tracks/CircuitTemplates.js';
import { CIRCUITS, getCircuit } from '@/tracks/circuits.js';
import { THEMES } from '@/tracks/themes.js';
import { GeneratorForm, saveTrack } from '@/ui/GeneratorForm.js';
import { SCENES } from '@/utils/constants.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';

const RANDOM = 'random';
const labels = (list) => Object.entries(list).map(([id, { label }]) => [id, label.toLowerCase()]);
const isRandom = ({ circuit }) => circuit === RANDOM;

/** Track of the last circuit in the TrackManager. */
const CIRCUIT_TRACK = 'circuit';

const LENGTHS = { short: [6, 8], medium: [11, 14], long: [22, 28], full: [60, 70] };

/** Skills of the worst and the best rival. */
const RIVALS = {
  club: { label: 'club', skills: [0.5, 0.62] },
  national: { label: 'national', skills: [0.67, 0.8] },
  international: { label: 'international', skills: [0.85, 0.98] },
};

const FIELDS = [
  {
    name: 'circuit',
    label: 'Circuit',
    options: [
      ...Object.entries(CIRCUITS).map(([id, { name }]) => [id, name]),
      [RANDOM, 'New random circuit…'],
    ],
  },
  { name: 'circuitType', label: 'Type', options: labels(CIRCUIT_TYPES), isShown: isRandom },
  {
    name: 'trackLength',
    label: 'Length',
    options: [1.2, 2, 2.5, 3, 4, 5, 6, 7].map((length) => [length, `about ${length} km`]),
    isShown: isRandom,
  },
  { name: 'flowType', label: 'Flow', options: labels(FLOW_TYPES), isShown: isRandom },
  { name: 'cornerDensity', label: 'Corners', options: labels(CORNER_DENSITIES), isShown: isRandom },
  { name: 'relief', label: 'Land', options: labels(RELIEFS), isShown: isRandom },
  { name: 'facilities', label: 'Facilities', options: labels(FACILITIES), isShown: isRandom },
  { name: 'theme', label: 'Landscape', options: labels(THEMES), isShown: isRandom },
  {
    name: 'car',
    label: 'Car',
    options: Object.entries(CIRCUIT_CARS).map(([id, { name }]) => [id, name]),
  },
  {
    name: 'format',
    label: 'Format',
    options: [
      ['race', 'race only'],
      ['weekend', 'weekend: practice, Q1–Q3, race'],
    ],
  },
  {
    name: 'distance',
    label: 'Distance',
    options: [
      ['short', 'short (7 km)'],
      ['medium', 'medium (12 km)'],
      ['long', 'long (25 km)'],
      ['full', 'very long (65 km)'],
      ['600', '10 minutes'],
      ['1200', '20 minutes, driver changes'],
    ],
  },
  {
    name: 'stops',
    label: 'Pit stops',
    options: [
      [0, 'as you like'],
      [1, 'one at least'],
      [2, 'two at least'],
    ],
  },
  {
    name: 'start',
    label: 'Start',
    options: [
      ['standing', 'from the grid'],
      ['rolling', 'rolling'],
      ['lap', 'formation lap, then rolling'],
    ],
  },
  { name: 'count', label: 'Cars', options: [6, 10, 14, 20].map((count) => [count, `${count}`]) },
  { name: 'level', label: 'Rivals', options: labels(RIVALS) },
  {
    name: 'weather',
    label: 'Weather',
    options: [
      ['auto', 'as planned'],
      ['clear', 'clear'],
      ['rain', 'rain'],
      ['fog', 'fog'],
    ],
  },
  {
    name: 'timeOfDay',
    label: 'Time',
    options: [
      ['auto', 'as planned'],
      ['day', 'day'],
      ['dusk', 'dusk'],
      ['night', 'night'],
    ],
  },
];

/** Kept while the page is open, to find the same settings when coming back. */
let settings = {
  circuit: 'pinewood-ring',
  circuitType: 'permanent',
  trackLength: 4,
  flowType: 'mixed',
  cornerDensity: 'medium',
  relief: 'hilly',
  facilities: 'international',
  theme: 'mixed_woods',
  car: 'tcr',
  format: 'race',
  distance: 'medium',
  stops: 0,
  start: 'standing',
  count: 10,
  level: 'national',
  weather: 'auto',
  timeOfDay: 'auto',
  seed: Math.floor(Math.random() * 1e6),
};

/** Where the player picks or makes a circuit, a car and the format of the race. */
export class CircuitScene extends Scene {
  #form;
  #track = null;

  enter(game) {
    super.enter(game);
    const goBack = () => this.active && game.scenes.change(SCENES.MENU);
    this.#form = new GeneratorForm({
      heading: 'Circuit racing',
      fields: FIELDS,
      values: settings,
      hasSeed: isRandom,
      describe: (track) => this.#describe(track),
      onChange: (values, name) => {
        // Each circuit has a car that suits it.
        if (name === 'circuit' && !isRandom(values)) values.car = CIRCUITS[values.circuit].car;
        settings = values;
        this.#make();
        return values;
      },
      onDrive: () => this.#drive(),
      onSave: () => saveTrack(this.#track),
      onBack: goBack,
      actions: [
        {
          label: 'Car setup',
          action: () =>
            game.scenes.change(SCENES.SETUP, { from: SCENES.CIRCUIT, circuitCar: settings.car }),
        },
      ],
    });
    this.addUI(this.#form.element);
    this.#form.focus();
    this.#make();
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code === 'Escape' && !event.repeat) goBack();
      },
      { signal: this.signal },
    );
  }

  #make() {
    const { weather, timeOfDay, circuit } = settings;
    const changes = {
      ...(weather !== 'auto' && { weather }),
      ...(timeOfDay !== 'auto' && { timeOfDay }),
    };
    let message = '';
    try {
      this.#track =
        circuit === RANDOM
          ? generateCircuit({ ...settings, weather: 'clear', timeOfDay: 'day', ...changes })
          : getCircuit(circuit, changes);
    } catch (error) {
      console.error(error);
      this.#track = null;
      message = 'No circuit could be made from this seed. Try another one.';
    }
    this.#form.show(this.#track, message);
  }

  /** Laps or seconds of the race. */
  #getLength() {
    const { distance } = settings;
    const seconds = Number(distance);
    if (seconds) return { seconds, laps: guessLaps(seconds, this.#track.length * 1000) };
    const [least] = LENGTHS[distance];
    return { laps: Math.max(Math.round(least / this.#track.length), 2) };
  }

  #describe(track) {
    const { name, length, grade, corners, circuitType, drsZones, weather, timeOfDay } = track;
    const { seconds, laps } = this.#getLength();
    const zones = drsZones.length;
    const works = track.crossings.map(({ kind }) => (kind === 'bridge' ? 'bridge' : 'tunnel'));
    return [
      name,
      CIRCUIT_TYPES[circuitType].label,
      `FIA grade ${grade}`,
      `${length.toFixed(2)} km`,
      `${corners} corners`,
      `${zones} DRS zone${zones === 1 ? '' : 's'}`,
      ...works,
      weather,
      timeOfDay,
      seconds ? `${seconds / 60} minutes` : `${laps} laps`,
    ].join(' · ');
  }

  #drive() {
    if (!this.active || !this.#track) return;
    const { game } = this;
    const { car, format, stops, start, count, level } = settings;
    game.tracks.add(CIRCUIT_TRACK, this.#track, { hidden: true });
    const { skills } = RIVALS[level];
    const rivals = getCircuitRivals(count - 1, skills, game.settings.get('opponents'));
    const length = this.#getLength();
    const race = {
      ...length,
      stops,
      start: { rolling: 'short' }[start] ?? start,
      driverChanges: length.seconds >= 1200,
    };
    if (format === 'weekend') {
      const title = `Race weekend · ${CIRCUIT_CARS[car].name}`;
      const options = { track: CIRCUIT_TRACK, title, car, rivals, race, exit: SCENES.CIRCUIT };
      game.scenes.change(SCENES.WEEKEND, { weekend: new CircuitEvent(options) });
      return;
    }
    // The grid is drawn at random, with the player at the back.
    const grid = rivals.map(({ name }) => ({ name, order: Math.random() }));
    grid.sort((a, b) => a.order - b.order);
    const circuit = { ...race, part: 'race', car, rivals, grid: grid.map(({ name }) => name) };
    game.scenes.change(SCENES.GAMEPLAY, { track: CIRCUIT_TRACK, circuit });
  }
}
