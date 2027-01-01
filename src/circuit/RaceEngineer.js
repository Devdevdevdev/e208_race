import { FLAGS } from '@/circuit/CircuitRules.js';
import { PIT_STATES } from '@/circuit/PitStopSystem.js';
import { planStops } from '@/circuit/strategy.js';
import { EVENTS } from '@/core/events.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { getCompound } from '@/vehicles/TyreModel.js';

/** Seconds between two messages, and before the same one can come again. */
const SPACING = 5;
const REPEAT = 45;
/** Seconds between two plans. */
const PLAN_INTERVAL = 4;
/** Wear at which the engineer talks about the tyres. */
const WORN = 0.72;
/** Seconds to a car that is close. */
const CLOSE = 1.2;

const getName = (compound) => getCompound(compound).name.toLowerCase();

/** Talks to the player on the radio, and thinks about the strategy: emits RADIO. */
export class RaceEngineer {
  /** The best ways to the finish, see planStops(). */
  plans = [];
  #race;
  #rules;
  #events;
  #wait = 2;
  #planWait = 0;
  #said = new Map();
  #queue = [];
  #sideTime = 0;

  constructor({ race, rules, events, signal }) {
    this.#race = race;
    this.#rules = rules;
    this.#events = events;
    const on = (type, listen) => events.on(type, listen, { signal });
    const onPlayer = (type, listen) => on(type, (event) => event.entry.isPlayer && listen(event));

    on(EVENTS.RACE_FLAG, ({ flag }) => {
      const texts = {
        [FLAGS.VSC]: 'Virtual safety car. Slow down, keep the gap.',
        [FLAGS.SAFETY_CAR]: 'Safety car. No overtaking. A stop is cheap now.',
        [FLAGS.RED]: 'Red flag, red flag. Back to the grid.',
        [FLAGS.GREEN]: 'Green flag. Push now.',
      };
      if (texts[flag]) this.#say(flag, texts[flag], true);
    });
    onPlayer(EVENTS.TRACK_LIMITS, ({ strikes, isDeleted }) => {
      if (isDeleted) this.#say('limits', 'Lap deleted, track limits. Stay inside the white lines.');
      else if (strikes === 2) this.#say('limits', 'Two strikes for track limits. No more.');
    });
    onPlayer(EVENTS.PIT_ENTRY, () => this.#say('pit', 'Box, box. I have the car.', true));
    onPlayer(EVENTS.PIT_RELEASE, ({ compound, time }) =>
      this.#say('release', `Go, go, go. ${time.toFixed(1)} seconds, ${getName(compound)}.`, true),
    );
    onPlayer(EVENTS.RACE_LAP, ({ entry }) => this.#onLap(entry));
    on(EVENTS.RACE_RETIRED, ({ entry }) => {
      if (!entry.isPlayer) this.#say('retired', `${entry.car.name} is out of the race.`);
    });
  }

  /** Call at each step of the game. */
  update(dt) {
    const race = this.#race;
    const { player } = race;
    this.#planWait -= dt;
    if (this.#planWait <= 0 && this.#rules.format.isRace) {
      this.#planWait = PLAN_INTERVAL;
      this.#plan();
    }
    this.#wait -= dt;
    if (race.state === RACE_STATES.RACING && !player.finished) this.#watch(player, dt);
    if (this.#wait > 0 || this.#queue.length === 0) return;
    this.#wait = SPACING;
    this.#events.emit(EVENTS.RADIO, { text: this.#queue.shift() });
  }

  #say(topic, text, isUrgent = false) {
    const { time } = this.#race;
    if (!isUrgent && time - (this.#said.get(topic) ?? -Infinity) < REPEAT) return;
    this.#said.set(topic, time);
    if (isUrgent) {
      this.#queue = [text];
      this.#wait = 0;
    } else if (this.#queue.length < 2) this.#queue.push(text);
  }

  #plan() {
    const { player, state } = this.#race;
    if (player.finished) return;
    const options = this.#rules.getStrategyOptions(player);
    if (!Number.isFinite(options.laps)) return;
    // Before the start, any tyres will do.
    if (state === RACE_STATES.COUNTDOWN) options.current = null;
    this.plans = planStops({ ...options, maxStops: Math.max(options.minStops, 2) }).slice(0, 3);
  }

  #watch(player, dt) {
    const rules = this.#rules;
    const { car, pit } = player;
    if (pit.state !== PIT_STATES.OUT) return;
    const { isRace } = rules.format;
    const wear = Math.max(...car.physics.tyres.map((tyre) => tyre.wear));
    if (wear > WORN && isRace) {
      this.#say(
        'worn',
        `The tyres are ${Math.round(wear * 100)} percent gone. Think about a stop.`,
      );
    }
    if (car.health < 60 && isRace)
      this.#say('damage', 'The car is damaged. We can fix it in the pits.');

    const { water } = rules.track;
    const { water: isCircuit, short } = getCompound(car.config.setup.compound);
    const isOnSlicks = isCircuit && !['I', 'W'].includes(short);
    if (isOnSlicks && water > 0.3)
      this.#say('rain', 'It is wet out there. Come in for other tyres.');
    if (!isOnSlicks && water < 0.12) this.#say('dry', 'The track is dry enough for slicks.');

    if (!isRace) return;
    const next = this.plans[0]?.stints;
    if (next?.length > 1 && next[0].laps <= 1 && !pit.request && next[1].laps > 1) {
      this.#say('window', `The window is open. Box this lap for ${getName(next[1].compound)}.`);
    }
    this.#watchOthers(player, dt);
  }

  /** The spotter: who is alongside, and who is close. */
  #watchOthers({ car, place, position }, dt) {
    this.#sideTime += dt;
    if (this.#rules.isNeutral || this.#sideTime < 0.5) return;
    this.#sideTime = 0;
    for (const other of this.#race.entries) {
      if (other.car === car || other.retired) continue;
      const ahead = this.#rules.layout.gap(place.distance, other.place.distance);
      const behind = this.#rules.layout.gap(other.place.distance, place.distance);
      const isAlongside = Math.min(ahead, behind) < 4.5;
      if (isAlongside && Math.abs(other.place.side - place.side) < 4) {
        this.#say(
          'side',
          other.place.side > place.side ? 'Car on your left.' : 'Car on your right.',
        );
      } else if (other.position === position + 1 && behind / Math.max(car.speed, 10) < CLOSE) {
        this.#say('behind', `${other.car.name} is right behind you.`);
      }
    }
  }

  #onLap({ lap, position, finished }) {
    const { lapCount } = this.#race;
    if (finished) {
      if (this.#rules.format.isRace) this.#say('finish', `That is P${position}. Well done.`, true);
      return;
    }
    if (!this.#rules.format.isRace) return;
    if (lap === lapCount) this.#say('last', `Last lap. You are P${position}.`, true);
    else if (lap === 2) this.#say('drs', 'DRS is enabled, if you are within one second.');
  }
}
