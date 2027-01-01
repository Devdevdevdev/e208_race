import { h, write } from '@/ui/dom.js';
import { SETTINGS } from '@/core/Settings.js';
import { TELEMETRY_KEY } from '@/utils/constants.js';
import { clamp } from '@/utils/math.js';
import { CORNERS, readTelemetry } from '@/vehicles/Telemetry.js';

/** Milliseconds between two updates of the figures: faster, they could not be read. */
const INTERVAL = 100;
/** Pixels of a drawing for each pixel on the page, to be sharp on any screen. */
const DENSITY = 2;

/** End of the bars: load (N) and travel (mm, each way). */
const MAX_LOAD = 9000;
const MAX_TRAVEL = 130;

/** Drawing of the forces: side of the square (px), and g at the edge. */
const FORCES = { size: 110, edge: 1.6, trail: 25 };
/** Drawing of the pedals: size (px), and seconds that are kept. */
const PEDALS = { width: 236, height: 44, seconds: 6 };

const COLORS = {
  grid: 'rgb(242 239 228 / 25%)',
  first: '#3987e5',
  second: '#d95926',
  dot: '#f2efe4',
};

/** Words for the state of a tyre: colors are not enough. */
const HEAT = { cold: 'cold', good: '', hot: 'hot' };

const createCanvas = (width, height) => {
  const canvas = h('canvas', { width: width * DENSITY, height: height * DENSITY });
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const context = canvas.getContext('2d');
  context.scale(DENSITY, DENSITY);
  return { canvas, context };
};

const signed = (value, digits = 0) => {
  const text = Math.abs(value).toFixed(digits);
  return Number(text) === 0 ? text : `${value < 0 ? '−' : ''}${text}`;
};

/**
 * What the car measures, while driving. The setting "telemetry" says how much is shown: only the tyres
 * next to the dials, or everything. A key goes from one to the next.
 */
export class TelemetryPanel {
  #car;
  #settings;
  #tyres = [];
  #corners = [];
  #figures = {};
  #forces = createCanvas(FORCES.size, FORCES.size);
  #pedals = createCanvas(PEDALS.width, PEDALS.height);
  /** Latest accelerations, and pedals. */
  #trail = [];
  #history = [];
  #last = 0;

  constructor({ car, settings, signal }) {
    this.#car = car;
    this.#settings = settings;
    this.element = h(
      'div',
      { className: 'telemetry', ariaHidden: 'true' },
      this.#createTyres(),
      this.#createDetails(),
    );
    window.addEventListener(
      'keydown',
      ({ code, repeat }) => {
        if (code === TELEMETRY_KEY && !repeat) this.#showNext();
      },
      { signal },
    );
  }

  /** Call once per frame. */
  update() {
    const mode = this.#settings.get('telemetry');
    if (this.element.dataset.mode !== mode) this.element.dataset.mode = mode;
    const now = performance.now();
    if (mode === 'off' || now - this.#last < INTERVAL) return;
    this.#last = now;
    const data = readTelemetry(this.#car);
    this.#showTyres(data);
    this.#remember(data);
    if (mode === 'full') this.#showDetails(data);
  }

  #showNext() {
    const modes = SETTINGS.telemetry.options.map(([value]) => value);
    const next = (modes.indexOf(this.#settings.get('telemetry')) + 1) % modes.length;
    this.#settings.set('telemetry', modes[next]);
  }

  // The tyres

  #createTyres() {
    const tyres = CORNERS.map(() => {
      const tread = h('i', {});
      const temperature = h('b', {});
      const state = h('small', {});
      const element = h('li', {}, h('span', {}, tread), temperature, state);
      this.#tyres.push({ element, tread, temperature, state });
      return element;
    });
    return h('ul', { className: 'tyres' }, ...tyres);
  }

  #showTyres({ corners }) {
    corners.forEach(({ temperature, heat, wear }, i) => {
      const { element, tread, temperature: text, state } = this.#tyres[i];
      write(text, `${Math.round(temperature)}°`);
      const left = Math.round((1 - wear) * 100);
      write(state, HEAT[heat] || `${left}%`);
      tread.style.transform = `scaleY(${1 - wear})`;
      if (element.dataset.heat !== heat) element.dataset.heat = heat;
    });
  }

  // Everything else

  #createDetails() {
    const corners = CORNERS.map((name) => {
      const load = h('i', {});
      const travel = h('i', {});
      const texts = [h('span', {}), h('span', {}), h('span', {}), h('span', {})];
      this.#corners.push({ load, travel, texts });
      return h(
        'li',
        {},
        h('b', {}, name),
        h('div', {}, 'Load', texts[0]),
        h('div', { className: 'bar' }, load),
        h('div', {}, 'Travel', texts[1]),
        h('div', { className: 'bar travel' }, travel),
        h('div', {}, 'Slip', texts[2]),
        h('div', {}, 'Pressure', texts[3]),
      );
    });

    const createFigures = (labels) =>
      Object.entries(labels).map(([key, label]) => {
        this.#figures[key] = h('dd', {});
        return h('div', {}, h('dt', {}, label), this.#figures[key]);
      });
    return h(
      'div',
      { className: 'details' },
      h('ul', { className: 'corners' }, ...corners),
      h(
        'div',
        { className: 'forces' },
        this.#forces.canvas,
        h(
          'dl',
          {},
          ...createFigures({
            side: 'Side',
            forward: 'Forward',
            yawRate: 'Turning',
            slipAngle: 'Sliding',
            balance: 'Slides first',
          }),
        ),
      ),
      h(
        'dl',
        { className: 'motor' },
        ...createFigures({
          power: 'Power',
          torque: 'Torque',
          cut: 'Traction control',
          vectoring: 'Vectoring',
          air: 'Downforce',
          drag: 'Drag',
        }),
      ),
      this.#pedals.canvas,
      h(
        'p',
        { className: 'legend' },
        h('i', { className: 'first' }),
        'Throttle ',
        h('i', { className: 'second' }),
        'Brake',
      ),
    );
  }

  #remember({ acceleration }) {
    this.#trail.push(acceleration);
    if (this.#trail.length > FORCES.trail) this.#trail.shift();
    const { throttle, brake } = this.#car.controls;
    this.#history.push([throttle, brake]);
    if (this.#history.length > (PEDALS.seconds * 1000) / INTERVAL) this.#history.shift();
  }

  #showDetails({ corners, acceleration, yawRate, slipAngle, motor, vectoring, air }) {
    corners.forEach(({ load, travel, isOnStop, slipAngle: angle, slipRatio, pressure }, i) => {
      const { load: loadBar, travel: travelBar, texts } = this.#corners[i];
      write(texts[0], `${(load / 1000).toFixed(1)} kN`);
      loadBar.style.transform = `scaleX(${clamp(load / MAX_LOAD, 0, 1).toFixed(3)})`;
      write(texts[1], isOnStop ? 'bump stop' : `${signed(travel)} mm`);
      travelBar.style.transform = `scaleX(${clamp(travel / MAX_TRAVEL, -1, 1).toFixed(3)})`;
      travelBar.classList.toggle('stop', isOnStop);
      write(texts[2], `${signed(angle)}° · ${signed(slipRatio * 100)}%`);
      write(texts[3], `${pressure.toFixed(2)} bar`);
    });

    const front = Math.max(corners[0].use, corners[1].use);
    const rear = Math.max(corners[2].use, corners[3].use);
    const isSliding = Math.max(front, rear) > 1;
    const figures = {
      side: `${signed(acceleration.side, 2)} g`,
      forward: `${signed(acceleration.forward, 2)} g`,
      yawRate: `${signed(yawRate)}°/s`,
      slipAngle: `${signed(slipAngle)}°`,
      balance: isSliding ? (front > rear ? 'front' : 'rear') : '–',
      power: `${signed(motor.power)} kW`,
      torque: `${signed(motor.torque)} Nm`,
      cut: `${Math.round(motor.cut * 100)}%`,
      vectoring: vectoring[0] > vectoring[1] ? 'left' : vectoring[1] > 0 ? 'right' : '–',
      air: `${Math.round(air.front)} / ${Math.round(air.rear)} N`,
      drag: `${signed(air.drag)} N${air.isOpen ? ' · open' : ''}`,
    };
    for (const [key, text] of Object.entries(figures)) write(this.#figures[key], text);
    this.#drawForces();
    this.#drawPedals();
  }

  /** The g-forces, seen from above: up when accelerating, right when turning right. */
  #drawForces() {
    const { context } = this.#forces;
    const { size, edge } = FORCES;
    const middle = size / 2;
    const place = ({ side, forward }) => [
      middle + (clamp(side, -edge, edge) / edge) * middle,
      middle - (clamp(forward, -edge, edge) / edge) * middle,
    ];
    context.clearRect(0, 0, size, size);
    context.strokeStyle = COLORS.grid;
    context.lineWidth = 1;
    context.beginPath();
    for (const g of [0.5, 1, 1.5]) {
      const radius = (g / edge) * middle;
      context.moveTo(middle + radius, middle);
      context.arc(middle, middle, radius, 0, Math.PI * 2);
    }
    context.moveTo(0, middle);
    context.lineTo(size, middle);
    context.moveTo(middle, 0);
    context.lineTo(middle, size);
    context.stroke();

    context.strokeStyle = COLORS.first;
    context.lineWidth = 2;
    context.beginPath();
    this.#trail.forEach((moment, i) => context[i === 0 ? 'moveTo' : 'lineTo'](...place(moment)));
    context.stroke();
    context.fillStyle = COLORS.dot;
    context.beginPath();
    context.arc(...place(this.#trail.at(-1)), 4, 0, Math.PI * 2);
    context.fill();
  }

  #drawPedals() {
    const { context } = this.#pedals;
    const { width, height, seconds } = PEDALS;
    const count = (seconds * 1000) / INTERVAL;
    const start = count - this.#history.length;
    context.clearRect(0, 0, width, height);
    context.strokeStyle = COLORS.grid;
    context.lineWidth = 1;
    context.strokeRect(0.5, 0.5, width - 1, height - 1);
    context.lineWidth = 2;
    [COLORS.first, COLORS.second].forEach((color, pedal) => {
      context.strokeStyle = color;
      context.beginPath();
      this.#history.forEach((moment, i) => {
        const x = ((start + i) / (count - 1)) * width;
        const y = height - 3 - moment[pedal] * (height - 6);
        context[i === 0 ? 'moveTo' : 'lineTo'](x, y);
      });
      context.stroke();
    });
  }
}
