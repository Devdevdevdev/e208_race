import { degToRad } from '@/utils/math.js';

/**
 * Where rallies are driven, for the height of the sun: latitude in degrees. Tracks can choose one with
 * their `place`.
 */
export const PLACES = {
  finland: { label: 'Jyväskylä, Finland', latitude: 62.2 },
  wales: { label: 'Dyfi, Wales', latitude: 52.7 },
  germany: { label: 'Black Forest, Germany', latitude: 48.3 },
  monte_carlo: { label: 'Col de Turini, France', latitude: 43.98 },
  japan: { label: 'Aichi, Japan', latitude: 35.1 },
  kenya: { label: 'Naivasha, Kenya', latitude: -0.7 },
};

/** Where each kind of forest is, for the tracks that don't choose a place. */
const THEME_PLACES = {
  pine_forest: 'finland',
  boreal: 'finland',
  mixed_woods: 'wales',
  tropical: 'kenya',
};
const DEFAULT_PLACE = 'germany';

/** Day of the year in the middle of spring, and days from one season to the next. */
const SPRING = 110;
const SEASON_LENGTH = 91;

/**
 * When stages start: at an hour (solar time), or when the sun is at a height (degrees) in the
 * morning or in the afternoon.
 */
const STARTS = {
  dawn: { height: 5, morning: true },
  day: { hour: 10.6 },
  evening: { height: 11 },
  dusk: { height: 2.2 },
  night: { hour: 23 },
};

const getPlace = ({ place, theme }) => PLACES[place ?? THEME_PLACES[theme] ?? DEFAULT_PLACE];

/** Tilt of the Earth towards the sun, in radians, for a `season` from 0 (spring) to 3 (winter). */
const getTilt = (season) => {
  const day = SPRING + season * SEASON_LENGTH;
  return degToRad(23.44) * Math.sin((2 * Math.PI * (284 + day)) / 365);
};

/** The sun over a stage: `track` has a season and perhaps a place, and `theme` is its kind of forest. */
export class SunClock {
  #latitude;
  #tilt;

  constructor({ place, theme, season, timeOfDay }) {
    this.#latitude = degToRad(getPlace({ place, theme }).latitude);
    this.#tilt = getTilt(season);
    /** Hour of the day, from 0 to 24. The sun is at its highest at 12. */
    this.hour = this.#findStart(STARTS[timeOfDay] ?? STARTS.day);
  }

  /** Lets some hours go by. */
  advance(hours) {
    this.hour = (this.hour + hours) % 24;
  }

  /** Towards the sun, written to `target` (a Vector3). North is +Z and east is -X. */
  getDirection(target) {
    const angle = degToRad((this.hour - 12) * 15);
    const [latitude, tilt] = [this.#latitude, this.#tilt];
    const up =
      Math.sin(latitude) * Math.sin(tilt) + Math.cos(latitude) * Math.cos(tilt) * Math.cos(angle);
    const east = -Math.cos(tilt) * Math.sin(angle);
    const north =
      Math.sin(tilt) * Math.cos(latitude) - Math.cos(tilt) * Math.sin(latitude) * Math.cos(angle);
    return target.set(-east, up, north);
  }

  #findStart({ hour, height, morning = false }) {
    if (hour !== undefined) return hour;
    // If the sun never gets that high, as in a northern winter, it is noon.
    const [latitude, tilt] = [this.#latitude, this.#tilt];
    const cosine =
      (Math.sin(degToRad(height)) - Math.sin(latitude) * Math.sin(tilt)) /
      (Math.cos(latitude) * Math.cos(tilt));
    const hours = (Math.acos(Math.min(Math.max(cosine, -1), 1)) * 12) / Math.PI;
    return morning ? 12 - hours : 12 + hours;
  }
}
