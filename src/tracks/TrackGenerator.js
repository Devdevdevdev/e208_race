// Also used by scripts/build-tracks.js, which runs without Vite: no "@" imports here.
import { CatmullRomCurve3, Vector3 } from 'three';
import { distance, pointInPolygon, removeLoops, signedArea } from '../utils/geometry.js';
import { createRandom } from '../utils/random.js';
import { SpatialGrid } from '../utils/SpatialGrid.js';
import { classifySegments } from './segments.js';

/** Metres between points of the centerline. */
export const SPACING = 6;
/** Room between the edge of the road and the track limits. */
const RUNOFF = 18;
/** How far the forest goes on past the track limits, unless the layout says otherwise. */
const FOREST_DEPTH = 45;
/** Most room that scenery needs around it. */
const MAX_ROOM = 5;
/** Length of a jump, from where it rises to where it is flat again. */
const JUMP_LENGTH = 20;
/** Corners tighter than this radius get a sign, placed this far ahead. */
const SIGN_RADIUS = 45;
const SIGN_DISTANCE = 42;

export const round = (value) => Math.round(value * 100) / 100;
/** Compass angle of a direction, as used in track files. */
export const toAngle = ({ x, y }) => round((Math.atan2(x, y) * 180) / Math.PI);
export const roundPoint = ({ x, y }) => ({ x: round(x), y: round(y) });

/**
 * Turns a short layout into a complete track definition.
 *
 * - name, difficulty, weather, timeOfDay, lapCount: copied as they are
 * - points: [x, y] places the road goes through, in order. It starts at the first one and loops.
 * - sections: [{ until, type, width }] surface and width of the road. `until` is a share of the lap.
 * - widthAt: optional function that gives the width for a share of the lap, instead of the sections
 * - patches: [{ at, type, offset, size }] puddles and other spots; `offset` is to the right
 * - jumps: optional [{ at, height }]
 * - checkpoints, rocks: how many
 * - trees: metres between trees; lower is denser
 * - clearings: optional, true to make the forest thin out in places
 * - forestDepth: optional, metres of forest past the track limits
 * - theme: optional
 * - seed: changes the scenery
 */
export function generateTrack(layout) {
  const random = createRandom(layout.seed);
  const road = layRoad(layout);
  const { points, at } = road;
  const boundaries = buildBoundaries(points);

  const jumps = buildJumps(layout, road);
  const signs = placeSigns(road, jumps);
  const scenery = placeScenery(layout, points, boundaries, signs, random);
  const start = points[0];

  return {
    name: layout.name,
    difficulty: layout.difficulty,
    weather: layout.weather,
    timeOfDay: layout.timeOfDay,
    lapCount: layout.lapCount,
    ...(layout.theme && { theme: layout.theme }),
    checkpoints: Array.from({ length: layout.checkpoints }, (_, i) => {
      const point = at((i + 1) / (layout.checkpoints + 1));
      return { ...roundPoint(point), radius: round(point.width / 2 + 4) };
    }),
    startLine: {
      ...roundPoint(start),
      angle: toAngle(start.direction),
    },
    boundaries: boundaries.map(roundPoint),
    centerline: points.map((point) => ({ ...roundPoint(point), width: round(point.width) })),
    segments: classifySegments(points, jumps),
    ...(jumps.length > 0 && {
      jumps: jumps.map(({ index, ...jump }) => ({ ...jump, ...roundPoint(points[index]) })),
    }),
    surfaces: [...buildSections(layout, points), ...buildPatches(layout, at, random)],
    objects: [...signs, ...scenery.objects],
    decorations: scenery.decorations,
  };
}

/** Evenly spaced points along the road, with its width, direction and curvature at each one. */
export function layRoad(layout) {
  const curve = new CatmullRomCurve3(
    layout.points.map(([x, y]) => new Vector3(x, y, 0)),
    true,
    'centripetal',
  );
  curve.arcLengthDivisions = 2000;
  const length = curve.getLength();
  const count = Math.round(length / SPACING);
  const wrap = (i) => ((i % count) + count) % count;

  const places = curve.getSpacedPoints(count).slice(0, count);
  const sectionWidth = (i) =>
    layout.widthAt?.(i / count) ?? layout.sections.find(({ until }) => i / count < until).width;

  const points = places.map(({ x, y }, i) => {
    const before = places[wrap(i - 1)];
    const after = places[wrap(i + 1)];
    const size = distance(before, after);
    const direction = { x: (after.x - before.x) / size, y: (after.y - before.y) / size };
    // Averaged, so that the road widens gradually between sections.
    const widths = Array.from({ length: 9 }, (_, k) => sectionWidth(wrap(i + k - 4)));
    const width = widths.reduce((sum, value) => sum + value, 0) / widths.length;
    return { x, y, width, direction, right: { x: direction.y, y: -direction.x } };
  });

  // Positive when turning right.
  points.forEach((point, i) => {
    const a = points[wrap(i - 2)].direction;
    const b = points[wrap(i + 2)].direction;
    point.curvature = Math.atan2(a.y * b.x - a.x * b.y, a.x * b.x + a.y * b.y) / (4 * SPACING);
  });

  return { points, length, wrap, at: (share) => points[wrap(Math.round(share * count))] };
}

export const offset = (point, amount) => ({
  x: point.x + point.right.x * amount,
  y: point.y + point.right.y * amount,
});

/** One polygon per section of road, each starting exactly where the previous one ends. */
function buildSections({ sections }, points) {
  let from = 0;
  return sections.map(({ until, type }) => {
    const to = Math.min(Math.ceil(until * points.length), points.length);
    const strip = [];
    for (let i = from; i <= to; i += 1) strip.push(points[i % points.length]);
    from = to;
    const left = strip.map((point) => offset(point, -point.width / 2));
    const right = strip.map((point) => offset(point, point.width / 2));
    return { type, polygon: [...left, ...right.reverse()].map(roundPoint) };
  });
}

/** Uneven ovals lying along the road. */
function buildPatches({ patches = [] }, at, random) {
  return patches.map((patch) => {
    const place = at(patch.at);
    const center = offset(place, patch.offset);
    const [length, width] = patch.size;
    const polygon = Array.from({ length: 16 }, (_, i) => {
      const angle = (i / 16) * Math.PI * 2;
      const size = 0.85 + random() * 0.3;
      const along = (Math.cos(angle) * length * size) / 2;
      const across = (Math.sin(angle) * width * size) / 2;
      return roundPoint({
        x: center.x + place.direction.x * along + place.right.x * across,
        y: center.y + place.direction.y * along + place.right.y * across,
      });
    });
    return { type: patch.type, polygon };
  });
}

/**
 * The outside edge of the road, moved outwards. Points that end up too close to another part of the
 * road go, and so do the loops that tight corners leave.
 */
function buildBoundaries(points) {
  const outside = signedArea(points) > 0 ? 1 : -1;
  const limits = points
    .map((point) => {
      const reach = point.width / 2 + RUNOFF;
      return { ...offset(point, outside * reach), reach };
    })
    .filter((limit) => points.every((point) => distance(limit, point) > limit.reach - 0.5));
  return removeLoops(limits);
}

function buildJumps({ jumps = [] }, { points, at }) {
  return jumps.map((jump) => {
    const point = at(jump.at);
    return {
      index: points.indexOf(point),
      angle: toAngle(point.direction),
      length: JUMP_LENGTH,
      width: round(point.width),
      height: jump.height,
    };
  });
}

/** A sign before each jump, and before each tight corner on the outside of it. */
function placeSigns({ points, wrap }, jumps) {
  const isTight = (i) => Math.abs(points[wrap(i)].curvature) > 1 / SIGN_RADIUS;
  const ahead = Math.round(SIGN_DISTANCE / SPACING);
  const signs = jumps.map(({ index }) => {
    const place = points[wrap(index - ahead)];
    return { type: 'sign', ...roundPoint(offset(place, place.width / 2 + 2.2)), text: '⚠ Jump' };
  });

  points.forEach((_, first) => {
    if (!isTight(first) || isTight(first - 1)) return;
    let last = first;
    while (isTight(last + 1)) last += 1;

    const corner = Array.from({ length: last - first + 1 }, (__, i) => points[wrap(first + i)]);
    const turn = corner.reduce((sum, { curvature }) => sum + curvature * SPACING, 0);
    // Ignore kinks.
    if (Math.abs(turn) < Math.PI / 5) return;

    const isHairpin = Math.abs(turn) > Math.PI * 0.7;
    const text = isHairpin ? '⚠ Hairpin' : `⚠ Sharp ${turn > 0 ? 'right' : 'left'}`;
    const place = points[wrap(first - ahead)];
    const outside = turn > 0 ? -1 : 1;
    const spot = offset(place, outside * (place.width / 2 + 2.2));
    // Two corners can be so close that their signs would be in the same place.
    if (signs.every((other) => distance(other, spot) > 6)) {
      signs.push({ type: 'sign', ...roundPoint(spot), text });
    }
  });
  return signs;
}

/**
 * Trees, rocks, bushes and logs. Anything solid that a car can reach is an object; beyond the
 * track limits, everything is decoration.
 */
function placeScenery(layout, points, boundaries, signs, random) {
  const forestDepth = layout.forestDepth ?? FOREST_DEPTH;
  const reach = RUNOFF + forestDepth + 10;
  const roadGrid = new SpatialGrid(30);
  points.forEach((point) => roadGrid.add(point));

  const between = (min, max) => min + random() * (max - min);
  const pick = (count) => Math.floor(random() * count);
  /** Distance to the edge of the road; negative on it. */
  const fromRoad = (spot) => {
    let gap = Infinity;
    for (const point of roadGrid.near(spot, reach)) {
      gap = Math.min(gap, distance(spot, point) - point.width / 2);
    }
    return gap;
  };

  const objects = [];
  const decorations = [];
  const taken = new SpatialGrid(8);
  signs.forEach(({ x, y }) => taken.add({ x, y, room: 4 }));
  const isFree = (spot, room) => {
    for (const other of taken.near(spot, Math.max(room, MAX_ROOM))) {
      if (distance(spot, other) <= Math.max(room, other.room)) return false;
    }
    return true;
  };
  /** From 0 in a clearing to 1 in thick forest. */
  const waves = layout.clearings
    ? [0, 1, 2].map(() => ({ angle: between(0, 7), phase: between(0, 7) }))
    : [];
  const thickness = ({ x, y }) => {
    const sum = waves.reduce(
      (total, { angle, phase }, i) =>
        total +
        Math.sin((x * Math.cos(angle) + y * Math.sin(angle)) / (18 + i * 11) + phase) /
          waves.length,
      0,
    );
    return Math.min(Math.max(0.65 + sum, 0.06), 1);
  };

  // Rocks close to the road, where they matter.
  for (let tries = 0, placed = 0; placed < layout.rocks && tries < 2000; tries += 1) {
    const point = points[pick(points.length)];
    const side = random() < 0.5 ? -1 : 1;
    const radius = between(0.5, 1.3);
    const spot = offset(point, side * (point.width / 2 + radius + between(1.2, 5)));
    if (fromRoad(spot) < radius + 1 || !isFree(spot, 5)) continue;
    objects.push({ type: 'rock', ...roundPoint(spot), radius: round(radius) });
    taken.add({ ...spot, room: 5 });
    placed += 1;
  }

  const xs = boundaries.map(({ x }) => x);
  const ys = boundaries.map(({ y }) => y);
  const box = {
    left: Math.min(...xs) - forestDepth,
    right: Math.max(...xs) + forestDepth,
    bottom: Math.min(...ys) - forestDepth,
    top: Math.max(...ys) + forestDepth,
  };
  const area = (box.right - box.left) * (box.top - box.bottom);
  const tries = Math.round((area / layout.trees ** 2) * 3);

  for (let i = 0; i < tries; i += 1) {
    const spot = { x: between(box.left, box.right), y: between(box.bottom, box.top) };
    const gap = fromRoad(spot);
    if (gap < 1.5 || gap > RUNOFF + forestDepth) continue;
    if (layout.clearings && random() > thickness(spot)) continue;

    const inside = pointInPolygon(spot, boundaries);
    const kind = random();
    if (kind < 0.2) {
      if (!isFree(spot, 2.5)) continue;
      decorations.push({ type: 'bush', ...roundPoint(spot), scale: round(between(0.6, 1.3)) });
      taken.add({ ...spot, room: 1.5 });
    } else if (kind < 0.23 && !inside && gap > RUNOFF + 3) {
      if (!isFree(spot, 5)) continue;
      const rotation = Math.round(between(0, 180));
      decorations.push({ type: 'fallen_log', ...roundPoint(spot), rotation });
      taken.add({ ...spot, room: 4 });
    } else {
      if (gap < 3.5 || !isFree(spot, layout.trees * between(0.7, 1.2))) continue;
      if (inside) {
        const radius = round(between(0.22, 0.5));
        // Cars can knock over the thin ones.
        const tree = { type: 'tree', ...roundPoint(spot), radius, destructible: radius < 0.28 };
        // Not used any more, but without it the same seed would give another track.
        if (layout.theme) random();
        objects.push(tree);
      } else {
        const scale = round(between(0.8, 1.5));
        const type = layout.theme ? 'tree' : 'pine';
        random();
        decorations.push({ type, ...roundPoint(spot), scale });
      }
      taken.add({ ...spot, room: 2.5 });
    }
  }
  return { objects, decorations };
}
