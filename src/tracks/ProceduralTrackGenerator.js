// Works without Vite too, e.g. in a Node script: no "@" imports here.
import { CatmullRomCurve3, Vector3 } from 'three';
import { distance } from '../utils/geometry.js';
import { clamp, lerp } from '../utils/math.js';
import { createRandom } from '../utils/random.js';
import { SpatialGrid } from '../utils/SpatialGrid.js';
import { THEMES } from './themes.js';
import { validateTrack } from './trackFormat.js';
import { generateTrack, SPACING } from './TrackGenerator.js';

/** Metres */
export const TRACK_LENGTHS = { short: 1000, medium: 3000, long: 5000 };

/** Settings that depend on the length, to keep long tracks light enough to draw. */
const SCALE = {
  short: { lapCount: 3, forestDepth: 45, trees: 7.5 },
  medium: { lapCount: 2, forestDepth: 34, trees: 8.5 },
  long: { lapCount: 1, forestDepth: 28, trees: 9.5 },
};

/**
 * - minRadius: tightest corner, in metres
 * - wobble: how far the loop strays from a circle, as a share of its radius
 * - width: narrowest and widest road. A car is 1.8 m wide, so this stays between 3 and 6 cars
 * - surfaces: how many different ones make up the road
 * - chicanes, hairpins, jumps, patches, rocks: how many per kilometre
 * - jumpHeight: metres
 */
const DIFFICULTY = {
  easy: {
    minRadius: 36,
    wobble: 0.18,
    width: [8.6, 10.8],
    surfaces: 2,
    chicanes: 0.4,
    hairpins: 0,
    jumps: 0,
    patches: 1.5,
    rocks: 6,
    jumpHeight: 0,
  },
  medium: {
    minRadius: 24,
    wobble: 0.28,
    width: [7.4, 10.8],
    surfaces: 3,
    chicanes: 0.8,
    hairpins: 0.5,
    jumps: 0.5,
    patches: 3,
    rocks: 10,
    jumpHeight: 0.6,
  },
  hard: {
    minRadius: 17,
    wobble: 0.35,
    width: [6.2, 9.6],
    surfaces: 4,
    chicanes: 1.2,
    hairpins: 1,
    jumps: 0.8,
    patches: 5,
    rocks: 16,
    jumpHeight: 0.75,
  },
  expert: {
    minRadius: 13,
    wobble: 0.42,
    width: [5.4, 8.4],
    surfaces: 4,
    chicanes: 1.6,
    hairpins: 1.5,
    jumps: 1.2,
    patches: 7,
    rocks: 20,
    jumpHeight: 0.9,
  },
};

/** Designs tried before giving up. Each one is a little less ambitious than the one before. */
const MAX_ATTEMPTS = 60;
/** How far the length can be from the one asked for. */
const LENGTH_TOLERANCE = 0.08;
/** Room between the edges of two parts of the road, for trees and for the driver to not cut. */
const CLEARANCE = 12;
/** Corners are made a little wider than the limit, which leaves room for rounding. */
const RADIUS_MARGIN = 1.12;
/** Straight road that is built for each jump: before and after its middle, in metres. */
const STRAIGHT = { before: 42, after: 84 };
/** Straight road needed before the middle of a jump, in metres. */
const JUMP_RUN_UP = 24;
/** How far to the side the road can go before a car lands, as it can't steer in the air (m). */
const MAX_JUMP_DRIFT = 1.5;
/**
 * Room needed after the middle of a jump: straight road until the car lands, then no tight corner
 * while it brakes.
 * - height: of the highest jump that this is enough for
 * - landing, braking: metres after the middle
 * - radius: tightest corner allowed while braking
 */
const JUMP_ROOMS = [
  { height: Infinity, landing: 66, braking: 130, radius: 40 },
  // Low jumps, where there is no room for a real one.
  { height: 0.5, landing: 42, braking: 80, radius: 25 },
];

/**
 * Creates a random track, in the format of the track files.
 *
 * - trackLength: a key of TRACK_LENGTHS
 * - difficulty: corner sharpness, width, variety of surfaces, and how much is in the way
 * - theme: a key of THEMES
 * - weather: puddles here; grip and visibility once the track is driven
 * - timeOfDay
 * - seed: a whole number. The same settings and seed always give the same track
 */
export function generateRandomTrack({
  trackLength = 'medium',
  difficulty = 'medium',
  theme = 'pine_forest',
  weather = 'clear',
  timeOfDay = 'day',
  seed = Math.floor(Math.random() * 1e6),
} = {}) {
  const settings = { trackLength, difficulty, theme, weather, timeOfDay, seed };
  const { rules, length } = getRules(settings);

  let problems = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const random = createRandom(seed * 1009 + attempt);
    const ambition = 1 - attempt / MAX_ATTEMPTS;
    const path = designPath(length, rules, ambition, random);
    if (!path) continue;

    const result = finishTrack(path, settings, random);
    problems = result.problems;
    if (problems.length === 0) return result.track;
  }
  throw new Error(`No valid track found for seed ${seed}. ${problems[0] ?? ''}`);
}

/** What the settings of a random track stand for: its `rules`, and its `length` in metres. */
export function getRules({ trackLength, difficulty, theme }) {
  const rules = DIFFICULTY[difficulty];
  const length = TRACK_LENGTHS[trackLength];
  if (!rules) throw new Error(`Unknown difficulty: "${difficulty}"`);
  if (!length) throw new Error(`Unknown track length: "${trackLength}"`);
  if (!THEMES[theme]) throw new Error(`Unknown theme: "${theme}"`);
  return { rules, length };
}

/**
 * Everything around a road: { track, problems }. `path` is its line, from the start. Optional:
 * - jumps: how many there are, instead of what the difficulty says
 * - widthAt: width of the road at a share of the lap, compared to what it would be
 */
export function finishTrack(path, settings, random, options = {}) {
  const { rules } = getRules(settings);
  const track = generateTrack(designLayout(path, settings, rules, random, options));
  return { track, problems: [...validateTrack(track), ...checkDrivable(track, rules.minRadius)] };
}

/**
 * Makes a road from any closed line: { path, length, isRight }. `isRight` tells whether it has the
 * length that was asked for, and is not too close to itself. Without a `length`, a corner is too tight.
 */
export function buildRoad(points, length, rules) {
  const path = widenCorners(resample(points), rules.minRadius);
  if (!path) return { path: null, length: 0, isRight: false };
  const real = pathLength(path);
  const isRight = Math.abs(real - length) < length * LENGTH_TOLERANCE;
  return { path, length: real, isRight: isRight && hasClearance(path, rules) };
}

/**
 * Checks that a track can be driven: no sharp kinks, nothing solid on the road, no objects inside
 * each other, and checkpoints within reach. Returns a list of problems.
 */
export function checkDrivable(track, minRadius) {
  const problems = [];
  const { centerline, objects, decorations, checkpoints } = track;
  const count = centerline.length;

  const road = new SpatialGrid(20);
  centerline.forEach((point, i) => {
    road.add(point);
    const next = centerline[(i + 1) % count];
    if (distance(point, next) > SPACING * 2) problems.push(`the road is cut at point ${i}`);
    if (radiusAt(centerline, i) < minRadius * 0.9) problems.push(`point ${i} is too sharp`);
  });
  const roadGap = (spot) => {
    let gap = Infinity;
    for (const point of road.near(spot, 20)) {
      gap = Math.min(gap, distance(spot, point) - point.width / 2);
    }
    return gap;
  };

  const solids = new SpatialGrid(8);
  objects.forEach((object, i) => {
    // A sign takes up about as much room as a large rock.
    const solid = { x: object.x, y: object.y, radius: object.radius ?? 1.2 };
    for (const other of solids.near(solid, 4)) {
      if (distance(solid, other) < solid.radius + other.radius) {
        problems.push(`objects[${i}] is inside another object`);
      }
    }
    solids.add(solid);
    if (roadGap(solid) < solid.radius * 0.9) problems.push(`objects[${i}] is on the road`);
  });

  decorations.forEach((decoration, i) => {
    // Logs are 5 m long, and can point at the road.
    if (decoration.type === 'fallen_log' && roadGap(decoration) < 3) {
      problems.push(`decorations[${i}] is on the road`);
    }
  });
  checkpoints.forEach((checkpoint, i) => {
    if (roadGap(checkpoint) > 0) problems.push(`checkpoints[${i}] is off the road`);
  });
  return problems;
}

/** Radius of the circle through a point and its neighbours, two steps away on each side. */
const radiusAt = (points, i) => {
  const count = points.length;
  const a = points[(i + count - 2) % count];
  const b = points[i];
  const c = points[(i + 2) % count];
  const doubleArea = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  return (distance(a, b) * distance(b, c) * distance(a, c)) / (2 * Math.max(doubleArea, 1e-9));
};

/** Length of a closed line. */
const pathLength = (points) =>
  points.reduce((sum, point, i) => sum + distance(point, points[(i + 1) % points.length]), 0);

export { pathLength as measureRoad };

/** The same closed path, with evenly spaced points. */
function resample(points) {
  const total = pathLength(points);
  const count = Math.round(total / SPACING);
  const step = total / count;
  const result = [];
  let travelled = 0;
  points.forEach((point, i) => {
    const next = points[(i + 1) % points.length];
    const length = distance(point, next);
    while (result.length < count && result.length * step < travelled + length) {
      const share = (result.length * step - travelled) / length;
      result.push({ x: lerp(point.x, next.x, share), y: lerp(point.y, next.y, share) });
    }
    travelled += length;
  });
  return result;
}

/** The line of the road, as evenly spaced points, or null if this design doesn't work out. */
function designPath(length, rules, ambition, random) {
  const between = (min, max) => lerp(min, max, random());

  // 1. A loop of 8 to 15 points around a circle, more or less far from its centre.
  const count = 8 + Math.floor(random() * 8);
  const loop = Array.from({ length: count }, (_, i) => {
    const angle = ((i + between(-0.3, 0.3)) / count) * Math.PI * 2;
    const radius = 1 + between(-1, 1) * rules.wobble * ambition;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  if (random() < 0.5) loop.reverse();

  // 2. Hairpins, chicanes and straights to put on it, spread out along the way.
  const amount = (perKm) => Math.floor((perKm * ambition * length) / 1000 + random());
  const kinds = [
    ...Array(amount(rules.hairpins)).fill('hairpin'),
    ...Array(amount(rules.chicanes)).fill('chicane'),
    ...Array(amount(rules.jumps)).fill('straight'),
  ];
  const features = kinds
    .map((kind) => ({ kind, order: random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ kind }, i) => ({
      kind,
      at: (i + between(0.3, 0.7)) / kinds.length,
      side: random() < 0.5 ? 1 : -1,
      size: random(),
    }));

  // 3. Features add length, so the loop is resized until the total is right.
  let scale = (length / (Math.PI * 2)) * 0.8;
  let path;
  for (let i = 0; i < 8; i += 1) {
    path = widenCorners(resample(trace(loop, scale, features, rules)), rules.minRadius);
    if (!path) return null;
    const missing = length - pathLength(path);
    if (Math.abs(missing) < length * LENGTH_TOLERANCE * 0.4) break;
    scale *= clamp(1 + missing / length, 0.6, 1.5);
  }
  if (Math.abs(pathLength(path) - length) > length * LENGTH_TOLERANCE) return null;
  if (!hasClearance(path, rules)) return null;
  return startOnStraight(path);
}

/** Follows the loop, and leaves it for each hairpin, chicane and straight. */
function trace(loop, scale, features, { minRadius }) {
  const curve = new CatmullRomCurve3(
    loop.map(({ x, y }) => new Vector3(x * scale, y * scale, 0)),
    true,
    'centripetal',
  );
  const base = resample(curve.getPoints(loop.length * 40).slice(0, -1));
  const count = base.length;
  const at = (i) => base[((i % count) + count) % count];
  const frameAt = (i) => {
    const size = distance(at(i - 1), at(i + 1));
    const x = (at(i + 1).x - at(i - 1).x) / size;
    const y = (at(i + 1).y - at(i - 1).y) / size;
    return { along: { x, y }, across: { x: y, y: -x } };
  };
  const move = (point, { along, across }, forward, right) => ({
    x: point.x + along.x * forward + across.x * right,
    y: point.y + along.y * forward + across.y * right,
  });

  const path = [];
  let i = 0;
  for (const { kind, at: share, side, size } of features) {
    const middle = Math.round(share * count);
    const radius = minRadius * RADIUS_MARGIN * lerp(1.05, 1.4, size);

    if (kind === 'straight') {
      const from = middle - Math.round(STRAIGHT.before / SPACING);
      const to = middle + Math.round(STRAIGHT.after / SPACING);
      if (from < i || to >= count) continue;
      for (; i < from; i += 1) path.push(at(i));
      for (; i <= to; i += 1) {
        const progress = (i - from) / (to - from);
        path.push({
          x: lerp(at(from).x, at(to).x, progress),
          y: lerp(at(from).y, at(to).y, progress),
        });
      }
    } else if (kind === 'hairpin') {
      // Away from the loop, around half a circle, and back.
      const half = Math.ceil(radius / SPACING);
      if (middle - half < i) continue;
      for (; i < middle - half; i += 1) path.push(at(i));
      const frame = frameAt(middle);
      const depth = radius * lerp(2.6, 4.2, size);
      const center = at(middle);
      for (let d = SPACING; d < depth; d += SPACING)
        path.push(move(center, frame, -radius, side * d));
      for (let turn = 0; turn <= 8; turn += 1) {
        const angle = (turn / 8) * Math.PI;
        const forward = -Math.cos(angle) * radius;
        path.push(move(center, frame, forward, side * (depth + Math.sin(angle) * radius)));
      }
      for (let d = depth - SPACING; d >= SPACING; d -= SPACING) {
        path.push(move(center, frame, radius, side * d));
      }
      i = middle + half + 1;
    } else {
      // Swings to one side, then to the other.
      const half = Math.round((radius * 3.2) / SPACING);
      if (middle - half < i) continue;
      for (; i < middle - half; i += 1) path.push(at(i));
      const swing = radius * 0.75;
      for (; i <= middle + half; i += 1) {
        const progress = (i - middle) / half;
        const fade = Math.cos((progress * Math.PI) / 2) ** 2;
        const right = side * swing * 1.5 * Math.sin(progress * Math.PI) * fade;
        path.push(move(at(i), frameAt(i), 0, right));
      }
    }
  }
  for (; i < count; i += 1) path.push(at(i));
  return path;
}

/** Pulls corners inwards until none is tighter than the limit. Returns null if one resists. */
function widenCorners(start, minRadius) {
  const target = minRadius * RADIUS_MARGIN;
  let path = start;
  for (let round = 0; round < 60; round += 1) {
    let isDone = true;
    for (let pass = 0; pass < 12; pass += 1) {
      const count = path.length;
      const pull = new Float32Array(count);
      path.forEach((_, i) => {
        const excess = target / radiusAt(path, i) - 1;
        if (excess <= 0) return;
        isDone = false;
        // Neighbours follow, or the corner would only move next door.
        for (let k = -3; k <= 3; k += 1) {
          const j = (i + k + count) % count;
          pull[j] = Math.max(pull[j], Math.min(excess + 0.1, 0.5) * (1 - Math.abs(k) / 4));
        }
      });
      if (isDone) return path;
      const current = path;
      path = current.map((point, i) => {
        if (pull[i] === 0) return point;
        const before = current[(i + count - 1) % count];
        const after = current[(i + 1) % count];
        return {
          x: lerp(point.x, (before.x + after.x) / 2, pull[i]),
          y: lerp(point.y, (before.y + after.y) / 2, pull[i]),
        };
      });
    }
    path = resample(path);
  }
  return null;
}

/** Whether parts of the road that don't follow each other stay apart. */
function hasClearance(path, { minRadius, width, clearance = CLEARANCE }) {
  const room = width[1] + clearance;
  // Closer than this along the road, two points can be near each other in a corner.
  const skip = Math.ceil((Math.PI * minRadius * RADIUS_MARGIN + room) / SPACING);
  const grid = new SpatialGrid(room);
  path.forEach((point, i) => grid.add({ ...point, i }));
  return path.every((point, i) => {
    for (const other of grid.near(point, room)) {
      const gap = Math.abs(other.i - i);
      if (Math.min(gap, path.length - gap) > skip && distance(point, other) < room) return false;
    }
    return true;
  });
}

/** Highest curvature (1 / radius) of the path from `before` to `after` metres around a point. */
const curvatureAround = (path, i, before, after) => {
  let highest = 0;
  for (let k = -Math.round(before / SPACING); k <= Math.round(after / SPACING); k += 1) {
    highest = Math.max(highest, 1 / radiusAt(path, (i + k + path.length) % path.length));
  }
  return highest;
};

/** How far the path strays from a straight line through a point, `before` and `after` it (m). */
const driftAround = (path, i, before, after) => {
  const at = (k) => path[(i + k + path.length) % path.length];
  const size = distance(at(-1), at(1));
  const x = (at(1).x - at(-1).x) / size;
  const y = (at(1).y - at(-1).y) / size;
  let furthest = 0;
  for (let k = -Math.round(before / SPACING); k <= Math.round(after / SPACING); k += 1) {
    const side = (at(k).x - path[i].x) * y - (at(k).y - path[i].y) * x;
    furthest = Math.max(furthest, Math.abs(side));
  }
  return furthest;
};

/** Makes the path begin where it is the straightest. */
function startOnStraight(path) {
  const curvatures = path.map((_, i) => curvatureAround(path, i, 25, 60));
  const start = curvatures.indexOf(Math.min(...curvatures));
  return [...path.slice(start), ...path.slice(0, start)];
}

/** Everything else about the track, for generateTrack(). */
function designLayout(path, settings, rules, random, options) {
  const { trackLength, difficulty, theme, weather, timeOfDay, seed } = settings;
  const { roads, patches: patchTypes, names } = THEMES[theme];
  const { lapCount, forestDepth, trees: treeSpacing } = SCALE[trackLength];
  const length = pathLength(path);
  const between = (min, max) => lerp(min, max, random());
  const pick = (list) => list[Math.floor(random() * list.length)];
  const amount = (perKm) => Math.floor((perKm * length) / 1000 + random());

  // Slow and fast variations of the width. They have to match where the loop closes.
  const waves = [2, 3, 5, 9].map((turns) => ({ turns, phase: between(0, Math.PI * 2) }));
  const widthAt = (share) => {
    const sum = waves.reduce(
      (total, { turns, phase }) => total + Math.sin(share * turns * Math.PI * 2 + phase),
      0,
    );
    const width = lerp(...rules.width, clamp(0.5 + sum / waves.length, 0, 1));
    return clamp(width * (options.widthAt?.(share) ?? 1), rules.width[0], rules.width[1]);
  };

  const wantedJumps = options.jumps ?? amount(rules.jumps);
  const jumps = placeJumps(path, wantedJumps, random).map(({ at, maxHeight }) => ({
    at,
    height: Math.min(Math.round(rules.jumpHeight * between(0.8, 1.1) * 100) / 100, maxHeight),
  }));

  // The road changes surface every few hundred metres; the common ones come back more often.
  const available = roads.slice(0, rules.surfaces);
  const sectionCount = Math.max(2, Math.round(length / between(280, 420)));
  const sections = [];
  for (let i = 0; i < sectionCount; i += 1) {
    const others = available.filter((type) => type !== sections.at(-1)?.type);
    const type = others[Math.floor(random() ** 1.6 * others.length)];
    const until = i === sectionCount - 1 ? 1 : (i + between(0.75, 1.25)) / sectionCount;
    sections.push({ until, type });
  }

  // Spots of something else, away from the start and the jumps.
  const spots = weather === 'rain' ? [...patchTypes, 'water', 'water'] : patchTypes;
  const types = weather === 'snow' ? spots.filter((type) => type !== 'water') : spots;
  const patches = [];
  const patchCount = amount(rules.patches);
  for (let tries = 0; patches.length < patchCount && tries < patchCount * 20; tries += 1) {
    const at = between(40 / length, 1 - 40 / length);
    const gapTo = (other) => Math.abs(other.at - at) * length;
    if (patches.some((other) => gapTo(other) < 35)) continue;
    if (jumps.some((jump) => gapTo(jump) < 35)) continue;
    const width = widthAt(at);
    const type = pick(types);
    if (type === sections.find(({ until }) => at < until).type) continue;
    const size = [between(8, 20), width * between(0.4, 0.75)];
    patches.push({ at, type, offset: between(-0.5, 0.5) * (width - size[1]), size });
  }

  const kind = pick(['Trail', 'Run', 'Pass', 'Loop', 'Crossing', 'Hollow']);
  return {
    name: `${pick(names)} ${kind} ${seed}`,
    difficulty,
    weather,
    timeOfDay,
    lapCount,
    theme,
    // Every other point is enough for the final curve, and keeps it smooth.
    points: path.filter((_, i) => i % 2 === 0).map(({ x, y }) => [x, y]),
    widthAt,
    sections,
    patches,
    jumps,
    checkpoints: clamp(Math.round(length / 220), 4, 24),
    rocks: amount(rules.rocks),
    trees: treeSpacing,
    clearings: true,
    forestDepth,
    seed,
  };
}

/** Places for jumps, as shares of the lap, with the greatest height that each one can have. */
function placeJumps(path, wanted, random) {
  const count = path.length;
  const steps = (metres) => Math.ceil(metres / SPACING);
  const chosen = [];

  for (const { height, landing, braking, radius } of JUMP_ROOMS) {
    const candidates = path
      .map((_, i) => i)
      .filter(
        (i) =>
          i > steps(JUMP_RUN_UP * 2) &&
          i < count - steps(landing) &&
          driftAround(path, i, JUMP_RUN_UP, landing) < MAX_JUMP_DRIFT &&
          curvatureAround(path, i, 0, braking) < 1 / radius,
      );
    while (chosen.length < wanted && candidates.length > 0) {
      const [i] = candidates.splice(Math.floor(random() * candidates.length), 1);
      if (chosen.every((other) => Math.abs(other.i - i) > steps(200))) {
        chosen.push({ i, maxHeight: height });
      }
    }
  }
  return chosen.map(({ i, maxHeight }) => ({ at: i / count, maxHeight }));
}
