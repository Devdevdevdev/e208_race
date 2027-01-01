import { stringifyTrack } from '@/tracks/trackFormat.js';
import { drawTrackMap } from '@/ui/TrackMap.js';

const SEGMENT_NAMES = {
  hairpin: 'hairpins',
  chicane: 'chicanes',
  jump: 'jumps',
};

/**
 * Screen with the settings of a random track, and a map of the result.
 *
 * - fields: [{ name, label, options: [[value, text]], isShown }], shown as lists to choose from.
 *   `isShown(values)` hides those that don't matter now
 * - values: { [name]: value, seed }
 * - onChange(values, name), which can return other values; onDrive, onSave, onBack
 * - heading; hasSeed(values); describe(track), the line under the map; actions: other buttons, { label, action }
 */
export class GeneratorForm {
  #values;
  #onChange;
  #map = document.createElement('canvas');
  #summary = document.createElement('p');
  #seed = document.createElement('input');
  #drive;
  #save;
  /** { element, select, isShown } of each field, by name. */
  #fields = new Map();
  #hasSeed;
  #describe;

  constructor({
    heading: title = 'Random track',
    fields,
    values,
    hasSeed = () => true,
    describe = describeTrack,
    actions = [],
    onChange,
    onDrive,
    onSave,
    onBack,
  }) {
    this.#values = { ...values };
    this.#onChange = onChange;
    this.#hasSeed = hasSeed;
    this.#describe = describe;

    this.element = document.createElement('section');
    this.element.className = 'screen generator';
    const heading = document.createElement('h1');
    heading.textContent = title;

    const form = document.createElement('div');
    form.className = 'fields';
    for (const field of fields) form.append(this.#createList(field));
    const seed = this.#createSeed();
    form.append(seed);
    this.#fields.set('seed', { element: seed, isShown: this.#hasSeed });
    this.#updateShown();

    this.#map.width = 560;
    this.#map.height = 480;
    this.#map.setAttribute('role', 'img');
    this.#summary.setAttribute('aria-live', 'polite');

    this.#drive = createButton('Drive', onDrive);
    this.#save = createButton('Save as file', onSave);
    const buttons = document.createElement('div');
    buttons.className = 'actions';
    buttons.append(this.#drive, this.#save);
    for (const { label, action } of actions) buttons.append(createButton(label, action));
    buttons.append(createButton('Back', onBack));

    const columns = document.createElement('div');
    columns.className = 'columns';
    columns.append(form, this.#map);
    this.element.append(heading, columns, this.#summary, buttons);
  }

  focus() {
    this.element.querySelector('select').focus();
  }

  /** Shows a new track, or `error` if there is none. */
  show(track, error) {
    this.#drive.disabled = !track;
    this.#save.disabled = !track;
    if (!track) {
      this.#map.getContext('2d').clearRect(0, 0, this.#map.width, this.#map.height);
      this.#summary.textContent = error;
      return;
    }
    drawTrackMap(this.#map, track);
    this.#map.setAttribute('aria-label', `Map of ${track.name}`);

    this.#summary.textContent = this.#describe(track);
  }

  #change(name, value) {
    this.#values[name] = value;
    const changed = this.#onChange({ ...this.#values }, name);
    if (changed) this.#values = { ...changed };
    for (const [key, { select }] of this.#fields) if (select) select.value = this.#values[key];
    this.#updateShown();
  }

  #updateShown() {
    for (const { element, isShown } of this.#fields.values()) {
      element.hidden = Boolean(isShown) && !isShown(this.#values);
    }
  }

  #createList({ name, label, options, isShown }) {
    const select = document.createElement('select');
    for (const [value, text] of options) select.add(new Option(text, value));
    select.value = this.#values[name];
    select.addEventListener('change', () => {
      // The value of an option is a text, even if a number was given.
      const [value] = options.find(([id]) => String(id) === select.value);
      this.#change(name, value);
    });
    const element = createField(label, select);
    this.#fields.set(name, { element, select, isShown });
    return element;
  }

  #createSeed() {
    const seed = this.#seed;
    seed.type = 'number';
    seed.min = 0;
    seed.max = 999999;
    seed.step = 1;
    seed.value = this.#values.seed;
    seed.addEventListener('change', () => {
      // Whatever was typed, use a whole number in the allowed range.
      const value = Math.min(Math.max(Math.round(seed.valueAsNumber) || 0, 0), 999999);
      seed.value = value;
      this.#change('seed', value);
    });
    const shuffle = createButton('New', () => {
      seed.value = Math.floor(Math.random() * 1e6);
      this.#change('seed', seed.valueAsNumber);
    });
    shuffle.setAttribute('aria-label', 'New seed');

    const group = document.createElement('div');
    group.className = 'seed';
    group.append(createField('Seed', seed), shuffle);
    return group;
  }
}

/** Length, laps and what is on the way. */
function describeTrack(track) {
  const { centerline, segments } = track;
  const length = centerline.reduce((sum, point, i) => {
    const next = centerline[(i + 1) % centerline.length];
    return sum + Math.hypot(point.x - next.x, point.y - next.y);
  }, 0);
  const counts = Object.entries(SEGMENT_NAMES)
    .map(([type, name]) => [segments.filter((segment) => segment.type === type).length, name])
    .filter(([count]) => count > 0)
    .map(([count, name]) => `${count} ${count === 1 ? name.slice(0, -1) : name}`);
  const laps = `${track.lapCount} ${track.lapCount === 1 ? 'lap' : 'laps'}`;
  return [track.name, `${(length / 1000).toFixed(1)} km`, laps, ...counts].join(' · ');
}

/** Downloads a track. Put in src/tracks/data, the file becomes a track of the game. */
export function saveTrack(track) {
  const url = URL.createObjectURL(new Blob([stringifyTrack(track)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${track.name.toLowerCase().replaceAll(' ', '-')}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function createField(label, input) {
  const field = document.createElement('label');
  field.append(label, input);
  return field;
}

function createButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}
