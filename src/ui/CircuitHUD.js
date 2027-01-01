import { FLAGS } from '@/circuit/CircuitRules.js';
import { PIT_STATES } from '@/circuit/PitStopSystem.js';
import { PART_NAMES } from '@/circuit/WeekendFormat.js';
import { EVENTS } from '@/core/events.js';
import { PLAYER } from '@/systems/ChampionshipManager.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { h, write } from '@/ui/dom.js';
import { formatTime } from '@/utils/time.js';
import { COMPOUND_IDS } from '@/vehicles/CircuitCars.js';
import { getCompound } from '@/vehicles/TyreModel.js';

/** Milliseconds between two updates of the table: faster, it could not be read. */
const INTERVAL = 250;
/** Rows of the table. */
const ROWS = 10;
/** Seconds that a message of the radio stays. */
const RADIO_TIME = 5;

const FLAG_TEXTS = {
  [FLAGS.VSC]: 'Virtual safety car',
  [FLAGS.SAFETY_CAR]: 'Safety car',
  [FLAGS.RED]: 'Red flag',
  [FLAGS.CHEQUERED]: 'Chequered flag',
};

const paint = (element, className) => {
  if (element.className !== className) element.className = className;
};

/** On circuits: positions and gaps, flags, DRS, tyres and pit stops, strategy, and the radio. */
export class CircuitHUD {
  #race;
  #rules;
  #options;
  #isRace;
  #rows;
  #flag;
  #limit;
  #drs;
  #strikes;
  #tyres;
  #pit;
  #plan;
  #stop;
  #radio;
  #radioUntil = 0;
  #last = 0;

  constructor(options) {
    const { race, rules, part, events, signal } = options;
    this.#options = options;
    this.#race = race;
    this.#rules = rules;
    this.#isRace = part === 'race';

    const table = h('ol', { className: 'tower' });
    this.#rows = Array.from({ length: ROWS }, () => {
      const cells = ['place', 'driver', 'gap', 'rubber'].map((className) =>
        h('span', { className }),
      );
      const element = h('li', { hidden: true }, ...cells);
      table.append(element);
      return { element, cells };
    });
    this.#flag = h('p', { hidden: true });
    this.#limit = h('p', { className: 'limit', hidden: true });
    this.#drs = h('b', {}, 'DRS');
    this.#strikes = h('span', { className: 'strikes' });
    this.#tyres = h('p', { className: 'fitted' });
    this.#pit = h('p', { className: 'request' });
    this.#plan = h('ol', { className: 'plans' });
    this.#stop = h('p', { className: 'stop', hidden: true });
    this.#radio = h('p', { className: 'radio', hidden: true });
    this.#radio.setAttribute('role', 'status');
    this.element = h(
      'div',
      { className: 'hud circuit' },
      h('div', { className: 'left' }, h('p', { className: 'part' }, PART_NAMES[part]), table),
      h('div', { className: 'flags' }, this.#flag, this.#limit),
      h(
        'div',
        { className: 'pitwall' },
        h('p', { className: 'lamps' }, this.#drs, this.#strikes),
        this.#tyres,
        this.#pit,
        this.#isRace ? this.#plan : null,
      ),
      this.#stop,
      this.#radio,
    );
    events.on(
      EVENTS.RADIO,
      ({ text }) => {
        this.#radioUntil = race.time + RADIO_TIME;
        write(this.#radio, text);
      },
      { signal },
    );
  }

  /** Call once per frame. */
  update() {
    const { player, time } = this.#race;
    this.#radio.hidden = time > this.#radioUntil || this.#radio.textContent === '';
    this.#updateStop(player);
    const now = performance.now();
    if (now - this.#last < INTERVAL) return;
    this.#last = now;
    if (this.#isRace) this.#showRace(player);
    else this.#showTimes(player);
    this.#updateFlag();
    this.#updateCar(player);
    if (this.#isRace) this.#updatePlans(player);
  }

  // Table

  #setRow(i, values, className) {
    const { element, cells } = this.#rows[i];
    element.hidden = !values;
    if (!values) return;
    cells.forEach((cell, k) => write(cell, values[k] ?? ''));
    paint(element, className);
  }

  #showRace(player) {
    const { standings } = this.#race;
    // The first three, and those around the player.
    const at = standings.indexOf(player);
    const from = Math.min(Math.max(at - 3, 3), Math.max(standings.length - (ROWS - 3), 3));
    const list = [...standings.slice(0, 3), ...standings.slice(from, from + ROWS - 3)];
    const [leader] = standings;
    this.#rows.forEach((row, i) => {
      const entry = list[i];
      if (!entry) {
        this.#setRow(i, null);
        return;
      }
      const { car, isPlayer, position, pit, retired } = entry;
      const { short, color } = getCompound(car.config.setup.compound);
      let gap = this.#getGap(leader, entry);
      if (retired) gap = 'out';
      else if (pit.state !== PIT_STATES.OUT) gap = 'pit';
      const name = isPlayer ? PLAYER : car.name;
      this.#setRow(i, [position, name, gap, short ?? ''], isPlayer ? 'player' : '');
      const [, , , rubber] = row.cells;
      if (rubber.style.color !== color) rubber.style.color = color ?? '';
    });
  }

  /** Behind the leader: seconds, or laps. */
  #getGap(leader, entry) {
    if (entry === leader) return entry.finished ? formatTime(entry.time) : 'leader';
    if (this.#race.state === RACE_STATES.COUNTDOWN) return '';
    if (entry.finished && leader.finished) {
      const laps = leader.laps.length - entry.laps.length;
      if (laps > 0) return `+${laps} L`;
      return `+${(entry.time - leader.time).toFixed(1)}`;
    }
    const total = (one) => one.lap - 1 + one.progress;
    const behind = total(leader) - total(entry);
    if (behind >= 1) return `+${Math.floor(behind)} L`;
    const { length } = this.#rules.layout;
    const speed = Math.max((leader.car.speed + entry.car.speed) / 2, 22);
    return `+${Math.max((behind * length) / speed, 0).toFixed(1)}`;
  }

  /** Practice and qualifying: the best laps so far. */
  #showTimes(player) {
    const { getTimes, places } = this.#options;
    const valid = player.laps.filter((lap) => lap.valid).map(({ time }) => time);
    const own = { name: PLAYER, time: valid.length > 0 ? Math.min(...valid) : null };
    const times = [...(getTimes?.() ?? []), own].sort(
      (a, b) => (a.time ?? Infinity) - (b.time ?? Infinity),
    );
    const best = times[0].time;
    this.#rows.forEach((row, i) => {
      const driver = times[i];
      if (!driver) {
        this.#setRow(i, null);
        return;
      }
      const { name, time } = driver;
      let text = '–';
      if (time !== null) text = i === 0 ? formatTime(time) : `+${(time - best).toFixed(3)}`;
      const classes = [name === PLAYER ? 'player' : '', places && i >= places ? 'drop' : ''];
      this.#setRow(i, [i + 1, name, text], classes.join(' ').trim());
    });
  }

  // The rest

  #updateFlag() {
    const { flag } = this.#rules;
    const text = this.#race.isRolling ? 'Formation: hold your position' : FLAG_TEXTS[flag];
    this.#flag.hidden = !text;
    if (text) write(this.#flag, text);
    paint(this.#flag, `flag ${flag}`);
    const limit = this.#rules.getPlayerLimit();
    this.#limit.hidden = limit === null;
    if (limit !== null) write(this.#limit, `max ${Math.round((limit * 3.6) / 5) * 5} km/h`);
  }

  #updateCar({ car, pit, strikes, jokers }) {
    const { layout, format } = this.#rules;
    const { canUseDrs, config, physics } = car;
    this.#drs.hidden = !config.drs;
    const isOpen = canUseDrs && physics.spoiler > 0.5;
    paint(this.#drs, isOpen ? 'open' : canUseDrs ? 'ready' : '');
    write(this.#drs, canUseDrs && !isOpen ? 'DRS: Shift' : 'DRS');
    const notes = [];
    if (strikes > 0) notes.push(`Limits ${strikes}/3`);
    if (layout.joker && format.isRace) notes.push(jokers > 0 ? 'Joker done' : 'Joker to do');
    if (format.stops > 0) notes.push(`Stops ${pit.stops.length}/${format.stops}`);
    write(this.#strikes, notes.join(' · '));

    const { name, color } = getCompound(config.setup.compound);
    const wear = Math.max(...physics.tyres.map((tyre) => tyre.wear));
    write(this.#tyres, `${name} · ${Math.round(wear * 100)}% worn`);
    this.#tyres.style.borderColor = color ?? '';

    const next = getCompound(this.#options.getCompound());
    const number = COMPOUND_IDS.indexOf(this.#options.getCompound()) + 1;
    let text = `B: pit stop · ${number}: ${next.name}`;
    if (this.#race.state === RACE_STATES.COUNTDOWN) text = '1–5: tyres for the start';
    else if (pit.state !== PIT_STATES.OUT) text = 'In the pits: the car drives itself';
    else if (pit.request) text = `Box this lap: ${getCompound(pit.request.compound).name}`;
    write(this.#pit, text);
    paint(this.#pit, pit.request ? 'request on' : 'request');
  }

  /** The three best ways to the finish. */
  #updatePlans({ finished }) {
    const plans = finished ? [] : this.#options.getPlans();
    const best = plans[0]?.time;
    const texts = plans.map(({ stints, time }) => {
      const ways = stints.map(({ compound, laps }) => `${getCompound(compound).short}${laps}`);
      const gap = time === best ? 'best' : `+${(time - best).toFixed(0)} s`;
      return `${ways.join(' → ')}  ${gap}`;
    });
    while (this.#plan.children.length < 3) this.#plan.append(h('li'));
    [...this.#plan.children].forEach((item, i) => {
      item.hidden = !texts[i];
      if (texts[i]) write(item, texts[i]);
    });
  }

  #updateStop({ pit }) {
    const isStopped = pit.state === PIT_STATES.BOX;
    this.#stop.hidden = !isStopped;
    if (isStopped) write(this.#stop, (pit.duration - pit.left).toFixed(1));
  }
}
