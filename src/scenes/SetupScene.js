import { Scene } from '@/core/Scene.js';
import { createCarConfig } from '@/entities/CarUpgrades.js';
import { createButton, h, write } from '@/ui/dom.js';
import { SETUP_CHARTS } from '@/ui/SetupCharts.js';
import { SCENES } from '@/utils/constants.js';
import { decodeSetup, encodeSetup, formatField, isSameSetup, MAX_SAVED } from '@/vehicles/setup.js';
import { SetupTest, TEST_GROUNDS } from '@/vehicles/SetupTest.js';
import { CIRCUIT_CARS, createCircuitConfig } from '@/vehicles/CircuitCars.js';
import { getCompound } from '@/vehicles/TyreModel.js';

/** Seconds without a change before the car is tested again: it takes a moment. */
const TEST_DELAY = 0.12;

/**
 * What the test tells: `isBetter` is 1 when more is better, -1 when less is, and 0 when it depends on the
 * driver.
 */
const RESULTS = {
  acceleration: {
    getLabel: (target) => `0 to ${target} km/h`,
    unit: 's',
    digits: 2,
    isBetter: -1,
  },
  topSpeed: { label: 'Top speed', unit: 'km/h', digits: 0, isBetter: 1 },
  braking: {
    getLabel: (target) => `Braking from ${target} km/h`,
    unit: 'm',
    digits: 1,
    isBetter: -1,
  },
  slow: {
    getLabel: (target, { slow }) => `Slow corner, ${slow} km/h`,
    unit: 'g',
    digits: 2,
    isBetter: 1,
  },
  fast: {
    getLabel: (target, { fast }) => `Fast corner, ${fast} km/h`,
    unit: 'g',
    digits: 2,
    isBetter: 1,
  },
  power: { label: 'Slow corner, full power', unit: 'g', digits: 2, isBetter: 1 },
  balance: { label: 'Understeer', unit: '', digits: 2, isBetter: 0 },
};

const percent = (share) => `${Math.round(share * 100)}%`;

/**
 * Adjusts the player's car. Each change is tested at once on a virtual car, next to a setup to compare
 * with. It opens from a menu, or over the pause menu while practising.
 */
export class SetupScene extends Scene {
  #from;
  /** What the scene to go back to needs. */
  #fromParams;
  /** The car on the track, when it opened over a drive. */
  #car;
  #config;
  #test;
  /** Results of the setup to compare with, by ground: they don't change with the sliders. */
  #known = new Map();
  #setup;
  #tab = 'suspension';
  #ground = 'dirt';
  /** Id of the circuit car, or null; and where its setups are kept. */
  #circuitCar = null;
  #store;
  #compared = 'preset:standard';
  /** Seconds left before the next test, or null when all is up to date. */
  #wait = 0;

  #parts = {};
  #inputs = {};
  #charts = {};

  /**
   * `from` is the scene to go back to, and `car` the one being driven, if any. `circuitCar` is an id of
   * vehicles/CircuitCars.js, or null for the rally car.
   */
  enter(game, { from = SCENES.MENU, fromParams, car = null, circuitCar = null } = {}) {
    super.enter(game);
    this.#from = from ?? SCENES.MENU;
    this.#fromParams = fromParams;
    this.#car = car;
    this.overlay = car !== null;
    this.#circuitCar = car ? (car.config.id ?? null) : circuitCar;
    this.#store = game.getSetups(this.#circuitCar);
    this.#setup = { ...this.#store.current };
    // In the career, the test is with the improved car.
    const isCareer = this.#from === SCENES.CAREER;
    this.#config = car
      ? { ...car.config }
      : this.#circuitCar
        ? createCircuitConfig(this.#circuitCar)
        : { ...createCarConfig(isCareer ? game.career.upgrades : {}), fixedSpoiler: isCareer };
    if (this.#circuitCar) this.#ground = 'asphalt';
    this.#test = new SetupTest(this.#config);
    const { ground } = game.lastDrive?.summary ?? {};
    if (!this.#circuitCar && Object.hasOwn(TEST_GROUNDS, ground)) this.#ground = ground;

    this.#createScreen();
    if (this.overlay) this.#coverMenus();
    this.#showTab(this.#tab);
    this.#refresh();
    window.addEventListener('keydown', ({ code }) => code === 'Escape' && this.#close(), {
      signal: this.signal,
    });
    this.#parts.tabs.querySelector('[aria-selected="true"]').focus();
  }

  update(dt) {
    super.update(dt);
    if (this.#wait === null) return;
    this.#wait -= dt;
    if (this.#wait > 0) return;
    this.#wait = null;
    this.#showResults();
  }

  /** The keyboard must not reach what is behind. */
  #coverMenus() {
    const focused = document.activeElement;
    for (const element of this.game.ui.children) {
      if (element === this.#parts.screen || element.inert) continue;
      element.inert = true;
      this.signal.addEventListener('abort', () => (element.inert = false), { once: true });
    }
    this.signal.addEventListener('abort', () => focused?.focus(), { once: true });
  }

  #close() {
    if (!this.active) return;
    if (!this.#car) {
      this.game.scenes.change(this.#from, this.#fromParams);
      return;
    }
    if (!isSameSetup(this.#setup, this.#car.config.setup, this.#store.kind))
      this.#car.setSetup(this.#setup);
    this.game.scenes.pop();
  }

  // The page

  #createScreen() {
    const { signal } = this;
    const parts = this.#parts;
    parts.tabs = h('div', { className: 'tabs', role: 'tablist' });
    parts.tabs.setAttribute('aria-label', 'Parts of the car');
    parts.panels = {};
    for (const [id, tab] of Object.entries(this.#store.kind.tabs)) this.#createTab(id, tab);
    parts.tabs.addEventListener('keydown', (event) => this.#moveTab(event), { signal });

    parts.status = h('p', { className: 'note', role: 'status' });
    parts.screen = h(
      'section',
      { className: 'screen setup' },
      h('h1', {}, 'Car setup'),
      this.#circuitCar && h('p', {}, CIRCUIT_CARS[this.#circuitCar].name),
      this.#createChooser(),
      parts.tabs,
      h(
        'div',
        { className: 'bench' },
        h('div', { className: 'panels' }, ...Object.values(parts.panels)),
        this.#createBench(),
      ),
      this.#createSharing(),
      parts.status,
      createButton({
        label: this.#car ? 'Back to the pause menu' : 'Done',
        action: () => this.#close(),
      }),
    );
    this.addUI(parts.screen);
  }

  #createTab(id, { name, fields }) {
    const { tabs, panels } = this.#parts;
    const button = h('button', { type: 'button', role: 'tab', id: `tab-${id}` }, name);
    button.dataset.tab = id;
    button.setAttribute('aria-controls', `panel-${id}`);
    button.addEventListener('click', () => this.#showTab(id));
    tabs.append(button);

    const panel = h('div', { id: `panel-${id}`, role: 'tabpanel', className: 'panel' });
    panel.setAttribute('aria-labelledby', button.id);
    for (const [key, field] of Object.entries(fields)) panel.append(this.#createField(key, field));
    const charts = SETUP_CHARTS[id]?.();
    if (charts) {
      this.#charts[id] = charts;
      panel.append(h('div', { className: 'charts' }, ...charts.elements));
    }
    panels[id] = panel;
  }

  #createField(key, field) {
    if (field.options) return this.#createChoice(key, field);
    const { label, min, max, step, less, more } = field;
    const input = h('input', { type: 'range', min, max, step });
    const output = h('output', {});
    input.addEventListener('input', () => this.#change({ [key]: Number(input.value) }));
    this.#inputs[key] = { field, input, output };
    return h(
      'label',
      { className: 'slider' },
      h('span', {}, label),
      output,
      input,
      h('small', {}, `◂ ${less}`),
      h('small', {}, `${more} ▸`),
    );
  }

  #createChoice(key, field) {
    const { label, options, help } = field;
    const input = h('select', {});
    for (const [value, text] of Object.entries(options)) input.add(new Option(text, value));
    input.addEventListener('change', () => this.#change({ [key]: input.value }));
    this.#inputs[key] = { field, input, output: null };
    if (key === 'activeSpoiler') input.disabled = this.#config.fixedSpoiler;
    return h(
      'div',
      { className: 'choice' },
      h('label', {}, label, input),
      h('small', {}, help ?? ''),
    );
  }

  /** Setups to load, and to compare with. */
  #createChooser() {
    const parts = this.#parts;
    parts.load = h('select', {});
    parts.load.addEventListener('change', () => {
      const setup = this.#find(parts.load.value);
      if (setup) this.#change(setup);
      this.#say(setup ? 'Loaded.' : '');
    });
    parts.remove = createButton({ label: 'Delete', action: () => this.#remove() });
    parts.compare = h('select', {});
    parts.compare.addEventListener('change', () => {
      this.#compared = parts.compare.value;
      this.#known.clear();
      this.#refresh();
    });
    return h(
      'div',
      { className: 'chooser' },
      h('label', {}, 'Setup', parts.load),
      parts.remove,
      h('label', {}, 'Compare with', parts.compare),
    );
  }

  /** The virtual test, and what the last drive did. */
  #createBench() {
    const parts = this.#parts;
    const ground = h('select', {});
    for (const [id, { name }] of Object.entries(TEST_GROUNDS)) {
      if (!this.#circuitCar || id === 'asphalt') ground.add(new Option(name, id));
    }
    ground.value = this.#ground;
    ground.addEventListener('change', () => {
      this.#ground = ground.value;
      this.#refresh();
    });

    parts.rows = {};
    const body = Object.entries(RESULTS).map(([key, { label = '' }]) => {
      const cells = [h('td', {}), h('td', {}), h('td', {})];
      const head = h('th', { scope: 'row' }, label);
      parts.rows[key] = { head, cells };
      return h('tr', {}, head, ...cells);
    });
    const heads = ['', 'This setup', 'Compared', ''].map((text) => h('th', { scope: 'col' }, text));
    const table = h(
      'table',
      { className: 'results test' },
      h('thead', {}, h('tr', {}, ...heads)),
      h('tbody', {}, ...body),
    );
    return h(
      'aside',
      {},
      h('label', {}, h('b', {}, 'Test on'), ground),
      table,
      this.#createLastDrive(),
    );
  }

  #createLastDrive() {
    const log = this.game.lastDrive;
    const summary = log?.summary;
    if (!summary) {
      return h('p', { className: 'note' }, 'Drive to see here how your tyres and springs did.');
    }
    const { front, rear, ground, bestPressure } = summary;
    const { setup } = log.car.config;
    const { name, window } = getCompound(setup.compound);
    const [low, high] = window;
    const rows = [
      ['Tyres, average', ({ temperature }) => `${Math.round(temperature)} °C`],
      ['Tyres, hottest', ({ hottest }) => `${Math.round(hottest)} °C`],
      ['Pressure, warm', ({ pressure }) => `${pressure.toFixed(2)} bar`],
      ['Wear', ({ wear }) => percent(wear)],
      ['On the bump stops', ({ stops }) => percent(stops)],
    ];
    const table = h(
      'table',
      { className: 'results' },
      h('caption', {}, `Last drive: ${log.name}`),
      h(
        'thead',
        {},
        h('tr', {}, ...['', 'Front', 'Rear'].map((text) => h('th', { scope: 'col' }, text))),
      ),
      h(
        'tbody',
        {},
        ...rows.map(([label, format]) =>
          h(
            'tr',
            {},
            h('th', { scope: 'row' }, label),
            h('td', {}, format(front)),
            h('td', {}, format(rear)),
          ),
        ),
      ),
    );
    const advice =
      `${name} tyres grip best from ${low} to ${high} °C and, on ${ground}, ` +
      `at ${bestPressure.toFixed(1)} bar when warm.`;
    return h('div', { className: 'last-drive' }, table, h('p', { className: 'note' }, advice));
  }

  /** Saving under a name, and codes to send to someone. */
  #createSharing() {
    const parts = this.#parts;
    const name = h('input', { type: 'text', maxLength: 24, placeholder: 'Name', required: true });
    name.setAttribute('aria-label', 'Name of the setup');
    const save = h('form', {}, name, h('button', {}, 'Save'));
    save.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#save(name.value.trim());
    });

    parts.code = h('input', { type: 'text', spellcheck: false, autocomplete: 'off' });
    parts.code.setAttribute('aria-label', 'Share code');
    parts.code.addEventListener('focus', () => parts.code.select());
    const useCode = h('form', {}, parts.code, h('button', {}, 'Use code'));
    useCode.addEventListener('submit', (event) => {
      event.preventDefault();
      const setup = decodeSetup(parts.code.value, this.#store.kind);
      if (setup) this.#change(setup);
      this.#say(setup ? 'Setup loaded from the code.' : 'This is not a setup code.');
    });
    const copy = createButton({ label: 'Copy code', action: () => this.#copyCode() });
    return h('div', { className: 'sharing' }, save, useCode, copy);
  }

  // Changes

  #change(values) {
    Object.assign(this.#setup, values);
    this.#store.use(this.#setup);
    this.#say('');
    this.#refresh();
  }

  #save(name) {
    if (!name) return;
    const isSaved = this.#store.save(name, this.#setup);
    this.#say(isSaved ? `Saved as “${name}”.` : `Delete one first: ${MAX_SAVED} is the most.`);
    this.#refresh();
  }

  #remove() {
    const id = this.#parts.load.value;
    if (!id.startsWith('saved:')) return;
    this.#store.remove(id.slice('saved:'.length));
    if (this.#compared === id) {
      this.#compared = 'preset:standard';
      this.#known.clear();
    }
    this.#say('Deleted. The car keeps these values.');
    this.#refresh();
    this.#parts.load.focus();
  }

  async #copyCode() {
    const { code } = this.#parts;
    try {
      await navigator.clipboard.writeText(encodeSetup(this.#setup, this.#store.kind));
      this.#say('Code copied.');
    } catch {
      // Some browsers don't allow it: the player can still do it.
      code.focus();
      this.#say('Copy the selected code.');
    }
  }

  #say(text) {
    write(this.#parts.status, text);
  }

  /** The setup of an option of the lists, e.g. "preset:gravel", or undefined. */
  #find(id) {
    const [kind, ...rest] = id.split(':');
    const name = rest.join(':');
    if (kind === 'preset') return this.#store.kind.presets[name]?.setup;
    return this.#store.saved.find((entry) => entry.name === name)?.setup;
  }

  // What is shown

  #showTab(id) {
    this.#tab = id;
    for (const button of this.#parts.tabs.children) {
      const isOpen = button.dataset.tab === id;
      button.setAttribute('aria-selected', isOpen);
      button.tabIndex = isOpen ? 0 : -1;
      this.#parts.panels[button.dataset.tab].hidden = !isOpen;
    }
    this.#showCharts();
  }

  #moveTab(event) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const buttons = [...this.#parts.tabs.children];
    const index = buttons.findIndex(({ dataset }) => dataset.tab === this.#tab);
    const next = buttons.at((index + step) % buttons.length);
    this.#showTab(next.dataset.tab);
    next.focus();
    event.preventDefault();
  }

  /** Call after any change. */
  #refresh() {
    for (const [key, { field, input, output }] of Object.entries(this.#inputs)) {
      const value = this.#setup[key];
      input.value = value;
      if (!output) continue;
      write(output, formatField(field, value));
      input.setAttribute('aria-valuetext', formatField(field, value));
    }
    this.#fillLists();
    this.#parts.code.value = encodeSetup(this.#setup, this.#store.kind);
    this.#showCharts();
    this.#wait = TEST_DELAY;
  }

  #fillLists() {
    const { load, compare, remove } = this.#parts;
    const options = [
      ...Object.entries(this.#store.kind.presets).map(([id, { name }]) => [`preset:${id}`, name]),
      ...this.#store.saved.map(({ name }) => [`saved:${name}`, name]),
    ];
    const current = options.find(([id]) =>
      isSameSetup(this.#find(id), this.#setup, this.#store.kind),
    );
    load.replaceChildren();
    if (!current) load.add(new Option('Your changes', ''));
    compare.replaceChildren();
    for (const [id, name] of options) {
      load.add(new Option(name, id));
      compare.add(new Option(name, id));
    }
    // When two are the same, stay on the one that was picked.
    load.value = current?.[0] ?? '';
    compare.value = this.#compared;
    remove.disabled = !load.value.startsWith('saved:');
  }

  #showCharts() {
    this.#charts[this.#tab]?.show({
      setup: this.#setup,
      other: this.#find(this.#compared),
      config: this.#config,
      ground: this.#ground,
    });
  }

  #showResults() {
    const ground = this.#ground;
    if (!this.#known.has(ground)) {
      this.#known.set(ground, this.#test.measure(this.#find(this.#compared), ground));
    }
    const other = this.#known.get(ground);
    const own = this.#test.measure(this.#setup, ground);
    for (const [key, { getLabel, unit, digits, isBetter }] of Object.entries(RESULTS)) {
      const { head, cells } = this.#parts.rows[key];
      if (getLabel) write(head, getLabel(this.#test.getTarget(ground), this.#test.speeds));
      const format = (value) => (value === null ? '–' : `${value.toFixed(digits)} ${unit}`.trim());
      write(cells[0], format(own[key]));
      write(cells[1], format(other[key]));
      // Between the figures on the screen: what can't be seen there is neither better nor worse.
      const round = (value) => Number((value ?? 0).toFixed(digits));
      const difference = Number((round(own[key]) - round(other[key])).toFixed(digits));
      const isKnown = own[key] !== null && other[key] !== null && difference !== 0;
      const sign = difference > 0 ? '+' : '−';
      write(cells[2], isKnown ? `${sign}${Math.abs(difference).toFixed(digits)}` : '');
      const quality = isKnown ? Math.sign(difference) * isBetter : 0;
      cells[2].className = quality > 0 ? 'good' : quality < 0 ? 'bad' : '';
    }
  }
}
