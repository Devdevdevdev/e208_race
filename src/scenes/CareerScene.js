import { CONTRACTS } from '@/career/contracts.js';
import { CircuitEvent } from '@/circuit/CircuitEvent.js';
import { Scene } from '@/core/Scene.js';
import { PLAYER, SESSIONS } from '@/systems/ChampionshipManager.js';
import { CIRCUITS } from '@/tracks/circuits.js';
import { createButton, createTable, h } from '@/ui/dom.js';
import { createDriverPanel } from '@/ui/DriverPanel.js';
import { createStandings } from '@/ui/Results.js';
import { drawTrackMap } from '@/ui/TrackMap.js';
import { SCENES } from '@/utils/constants.js';
import { formatMoney, getOrdinal } from '@/utils/format.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';

const TABS = { rally: 'Rally', circuit: 'Circuit', mixed: 'Mixed', driver: 'Driver' };
/** Kept while the page is open. */
let tab = 'rally';

/** Career screen: the choice of a championship, or the next event of the one being driven. */
export class CareerScene extends Scene {
  #screen = null;
  /** True after a first click on the button that gives up the championship. */
  #isLeaving = false;
  /** The championship whose contract is being chosen, or null. */
  #choice = null;

  enter(game) {
    super.enter(game);
    this.#show();
    window.addEventListener(
      'keydown',
      ({ code }) => {
        if (code !== 'Escape') return;
        if (!this.#choice) this.#open(SCENES.MENU);
        else this.#choose(null);
      },
      { signal: this.signal },
    );
  }

  #open(scene, params) {
    if (this.active) this.game.scenes.change(scene, params);
  }

  #choose(championship) {
    this.#choice = championship;
    this.#show();
  }

  /** `changed` is the part that was just improved, to keep the keyboard's place. */
  #show(changed) {
    const { career } = this.game;
    this.#screen?.remove();
    let parts;
    if (this.#choice) parts = this.#createContracts(this.#choice);
    else if (career.season && tab !== 'driver') parts = this.#createSeason();
    else parts = this.#createChoice();
    this.#screen = h('section', { className: 'screen career' }, ...parts);
    this.addUI(this.#screen);
    const next =
      this.#screen.querySelector(`[data-part="${changed}"] button:enabled`) ??
      this.#screen.querySelector('[aria-pressed="true"]') ??
      this.#screen.querySelector('button:enabled');
    next?.focus();
  }

  #createTabs() {
    const buttons = Object.entries(TABS).map(([id, label]) => {
      const button = createButton({
        label,
        action: () => {
          tab = id;
          this.#show();
        },
      });
      button.setAttribute('aria-pressed', String(id === tab));
      return button;
    });
    return h('div', { className: 'tabs' }, ...buttons);
  }

  #createChoice() {
    const { career } = this.game;
    const { season } = career;
    if (tab === 'driver') {
      return [
        h('h1', {}, 'Career'),
        season ? null : this.#createTabs(),
        createDriverPanel(career, (changed) => this.#show(changed)),
        season
          ? createButton({
              label: 'Back to the championship',
              action: () => {
                tab = career.championship.discipline;
                this.#show();
              },
            })
          : createButton({ label: 'Main menu', action: () => this.#open(SCENES.MENU) }),
      ].filter(Boolean);
    }
    const championships = career.championships.filter(({ discipline }) => discipline === tab);
    const buttons = championships.map((championship) => {
      const { id, name, about, events, prize, best, isUnlocked, condition } = championship;
      const details = [`${events.length} events`, `${formatMoney(prize)} for a win`];
      if (about) details.unshift(about);
      if (best) details.push(`best: ${getOrdinal(best)}`);
      return createButton({
        label: name,
        detail: isUnlocked ? details.join(' · ') : `locked: ${condition}`,
        disabled: !isUnlocked,
        action: () => {
          if (tab !== 'rally') {
            this.#choose(championship);
            return;
          }
          career.start(id);
          this.#show();
        },
      });
    });
    return [
      h('h1', {}, 'Career'),
      this.#createTabs(),
      h('p', {}, `Choose a championship · ${formatMoney(career.money)}`),
      ...buttons,
      tab === 'circuit' ? null : this.#createGarageButton(),
      ...this.#createSetupButtons(tab, null),
      createButton({ label: 'Main menu', action: () => this.#open(SCENES.MENU) }),
    ].filter(Boolean);
  }

  /** Who to drive for on circuits. */
  #createContracts(championship) {
    const { career } = this.game;
    const buttons = career.getContracts(championship).map((contract) => {
      const { id, name, about, reputation, salary, share, parts, goal, cost, isOffered } = contract;
      const details = [about, `you keep ${share * 100}% of the prizes`];
      if (salary) details.push(`${formatMoney(salary * championship.prize)} for each race`);
      if (parts) details.push(`parts +${parts}`);
      if (cost) details.push(`costs ${formatMoney(cost)}`);
      if (goal) details.push(`goal: top ${goal}`);
      if (career.reputation < reputation)
        details.splice(0, 9, `needs a reputation of ${reputation}`);
      return createButton({
        label: name,
        detail: details.join(' · '),
        disabled: !isOffered,
        action: () => {
          career.start(championship.id, id);
          this.#choose(null);
        },
      });
    });
    return [
      h('h1', {}, championship.name),
      h('p', {}, `Who do you drive for? · reputation ${career.reputation}`),
      ...buttons,
      createButton({ label: 'Back', action: () => this.#choose(null) }),
    ];
  }

  #createGarageButton() {
    return createButton({
      label: 'Garage',
      detail: 'improve your car',
      action: () => this.#open(SCENES.GARAGE),
    });
  }

  /** For the rally car, a circuit car, or both. */
  #createSetupButtons(discipline, car) {
    const rally = createButton({
      label: discipline === 'mixed' ? 'Rally setup' : 'Car setup',
      detail: 'adjust it to the road',
      action: () => this.#open(SCENES.SETUP, { from: SCENES.CAREER }),
    });
    const circuit =
      car &&
      createButton({
        label: discipline === 'mixed' ? 'Circuit setup' : 'Car setup',
        detail: CIRCUIT_CARS[car].name,
        action: () => this.#open(SCENES.SETUP, { from: SCENES.CAREER, circuitCar: car }),
      });
    return [discipline === 'circuit' ? null : rally, circuit].filter(Boolean);
  }

  #createSeason() {
    const { career } = this.game;
    const { championship, isSeasonOver, round } = career;
    const progress = isSeasonOver
      ? 'finished'
      : `event ${round + 1} of ${championship.events.length}`;
    const { discipline, car } = championship;
    const facts = [progress, formatMoney(career.money)];
    if (discipline !== 'rally') facts.push(CONTRACTS[career.season.contract].name);
    const driver = createButton({
      label: 'Driver',
      detail: 'skills, licence and development',
      action: () => {
        tab = 'driver';
        this.#show();
      },
    });
    const leave = createButton({
      label: isSeasonOver ? 'Continue' : 'Give up championship',
      action: () => {
        if (isSeasonOver || this.#isLeaving) {
          this.#isLeaving = false;
          career.leave();
          this.#show();
          return;
        }
        this.#isLeaving = true;
        leave.textContent = 'Lose these points for good?';
      },
    });

    return [
      h('h1', {}, championship.name),
      h('p', {}, facts.join(' · ')),
      h(
        'div',
        { className: 'columns' },
        isSeasonOver ? null : this.#createEvent(),
        createStandings(career.standings),
        this.#createCalendar(),
      ),
      h(
        'div',
        { className: 'actions' },
        isSeasonOver ? leave : null,
        discipline === 'circuit' ? null : this.#createGarageButton(),
        ...this.#createSetupButtons(discipline, car),
        driver,
        createButton({ label: 'Main menu', action: () => this.#open(SCENES.MENU) }),
        isSeasonOver ? null : leave,
      ),
    ];
  }

  /** The next event, with its three sessions. */
  #createEvent() {
    const { career } = this.game;
    const { id, definition } = career.getTrack();
    const { name, difficulty, timeOfDay, weather, lapCount } = definition;
    const map = h('canvas', { width: 560, height: 480 });
    map.setAttribute('role', 'img');
    map.setAttribute('aria-label', `Map of ${name}`);
    drawTrackMap(map, definition);

    if (career.isOnCircuit) return this.#createWeekend(definition, map);
    const { grid } = career.season;
    const start = grid && `start from ${getOrdinal(grid.indexOf(PLAYER) + 1)}`;
    const laps = `${lapCount} ${lapCount === 1 ? 'lap' : 'laps'}`;
    const sessions = [
      { session: SESSIONS.PRACTICE, label: 'Practice', detail: 'optional, as long as you like' },
      { session: SESSIONS.QUALIFYING, label: 'Qualifying', detail: start ?? '2 laps for the grid' },
      { session: SESSIONS.RACE, label: 'Race', detail: grid ? laps : 'after qualifying' },
    ];
    // What comes next is first in line for the keyboard.
    const buttons = sessions.map(({ session, ...texts }) =>
      createButton({
        ...texts,
        disabled: !career.canDrive(session),
        action: () => this.#open(SCENES.GAMEPLAY, { track: id, session }),
      }),
    );
    return h(
      'div',
      { className: 'event' },
      h('h2', {}, name),
      h('p', {}, [difficulty, timeOfDay, weather].join(' · ')),
      map,
      ...buttons,
    );
  }

  /** The next event, when it is on a circuit. */
  #createWeekend({ name, length, weather, timeOfDay, grade }, map) {
    const { career, settings } = this.game;
    const options = career.getWeekend(settings.get('opponents'));
    const { laps, seconds } = options.race;
    const own = career.season.ballast[PLAYER];
    const start = options.grid && `start from ${getOrdinal(options.grid.indexOf(PLAYER) + 1)}`;
    return h(
      'div',
      { className: 'event' },
      h('h2', {}, name),
      h('p', {}, [`grade ${grade}`, `${length.toFixed(1)} km`, timeOfDay, weather].join(' · ')),
      map,
      own ? h('p', {}, `Balance of performance: +${own} kg`) : null,
      createButton({
        label: options.grid ? 'Race' : 'Race weekend',
        detail:
          start ?? `practice, qualifying, ${laps ? `${laps} laps` : `${seconds / 60} minutes`}`,
        action: () => {
          const weekend = new CircuitEvent({ ...options, exit: SCENES.CAREER });
          this.#open(SCENES.WEEKEND, { weekend });
        },
      }),
    );
  }

  #createCalendar() {
    const { championship, season, round } = this.game.career;
    const rows = championship.events.map(({ track, name, circuit }, i) => {
      const result = season.results[i];
      const place = result?.findIndex((driver) => driver.name === PLAYER);
      const title = name ?? (circuit ? CIRCUITS[circuit].name : this.game.tracks.get(track).name);
      return {
        cells: [i + 1, title, result ? getOrdinal(place + 1) : '', result?.[place].points ?? ''],
        className: i === round ? 'player' : '',
      };
    });
    return createTable({ caption: 'Calendar', heads: ['', 'Event', 'You', 'Pts'], rows });
  }
}
