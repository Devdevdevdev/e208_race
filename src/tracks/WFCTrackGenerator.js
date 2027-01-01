// Works without Vite too, e.g. in a Node script: no "@" imports here.
import Model from 'wavefunctioncollapse/model.js';
import { clamp, lerp } from '../utils/math.js';
import { createRandom } from '../utils/random.js';
import { buildRoad, finishTrack, getRules, measureRoad } from './ProceduralTrackGenerator.js';
import { canFollow, TURNED_TILES } from './trackTiles.js';

/** Designs tried before giving up. */
const MAX_ATTEMPTS = 400;
/** Side of a cell (m): the smallest, or more for the widest corners, and the largest compared to it. */
const MIN_CELL = 66;
const CELL_PER_RADIUS = 2.3;
const CELL_RANGE = 1.5;
/** How far the grid is bent, so that it doesn't show: in cells, and the length of the waves. */
const BEND = 0.15;
const BEND_LENGTH = 3.6;
/** How much more common straights are while the roads are laid out: jumps need several in a row. */
const STRAIGHTS = 14;
/** Share of the jumps of the difficulty that a track needs. Fewer are fine after some attempts. */
const JUMP_SHARE = 0.7;
/** Points of the road for each tile, before it is measured. */
const STEPS = 12;

/** To the neighbour on each side: left, top, right, bottom. The library uses the same order. */
const DX = [-1, 0, 1, 0];
const DY = [0, 1, 0, -1];
const opposite = (side) => (side + 2) % 4;

const canTouch = (a, b, side) => {
  const other = opposite(side);
  if (a.sides[side] !== b.sides[other]) return false;
  return !a.sides[side] || canFollow(a.pace, b.pace);
};
/** For each side, the tiles that can be there next to each tile. */
const NEIGHBOURS = [0, 1, 2, 3].map((side) =>
  TURNED_TILES.map((tile) =>
    TURNED_TILES.flatMap((other, i) => (canTouch(tile, other, side) ? [i] : [])),
  ),
);

/** Wave Function Collapse, with our tiles, and limits for each place. */
class TileModel extends Model {
  constructor(width, height, weights) {
    super();
    this.FMX = width;
    this.FMY = height;
    this.FMXxFMY = width * height;
    this.T = TURNED_TILES.length;
    this.weights = weights;
    this.propagator = NEIGHBOURS;
  }

  onBoundary(x, y) {
    return x < 0 || y < 0 || x >= this.FMX || y >= this.FMY;
  }

  /** Index of the tile of each cell, or null. `isAllowed(cell, tile)` limits what can be there. */
  solve(random, isAllowed) {
    this.initialize();
    this.clear();
    for (let cell = 0; cell < this.FMXxFMY; cell += 1) {
      for (let tile = 0; tile < this.T; tile += 1) {
        if (this.wave[cell][tile] && !isAllowed(cell, TURNED_TILES[tile])) this.ban(cell, tile);
      }
    }
    this.propagate();
    return this.iterate(0, random) ? this.observed : null;
  }
}

/**
 * Creates a random track by putting tiles next to each other, in the format of the track files. The
 * settings are those of generateRandomTrack().
 *
 * 1. Wave Function Collapse fills a grid with roads that all lead somewhere: they are loops
 * 2. Loops that are next to each other are joined, until there is one with the right length
 * 3. It then fills the grid again, with the roads where they are, to choose what each one is: tiles
 *    have rules about what comes next, for example a jump is always between two straights
 * 4. The grid is bent and turned, and the road gets its real size. From there, it is like any other
 *    random track: limits, surfaces, scenery, and the checks that it can be driven
 */
export function generateTileTrack({
  trackLength = 'medium',
  difficulty = 'medium',
  theme = 'pine_forest',
  weather = 'clear',
  timeOfDay = 'day',
  seed = Math.floor(Math.random() * 1e6),
} = {}) {
  const settings = { trackLength, difficulty, theme, weather, timeOfDay, seed };
  const { rules, length } = getRules(settings);
  const weights = TURNED_TILES.map(({ weight, per }) =>
    // The library can't do without a tile. This is as good as never.
    Math.max(weight * (per ? rules[per] : 1), 1e-6),
  );
  const minCell = Math.max(MIN_CELL, rules.minRadius * CELL_PER_RADIUS);
  const cells = { min: length / (minCell * CELL_RANGE), max: length / (minCell * 0.95) };

  let problem = '';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const random = createRandom(seed * 1013 + attempt);
    const tiles = designTiles(cells, weights, random);
    if (!tiles) {
      problem = 'The tiles do not fit.';
      continue;
    }
    const jumps = tiles.filter(({ tile }) => tile.pace === 'jump').length;
    const patience = 1 - attempt / 60;
    if (jumps < Math.floor((rules.jumps * length * JUMP_SHARE * patience) / 1000)) {
      problem = 'There is no room for jumps.';
      continue;
    }
    const road = placeRoad(tiles, length, rules, random);
    if (!road) {
      problem = 'The road is too tight.';
      continue;
    }
    const { track, problems } = finishTrack(road.path, settings, random, {
      jumps,
      widthAt: (share) => tiles[Math.floor(share * tiles.length) % tiles.length].tile.width,
    });
    if (problems.length === 0) return track;
    [problem] = problems;
  }
  throw new Error(`No valid track found for seed ${seed}. ${problem}`);
}

/**
 * The tiles along the lap, from the start: [{ x, y, tile, road, isReversed }], or null. `cells` has how
 * many there can be, at least and at most. With `hasMainStraight`, the start is on the longest straight.
 */
export function designTiles(cells, weights, random, { hasMainStraight = false } = {}) {
  const wanted = lerp(cells.min, cells.max, 0.25 + random() * 0.6);
  const width = Math.max(Math.round(Math.sqrt(wanted / 0.62) * lerp(0.85, 1.25, random())), 3);
  const height = Math.max(Math.round(wanted / 0.62 / width), 3);
  const model = new TileModel(width, height, weights);
  /** No road leaves the grid. */
  const isInside = (cell, { sides }) =>
    sides.every(
      (isRoad, side) =>
        !isRoad ||
        !model.onBoundary((cell % width) + DX[side], Math.floor(cell / width) + DY[side]),
    );
  model.weights = weights.map((weight, i) =>
    TURNED_TILES[i].pace === 'fast' ? weight * STRAIGHTS : weight,
  );
  const first = model.solve(random, isInside);
  model.weights = weights;
  if (!first) return null;

  const loop = joinLoops(first, { width, min: cells.min, wanted, max: cells.max, random });
  if (!loop) return null;

  // The roads of each cell, as pairs of sides.
  const pairs = new Map();
  for (const { cell, from, to } of loop) {
    pairs.set(cell, [...(pairs.get(cell) ?? []), [from, to]]);
  }
  const main = hasMainStraight ? findMainStraight(loop) : null;
  const start = hasMainStraight ? (main?.start ?? null) : findStart(loop, random);
  if (start === null) return null;
  const mainCells = new Set(main?.cells);
  const joins = ({ roads }, [from, to]) =>
    roads.findIndex(
      (road) => (road.from === from && road.to === to) || (road.from === to && road.to === from),
    );
  const second = model.solve(random, (cell, tile) => {
    const wantedRoads = pairs.get(cell) ?? [];
    if ((cell === loop[start].cell) !== (tile.pace === 'start')) return false;
    if (mainCells.has(cell) && tile.pace !== 'start' && tile.name !== 'straight') return false;
    return (
      tile.roads.length === wantedRoads.length &&
      wantedRoads.every((pair) => joins(tile, pair) >= 0)
    );
  });
  if (!second) return null;

  return [...loop.slice(start), ...loop.slice(0, start)].map(({ cell, from, to }) => {
    const tile = TURNED_TILES[second[cell]];
    const road = tile.roads[joins(tile, [from, to])];
    return {
      x: cell % width,
      y: Math.floor(cell / width),
      tile,
      road,
      isReversed: road.from !== from,
    };
  });
}

/** A straight with another one before and after it, or null: its place in the loop. */
function findStart(loop, random) {
  const isStraight = ({ from, to }) => opposite(from) === to;
  const isAlone = ({ cell }) => loop.filter((other) => other.cell === cell).length === 1;
  const places = loop.flatMap((step, i) => {
    const around = [loop.at(i - 1), step, loop[(i + 1) % loop.length]];
    return around.every(isStraight) && isAlone(step) ? [i] : [];
  });
  return places.length > 0 ? places[Math.floor(random() * places.length)] : null;
}

/** The longest straight, if it has at least 3 cells: { start: its place in the loop, cells }, or null. */
function findMainStraight(loop) {
  const count = loop.length;
  const isStraight = (i) => opposite(loop[i % count].from) === loop[i % count].to;
  let best = { first: 0, length: 0 };
  for (let first = 0; first < count; first += 1) {
    if (!isStraight(first) || isStraight(first + count - 1)) continue;
    let length = 1;
    while (length < count && isStraight(first + length)) length += 1;
    if (length > best.length) best = { first, length };
  }
  if (best.length < 3) return null;
  const cells = Array.from({ length: best.length }, (_, i) => loop[(best.first + i) % count].cell);
  // The grid and the pits need room before the line.
  return { start: (best.first + Math.floor(best.length / 2)) % count, cells };
}

/**
 * One loop with a good number of tiles, as [{ cell, from, to }] in driving order, or null. Where two
 * loops run side by side, they can become one: both roads then turn towards the other loop.
 */
function joinLoops(solution, { width, min, wanted, max, random }) {
  const steps = solution.flatMap((index, cell) =>
    TURNED_TILES[index].roads.map(({ from, to }) => ({ cell, sides: [from, to] })),
  );
  const byCell = Map.groupBy(steps, ({ cell }) => cell);
  const next = (cell, side) => cell + DX[side] + DY[side] * width;
  const stepAt = (cell, side) => byCell.get(cell)?.find(({ sides }) => sides.includes(side));

  const follow = (first) => {
    const loop = [];
    let step = first;
    let [from] = first.sides;
    do {
      const to = step.sides[0] === from ? step.sides[1] : step.sides[0];
      loop.push({ step, cell: step.cell, from, to });
      from = opposite(to);
      step = stepAt(next(step.cell, to), from);
    } while (step !== first);
    return loop;
  };

  const left = new Set(steps);
  const loops = [];
  while (left.size > 0) {
    const loop = follow(left.values().next().value);
    loop.forEach(({ step }) => left.delete(step));
    loops.push(loop);
  }
  const owner = new Map(loops.flatMap((loop) => loop.map(({ step }) => [step, loop])));
  const fitting = loops.filter((loop) => loop.length <= max);
  if (fitting.length === 0) return null;
  let main = fitting.reduce((a, b) => (b.length > a.length ? b : a));

  while (main.length < wanted) {
    const choices = [];
    for (const { step: a, cell, to } of main) {
      const aNext = stepAt(next(cell, to), opposite(to));
      for (const side of [(to + 1) % 4, (to + 3) % 4]) {
        const b = stepAt(next(cell, side), to);
        // Not over the edge of the grid.
        const isBeside = (cell % width) + DX[side] >= 0 && (cell % width) + DX[side] < width;
        if (!b || !isBeside || owner.get(b) === main) continue;
        const bNext = stepAt(next(b.cell, to), opposite(to));
        const isFree = [a, aNext, b, bNext].every((step) => byCell.get(step.cell).length === 1);
        const total = main.length + owner.get(b).length;
        if (isFree && total <= max) choices.push({ a, aNext, b, bNext, to, side });
      }
    }
    if (choices.length === 0) break;
    const { a, aNext, b, bNext, to, side } = choices[Math.floor(random() * choices.length)];
    const replace = (step, old, now) => {
      step.sides = step.sides.map((value) => (value === old ? now : value));
    };
    replace(a, to, side);
    replace(aNext, opposite(to), side);
    replace(b, to, opposite(side));
    replace(bNext, opposite(to), opposite(side));
    main = follow(a);
    main.forEach(({ step }) => owner.set(step, main));
  }
  if (main.length < min) return null;
  // Either way around.
  if (random() < 0.5) return main;
  return main.toReversed().map(({ cell, from, to }) => ({ cell, from: to, to: from }));
}

/**
 * The line of the road in metres, or null if it can't have the right length and wide enough corners.
 * `bend` is how far the grid is bent. With `isStraight`, all the straight tiles are really straight.
 */
export function placeRoad(
  tiles,
  length,
  rules,
  random,
  { bend: amount = BEND, isStraight = false } = {},
) {
  const phases = Array.from({ length: 4 }, () => random() * Math.PI * 2);
  const wave = (value, phase) => Math.sin((value / BEND_LENGTH) * Math.PI * 2 + phase) * amount;
  const bend = ([x, y]) => [
    x + wave(y, phases[0]) + wave(x + y, phases[1]) * 0.5,
    y + wave(x, phases[2]) + wave(x - y, phases[3]) * 0.5,
  ];

  const points = [];
  for (const { x, y, road, isReversed } of tiles) {
    const edge = (side) => [DX[side] / 2, DY[side] / 2];
    const line = [edge(road.from), ...road.line, edge(road.to)];
    if (isReversed) line.reverse();
    points.push(...divide(line).map((place) => bend([place[0] + x, place[1] + y])));
  }
  const straighten = (firstTile, length) => {
    const count = points.length;
    const from = Math.round(firstTile * STEPS);
    const steps = Math.round(length * STEPS);
    const at = (k) => (((from + k) % count) + count) % count;
    const [a, b] = [points[at(0)], points[at(steps)]];
    for (let k = 1; k < steps; k += 1) {
      points[at(k)] = [lerp(a[0], b[0], k / steps), lerp(a[1], b[1], k / steps)];
    }
  };
  const isFast = (i) => {
    const { pace, name } = tiles[(i + tiles.length) % tiles.length].tile;
    return pace === 'start' || name === 'straight' || name === 'narrows';
  };
  tiles.forEach(({ tile }, i) => {
    if (isStraight) {
      if (!isFast(i) || isFast(i - 1)) return;
      let size = 1;
      while (size < tiles.length && isFast(i + size)) size += 1;
      straighten(i + 0.1, size - 0.2);
    } else if (tile.pace === 'jump' || tile.pace === 'start') {
      // Really straight where cars jump and start.
      straighten(i - 0.4, 1.9);
    }
  });

  const turn = random() * Math.PI * 2;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const middle = Math.round(STEPS * 0.5);
  const ordered = [...points.slice(middle), ...points.slice(0, middle)].map(([x, y]) => ({
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  }));
  let size = length / measureRoad(ordered);
  for (let i = 0; i < 5; i += 1) {
    const path = buildRoad(
      ordered.map(({ x, y }) => ({ x: x * size, y: y * size })),
      length,
      rules,
    );
    if (path.isRight) return path;
    if (!path.length) return null;
    size *= clamp(length / path.length, 0.8, 1.25);
  }
  return null;
}

/** STEPS places at the same distance from each other along a smooth line, without the last one. */
function divide(line) {
  const smooth = [];
  for (let i = 0; i + 1 < line.length; i += 1) {
    const [a, b, c, d] = [
      line[Math.max(i - 1, 0)],
      line[i],
      line[i + 1],
      line[i + 2] ?? line[i + 1],
    ];
    for (let k = 0; k < 8; k += 1) {
      const t = k / 8;
      smooth.push(
        [0, 1].map(
          (axis) =>
            0.5 *
            (2 * b[axis] +
              (c[axis] - a[axis]) * t +
              (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t ** 2 +
              (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t ** 3),
        ),
      );
    }
  }
  smooth.push(line.at(-1));
  const lengths = [0];
  for (let i = 1; i < smooth.length; i += 1) {
    const [a, b] = [smooth[i - 1], smooth[i]];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  let at = 0;
  return Array.from({ length: STEPS }, (_, i) => {
    const target = (i / STEPS) * lengths.at(-1);
    while (lengths[at + 1] < target) at += 1;
    const share = (target - lengths[at]) / (lengths[at + 1] - lengths[at]);
    return [0, 1].map((axis) => lerp(smooth[at][axis], smooth[at + 1][axis], share));
  });
}
