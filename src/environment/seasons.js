import { Color } from 'three';
import { SEASONS } from '@/tracks/themes.js';
import { clamp } from '@/utils/math.js';

/** Color of the grass in each season. */
const GRASS = ['#7fae44', '#5c8a3c', '#93843f', '#7c7250'];
/** How much of it there is over the color of the theme, at most. */
const GRASS_SHARE = 0.5;
/** How many leaves fall in each season, compared to autumn. */
const FALLING = [0.45, 0.4, 1, 0.2];

/** Between the values of the two closest seasons. */
const pick = (values, season) => {
  const from = Math.floor(season) % 4;
  return [values[from], values[(from + 1) % 4], season - Math.floor(season)];
};

/** Season of a stage, as a number. When it snows, it is winter. */
export function getSeason({ season, weather }, theme) {
  if (weather === 'snow') return SEASONS.indexOf('winter');
  if (season === undefined || theme.isEvergreen) return theme.season;
  return typeof season === 'number' ? season : SEASONS.indexOf(season);
}

/** A theme with the grass and the falling leaves of a season. Its own are those of `theme.season`. */
export function applySeason(theme, season) {
  if (theme.isEvergreen) return theme;
  const [from, to, share] = pick(GRASS, season);
  const seasonal = new Color(from).lerp(new Color(to), share);
  const change = clamp(Math.abs(season - theme.season), 0, 1) * GRASS_SHARE;
  const fall = (at) => {
    const [a, b, t] = pick(FALLING, at);
    return a + (b - a) * t;
  };
  const count = Math.round(theme.leaves.count * (fall(season) / fall(theme.season)));
  return {
    ...theme,
    grass: `#${new Color(theme.grass).lerp(seasonal, change).getHexString()}`,
    leaves: { ...theme.leaves, count },
  };
}
