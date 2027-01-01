import { ClampToEdgeWrapping, DataTexture, LinearFilter } from 'three';
import { clamp, lerp } from '@/utils/math.js';

/** Shades of each color in the table. */
const SIZE = 32;
/** The table is made again when a value of the look has changed by this much. */
const STEP = 0.03;

/**
 * How the colors of each kind of light look on film.
 * - saturation, contrast: 1 leaves them as they are
 * - shadows, highlights: added to the dark and to the bright colors: red, green, blue
 * - lift: brightness of black
 */
const NEUTRAL = {
  saturation: 1.08,
  contrast: 1.04,
  shadows: [-0.006, 0, 0.008],
  highlights: [0.01, 0.004, -0.008],
  lift: 0,
};
const GRADES = {
  golden: {
    saturation: 1.14,
    contrast: 1.06,
    shadows: [0.004, -0.002, 0.012],
    highlights: [0.04, 0.012, -0.03],
    lift: 0.004,
  },
  dusk: {
    saturation: 1.05,
    contrast: 1.02,
    shadows: [0.016, -0.004, 0.034],
    highlights: [0.024, -0.004, 0.01],
    lift: 0.012,
  },
  night: {
    saturation: 0.82,
    contrast: 1.06,
    shadows: [-0.006, 0.002, 0.018],
    highlights: [-0.012, 0, 0.018],
    lift: 0.004,
  },
  rain: {
    saturation: 0.86,
    contrast: 0.99,
    shadows: [-0.006, 0.003, 0.01],
    highlights: [-0.014, 0.002, 0.012],
    lift: 0.008,
  },
  fog: {
    saturation: 0.8,
    contrast: 0.95,
    shadows: [0, 0.003, 0.006],
    highlights: [-0.004, 0, 0.004],
    lift: 0.014,
  },
  snow: {
    saturation: 0.88,
    contrast: 1.03,
    shadows: [-0.012, 0, 0.022],
    highlights: [-0.008, 0, 0.01],
    lift: 0.006,
  },
};

const mixValue = (a, b, share) =>
  Array.isArray(a) ? a.map((value, i) => lerp(value, b[i], share)) : lerp(a, b, share);

/** The grade for a look of the Atmosphere: each kind of light counts for its share. */
function mixGrades(look) {
  let grade = NEUTRAL;
  for (const [name, share] of Object.entries(look)) {
    grade = Object.fromEntries(
      Object.entries(grade).map(([key, value]) => [key, mixValue(value, GRADES[name][key], share)]),
    );
  }
  return grade;
}

/**
 * A table with the color that each color turns into (LUT), as used for films. It depends on the
 * weather and on the time of day. Slices for each shade of blue are side by side.
 */
export class ColorGrade {
  #data = new Uint8Array(SIZE ** 3 * 4);
  #last = null;

  constructor() {
    this.texture = new DataTexture(this.#data, SIZE * SIZE, SIZE);
    Object.assign(this.texture, {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      wrapS: ClampToEdgeWrapping,
      wrapT: ClampToEdgeWrapping,
    });
  }

  /** Makes the table again if the look has changed. */
  update(look) {
    const names = Object.keys(look);
    if (this.#last && names.every((name) => Math.abs(look[name] - this.#last[name]) < STEP)) return;
    this.#last = { ...look };
    this.#fill(mixGrades(look));
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }

  #fill({ saturation, contrast, shadows, highlights, lift }) {
    const color = [0, 0, 0];
    const last = SIZE - 1;
    for (let i = 0; i < SIZE ** 3; i += 1) {
      const blue = i % (SIZE * SIZE);
      color[0] = (blue % SIZE) / last;
      color[1] = Math.floor(i / (SIZE * SIZE)) / last;
      color[2] = Math.floor(blue / SIZE) / last;
      const bright = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
      for (let j = 0; j < 3; j += 1) {
        let value = bright + (color[j] - bright) * saturation;
        // An S curve around the middle, which keeps black and white where they are.
        value = clamp(value, 0, 1);
        value += (contrast - 1) * 4 * value * (1 - value) * (value - 0.42);
        value += shadows[j] * (1 - bright) ** 2 * 4 * bright + highlights[j] * bright;
        value = lift + value * (1 - lift);
        this.#data[i * 4 + j] = clamp(Math.round(value * 255), 0, 255);
      }
      this.#data[i * 4 + 3] = 255;
    }
  }
}
