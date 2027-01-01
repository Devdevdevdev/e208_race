import { Texture, TextureLoader, Vector3 } from 'three';
import { AGES, HEALTH_LEAVES, SPECIES } from '../../src/environment/species.js';
import { clamp, lerp } from '../../src/utils/math.js';
import { createRandom } from '../../src/utils/random.js';
import { RECIPES } from './recipes.js';

// ez-tree loads its pictures as soon as it is imported, which only works in a browser. The game has
// its own.
TextureLoader.prototype.load = () => new Texture();
const { Tree } = await import('@dgreenheck/ez-tree');

/** ez-tree's numbers suit trees of about 50 units: these are the units of a metre. */
const UNITS = 2.6;
/** Sides of the trunk and of the branches of each level, in full and in simple shapes. */
const SIDES = [
  [9, 5, 3, 3],
  [5, 3],
];
/** Each twig of the simple shape stands for this many of the full one, and is larger. */
const LEAVES_IN_ONE = 4;
const LARGER = 1.6;
/** Length of the bark's picture (m). */
const BARK_LENGTH = 2.5;

/** ez-tree, which also remembers what it grew: branches with their rings, and leaves. */
class RecordedTree extends Tree {
  tubes = [];
  twigs = [];
  /** The branches that were started, with the one that carries them. */
  #limbs = new Map();
  #current = null;

  generateBranch(branch) {
    const from = this.branches.verts.length;
    const waiting = this.branchQueue.length;
    this.#current = { level: branch.level, limb: this.#limbs.get(branch) ?? 0 };
    super.generateBranch(branch);
    this.branchQueue.slice(waiting).forEach((child) => {
      // Everything on a large branch moves with it.
      this.#limbs.set(child, branch.level === 0 ? this.#limbs.size + 1 : this.#current.limb);
    });
    const size = (branch.segmentCount + 1) * 3;
    const rings = Array.from({ length: branch.sectionCount + 1 }, (_, i) =>
      this.branches.verts.slice(from + i * size, from + (i + 1) * size),
    );
    this.tubes.push({ ...this.#current, rings });
  }

  generateLeaf(origin, orientation) {
    const from = this.leaves.verts.length;
    const { leaves, branch, type } = this.options;
    const { size } = leaves;
    // Short branches near the top of a cone have small twigs.
    if (type === 'evergreen')
      leaves.size *= lerp(1.1, 0.3, clamp(origin.y / branch.length[0], 0, 1));
    super.generateLeaf(origin, orientation);
    leaves.size = size;
    // One or two crossed pictures, with four corners each.
    for (let i = from; i < this.leaves.verts.length; i += 12) {
      this.twigs.push({ limb: this.#current.limb, corners: this.leaves.verts.slice(i, i + 12) });
    }
  }

  // Only the lists are needed.
  createBranchesGeometry() {}
  createLeavesGeometry() {}
  createTrellis() {}
}

/** An object with a value for each level, as ez-tree wants. */
const byLevel = (values, first = 0) =>
  Object.fromEntries(values.map((value, i) => [i + first, value]));

function createOptions(species, age, health) {
  const recipe = RECIPES[species];
  const { height, trunk } = SPECIES[species].ages[age];
  const pick = (name) => recipe[name][age];
  const full = height * UNITS;
  const { leaves } = recipe;
  const levels = pick('levels');
  return {
    seed: 4000 + SPECIES[species].tile * 700 + age * 31,
    type: pick('type'),
    bark: { textured: false },
    branch: {
      levels,
      angle: byLevel(pick('angle'), 1),
      children: byLevel(pick('children')),
      force: { direction: { x: 0, y: 1, z: 0 }, strength: pick('pull') },
      gnarliness: byLevel(pick('gnarliness')),
      length: byLevel([full * pick('trunk'), ...pick('length').map((share) => share * full)]),
      radius: byLevel([trunk * UNITS, ...pick('radius')]),
      sections: byLevel(pick('sections')),
      segments: byLevel(SIDES[0]),
      start: byLevel(pick('start'), 1),
      taper: byLevel([0.7, 0.7, 0.7, 0.7]),
      twist: byLevel([0, 0, 0, 0]),
    },
    leaves: {
      billboard: 'double',
      angle: leaves.angle,
      count: Math.max(Math.round(leaves.count[age] * HEALTH_LEAVES[health]), 1),
      start: leaves.start[age],
      size: leaves.size[age] * UNITS,
      sizeVariance: 0.25,
    },
    trellis: { enabled: false },
  };
}

/** Collects vertices with everything that the game needs, see src/environment/treeShapes.js. */
class Part {
  position = [];
  normal = [];
  uv = [];
  bend = [];
  light = [];
  index = [];

  add(p, n, uv, bend, light) {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(...uv);
    this.bend.push(...bend);
    this.light.push(light);
    return this.light.length - 1;
  }

  /** Two triangles. The game needs them to be next to each other, in this order. */
  quad(a, b, c, d) {
    this.index.push(a, b, c, b, d, c);
  }
}

/** `count` places spread evenly from 0 to `last`, with both ends. */
const spread = (last, count) =>
  Array.from({ length: count + 1 }, (_, i) => Math.round((i / count) * last));

/**
 * Grows a tree. Returns { full, simple }, two levels of detail with their { bark, leaves }, and its
 * size.
 */
export function growTree(species, age, health) {
  const tree = new RecordedTree();
  tree.options.copy(createOptions(species, age, health));
  tree.generate();

  // To metres. The tallest twig is at the height that the species has at this age.
  const { height, trunk } = SPECIES[species].ages[age];
  let top = 0;
  for (const { corners } of tree.twigs) top = Math.max(top, corners[1], corners[4], corners[7]);
  for (const { rings } of tree.tubes) for (const ring of rings) top = Math.max(top, ring[1]);
  const scale = height / top;
  const points = (numbers) =>
    Array.from({ length: numbers.length / 3 }, (_, i) =>
      new Vector3().fromArray(numbers, i * 3).multiplyScalar(scale),
    );
  const tubes = tree.tubes.map((tube) => {
    const rings = tube.rings.map((ring) => {
      const edge = points(ring);
      const middle = edge
        .slice(1)
        .reduce((sum, point) => sum.add(point), new Vector3())
        .divideScalar(edge.length - 1);
      return { edge, middle };
    });
    return { ...tube, rings };
  });
  const twigs = tree.twigs.map(({ limb, corners }) => ({ limb, corners: points(corners) }));

  // The foot is wider, and starts under the ground for slopes and dips.
  const foot = tubes[0].rings[0];
  const widen = (y, share) => ({
    edge: foot.edge.map((point) => point.clone().multiplyScalar(share).setY(y)),
    middle: new Vector3(0, y, 0),
  });
  const real = foot.edge[0].length();
  tubes[0].rings.splice(0, 1, widen(-0.35, 1.7), widen(0.12, 1.28), widen(0.7, 1.02));

  const crown = measureCrown(twigs, height);
  const random = createRandom(SPECIES[species].tile * 97 + age * 13 + health + 1);
  const phases = Array.from({ length: 400 }, () => random());
  /** Branches move more the further they are from the trunk. */
  const getSway = (point) => 0.05 * Math.hypot(point.x, point.z);

  const addBark = (part, list, sides, isSimple) => {
    for (const { level, limb, rings } of list) {
      const rows = isSimple
        ? spread(rings.length - 1, Math.min(level === 0 ? 4 : 1, rings.length - 1))
        : rings.map((_, i) => i);
      const count = rings[0].edge.length - 1;
      const columns = spread(count, Math.min(sides[level], count));
      let length = 0;
      let before = null;
      let last = null;
      for (const row of rows) {
        const { edge, middle } = rings[row];
        if (last) length += middle.distanceTo(last);
        last = middle;
        const light =
          level === 0 ? lerp(0.75, 0.95, clamp(middle.y / 4, 0, 1)) : crown.light(middle);
        const next = columns.map((column, i) => {
          const point = edge[column];
          const normal = point.clone().sub(middle);
          // The last ring is a point.
          if (normal.length() < 0.002) normal.copy(point).setY(0.3);
          const uv = [(i / (columns.length - 1)) * (level === 0 ? 2 : 1), length / BARK_LENGTH];
          const sway = level === 0 ? 0 : getSway(middle);
          return part.add(point, normal.normalize(), uv, [sway, 0, phases[limb % 400], 0], light);
        });
        before
          ?.slice(1)
          .forEach((_, i) => part.quad(before[i], before[i + 1], next[i], next[i + 1]));
        before = next;
      }
    }
  };

  const addLeaves = (part, list, size) => {
    for (const { limb, corners } of list) {
      const [topLeft, left, right, topRight] = corners;
      const root = left.clone().add(right).divideScalar(2);
      const tip = topLeft.clone().add(topRight).divideScalar(2);
      const along = tip.clone().sub(root).normalize();
      // Lit like the crown that it is a part of, and not like a flat picture.
      const normal = crown.outwards(root.clone().add(tip).divideScalar(2));
      normal
        .addScaledVector(along, 0.45)
        .add(new Vector3(0, 0.3, 0))
        .normalize();
      const rank = random();
      const [a, b, c, d] = [left, right, topLeft, topRight].map((corner, i) => {
        const point = corner.clone().sub(root).multiplyScalar(size).add(root);
        const isTip = i > 1;
        const bend = [getSway(point), isTip ? 1 : 0.3, phases[limb % 400], rank];
        const light = crown.light(isTip ? tip : root) * (isTip ? 1 : 0.7);
        return part.add(point, normal, [i % 2, isTip ? 1 : 0], bend, light);
      });
      part.quad(a, b, c, d);
    }
  };

  const full = { bark: new Part(), leaves: new Part() };
  addBark(full.bark, tubes, SIDES[0], false);
  addLeaves(full.leaves, twigs, 1);

  const simple = { bark: new Part(), leaves: new Part() };
  addBark(
    simple.bark,
    tubes.filter(
      ({ level }, i) => level === 0 || (level === 1 && i % 2 === 0 && species !== 'spruce'),
    ),
    SIDES[1],
    true,
  );
  // Fewer and larger leaves, that cover as much as the others.
  const few = twigs.filter((_, i) => i % LEAVES_IN_ONE === 0);
  addLeaves(simple.leaves, few, LARGER);

  return { full, simple, name: `${species}-${AGES[age]}`, trunk: { real, wanted: trunk } };
}

/** The shape of the crown: how light and shade are spread in it. */
function measureCrown(twigs, height) {
  const SLICES = 12;
  const reach = new Array(SLICES).fill(0.3);
  let bottom = height;
  const middles = twigs.map(({ corners }) => corners[0].clone().add(corners[2]).divideScalar(2));
  for (const { x, y, z } of middles) {
    const slice = clamp(Math.floor((y / height) * SLICES), 0, SLICES - 1);
    reach[slice] = Math.max(reach[slice], Math.hypot(x, z));
    bottom = Math.min(bottom, y);
  }
  const widest = Math.max(...reach);
  const reachAt = (y) => {
    const at = clamp((y / height) * SLICES - 0.5, 0, SLICES - 1.001);
    return lerp(reach[Math.floor(at)], reach[Math.floor(at) + 1], at % 1);
  };
  const middle = new Vector3(0, lerp(bottom, height, 0.45), 0);
  const stretch = widest / ((height - bottom) / 2);
  return {
    outwards(point) {
      const direction = point.clone().sub(middle);
      direction.y *= stretch;
      return direction.normalize();
    },
    /** From 0.25 deep inside or low down, to 1 at the top. */
    light({ x, y, z }) {
      const depth = clamp(Math.hypot(x, z) / reachAt(y), 0, 1);
      const up = clamp((y - bottom) / (height - bottom), 0, 1);
      return clamp(lerp(0.3, 1, Math.max(depth ** 1.3, up ** 3)) * lerp(0.68, 1, up), 0.2, 1);
    },
  };
}
