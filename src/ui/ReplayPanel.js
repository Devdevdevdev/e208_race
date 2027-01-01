import { createButton, h, write } from '@/ui/dom.js';
import { formatTime } from '@/utils/time.js';

const DIRECTOR = 'director';
const KEY_HELP =
  'Space: play or pause · ← →: 5 seconds · ↑ ↓: speed · P N: moments · C: camera · V: car · H: hide · Esc: leave';

/** The controls of a ReplayScene: time line, speed, camera and car. */
export class ReplayPanel {
  #scene;
  #play;
  #paces;
  #line;
  #clock;
  #views;
  #cars;
  #badge = h('b');
  #name = h('span');
  #detail = h('small');
  #moment = h('p', { className: 'moment' });

  /** `views` are { id: label }, and `paces` the speeds. */
  constructor(scene, { views, paces }) {
    this.#scene = scene;
    const { recording, moments } = scene;
    const { from, to } = recording;
    const button = (label, title, action, className) => {
      const element = createButton({ label, action, className });
      element.title = title;
      element.setAttribute('aria-label', title);
      return element;
    };
    this.#play = button('', 'Play or pause', () => scene.toggle(), 'play');
    this.#paces = paces.map((pace) => {
      const element = button(`${pace}×`, `Speed ${pace}`, () => (scene.pace = pace));
      return { pace, element };
    });
    this.#line = h('input', { type: 'range', min: from, max: to, step: 0.05, value: from });
    this.#line.setAttribute('aria-label', 'Time');
    this.#line.addEventListener('input', () => scene.seek(Number(this.#line.value)));
    this.#clock = h('span', { className: 'clock' });
    this.#views = createList('Camera', Object.entries(views), (id) => scene.changeView(id));
    const drivers = recording.drivers.map(({ name }, i) => [i, name]);
    this.#cars = createList('Car', [[DIRECTOR, 'Director’s choice'], ...drivers], (id) =>
      scene.changeCar(id === DIRECTOR ? id : Number(id)),
    );
    const marks = moments.map(({ time, label }) => {
      const mark = h('i', { title: label });
      mark.style.left = `${((time - from) / (to - from)) * 100}%`;
      return mark;
    });
    const controls = h(
      'section',
      { className: 'controls', title: KEY_HELP },
      h('div', { className: 'line' }, h('div', { className: 'track' }, ...marks, this.#line)),
      h(
        'div',
        { className: 'row' },
        button('⏮', 'Previous moment', () => scene.goToMoment(-1)),
        this.#play,
        button('⏭', 'Next moment', () => scene.goToMoment(1)),
        this.#clock,
        h('div', { className: 'paces' }, ...this.#paces.map(({ element }) => element)),
        this.#views.element,
        this.#cars.element,
        button('Hide', 'Hide the controls: H shows them again', () => this.toggle()),
        button('Close', 'Leave the replay', () => scene.leave()),
      ),
    );
    controls.setAttribute('aria-label', 'Replay');
    this.element = h(
      'div',
      { className: 'replay' },
      h('p', { className: 'sign' }, 'Replay'),
      this.#moment,
      h(
        'p',
        { className: 'shown' },
        this.#badge,
        h('span', { className: 'who' }, this.#name, this.#detail),
      ),
      controls,
    );
  }

  focus() {
    this.#play.focus({ preventScroll: true });
  }

  /** Hides the controls, or shows them again. */
  toggle() {
    this.element.classList.toggle('is-clean');
  }

  /** Call once per frame. */
  update() {
    const { now, recording, isPlaying, pace, entry, moments, view, isDirected, shown } =
      this.#scene;
    const { from, to } = recording;
    write(this.#play, isPlaying ? '⏸' : '▶');
    write(
      this.#clock,
      `${formatTime(now - from).slice(0, -1)} / ${formatTime(to - from).slice(0, -3)}`,
    );
    if (document.activeElement !== this.#line || isPlaying) this.#line.value = now;
    for (const { pace: own, element } of this.#paces) {
      const isOn = String(own === pace);
      if (element.getAttribute('aria-pressed') !== isOn) element.setAttribute('aria-pressed', isOn);
    }
    this.#views.set(view);
    this.#cars.set(isDirected ? DIRECTOR : shown);

    const { name, position, lap, car, finished, retired } = entry;
    write(this.#badge, retired ? 'OUT' : `P${position}`);
    write(this.#name, name);
    const speed = `${Math.round(car.speed * 3.6)} km/h`;
    write(this.#detail, finished ? `Finished · ${speed}` : `Lap ${lap} · ${speed}`);
    const moment = moments.findLast(({ time }) => time <= now + 0.3 && now - time < 2.5);
    write(this.#moment, moment?.label ?? '');
  }
}

/** A list, with a name for screen readers: { element, set(id) }. */
function createList(label, options, onChange) {
  const select = h(
    'select',
    { title: label },
    ...options.map(([value, text]) => h('option', { value }, text)),
  );
  select.setAttribute('aria-label', label);
  select.addEventListener('change', () => {
    onChange(select.value);
    // The keys control the replay again.
    select.blur();
  });
  return {
    element: select,
    set: (id) => {
      if (select.value !== String(id) && document.activeElement !== select) select.value = id;
    },
  };
}
