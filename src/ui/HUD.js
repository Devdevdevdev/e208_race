import { EVENTS } from '@/core/events.js';
import { SECTOR_COUNT } from '@/race/Course.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { h, write } from '@/ui/dom.js';
import { formatDelta, formatTime } from '@/utils/time.js';

/** Seconds that messages stay. */
const MESSAGE_TIME = 2.5;
const GO_TIME = 1;
const NOTE_TIME = 4;

const create = (tag, className, parent) => {
  const element = h(tag, { className });
  parent?.append(element);
  return element;
};

/** Race information over the game: position, laps, times, sectors, messages and countdown. */
export class HUD {
  #race;
  #values = {};
  /** { box, place, last } */
  #position;
  #sectors;
  #count;
  /** { box, title, note } */
  #message;
  #messageUntil = 0;
  #note;
  #noteUntil = -Infinity;

  constructor({ race, events, signal }) {
    const isCircuit = Boolean(race.rules);
    this.#race = race;
    this.element = create('div', 'hud');
    this.#build();

    /** Only what happens to the player is shown. */
    const onPlayer = (type, show) =>
      events.on(type, (payload) => payload.entry.isPlayer && show(payload), { signal });
    onPlayer(EVENTS.RACE_SECTOR, ({ sector, time, delta }) => {
      // The last one comes with the lap time.
      if (sector === SECTOR_COUNT - 1) return;
      const split = delta === null ? '' : formatDelta(delta, 3);
      this.#say(`Sector ${sector + 1}  ${formatTime(time)}`, split, delta <= 0 ? 'good' : 'bad');
    });
    onPlayer(EVENTS.RACE_LAP, ({ lap, isRecord, previous }) => {
      const change = previous === null ? '' : formatDelta(lap.time - previous, 3);
      const note = lap.valid
        ? change
        : isCircuit
          ? 'deleted: track limits'
          : 'not counted as best: corner cut';
      const title = isRecord ? 'Best lap' : 'Lap';
      this.#say(`${title}  ${formatTime(lap.time)}`, note, isRecord ? 'good' : 'bad');
    });
    events.on(
      EVENTS.PACE_NOTE,
      ({ text }) => {
        this.#noteUntil = race.time + NOTE_TIME;
        write(this.#note, text);
      },
      { signal },
    );
    events.on(EVENTS.WEATHER_FRONT, ({ text }) => this.#say(text, '', ''), { signal });
    events.on(EVENTS.RACE_FLAG, ({ text }) => this.#say(text, '', ''), { signal });
    onPlayer(EVENTS.TRACK_LIMITS, ({ strikes, isDeleted }) =>
      this.#say('Track limits', isDeleted ? 'lap deleted' : `${strikes} of 3`, 'bad'),
    );
    onPlayer(EVENTS.JOKER, () => this.#say('Joker lap done', '', ''));
    onPlayer(EVENTS.RACE_PENALTY, ({ penalty }) =>
      this.#say(penalty.reason, `+${penalty.seconds.toFixed(1)} s`, 'bad'),
    );
  }

  /** Call once per frame. */
  update() {
    const { player, record, state, delta, lapCount, entries } = this.#race;
    write(
      this.#values.lap,
      lapCount === Infinity ? String(player.lap) : `${player.lap}/${lapCount}`,
    );
    if (entries.length > 1) this.#updatePosition(player);
    write(this.#values.time, formatTime(player.lapTime));
    write(this.#values.best, record ? formatTime(record.time) : '–');
    write(this.#values.delta, delta === null ? '–' : formatDelta(delta));
    this.#paint(this.#values.delta, delta === null ? '' : delta <= 0 ? 'good' : 'bad');
    const penalty = this.#race.penaltyTime(player);
    write(this.#values.penalty, `+${penalty.toFixed(1)} s`);
    this.#values.penalty.parentElement.hidden = penalty === 0;
    this.#updateSectors(player, record);
    this.#updateCount(state);
    this.#updateMessage(player);
    this.#note.hidden = this.#race.time > this.#noteUntil;
  }

  #build() {
    const position = create('p', 'position', this.element);
    position.hidden = this.#race.entries.length < 2;
    this.#position = { box: position, place: create('strong', '', position), last: null };
    position.append(h('span', {}, `/${this.#race.entries.length}`));

    const timing = create('div', 'timing', this.element);
    const panel = create('dl', 'race', timing);
    const row = (key, label) => {
      const line = create('div', key, panel);
      create('dt', '', line).textContent = label;
      this.#values[key] = create('dd', '', line);
    };
    row('lap', 'Lap');
    row('time', 'Time');
    row('best', 'Best');
    row('delta', 'Delta');
    row('penalty', 'Penalty');

    const sectors = create('ol', 'sectors', timing);
    this.#sectors = Array.from({ length: SECTOR_COUNT }, () => create('li', '', sectors));

    const box = create('p', 'message', this.element);
    // Read out by screen readers.
    box.setAttribute('role', 'status');
    box.hidden = true;
    this.#message = { box, title: create('strong', '', box), note: create('span', '', box) };
    this.#count = create('p', 'count', this.element);
    this.#note = create('p', 'note', this.element);
  }

  /** P1, P2... It flashes in green or red when it changes. */
  #updatePosition({ position }) {
    const { box, place, last } = this.#position;
    if (position === last) return;
    write(place, `P${position}`);
    this.#position.last = position;
    if (last === null) return;
    box.classList.remove('up', 'down');
    // Starts the animation again, even if it is the same as before.
    void box.offsetWidth;
    box.classList.add(position < last ? 'up' : 'down');
  }

  /** The sectors of this lap: difference with the best lap, or their time if there is none. */
  #updateSectors({ sectors, sector, finished }, record) {
    // A lap that has just become the best one is compared with nothing.
    const best = finished && sectors === record?.sectors ? null : record;
    this.#sectors.forEach((element, i) => {
      const time = sectors[i];
      if (time === undefined) {
        write(element, `S${i + 1}`);
        this.#paint(element, i === sector && !finished ? 'current' : '');
        return;
      }
      const delta = best ? time - best.sectors[i] : null;
      write(element, delta === null ? formatTime(time) : formatDelta(delta, 3));
      this.#paint(element, delta === null ? '' : delta <= 0 ? 'good' : 'bad');
    });
  }

  #updateCount(state) {
    const { countdown, time, player } = this.#race;
    const count = Math.ceil(countdown - 1e-6);
    let text = '';
    if (state === RACE_STATES.COUNTDOWN) text = count <= 3 ? String(count) : '';
    else if (player.finished) text = 'Finish';
    else if (time < GO_TIME) text = 'GO!';
    if (!write(this.#count, text)) return;
    this.#count.classList.toggle('go', text === 'GO!');
    // Plays the animation again for each number.
    this.#count.getAnimations().forEach((animation) => {
      animation.currentTime = 0;
    });
  }

  #updateMessage({ missed }) {
    if (missed) {
      this.#show('Checkpoint missed', 'go back to it, or press R', 'bad');
    } else if (this.#race.time > this.#messageUntil) {
      this.#show('', '', '');
    }
  }

  /** Shows a message for a moment. */
  #say(title, note, quality) {
    this.#messageUntil = this.#race.time + MESSAGE_TIME;
    this.#show(title, note, quality);
  }

  #show(title, note, quality) {
    write(this.#message.title, title);
    write(this.#message.note, note);
    this.#paint(this.#message.note, quality);
    this.#message.box.hidden = title === '';
  }

  #paint(element, className) {
    if (element.className !== className) element.className = className;
  }
}
