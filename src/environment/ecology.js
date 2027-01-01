import { AGES, SPECIES } from '@/environment/species.js';
import { clamp, lerp, smoothstep } from '@/utils/math.js';
import { createRandom } from '@/utils/random.js';

/** The same points are used again after this distance (m). */
const TILE_SIZE = 192;
/** Trees are never closer than this to each other (m). */
const SPACING = 4.4;
/** An old tree keeps the others this far away (m). */
const OLD_SPACING = 7;
/** Attempts to place a point, for each square metre. */
const TRIES = 1.1;

/** Sizes of the areas with the same soil, age, openings, and kind of tree (m). */
const SCALES = { moisture: 130, succession: 160, openings: 75, groups: 48 };

const hash = (x, y, seed) => {
  let h = Math.imul(x, 374_761_393) + Math.imul(y, 668_265_263) + Math.imul(seed, 974_634_777);
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
};

/** Smooth random values from 0 to 1 over the land. */
function noise(x, z, seed) {
  const column = Math.floor(x);
  const row = Math.floor(z);
  const u = smoothstep(x - column, 0, 1);
  const v = smoothstep(z - row, 0, 1);
  const top = lerp(hash(column, row, seed), hash(column + 1, row, seed), u);
  const bottom = lerp(hash(column, row + 1, seed), hash(column + 1, row + 1, seed), u);
  return lerp(top, bottom, v);
}
/** The average of random values is close to 0.5: this spreads them again. */
const spread = (value) => clamp((value - 0.5) * 1.5 + 0.5, 0, 1);

/**
 * Points that are never too close to each other (a Poisson disk), as in a forest where trees compete
 * for light. The edges match, so that the square can be repeated. Each point has an `order` from 0 to 1:
 * leaving out the highest ones makes the forest thinner, still without groups and holes. `near` are
 * the points within OLD_SPACING, as { x, z, order } relative to it.
 */
function createPoints() {
  const random = createRandom(11);
  const count = Math.floor(TILE_SIZE / SPACING);
  const cell = TILE_SIZE / count;
  const cells = Array.from({ length: count ** 2 }, () => []);
  const wrap = (value) => value - Math.round(value / TILE_SIZE) * TILE_SIZE;
  const around = function* around({ x, z }, distance) {
    const reach = Math.ceil(distance / cell);
    const [column, row] = [Math.floor(x / cell), Math.floor(z / cell)];
    for (let i = -reach; i <= reach; i += 1) {
      for (let j = -reach; j <= reach; j += 1) {
        const a = (column + i + count) % count;
        const b = (row + j + count) % count;
        for (const other of cells[a * count + b]) {
          const gap = { x: wrap(other.x - x), z: wrap(other.z - z) };
          if (other.x !== x && Math.hypot(gap.x, gap.z) < distance)
            yield { ...gap, order: other.order };
        }
      }
    }
  };

  const points = [];
  for (let i = 0; i < TILE_SIZE ** 2 * TRIES; i += 1) {
    const point = { x: random() * TILE_SIZE, z: random() * TILE_SIZE, order: random() };
    if (!around(point, SPACING).next().done) continue;
    cells[Math.floor(point.x / cell) * count + Math.floor(point.z / cell)].push(point);
    points.push(point);
  }
  for (const point of points) point.near = [...around(point, OLD_SPACING)];
  return points;
}

let allPoints = null;
/** By size of a chunk: the points of each chunk of the square. */
const pointsByChunk = new Map();

function getPoints(column, row, size) {
  const count = TILE_SIZE / size;
  if (!Number.isInteger(count)) throw new Error(`Chunks of ${size} m don't fit in ${TILE_SIZE} m`);
  if (!pointsByChunk.has(size)) {
    allPoints ??= createPoints();
    const chunks = Array.from({ length: count ** 2 }, () => []);
    for (const point of allPoints)
      chunks[Math.floor(point.x / size) * count + Math.floor(point.z / size)].push(point);
    pointsByChunk.set(size, chunks);
  }
  const [a, b] = [column, row].map((value) => ((value % count) + count) % count);
  return pointsByChunk.get(size)[a * count + b];
}

/**
 * Decides what grows where, always in the same way at the same place:
 * - each kind of tree has its favourite soil, from dry to wet, and grows in groups
 * - there are clearings. Around them, and along the road, the forest is young, with birches and
 *   other trees that need light. Away from them, there are areas of old trees
 * - old trees need more room
 * - trees are in bad health on soil that is not for them, and when they are old
 *
 * `trees` is how common each species is: { name: weight }.
 */
export class Ecology {
  #trees;

  constructor(trees) {
    this.#trees = Object.entries(trees);
  }

  /** What the land is like: values from 0 to 1. `gap` is the distance to the road (m). */
  landAt(x, z, gap = Infinity) {
    const opening = spread(noise(x / SCALES.openings, z / SCALES.openings, 1));
    const roadside = gap < 48 ? smoothstep(gap, 44, 26) * 0.55 : 0;
    return {
      moisture: spread(noise(x / SCALES.moisture, z / SCALES.moisture, 2)),
      succession: spread(noise(x / SCALES.succession, z / SCALES.succession, 3)),
      /** How close it is to open land. */
      edge: Math.max(smoothstep(opening, 0.6, 0.82), roadside),
      /** Share of the places that have a tree. */
      density: 1 - smoothstep(opening, 0.74, 0.88),
    };
  }

  /**
   * The tree that grows at a place: { kind, age, health }. `radius` is that of its trunk, for a tree
   * that cars can hit: the ages and species that fit are then more likely.
   */
  pick(x, z, { gap, radius, land = this.landAt(x, z, gap) } = {}) {
    const chance = (seed) => hash(Math.round(x * 16), Math.round(z * 16), seed);
    const grow = this.#getAge(land, chance(4));

    let total = 0;
    const weights = this.#trees.map(([kind, weight], i) => {
      const { moisture, pioneer, ages } = SPECIES[kind];
      const soil = Math.exp(-(((land.moisture - moisture) / 0.32) ** 2));
      const light = lerp(1, pioneer * 2.2, clamp(land.edge + (0.5 - land.succession) * 0.5, 0, 1));
      const group = 0.15 + noise(x / SCALES.groups, z / SCALES.groups, 20 + i) ** 3 * 4;
      const fit = radius
        ? Math.max(...ages.map(({ trunk }) => Math.exp(-((Math.log(radius / trunk) / 0.3) ** 2))))
        : 1;
      total += weight * soil * light * group * fit;
      return total;
    });
    const target = chance(5) * total;
    const [kind] =
      this.#trees[
        Math.max(
          weights.findIndex((sum) => target <= sum),
          0,
        )
      ];

    let age = grow;
    if (radius) {
      const gaps = SPECIES[kind].ages.map(({ trunk }) => Math.abs(Math.log(radius / trunk)));
      age = gaps.indexOf(Math.min(...gaps));
    }
    const stress =
      Math.abs(land.moisture - SPECIES[kind].moisture) * 0.55 +
      (age === AGES.length - 1 ? 0.08 : 0) +
      chance(6) * 0.75;
    return { kind, age, health: Number(stress > 0.76) + Number(stress > 0.93) };
  }

  /** Index in AGES. */
  #getAge({ succession, edge }, chance) {
    const value = succession * 0.75 + chance * 0.5 - edge * 0.45;
    return Number(value > 0.3) + Number(value > 0.82);
  }

  /**
   * The trees of a square of land of `size` metres: [{ kind, age, health, x, z, rotation, width, height,
   * tint }]. `getGap` gives the distance of a point to the road: closer than `start`, there are none.
   */
  grow(column, row, { size, start, getGap }) {
    const originX = Math.floor((column * size) / TILE_SIZE) * TILE_SIZE;
    const originZ = Math.floor((row * size) / TILE_SIZE) * TILE_SIZE;
    const trees = [];
    for (const point of getPoints(column, row, size)) {
      const x = originX + point.x;
      const z = originZ + point.z;
      const gap = getGap(x, z);
      if (gap < start) continue;
      const land = this.landAt(x, z, gap);
      if (point.order >= land.density) continue;
      const isShaded = point.near.some((other) => {
        if (other.order >= point.order) return false;
        const [nearX, nearZ] = [x + other.x, z + other.z];
        const chance = hash(Math.round(nearX * 16), Math.round(nearZ * 16), 4);
        return this.#getAge(land, chance) === AGES.length - 1;
      });
      if (isShaded) continue;

      const tree = this.pick(x, z, { land });
      const vary = (seed) => hash(Math.round(x * 16), Math.round(z * 16), seed);
      const size1 = 0.84 + vary(7) * 0.32;
      trees.push({
        ...tree,
        x,
        z,
        rotation: vary(8) * Math.PI * 2,
        width: size1 * (0.92 + vary(9) * 0.16),
        height: size1,
        tint: 0.74 + vary(10) * 0.26,
      });
    }
    return trees;
  }
}
