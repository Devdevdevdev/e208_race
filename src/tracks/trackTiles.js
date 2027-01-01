/**
 * The pieces that WFCTrackGenerator.js puts together on a grid.
 *
 * Places are in cells, from the middle of the tile: x goes right and y up, from -0.5 to 0.5. Sides
 * are numbered 0 (left), 1 (top), 2 (right) and 3 (bottom). Roads cross them in the middle.
 *
 * - roads: [{ from, to, line }], the sides that a road joins, and the places that it goes through
 *   between them. Cars can go both ways
 * - turns: how many ways there are to turn the tile
 * - pace: decides what can be next to it, see `canFollow`
 * - weight: how common it is, compared to the others. With `per`, it is multiplied by that number of
 *   the difficulty, such as its hairpins per kilometre
 * - width: of the road, compared to what it would be
 */

const TURN = Math.PI * 2;
/** Part of a circle: angles are shares of a turn, anticlockwise from the right. */
const arc = (x, y, radius, from, to, steps = 6) =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (from + ((to - from) * i) / steps) * TURN;
    return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
  });
/** The same road for drivers who turn the other way: from the bottom to the top. */
const mirror = (line) => line.map(([x, y]) => [-x, y]);
/** For roads from the bottom to the right: the same one, driven from the right to the bottom. */
const swap = (line) => line.map(([x, y]) => [-y, -x]).reverse();

const up = (line) => [{ from: 3, to: 1, line }];
const right = (line) => [{ from: 3, to: 2, line }];

const ESSES = [
  [0, -0.4],
  [0.07, -0.18],
  [-0.07, 0.18],
  [0, 0.4],
];
const CHICANE = [
  [0, -0.36],
  [0.03, -0.26],
  [0.15, -0.12],
  [-0.15, 0.12],
  [-0.03, 0.26],
  [0, 0.36],
];
const HAIRPIN = [
  [-0.05, -0.32],
  [-0.16, -0.1],
  [-0.21, 0.1],
  [-0.12, 0.27],
  [0.06, 0.33],
  [0.22, 0.25],
  [0.28, 0.1],
  [0.36, 0.02],
];
const OFFSET = [
  [0, -0.32],
  [0.12, -0.08],
  [0.12, 0.08],
  [0, 0.32],
];

export const TILES = {
  forest: { roads: [], turns: 1, pace: 'none', weight: 10 },

  straight: { roads: up([]), turns: 2, pace: 'fast', weight: 1.6 },
  /** Where the race starts: wide enough for the grid. There is always one. */
  start: { roads: up([]), turns: 2, pace: 'start', weight: 0, width: 1.3 },
  jump: { roads: up([]), turns: 2, pace: 'jump', weight: 5, per: 'jumps' },
  narrows: { roads: up([]), turns: 2, pace: 'fast', weight: 0.3, width: 0.78 },
  'esses-right': { roads: up(ESSES), turns: 2, pace: 'flowing', weight: 0.5 },
  'esses-left': { roads: up(mirror(ESSES)), turns: 2, pace: 'flowing', weight: 0.5 },
  'kink-right': { roads: up(OFFSET), turns: 2, pace: 'flowing', weight: 0.3 },
  'kink-left': { roads: up(mirror(OFFSET)), turns: 2, pace: 'flowing', weight: 0.3 },
  'chicane-right': { roads: up(CHICANE), turns: 2, pace: 'slow', weight: 0.6, per: 'chicanes' },
  'chicane-left': {
    roads: up(mirror(CHICANE)),
    turns: 2,
    pace: 'slow',
    weight: 0.6,
    per: 'chicanes',
  },

  'corner-90': {
    roads: right(arc(0.5, -0.5, 0.5, 0.47, 0.28)),
    turns: 4,
    pace: 'flowing',
    weight: 1.4,
  },
  /** Two corners of 45 degrees, with a short straight between them. */
  'corner-45': {
    roads: right([
      [0, -0.34],
      [0.05, -0.22],
      [0.22, -0.05],
      [0.34, 0],
    ]),
    turns: 4,
    pace: 'flowing',
    weight: 0.7,
  },
  'corner-late': {
    roads: right([[0, -0.36], ...arc(0.26, -0.26, 0.26, 0.5, 0.25), [0.36, 0]]),
    turns: 4,
    pace: 'flowing',
    weight: 0.4,
    per: 'chicanes',
  },
  'corner-wide': {
    roads: right([
      [-0.04, -0.3],
      [-0.03, -0.06],
      [0.06, 0.03],
      [0.3, 0.04],
    ]),
    turns: 4,
    pace: 'flowing',
    weight: 0.3,
  },
  'hairpin-right': { roads: right(HAIRPIN), turns: 4, pace: 'slow', weight: 0.8, per: 'hairpins' },
  'hairpin-left': {
    roads: right(swap(HAIRPIN)),
    turns: 4,
    pace: 'slow',
    weight: 0.8,
    per: 'hairpins',
  },

  /** Two corners back to back. Roads never cross: they are all on the ground. */
  'double-corner': {
    roads: [
      { from: 3, to: 2, line: arc(0.5, -0.5, 0.5, 0.47, 0.28) },
      { from: 1, to: 0, line: arc(-0.5, 0.5, 0.5, 0.97, 0.78) },
    ],
    turns: 2,
    pace: 'flowing',
    weight: 0.5,
  },
};

/** What each kind of tile can lead to. */
const FOLLOWERS = {
  fast: ['fast', 'flowing', 'slow', 'jump', 'start'],
  flowing: ['fast', 'flowing', 'slow'],
  // Never two slow ones in a row: drivers need a rest.
  slow: ['fast', 'flowing'],
  // Cars need a straight road to take off, to land and to start.
  jump: ['fast'],
  start: ['fast'],
};
export const canFollow = (pace, other) => FOLLOWERS[pace].includes(other);

const turnPlace = ([x, y], turns) => {
  let place = [x, y];
  for (let i = 0; i < turns; i += 1) place = [place[1], -place[0]];
  return place;
};
const turnSide = (side, turns) => (side + turns) % 4;

/** Every tile in every direction: [{ name, turn, pace, width, roads, sides }]. */
export const TURNED_TILES = Object.entries(TILES).flatMap(([name, tile]) =>
  Array.from({ length: tile.turns }, (_, turn) => {
    const roads = tile.roads.map(({ from, to, line }) => ({
      from: turnSide(from, turn),
      to: turnSide(to, turn),
      line: line.map((place) => turnPlace(place, turn)),
    }));
    const sides = [0, 1, 2, 3].map((side) =>
      roads.some(({ from, to }) => from === side || to === side),
    );
    return { ...tile, name, turn, roads, sides, width: tile.width ?? 1 };
  }),
);
