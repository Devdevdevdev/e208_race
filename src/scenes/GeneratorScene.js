import { Scene } from '@/core/Scene.js';
import { generateRandomTrack } from '@/tracks/ProceduralTrackGenerator.js';
import { THEMES } from '@/tracks/themes.js';
import { DIFFICULTIES, TIMES_OF_DAY, WEATHERS } from '@/tracks/trackFormat.js';
import { generateTileTrack } from '@/tracks/WFCTrackGenerator.js';
import { GeneratorForm, saveTrack } from '@/ui/GeneratorForm.js';
import { GENERATED_TRACK, SCENES } from '@/utils/constants.js';

const same = (values) => values.map((value) => [value, value]);

/** Ways to lay out the road. */
const GENERATORS = { loop: generateRandomTrack, tiles: generateTileTrack };

const FIELDS = [
  {
    name: 'layout',
    label: 'Layout',
    options: [
      ['loop', 'open loop'],
      ['tiles', 'winding (tiles)'],
    ],
  },
  {
    name: 'trackLength',
    label: 'Length',
    options: [
      ['short', 'short (1 km)'],
      ['medium', 'medium (3 km)'],
      ['long', 'long (5 km)'],
    ],
  },
  { name: 'difficulty', label: 'Difficulty', options: same(DIFFICULTIES) },
  {
    name: 'theme',
    label: 'Forest',
    options: Object.entries(THEMES).map(([id, { label }]) => [id, label.toLowerCase()]),
  },
  { name: 'weather', label: 'Weather', options: same(WEATHERS) },
  { name: 'timeOfDay', label: 'Time', options: same(TIMES_OF_DAY) },
];

/** Kept while the page is open, to find the same settings when coming back. */
let settings = {
  layout: 'loop',
  trackLength: 'medium',
  difficulty: 'medium',
  theme: 'pine_forest',
  weather: 'clear',
  timeOfDay: 'day',
  seed: Math.floor(Math.random() * 1e6),
};

/** Where the player makes a random track, to drive it or save it as a track file. */
export class GeneratorScene extends Scene {
  #form;
  #track = null;

  enter(game) {
    super.enter(game);
    const goBack = () => this.active && game.scenes.change(SCENES.MENU);
    this.#form = new GeneratorForm({
      fields: FIELDS,
      values: settings,
      onChange: (values) => {
        settings = values;
        this.#generate();
      },
      onDrive: () => this.#drive(),
      onSave: () => saveTrack(this.#track),
      onBack: goBack,
    });
    this.addUI(this.#form.element);
    this.#form.focus();
    this.#generate();

    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code === 'Escape' && !event.repeat) goBack();
      },
      { signal: this.signal },
    );
  }

  #generate() {
    let message = '';
    try {
      this.#track = GENERATORS[settings.layout](settings);
    } catch (error) {
      console.error(error);
      this.#track = null;
      message = 'No track could be made from this seed. Try another one.';
    }
    this.#form.show(this.#track, message);
  }

  #drive() {
    if (!this.active) return;
    this.game.tracks.add(GENERATED_TRACK, this.#track);
    this.game.scenes.change(SCENES.GAMEPLAY, { track: GENERATED_TRACK });
  }
}
