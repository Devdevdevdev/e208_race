import { getRacePoints, PART_NAMES } from '@/circuit/WeekendFormat.js';
import { Scene } from '@/core/Scene.js';
import { POINTS } from '@/race/championships.js';
import { PLAYER } from '@/systems/ChampionshipManager.js';
import { createButton, createTable, h } from '@/ui/dom.js';
import {
  createClassification,
  createReplayButton,
  createResultsTable,
  createStandings,
} from '@/ui/Results.js';
import { drawTrackMap } from '@/ui/TrackMap.js';
import { SCENES } from '@/utils/constants.js';
import { formatMoney, getOrdinal } from '@/utils/format.js';
import { formatTime } from '@/utils/time.js';
import { CIRCUIT_CARS } from '@/vehicles/CircuitCars.js';

const PART_DETAILS = {
  practice: 'as long as you like: try the setup and the tyres',
  q1: '3 laps · the slowest three in ten are out',
  q2: '3 laps · only the four best in ten go on',
  q3: '3 laps for pole position',
};

/**
 * Between the parts of a weekend on a circuit: what happened, and what comes next.
 * - weekend: a CircuitEvent
 * - part: how a part of qualifying ended, see Weekend.finishPart()
 * - results: how the race ended, see GameplayScene
 */
export class WeekendScene extends Scene {
  enter(game, { weekend, part = null, results = null, recording = null }) {
    super.enter(game);
    this.weekend = weekend;
    const { options } = weekend;
    const track = game.tracks.get(options.track);
    const content = results ? this.#showRace(results, recording) : this.#showNext(track, part);
    const screen = h(
      'section',
      { className: 'screen career' },
      h('p', { className: 'note' }, options.title),
      h('h1', {}, track.name),
      ...content,
    );
    this.addUI(screen);
    screen.querySelector('button:enabled')?.focus();
    window.addEventListener(
      'keydown',
      ({ code, repeat }) => {
        if (code === 'Escape' && !repeat && !results) this.#leave();
      },
      { signal: this.signal },
    );
  }

  #open(scene, params) {
    if (this.active) this.game.scenes.change(scene, params);
  }

  /** In a career, the weekend can go on later: a new one begins at the last thing that was saved. */
  #leave() {
    this.#open(this.weekend.options.exit);
  }

  #showNext(track, last) {
    const { weekend } = this;
    const { car, race } = weekend.options;
    const next = weekend.part;
    const drive = (part, detail) =>
      createButton({
        label: PART_NAMES[part],
        detail,
        action: () => {
          if (part !== 'practice') weekend.skipPractice();
          this.#open(SCENES.GAMEPLAY, weekend.getStage(part));
        },
      });
    const length = race.seconds ? `${race.seconds / 60} minutes` : `${race.laps} laps`;
    const stops = race.stops
      ? ` · ${race.stops} mandatory pit stop${race.stops > 1 ? 's' : ''}`
      : '';
    const place = weekend.grid && weekend.grid.indexOf(PLAYER) + 1;
    const buttons = [];
    if (next === 'practice') {
      buttons.push(drive('q1', PART_DETAILS.q1), drive('practice', PART_DETAILS.practice));
    } else if (next === 'race') {
      buttons.push(drive('race', `start from ${getOrdinal(place)} · ${length}${stops}`));
    } else buttons.push(drive(next, PART_DETAILS[next]));

    const map = h('canvas', { width: 560, height: 400 });
    map.setAttribute('role', 'img');
    map.setAttribute('aria-label', `Map of ${track.name}`);
    drawTrackMap(map, track);
    return [
      h(
        'p',
        {},
        last ? this.#describePart(last) : `${CIRCUIT_CARS[car].name} · race: ${length}${stops}`,
      ),
      h(
        'div',
        { className: 'columns' },
        h(
          'div',
          { className: 'event' },
          map,
          ...buttons,
          createButton({
            label: 'Car setup',
            detail: CIRCUIT_CARS[car].name,
            action: () =>
              this.#open(SCENES.SETUP, {
                from: SCENES.WEEKEND,
                fromParams: { weekend, part: last },
                circuitCar: car,
              }),
          }),
          createButton({ label: 'Leave', action: () => this.#leave() }),
        ),
        last ? this.#createTimes(last) : null,
        weekend.grid && !(last?.part === 'q3') ? this.#createGrid(weekend.grid) : null,
      ),
    ];
  }

  #describePart({ part, order, places }) {
    const place = order.findIndex(({ name }) => name === PLAYER);
    const { time, isOut, isSlow } = order[place];
    const position = `P${place + 1} in ${PART_NAMES[part].toLowerCase()}`;
    if (part === 'q3')
      return place === 0 ? 'Pole position!' : `${position}: that is your grid place`;
    if (!isOut) return `${position}: through to the next part`;
    if (time === null) return `No valid lap: you start from the back`;
    const rule = isSlow
      ? ' Outside 107% of the best time: you start by permission of the stewards.'
      : '';
    return `${position}, and only ${places} go on: you start from there.${rule}`;
  }

  #createTimes({ part, order, places }) {
    const [{ time: best }] = order;
    const rows = order.map(({ name, time, isOut }, i) => {
      const gap = i === 0 || time === null ? '' : `+${(time - best).toFixed(3)}`;
      return {
        cells: [i + 1, name, time === null ? 'no time' : formatTime(time), gap],
        className: `${name === PLAYER ? 'player' : ''} ${isOut ? 'drop' : ''}`.trim(),
      };
    });
    const caption =
      places < order.length ? `${PART_NAMES[part]}: ${places} go on` : PART_NAMES[part];
    return createTable({ caption, rows, className: 'classification' });
  }

  #createGrid(grid) {
    const rows = grid.map((name, i) => ({
      cells: [i + 1, name],
      className: name === PLAYER ? 'player' : '',
    }));
    return createTable({ caption: 'Starting grid', rows, className: 'classification' });
  }

  #showRace(results, recording) {
    const { reward, options } = this.weekend;
    const { classification, position } = results;
    const own = classification.find(({ isPlayer }) => isPlayer);
    const points = reward.pointsOf ?? getRacePoints(classification, POINTS);
    const parts = [own.retired ? 'Retired' : `P${position} of ${classification.length}`];
    parts.push(`+${points[PLAYER]} points`);
    if (reward.prize) parts.push(`+${formatMoney(reward.prize)}`);
    if (reward.xp) parts.push(`+${reward.xp} XP`);
    return [
      h('p', {}, parts.join(' · ')),
      ...(reward.notes ?? []).map((text) => h('p', {}, text)),
      h(
        'div',
        { className: 'columns' },
        createClassification(classification, points),
        reward.standings ? createStandings(reward.standings) : createResultsTable(results),
      ),
      createButton({ label: 'Continue', action: () => this.#open(options.exit) }),
      createReplayButton(this, recording),
    ].filter(Boolean);
  }
}
