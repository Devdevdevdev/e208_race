import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  RGBAIntegerFormat,
  UnsignedIntType,
} from 'three';
import { HEALTH_LEAVES, HEALTHS, SPECIES, VARIANTS } from '@/environment/species.js';
import { getTreeFiles } from '@/environment/treeFiles.js';
import { clamp, lerp } from '@/utils/math.js';
import { createRandom } from '@/utils/random.js';

/** Turn between one branch and the next around a trunk, as in nature. */
const GOLDEN_ANGLE = 2.39996;
const TURN = Math.PI * 2;
/** Columns of the picture of the leaves, see foliageTexture.js. */
export const TILE_COUNT = 8;
/** Border around each tile that is not used, so that neighbours don't mix. */
const TILE_MARGIN = 0.03;

const add = (a, b, scale = 1) => a.map((value, i) => value + b[i] * scale);
const scaled = (a, scale) => a.map((value) => value * scale);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a) => scaled(a, 1 / (Math.hypot(...a) || 1));
const mix = (a, b, t) => a.map((value, i) => lerp(value, b[i], t));
/** Direction at `angle` around the trunk, going up by `rise` radians. */
const towards = (angle, rise) => [
  Math.sin(angle) * Math.cos(rise),
  Math.sin(rise),
  Math.cos(angle) * Math.cos(rise),
];

/**
 * Collects the triangles of a tree. Each vertex has:
 * - bend: how far the wind moves it with its branch, how much its leaf flutters, when (0-1), and its
 *   rank (0-1): when a tree loses leaves, those with the highest rank go first
 * - look: how much light gets there (0-1), and whether it is a leaf (1) or bark (0)
 */
class Shape {
  position = [];
  normal = [];
  uv = [];
  bend = [];
  look = [];
  index = [];

  get count() {
    return this.position.length / 3;
  }

  add({ p, n, uv, bend = [0, 0, 0, 0], light = 1, isLeaf = false }) {
    this.position.push(...p);
    this.normal.push(...n);
    this.uv.push(...uv);
    this.bend.push(...bend);
    this.look.push(light, isLeaf ? 1 : 0);
    return this.count - 1;
  }

  /** Bark around a line of { p, radius, bend, light }. */
  tube(line, sides, repeat = 1) {
    let length = 0;
    const rows = line.map(({ p, radius, bend, light }, i) => {
      const before = line[Math.max(i - 1, 0)].p;
      const after = line[Math.min(i + 1, line.length - 1)].p;
      const along = normalize(add(after, before, -1));
      const side = normalize(cross(along, Math.abs(along[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]));
      const up = cross(side, along);
      if (i > 0) length += Math.hypot(...add(p, line[i - 1].p, -1));
      return Array.from({ length: sides + 1 }, (_, k) => {
        const angle = (k / sides) * TURN;
        const n = add(scaled(side, Math.cos(angle)), up, Math.sin(angle));
        const uv = [(k / sides) * repeat, length / 2.5];
        return this.add({ p: add(p, n, radius), n, uv, bend, light });
      });
    });
    this.#join(rows);
  }

  /**
   * A strip with a picture of leaves on it, from one side to the other of a line. `line` is a list of
   * { p, side, n, light, along }, where `side` goes from the middle to the right edge, and `along` is
   * the place in the picture, from 0 to 1. With `half`, it is only the right half of the picture, or
   * the left one for -1.
   */
  leaf(line, { tile, sway, flutter = 1, phase, rank, half = 0 }) {
    const edges = half === 0 ? [-1, 1] : [0, half];
    const rows = line.map(({ p, side, n, light, along }) =>
      edges.map((edge) => {
        const u = (edge + 1) / 2;
        const inTile = TILE_MARGIN + u * (1 - 2 * TILE_MARGIN);
        const uv = [(tile + inTile) / TILE_COUNT, TILE_MARGIN + along * (1 - 2 * TILE_MARGIN)];
        const bend = [sway * along, flutter * (0.3 + 0.7 * along), phase, rank];
        return this.add({ p: add(p, side, edge), n, uv, bend, light, isLeaf: true });
      }),
    );
    this.#join(rows);
  }

  /** The same shape with only a share of its leaves. */
  thin(share) {
    if (share === 1) return this;
    const thinner = Object.assign(new Shape(), this);
    thinner.index = [];
    for (let i = 0; i < this.index.length; i += 6) {
      const vertex = this.index[i];
      if (this.look[vertex * 2 + 1] === 0 || this.bend[vertex * 4 + 3] < share)
        thinner.index.push(...this.index.slice(i, i + 6));
    }
    return thinner;
  }

  /** Two triangles for each square: createTreeShape() relies on their order. */
  #join(rows) {
    for (let i = 1; i < rows.length; i += 1) {
      for (let k = 1; k < rows[i].length; k += 1) {
        const [a, b, c, d] = [rows[i - 1][k - 1], rows[i - 1][k], rows[i][k - 1], rows[i][k]];
        this.index.push(a, b, c, b, d, c);
      }
    }
  }
}

/** The trunk: a line that is almost straight, wider at the foot. Returns the place at a height. */
function addTrunk(shape, { height, trunk, bends = 0.12 }, { sides, rings, top = 1, random }) {
  const waves = [random() * TURN, random() * TURN, 0.7 + random() * 0.6];
  const at = (t) => {
    const lean = bends * t * height * 0.06;
    return [
      Math.sin(waves[0] + t * 4 * waves[2]) * lean - Math.sin(waves[0]) * lean * (1 - t),
      t * height,
      Math.cos(waves[1] + t * 3.4) * lean - Math.cos(waves[1]) * lean * (1 - t),
    ];
  };
  const radiusAt = (t) =>
    trunk * ((1 - t / top) ** 0.8 * 0.92 + 0.05) + trunk * 0.45 * 0.02 ** (t ** 0.6);
  const line = Array.from({ length: rings + 1 }, (_, i) => {
    // More rings near the ground, where the shape changes most.
    const t = (i / rings) ** 1.4 * top;
    // Starts under the ground, for slopes and dips.
    const p = i === 0 ? [0, -0.3, 0] : at(t);
    return {
      p,
      radius: i === 0 ? trunk * 1.5 : radiusAt(t),
      light: lerp(0.75, 0.95, Math.min(t * 3, 1)),
    };
  });
  shape.tube(line, sides, 2);
  return { at, radiusAt };
}

const BUILDERS = {
  /** Limbs that carry a rounded crown, made of clumps of leaves. */
  broadleaf(shape, age, { tile, isDetailed, random }) {
    const { height, spread, crown, droop, limbs } = age;
    const [clumps, cards] = isDetailed ? [68, 9] : [30, 6];
    const { at, radiusAt } = addTrunk(shape, age, {
      sides: isDetailed ? 9 : 5,
      rings: isDetailed ? 8 : 4,
      top: 0.9,
      random,
    });
    const bottom = height * crown;
    const half = (height - bottom) / 2;
    const middle = [...at(0.75)];
    middle[1] = bottom + half * 0.92;
    const limbCount = isDetailed ? 14 : 6;

    for (let i = 0; i < clumps; i += 1) {
      const up = 1 - ((i + 0.5) / clumps) * 2;
      const angle = i * GOLDEN_ANGLE + random() * 0.5;
      const around = Math.sqrt(1 - up ** 2);
      // Bumps, so that it is not an egg.
      const bump = 0.8 + 0.2 * Math.sin(angle * 3 + up * 5) + (random() - 0.5) * 0.24;
      const depth = i % 4 === 3 ? 0.55 : bump;
      // Narrower under the middle.
      const wide = spread * (up < 0 ? 1 + up * 0.32 : 1) * depth * 0.86;
      const center = [
        middle[0] + Math.sin(angle) * around * wide,
        middle[1] + up * half * depth * 0.88,
        middle[2] + Math.cos(angle) * around * wide,
      ];
      const outwards = normalize([
        (center[0] - middle[0]) / spread,
        (center[1] - middle[1]) / half,
        (center[2] - middle[2]) / spread,
      ]);
      const light = clamp(0.42 + 0.34 * depth + 0.26 * up, 0.28, 1);
      const sway = Math.hypot(center[0], center[2]) * 0.045 + 0.05;
      const phase = random();

      if (i % Math.floor(clumps / limbCount) === 0) {
        const t = clamp((center[1] / height) * limbs, crown * 0.8, 0.84);
        const start = at(t);
        const knee = mix(start, center, 0.5);
        knee[1] += (center[1] - start[1]) * -0.12 + (random() - 0.5) * height * 0.03;
        const radius = Math.min(radiusAt(t) * 0.6, age.trunk * 0.5);
        const line = [
          { p: start, radius, light: 0.6 },
          { p: knee, radius: radius * 0.6, light: 0.65, bend: [sway * 0.4, 0, phase, 0] },
          { p: center, radius: radius * 0.2, light: 0.7, bend: [sway, 0, phase, 0] },
        ];
        shape.tube(isDetailed ? line : [line[0], line[2]], isDetailed ? 5 : 3);
      }

      const size = Math.sqrt((spread * half) / clumps) * (isDetailed ? 1.5 : 1.42);
      for (let c = 0; c < cards; c += 1) {
        const turn = towards(random() * TURN, (random() - 0.5) * 2.4);
        const direction = normalize(add(add(outwards, turn, 0.95), [0, -1, 0], droop));
        const length = size * (0.8 + random() * 0.45);
        addCard(shape, add(center, direction, -length * 0.3), direction, length, length * 0.52, {
          n: normalize(add(add(outwards, turn, 0.4), [0, 1, 0], 0.25)),
          light: [light * 0.72, light],
          roll: random() * Math.PI,
          options: { tile, sway, phase, rank: random() },
        });
      }
    }
  },

  /** A bent trunk with long leaves at the top. */
  palm(shape, age, { tile, isDetailed, random }) {
    const { height, spread } = age;
    const [fronds, steps] = isDetailed ? [19, 6] : [12, 3];
    const lean = 0.35 + random() * 0.4;
    const angle = random() * TURN;
    const at = (t) => {
      const out = lean * t ** 2 * height * 0.22;
      return [Math.sin(angle) * out, t * height, Math.cos(angle) * out];
    };
    const rings = isDetailed ? 9 : 4;
    shape.tube(
      Array.from({ length: rings + 1 }, (_, i) => {
        const t = i / rings;
        const p = i === 0 ? [0, -0.3, 0] : at(t);
        return { p, radius: age.trunk * (1.35 - 0.7 * t ** 0.4), light: 0.9 - t * 0.2 };
      }),
      isDetailed ? 8 : 5,
      2,
    );
    const top = at(1);
    for (let i = 0; i < fronds; i += 1) {
      const turn = i * GOLDEN_ANGLE;
      const low = i / (fronds - 1);
      const rise = lerp(1.25, -0.25, low);
      const length = spread * (0.85 + random() * 0.25);
      const direction = towards(turn, rise);
      const side = towards(turn + Math.PI / 2, 0);
      const rank = random();
      const phase = random();
      const line = Array.from({ length: steps + 1 }, (_, j) => {
        const along = j / steps;
        const p = add(add(top, direction, length * along), [0, -1, 0], along ** 2 * length * 0.62);
        return { p, along, light: lerp(0.5, 1, along) * lerp(1, 0.7, low) };
      });
      for (const half of [1, -1]) {
        shape.leaf(
          line.map((point) => ({
            ...point,
            side: add(scaled(side, length * 0.2), [0, 1, 0], -length * 0.09 * half),
            n: normalize(add(add([0, 1, 0], side, 0.5 * half), direction, 0.4)),
          })),
          { tile, sway: length * 0.09, flutter: 0.6, phase, rank, half },
        );
      }
    }
  },

  /** Clumps of leaves on the ground. */
  bush(shape, age, { tile, isDetailed, random }) {
    const { height, spread } = age;
    const [clumps, cards] = isDetailed ? [16, 6] : [7, 5];
    for (let i = 0; i < clumps; i += 1) {
      const angle = i * GOLDEN_ANGLE;
      const out = Math.sqrt((i + 0.3) / clumps);
      const root = [
        Math.sin(angle) * out * spread * 0.55,
        0,
        Math.cos(angle) * out * spread * 0.55,
      ];
      const phase = random();
      for (let c = 0; c < cards; c += 1) {
        const direction = normalize(
          add(towards(random() * TURN, 0.75 + random() * 0.7), root, 0.5),
        );
        const length = height * (1.05 - out * 0.4) * (0.75 + random() * 0.35);
        addCard(shape, root, direction, length, length * 0.5, {
          n: normalize(add(direction, [0, 1, 0], 0.7)),
          light: [0.4, 1],
          roll: random() * Math.PI,
          options: { tile, sway: 0.03, flutter: 0.7, phase, rank: random() },
        });
      }
    }
  },
};

/** A flat picture of leaves from `start`, turned by `roll` around its direction. */
function addCard(shape, start, direction, length, halfWidth, { n, light, roll, options }) {
  const flat = normalize(cross(direction, Math.abs(direction[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const up = cross(flat, direction);
  const side = add(scaled(flat, Math.cos(roll) * halfWidth), up, Math.sin(roll) * halfWidth);
  shape.leaf(
    [0, 1].map((along) => ({
      p: add(start, direction, length * along),
      side,
      n,
      light: light[along],
      along,
    })),
    options,
  );
}

/** A part of a file of treeFiles.js, in the same form as a Shape. */
function readFile(shape, { attributes, index }, { isLeaf, tile }) {
  const { position, normal, uv, _bend: bend, _light: light } = attributes;
  const start = shape.count;
  const inTile = (value) => TILE_MARGIN + value * (1 - 2 * TILE_MARGIN);
  for (let i = 0; i < position.count; i += 1) {
    const [u, v] = [uv.getX(i), uv.getY(i)];
    shape.add({
      p: [position.getX(i), position.getY(i), position.getZ(i)],
      n: [normal.getX(i), normal.getY(i), normal.getZ(i)],
      uv: isLeaf ? [(tile + inTile(u)) / TILE_COUNT, inTile(v)] : [u, v],
      bend: [bend.getX(i), bend.getY(i), bend.getZ(i), bend.getW(i)],
      light: light.getX(i),
      isLeaf,
    });
  }
  for (let i = 0; i < index.count; i += 1) shape.index.push(start + index.getX(i));
}

/** The shapes of every variant of a species, in the order of VARIANTS. */
function createVariants(name, level) {
  const { build, ages, tile } = SPECIES[name];
  if (!build) {
    return getTreeFiles(name, level).map(({ bark, leaves }) => {
      const shape = new Shape();
      readFile(shape, bark, { isLeaf: false, tile });
      readFile(shape, leaves, { isLeaf: true, tile });
      return shape;
    });
  }
  const shapes = ages.map((age) => {
    const shape = new Shape();
    BUILDERS[build](shape, age, {
      tile,
      isDetailed: level === 0,
      random: createRandom(tile * 101 + 7),
    });
    return shape;
  });
  return VARIANTS.map(({ age, health }) => shapes[age].thin(HEALTH_LEAVES[health]));
}

const cache = new Map();

/**
 * Shape of a species for `level` 0 (full, up to about 5000 triangles) or 1 (simple, about 500), with all
 * its ages and states of health, so that one drawing can have trees of every kind:
 * - geometry: only a list of corners. What they are comes from the texture
 * - vertices: a texture with two pixels for each vertex of each variant, see treeVertex.glsl
 * - variants: where the vertices of each variant start and end, in the order of VARIANTS
 * - sizes: space that each variant takes: how far it reaches from the middle, and its top (m)
 */
export function getTreeShape(name, level) {
  const key = `${name}${level}`;
  if (!cache.has(key)) cache.set(key, createTreeShape(name, level));
  return cache.get(key);
}

/** How much space a tree takes, see getTreeShape(). */
export const getTreeSize = (name, { age, health }) =>
  getTreeShape(name, 0).sizes[age * HEALTHS.length + health];

/** Vertices in a row of the texture. */
const ROW = 1024;

function createTreeShape(name, level) {
  const shapes = createVariants(name, level);
  // Four vertices for each pair of triangles: every variant can then share the same corners.
  const counts = shapes.map(({ index }) => (index.length / 6) * 4);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const height = Math.ceil(total / ROW);
  const data = new Uint32Array(ROW * 2 * height * 4);
  const floats = new Float32Array(data.buffer);
  const variants = [];
  let start = 0;
  let offset = 0;
  shapes.forEach((shape, i) => {
    variants.push([start, start + counts[i]]);
    start += counts[i];
    for (let k = 0; k < shape.index.length; k += 6) {
      const { index } = shape;
      for (const corner of [index[k], index[k + 1], index[k + 2], index[k + 4]]) {
        writeVertex(shape, corner, data, floats, offset);
        offset += 8;
      }
    }
  });

  const vertices = new DataTexture(data, ROW * 2, height, RGBAIntegerFormat, UnsignedIntType);
  vertices.internalFormat = 'RGBA32UI';
  vertices.needsUpdate = true;

  const most = Math.max(...counts);
  const corners = new Uint32Array((most / 4) * 6);
  for (let i = 0; i < most / 4; i += 1)
    corners.set(
      [0, 1, 2, 1, 3, 2].map((corner) => i * 4 + corner),
      i * 6,
    );
  const geometry = new BufferGeometry();
  geometry.setIndex(new BufferAttribute(corners, 1));
  // Never read. Without it, Three.js would light the triangles as if they were flat.
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(3), 3));

  const sizes = shapes.map(({ position }) => {
    let reach = 0;
    let top = 0;
    for (let i = 0; i < position.length; i += 3) {
      reach = Math.max(reach, Math.hypot(position[i], position[i + 2]));
      top = Math.max(top, position[i + 1]);
    }
    return { reach, top };
  });
  return { geometry, vertices, variants, sizes };
}

const half = (a, b) => (DataUtils.toHalfFloat(a) | (DataUtils.toHalfFloat(b) << 16)) >>> 0;
const unorm = (value) => Math.round(clamp(value, 0, 1) * 65535);
const share = (a, b) => (unorm(a) | (unorm(b) << 16)) >>> 0;
const snorm = (value) => Math.round(clamp(value, -1, 1) * 32767) & 0xffff;

/** Eight numbers for a vertex: treeVertex.glsl reads them. */
function writeVertex(shape, vertex, data, floats, offset) {
  const { position, normal, uv, bend, look } = shape;
  floats.set(position.slice(vertex * 3, vertex * 3 + 3), offset);
  data[offset + 3] = packNormal(normal.slice(vertex * 3, vertex * 3 + 3));
  data[offset + 4] = half(uv[vertex * 2], uv[vertex * 2 + 1]);
  const [sway, flutter, phase, rank] = bend.slice(vertex * 4, vertex * 4 + 4);
  data[offset + 5] = half(sway, flutter);
  data[offset + 6] = share(phase, rank);
  data[offset + 7] = share(look[vertex * 2], look[vertex * 2 + 1]);
}

/** A direction as two numbers: its place on an octahedron that is unfolded into a square. */
function packNormal(normal) {
  const sum = Math.abs(normal[0]) + Math.abs(normal[1]) + Math.abs(normal[2]) || 1;
  let [x, y] = [normal[0] / sum, normal[1] / sum];
  if (normal[2] < 0) {
    [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
  }
  return (snorm(x) | (snorm(y) << 16)) >>> 0;
}
