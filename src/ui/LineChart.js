import { h, svg, write } from '@/ui/dom.js';
import { clamp } from '@/utils/math.js';

const WIDTH = 320;
const HEIGHT = 150;
const MARGIN = { top: 8, right: 10, bottom: 20, left: 38 };

/** Round numbers from 0 to at least `max`, for an axis. */
function getTicks(max) {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((unit) => unit * power).find((unit) => unit >= rough);
  const ticks = [];
  for (let i = 0; (i - 1) * step < max; i += 1) ticks.push(Number((i * step).toPrecision(6)));
  return ticks;
}

/**
 * Lines on one pair of axes. The mouse or the arrow keys move a marker along them; the legend then gives
 * the values there, and the highest ones otherwise.
 * - x, y: { label, format }, where `format` turns a number into a text
 * - series: [{ name, className, values }], one value for each of `positions`
 */
export class LineChart {
  #x;
  #y;
  #plot;
  #legend;
  #place;
  #marker;
  #positions = [];
  #series = [];
  #index = null;

  constructor({ title, x, y }) {
    this.#x = x;
    this.#y = y;
    this.#plot = svg('svg', {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      tabindex: 0,
      role: 'img',
      'aria-label': `${title}. Use the arrow keys to read it.`,
    });
    this.#legend = h('ul', { className: 'legend' });
    this.#place = h('span', {});
    this.element = h(
      'figure',
      { className: 'chart' },
      h('figcaption', {}, h('b', {}, title), ' ', this.#place),
      this.#plot,
      this.#legend,
    );
    this.#listen();
  }

  show({ positions, series }) {
    this.#positions = positions;
    this.#series = series;
    this.#draw();
    this.#read();
  }

  #toX(value) {
    const inside = WIDTH - MARGIN.left - MARGIN.right;
    return MARGIN.left + (value / this.#positions.at(-1)) * inside;
  }

  #draw() {
    const plot = this.#plot;
    const ticks = getTicks(Math.max(...this.#series.flatMap(({ values }) => values), 1e-6));
    const bottom = HEIGHT - MARGIN.bottom;
    const toY = (value) => bottom - (value / ticks.at(-1)) * (bottom - MARGIN.top);
    plot.replaceChildren();
    for (const tick of ticks) {
      const y = toY(tick);
      plot.append(
        svg('line', { class: 'grid', x1: MARGIN.left, x2: WIDTH - MARGIN.right, y1: y, y2: y }),
        svg('text', { class: 'end', x: MARGIN.left - 5, y: y + 3 }, this.#y.format(tick)),
      );
    }
    const last = this.#positions.at(-1);
    for (const tick of getTicks(last).filter((value) => value <= last)) {
      const attributes = { class: 'middle', x: this.#toX(tick), y: HEIGHT - 6 };
      plot.append(svg('text', attributes, this.#x.format(tick)));
    }
    this.#marker = svg('g', { class: 'marker', visibility: 'hidden' });
    // The first line is the one that matters: it goes over the others.
    for (const { className, values } of [...this.#series].reverse()) {
      const points = values.map((value, i) => `${this.#toX(this.#positions[i])},${toY(value)}`);
      plot.append(svg('polyline', { class: className, points: points.join(' ') }));
    }
    plot.append(this.#marker);
    this.#marker.append(svg('line', { y1: MARGIN.top, y2: bottom }));
    this.#series.forEach(({ className }) => {
      this.#marker.append(svg('circle', { class: className, r: 4 }));
    });
    this.toY = toY;

    this.#legend.replaceChildren(
      ...this.#series.map(({ name, className }) =>
        h('li', {}, h('i', { className }), h('b', {}), ` ${name}`),
      ),
    );
  }

  /** Writes the values at the marker. */
  #read() {
    const count = this.#positions.length;
    if (count === 0) return;
    const isReading = this.#index !== null;
    const index = clamp(this.#index ?? 0, 0, count - 1);
    const x = this.#toX(this.#positions[index]);
    this.#marker.setAttribute('visibility', isReading ? 'visible' : 'hidden');
    this.#marker.firstChild.setAttribute('transform', `translate(${x} 0)`);
    this.#series.forEach(({ values }, i) => {
      const circle = this.#marker.children[i + 1];
      circle.setAttribute('cx', x);
      circle.setAttribute('cy', this.toY(values[index]));
      const value = isReading ? values[index] : Math.max(...values);
      const text = `${this.#y.format(value)} ${this.#y.label}`;
      write(this.#legend.children[i].querySelector('b'), text);
    });
    const place = `at ${this.#x.format(this.#positions[index])} ${this.#x.label}`;
    write(this.#place, isReading ? place : 'at most');
  }

  #listen() {
    const plot = this.#plot;
    plot.addEventListener('pointermove', ({ clientX }) => {
      const { left, width } = plot.getBoundingClientRect();
      const x = ((clientX - left) / width) * WIDTH;
      const share = (x - MARGIN.left) / (WIDTH - MARGIN.left - MARGIN.right);
      const count = this.#positions.length;
      this.#index = clamp(Math.round(share * (count - 1)), 0, count - 1);
      this.#read();
    });
    plot.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const count = this.#positions.length;
      this.#index = clamp((this.#index ?? (step > 0 ? -1 : count)) + step, 0, count - 1);
      this.#read();
      event.preventDefault();
    });
    for (const type of ['pointerleave', 'blur']) {
      plot.addEventListener(type, () => {
        this.#index = null;
        this.#read();
      });
    }
  }
}
