import { EVENTS } from '@/core/events.js';
import { RaceRecording } from '@/replay/RaceRecording.js';
import { PLAYER } from '@/systems/ChampionshipManager.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { COMPOUND_IDS } from '@/vehicles/CircuitCars.js';

/** A place is only gained once it has been kept for this long (s). */
const PASS_DELAY = 1.2;

/** Fills a RaceRecording while a race is driven. */
export class RaceRecorder {
  #scene;
  /** What each car had when it was last looked at: { dents, position, since }. */
  #known;
  #fallen = 0;

  /** `scene` is a GameplayScene that has a race. `stage` is for the ReplayScene. */
  constructor(scene, stage) {
    const { race, game, signal } = scene;
    const { events } = game;
    this.#scene = scene;
    this.recording = new RaceRecording({
      stage,
      compounds: COMPOUND_IDS,
      drivers: race.entries.map(({ car, isPlayer }) => ({
        name: isPlayer ? PLAYER : car.name,
        isPlayer,
        options: { config: { ...car.config }, paint: car.paint, livery: car.livery },
      })),
    });
    this.#known = race.entries.map(({ position }) => ({ dents: 0, position, since: 0 }));

    const add = (kind, details) => this.recording.addEvent(kind, details);
    const isOurs = ({ car }) => race.entries.some((entry) => entry.car === car);
    const on = (type, action) => events.on(type, action, { signal });
    on(EVENTS.COLLISION, (hit) => {
      if (!isOurs(hit)) return;
      const { car, other, speed, solid, type, point } = hit;
      add('hit', { car, other, speed, solid, type, point: point.clone() });
    });
    on(EVENTS.RACE_STARTED, () => add('start'));
    on(EVENTS.RACE_LAP, ({ entry: { car, laps } }) => add('lap', { car, lap: laps.length }));
    on(EVENTS.RACE_FINISHED, ({ entry: { car } }) => add('finish', { car }));
    on(EVENTS.PIT_STOP, ({ entry: { car } }) => add('stop', { car }));
  }

  /** Call at each step, once everything has moved. */
  update(dt) {
    const { race, atmosphere, track } = this.#scene;
    const { entries, rules, state } = race;
    this.recording.record({ entries, atmosphere, safetyCar: rules?.safetyCar });
    entries.forEach(({ car, position }, i) => {
      const known = this.#known[i];
      while (known.dents < car.dents.length) {
        const { amount, point } = car.dents[known.dents];
        this.recording.addEvent('dent', { car, amount, point: point.clone() });
        known.dents += 1;
      }
      known.since = position === known.position ? 0 : known.since + dt;
      if (known.since < PASS_DELAY) return;
      if (state === RACE_STATES.RACING) {
        this.recording.addEvent('pass', { car, from: known.position, to: position });
      }
      known.position = position;
    });
    const { fallen = [] } = track;
    for (; this.#fallen < fallen.length; this.#fallen += 1) {
      this.recording.addEvent('fall', fallen[this.#fallen]);
    }
  }
}
