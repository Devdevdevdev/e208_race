// Works without Vite too, e.g. in a Node script: no "@" imports here.
import {
  distance,
  findSelfCrossing,
  pointInPolygon,
  removeLoops,
  signedArea,
} from '../utils/geometry.js';
import { clamp, lerp, smoothstep } from '../utils/math.js';
import { createRandom } from '../utils/random.js';
import { SpatialGrid } from '../utils/SpatialGrid.js';
import {
  CIRCUIT_TYPES,
  CORNER_DENSITIES,
  FACILITIES,
  FLOW_TYPES,
  GRADES,
  RELIEFS,
} from './CircuitTemplates.js';
import { designHills, getDepthInside, placeCrossings, TAPER } from './CircuitRelief.js';
import { buildRoad, measureRoad } from './ProceduralTrackGenerator.js';
import { classifySegments } from './segments.js';
import { THEMES } from './themes.js';
import { validateTrack } from './trackFormat.js';
import { layRoad, offset, round, roundPoint, SPACING, toAngle } from './TrackGenerator.js';
import { TURNED_TILES } from './trackTiles.js';
import { designTiles, placeRoad } from './WFCTrackGenerator.js';

const MAX_ATTEMPTS = 500;
/** Side of a tile compared with the tightest corner, and the smallest one (m). */
const CELL_PER_RADIUS = 2.3;
const MIN_CELL = 78;
/** How much more common straights are than usual: circuits need long ones. */
const STRAIGHTS = 15;

/** A corner is tighter than this radius (m), and turns by more than this (radians). */
const CORNER_RADIUS = 190;
const OVAL_RADIUS = 900;
const MIN_TURN = 0.3;
/** Corners tighter than this have sausage kerbs on the inside (m). */
const SAUSAGE_RADIUS = 32;
const KERB_WIDTH = 1.1;

/**
 * Pit lane, from the middle of the road (m): the wall, the fast lane, where cars stop, the garages, and
 * the end of the paddock. It leaves and joins the road over `ramp` metres.
 */
const PITS = { wall: 2.6, lane: 6.4, box: 11, garages: 15, end: 34, ramp: 55, width: 11 };
const PIT_BOXES = 10;
/** km/h */
const PIT_SPEED = { 1: 80, 2: 80, 3: 60 };

/** Only corners that turn by more than this are counted for the players (radians). */
const NAMED_TURN = 0.7;
/** Straights with DRS: shortest one, and how far after the corner it opens and is measured (m). */
const DRS = { length: 330, after: 60, detection: 90, most: 3 };

/** Share of dirt on a rallycross track, and room of its joker lap (m). */
const DIRT_SHARE = 0.4;
const JOKER = { offset: 19, ramp: 34, width: 9 };

/** Longest way between two cameras of the television (m). */
const CAMERA_GAP = 190;

const wrapGap = (gap, length) => ((gap % length) + length) % length;

/**
 * Creates a circuit, in the format of the track files with a few more fields: see tracks/README.md.
 *
 * - circuitType, flowType, cornerDensity, facilities, relief: keys of CIRCUIT_TYPES and so on, in
 *   CircuitTemplates.js
 * - trackLength: of a lap, in kilometres. It is kept between the limits of the type
 * - theme, weather, timeOfDay, seed: as for generateRandomTrack()
 *
 * Tiles put together by Wave Function Collapse make the layout, as in WFCTrackGenerator.js. The road is
 * then a smooth curve through them, with corners as wide as the FIA grade asks. Ovals only have four
 * corners: they are drawn directly.
 */
export function generateCircuit({
  circuitType = 'permanent',
  trackLength = 4,
  flowType = 'mixed',
  cornerDensity = 'medium',
  facilities = 'international',
  relief = 'hilly',
  theme = 'mixed_woods',
  weather = 'clear',
  timeOfDay = 'day',
  lapCount,
  seed = Math.floor(Math.random() * 1e6),
} = {}) {
  const type = CIRCUIT_TYPES[circuitType];
  const flow = FLOW_TYPES[flowType];
  if (!type) throw new Error(`Unknown type of circuit: "${circuitType}"`);
  if (!flow) throw new Error(`Unknown flow: "${flowType}"`);
  if (!THEMES[theme]) throw new Error(`Unknown theme: "${theme}"`);
  if (!CORNER_DENSITIES[cornerDensity]) {
    throw new Error(`Unknown corner density: "${cornerDensity}"`);
  }
  if (!FACILITIES[facilities]) throw new Error(`Unknown facilities: "${facilities}"`);
  if (!RELIEFS[relief]) throw new Error(`Unknown relief: "${relief}"`);
  const length = clamp(trackLength * 1000, ...type.lengths);
  const grade = getGrade(type, length);
  const rules = {
    minRadius: GRADES[grade].minRadius,
    width: type.width,
    clearance: type.clearance,
    chicanes: flow.chicanes,
    hairpins: flow.hairpins,
    jumps: 0,
  };
  const settings = { circuitType, type, flow, grade, rules, length, theme, weather, timeOfDay };

  let problem = '';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const random = createRandom(seed * 1019 + attempt);
    const path =
      circuitType === 'oval'
        ? drawOval(length, random)
        : designPath({ ...settings, cornerDensity }, random);
    if (!path) {
      problem = 'The tiles do not fit.';
      continue;
    }
    // The road comes first: it has to work without bridges and tunnels, which are added if they fit.
    const numbers = [];
    const finish = (crossings) => {
      let used = 0;
      const again = () => {
        if (used === numbers.length) numbers.push(random());
        used += 1;
        return numbers[used - 1];
      };
      const options = { ...settings, facilities, relief, crossings, lapCount, seed };
      const track = finishCircuit(path, options, again);
      if (typeof track === 'string') return { problems: [track] };
      return { track, problems: validateTrack(track) };
    };
    const plain = finish([]);
    if (plain.problems.length > 0) {
      [problem] = plain.problems;
      continue;
    }
    const kinds = RELIEFS[relief].slope === 1 ? type.crossings : [];
    const choices = kinds.length > 1 ? [kinds, ...kinds.map((kind) => [kind])] : [kinds];
    for (const choice of choices) {
      const { track, problems } = finish(choice);
      if (problems.length === 0) return track;
    }
    return plain.track;
  }
  throw new Error(`No valid circuit found for seed ${seed}. ${problem}`);
}

const getGrade = (type, length) =>
  [1, 2, 3].find((grade) => grade >= type.grade && length >= GRADES[grade].length);

function designPath({ type, flow, rules, length, cornerDensity }, random) {
  const cell =
    Math.max(MIN_CELL, rules.minRadius * CELL_PER_RADIUS) * CORNER_DENSITIES[cornerDensity].size;
  const cells = { min: Math.max(length / (cell * 1.35), 10), max: Math.max(length / cell, 14) };
  const weights = TURNED_TILES.map(({ name, pace, weight, per }) => {
    let common = weight * (per ? rules[per] : 1);
    for (const tiles of [flow.tiles, type.tiles ?? {}]) {
      const key = Object.keys(tiles).find((start) => name.startsWith(start));
      if (key) common *= tiles[key];
    }
    if (name === 'straight') common *= STRAIGHTS / 10;
    // Never empty: the library can't do without a tile.
    return Math.max(pace === 'jump' || name === 'narrows' ? 0 : common, 1e-6);
  });
  const tiles = designTiles(cells, weights, random, { hasMainStraight: true });
  return (
    tiles && placeRoad(tiles, length, rules, random, { bend: type.bend, isStraight: true })?.path
  );
}

/** Two straights joined by two banked half circles. The front one can be bent, as in Daytona. */
function drawOval(length, random) {
  const radius = (length / (Math.PI * 2)) * lerp(0.62, 0.78, random());
  const straight = (length - Math.PI * 2 * radius) / 2;
  const nose = random() < 0.5 ? straight * 0.09 : 0;
  const points = [];
  const steps = Math.round(straight / SPACING);
  for (let i = 0; i < steps; i += 1) {
    const x = (i / steps - 0.5) * straight;
    points.push({ x, y: -radius - nose * (1 - ((2 * x) / straight) ** 2) });
  }
  const turn = Math.round((Math.PI * radius) / SPACING);
  for (let i = 0; i < turn; i += 1) {
    const angle = (i / turn - 0.5) * Math.PI;
    points.push({ x: straight / 2 + Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }
  for (let i = 0; i < steps; i += 1) points.push({ x: (0.5 - i / steps) * straight, y: radius });
  for (let i = 0; i < turn; i += 1) {
    const angle = (i / turn + 0.5) * Math.PI;
    points.push({ x: -straight / 2 + Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }
  // From the middle of the front straight.
  const middle = Math.round(steps / 2);
  const ordered = [...points.slice(middle), ...points.slice(0, middle)];
  const size = length / measureRoad(ordered);
  return buildRoad(
    ordered.map(({ x, y }) => ({ x: x * size, y: y * size })),
    length,
    { minRadius: 100, width: [15, 15] },
  ).path;
}

/** Everything around the road, or a text that says why it doesn't work. */
function finishCircuit(path, settings, random) {
  const { circuitType, type, flow, grade, theme, weather, timeOfDay, facilities, seed } = settings;
  const width = lerp(...type.width, random());
  const road = layRoad({
    points: path.filter((_, i) => i % 2 === 0).map(({ x, y }) => [x, y]),
    widthAt: () => width,
  });
  const { points, length } = road;
  const count = points.length;
  const step = length / count;
  points.forEach((point, i) => Object.assign(point, { i, at: i * step }));
  const pointAt = (at) => points[Math.round(wrapGap(at, length) / step) % count];

  const corners = findCorners(points, step, circuitType === 'oval' ? OVAL_RADIUS : CORNER_RADIUS);
  if (corners.length < (circuitType === 'oval' ? 2 : 4)) return 'There are too few corners.';
  const room = createRoom(points);
  const pits = placePits({ points, corners, length, width, grade, type, room });
  if (!pits) return 'There is no room for the pits.';
  const joker =
    circuitType === 'rallycross'
      ? placeJoker({ corners, pits, length, width, room, pointAt })
      : null;
  if (circuitType === 'rallycross' && !joker) return 'There is no room for the joker lap.';

  bankCorners(
    points,
    corners,
    circuitType === 'oval' ? lerp(18, type.bank, random()) : type.bank,
    step,
  );
  // With numbers of its own: the same seed gives the same road on flat land.
  const land = createRandom(seed * 37 + 11);
  const slope = type.slope * RELIEFS[settings.relief].slope;
  const relief = designHills({ points, pits, pointAt }, slope, land);
  const crossings = placeCrossings(
    { points, corners, pits, length, step, width, room },
    settings.crossings,
    land,
  );
  const reaches = measureRunoffs({ points, corners, type, pits, joker, crossings, step, length });
  const { outlines, boundaries, problem } = drawOutlines(points, reaches, room);
  if (problem) return problem;
  const footbridges = placeFootbridges({ pits, crossings, reaches, pointAt, length }, type, land);

  const strip = (from, to, near, far) => {
    const steps = Math.max(Math.round(wrapGap(to - from, length) / step), 1);
    const places = Array.from({ length: steps + 1 }, (_, i) => pointAt(from + i * step));
    const value = (edge, point) => (typeof edge === 'function' ? edge(point) : edge);
    return [
      ...places.map((point) => offset(point, value(near, point))),
      ...places.map((point) => offset(point, value(far, point))).reverse(),
    ].map(roundPoint);
  };

  const surfaces = [];
  const [inside, outside] = type.ground;
  if (outside !== 'grass') {
    for (const { from, to, turn } of corners) {
      const side = turn > 0 ? -1 : 1;
      const near = width / 2 + (circuitType === 'permanent' ? 3 : 0);
      // The barriers of bridges and tunnels can be closer than the stones.
      const edge = ({ i }) => side * Math.max(reaches[side < 0 ? 0 : 1][i] - 0.4, near + 0.3);
      addPieces(surfaces, outside, from - 10, wrapGap(to - from, length) + 50, (a, b) =>
        strip(a, b, side * near, edge),
      );
    }
  }
  if (inside !== 'grass') {
    addPieces(surfaces, inside, 0, length, (a, b) =>
      strip(
        a,
        b,
        ({ i }) => -reaches[0][i],
        ({ i }) => reaches[1][i],
      ),
    );
  }
  for (const { from, to, reach } of crossings) {
    addPieces(surfaces, 'asphalt', from - 3, to - from + 6, (a, b) => strip(a, b, -reach, reach));
  }
  const paving = circuitType === 'rallycross' ? paveRallycross(length, pits, random) : [];
  addPieces(surfaces, 'asphalt', 0, length, (a, b) => strip(a, b, -width / 2, width / 2));
  for (const { from, to } of paving) {
    addPieces(surfaces, 'dirt', from, to - from, (a, b) => strip(a, b, -width / 2, width / 2));
  }
  const laneAt = (lane) => (point) => lane.side * getLaneOffset(lane, point.at, length, width);
  addPieces(surfaces, 'asphalt', pits.entry, wrapGap(pits.exit - pits.entry, length), (a, b) =>
    strip(
      a,
      b,
      (point) => laneAt(pits)(point) - pits.side * Math.min(pits.width / 2, 3),
      (point) => laneAt(pits)(point) + pits.side * (pits.width - 3),
    ),
  );
  if (joker) {
    addPieces(surfaces, 'dirt', joker.entry, wrapGap(joker.exit - joker.entry, length), (a, b) =>
      strip(
        a,
        b,
        (point) => laneAt(joker)(point) - joker.width / 2,
        (point) => laneAt(joker)(point) + joker.width / 2,
      ),
    );
  }

  const kerbs = placeKerbs(corners, length, circuitType).filter(
    // None where cars leave or join the road.
    ({ from, to, side }) =>
      ![pits, joker].some(
        (lane) =>
          lane &&
          lane.side === side &&
          [lane.entry, lane.exit].some((at) => wrapGap(at + 40 - from, length) < to - from + 80),
      ),
  );
  for (const { from, to, side } of kerbs) {
    addPieces(surfaces, 'kerb', from, to - from, (a, b) =>
      strip(a, b, side * (width / 2 - 0.1), side * (width / 2 + KERB_WIDTH)),
    );
  }

  const structures = placeStructures(
    {
      ...{ points, pointAt, corners, reaches, pits, width, step, length, circuitType, facilities },
      ...{ room, crossings, footbridges },
    },
    random,
  );
  const reachAt = (point, side) => reaches[side < 0 ? 0 : 1][point.i];
  const masts = [];
  if (timeOfDay === 'night' || timeOfDay === 'dusk' || circuitType === 'oval') {
    const spacing = 58;
    for (let at = 0; at < length - spacing / 2; at += spacing) {
      if (crossings.some((crossing) => getDepthInside(crossing, at, length) > -5)) continue;
      const point = pointAt(at);
      const side = Math.round(at / spacing) % 2 ? 1 : -1;
      const reach = reachAt(point, side) + 1.5;
      const spot = offset(point, side * reach);
      if (structures.some((building) => isInStructure(spot, building, 2))) continue;
      masts.push({ ...roundPoint(spot), angle: toAngle(scale(point.right, -side)) });
    }
  }

  const lane = ({ side, ...rest }) => ({
    ...Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, round(value)])),
    side,
  });
  const { names } = THEMES[theme];
  const pick = (list) => list[Math.floor(random() * list.length)];
  const gates = clamp(Math.round(length / 350), 5, 18);
  return {
    name: `${pick(names)} ${pick(type.names)}`,
    type: 'circuit',
    circuitType,
    grade,
    seed,
    difficulty: grade === 3 ? 'easy' : flow.difficulty,
    weather,
    timeOfDay,
    theme,
    lapCount: settings.lapCount ?? Math.max(Math.round(11_000 / length), 2),
    /** km */
    length: round(length / 1000),
    corners: corners.filter(({ turn }) => Math.abs(turn) > NAMED_TURN).length,
    startLine: { ...roundPoint(points[0]), angle: toAngle(points[0].direction) },
    checkpoints: Array.from({ length: gates }, (_, i) => {
      const point = pointAt((length * (i + 1)) / (gates + 1));
      return { ...roundPoint(point), radius: round(getGateRadius(point, reaches)) };
    }),
    boundaries,
    centerline: points.map((point) => ({
      ...roundPoint(point),
      width: round(width),
      ...(point.bank && { bank: round(point.bank) }),
    })),
    segments: classifySegments(points, []),
    surfaces,
    pitLane: { ...lane(pits), boxes: PIT_BOXES },
    ...(joker && { jokerLap: lane(joker) }),
    drsZones: circuitType === 'rallycross' ? [] : placeDrs(corners, length),
    kerbs: kerbs.map(({ side, type: kind, ...rest }) => ({
      from: round(rest.from),
      to: round(rest.to),
      side,
      type: kind,
      width: KERB_WIDTH,
    })),
    barriers: [
      ...outlines.map((outline) => ({ type: type.barrier, isClosed: true, points: outline })),
      {
        type: 'wall',
        isClosed: false,
        points: strip(
          pits.entry + PITS.ramp + 12,
          pits.exit - PITS.ramp - 12,
          pits.side * (width / 2 + PITS.wall),
          pits.side * (width / 2 + PITS.wall),
        ).slice(
          0,
          Math.round(wrapGap(pits.exit - pits.entry - PITS.ramp * 2 - 24, length) / step) + 1,
        ),
      },
    ],
    structures,
    lighting: masts,
    ...(relief && { relief }),
    crossings,
    footbridges,
    cameraPositions: placeCameras({ corners, crossings, pointAt, reachAt, length }),
    objects: [],
    decorations: [],
  };
}

/** The barriers on both sides, and the outer one: { outlines, boundaries }, or { problem }. */
function drawOutlines(points, reaches, room) {
  const outlines = [-1, 1].map((side) => {
    const line = points.map((point) => {
      const reach = reaches[side < 0 ? 0 : 1][point.i];
      return { ...offset(point, side * reach), reach: Math.min(reach, 40) };
    });
    const free = line.filter((limit) =>
      room.every(limit, limit.reach, (point) => distance(limit, point) > limit.reach * 0.97 - 0.3),
    );
    return removeLoops(free).map(roundPoint);
  });
  if (outlines.some((outline) => outline.length < 12)) {
    return { problem: 'The barriers do not fit.' };
  }
  const isLeftOutside = signedArea(points) < 0;
  const boundaries = outlines[isLeftOutside ? 0 : 1];
  if (findSelfCrossing(boundaries) !== -1) return { problem: 'The limits cross each other.' };
  if (!points.every((point) => pointInPolygon(point, boundaries))) {
    return { problem: 'The limits are wrong.' };
  }
  return { outlines, boundaries };
}

/**
 * Cameras of the television, in the order of the lap: in the corners, on long straights, in the tunnels and
 * next to the bridges. `height` is over the road.
 */
function placeCameras({ corners, crossings, pointAt, reachAt, length }) {
  const cameras = corners.map(({ from, to, turn }) => ({
    at: wrapGap(from + wrapGap(to - from, length) / 2, length),
    side: turn > 0 ? -1 : 1,
    height: 5,
  }));
  for (const { kind, from, to, reach } of crossings) {
    if (kind === 'bridge') {
      cameras.push({ at: (from + to) / 2 + 12, side: 1, reach: reach + 26, height: 2.4 });
      continue;
    }
    for (const share of [0.2, 0.75]) {
      const at = from + (to - from) * share;
      cameras.push({ at, side: share < 0.5 ? 1 : -1, reach: reach - 1, height: 4.2 });
    }
  }
  cameras.sort((a, b) => a.at - b.at);
  const all = cameras.flatMap((camera, i) => {
    const next = cameras[(i + 1) % cameras.length];
    const gap = wrapGap(next.at - camera.at, length) || length;
    const more = Math.floor(gap / CAMERA_GAP);
    const between = Array.from({ length: more }, (_, k) => ({
      at: wrapGap(camera.at + (gap * (k + 1)) / (more + 1), length),
      side: (i + k) % 2 ? 1 : -1,
      height: 3.6,
    })).filter(({ at }) => crossings.every((one) => getDepthInside(one, at, length) < -10));
    return [camera, ...between];
  });
  return all.map(({ at, side, reach, height }) => {
    const point = pointAt(at);
    const spot = offset(point, side * (reach ?? reachAt(point, side) + 2));
    return { ...roundPoint(spot), height };
  });
}

/** Bridges for people over the road: [{ at, left, right }], with the distances to the barriers (m). */
function placeFootbridges({ pits, crossings, reaches, pointAt, length }, type, random) {
  const found = [];
  const first = pits.exit + 60;
  const room = pits.entry - 60 - first;
  for (let i = 0; i < type.footbridges; i += 1) {
    const start = random();
    for (let k = 0; k < 40; k += 1) {
      const at = first + ((start + k / 40) % 1) * room;
      const { i: index, curvature } = pointAt(at);
      const [left, right] = reaches.map((reach) => reach[index]);
      const isFar = crossings.every((one) => getDepthInside(one, at, length) < -80);
      const isAlone = found.every((other) => Math.abs(other.at - at) > 500);
      if (!isFar || !isAlone || left + right > 38 || Math.abs(curvature) > 1 / 400) continue;
      // The road of a track file is seen from above: its left is the left of the drivers.
      found.push({ at: round(at), left: round(left), right: round(right) });
      break;
    }
  }
  return found;
}

const scale = ({ x, y }, by) => ({ x: x * by, y: y * by });

/** Cars in the pits go through the gates too. */
const getGateRadius = ({ i }, [left, right]) => Math.min(Math.max(left[i], right[i], 12), 26);

/** Cuts a long strip into short ones: what is under a car is then found sooner. */
function addPieces(surfaces, type, from, length, getPolygon) {
  const size = SPACING * 10;
  const pieces = Math.max(Math.round(length / size), 1);
  for (let i = 0; i < pieces; i += 1) {
    const [a, b] = [i, i + 1].map((k) => from + (k / pieces) * length);
    surfaces.push({ type, polygon: getPolygon(a, b) });
  }
}

/** Where the road turns: [{ from, to, turn, radius }], in metres from the start. Positive to the right. */
function findCorners(points, step, largest) {
  const count = points.length;
  const at = (i) => points[((i % count) + count) % count].curvature;
  const isCorner = (i) => Math.abs(at(i)) > 1 / largest;
  const corners = [];
  for (let i = 0; i < count; i += 1) {
    if (!isCorner(i) || (isCorner(i - 1) && at(i) * at(i - 1) > 0)) continue;
    let end = i;
    let turn = 0;
    let tightest = 0;
    while (end < i + count && isCorner(end) && at(end) * at(i) > 0) {
      turn += at(end) * step;
      tightest = Math.max(tightest, Math.abs(at(end)));
      end += 1;
    }
    if (Math.abs(turn) < MIN_TURN) continue;
    corners.push({ from: i * step, to: end * step, turn, radius: 1 / tightest });
  }
  return corners;
}

/** Finds the road around a place. */
function createRoom(points) {
  const grid = new SpatialGrid(40);
  points.forEach((point) => grid.add(point));
  return {
    every(spot, reach, test) {
      for (const point of grid.near(spot, reach)) if (!test(point)) return false;
      return true;
    },
  };
}

/** Whether there is nothing but this part of the road up to a distance on one side of it. */
function isFree({ points, room, from, to, side, reach, length }) {
  const step = length / points.length;
  const count = points.length;
  for (let at = from; at <= to; at += 18) {
    const point = points[((Math.round(at / step) % count) + count) % count];
    const spot = offset(point, side * reach);
    const isAlone = room.every(spot, reach - 8, (other) => distance(spot, other) > reach - 8);
    if (!isAlone) return false;
  }
  return true;
}

/** The pit lane, along the main straight, on the side where there is room. */
function placePits({ points, length, width, grade, type, room, corners }) {
  const boxes = PIT_BOXES * type.boxes;
  // Most of it is before the line, as cars stop in front of the start.
  const from = -boxes * 0.62;
  const entry = from - PITS.ramp - 24;
  const exit = from + boxes + PITS.ramp + 24;
  // The straight has to be long enough, or almost.
  const isBent = corners.some(({ from: start, to }) => {
    const middle = (start + to) / 2;
    const gap = middle > length / 2 ? middle - length : middle;
    return gap > entry + 25 && gap < exit - 25;
  });
  if (isBent && type !== CIRCUIT_TYPES.oval) return null;
  const reach = width / 2 + PITS.end + 8;
  // Inside of the loop if possible.
  const inside = signedArea(points) > 0 ? -1 : 1;
  const side = [inside, -inside].find((value) =>
    isFree({ points, room, from: entry, to: exit, side: value, reach, length }),
  );
  if (!side) return null;
  return {
    side,
    entry: wrapGap(entry, length),
    exit,
    ramp: PITS.ramp,
    offset: width / 2 + PITS.lane,
    boxOffset: width / 2 + PITS.box,
    boxFrom: wrapGap(from, length),
    boxGap: type.boxes,
    garages: width / 2 + PITS.garages,
    end: width / 2 + PITS.end,
    width: PITS.width,
    speedLimit: PIT_SPEED[grade],
  };
}

/** Distance from the middle of the road to that of a lane next to it, at a place along the lap. */
export function getLaneOffset({ entry, exit, ramp, offset: full }, at, length, width) {
  const into = wrapGap(at - entry, length);
  const size = wrapGap(exit - entry, length);
  const start = width / 2 - 3;
  if (into > size) return start;
  return lerp(start, full, smoothstep(Math.min(into, size - into), 0, ramp));
}

/** A longer way around a corner, that each driver takes once per race. */
function placeJoker({ corners, pits, length, width, room, pointAt }) {
  const candidates = [...corners].sort((a, b) => Math.abs(b.turn) - Math.abs(a.turn));
  for (const { from, to, turn } of candidates) {
    const side = turn > 0 ? -1 : 1;
    const [entry, exit] = [from - 26, to + 26];
    const offsetFrom = width / 2 + JOKER.offset - 6;
    const isAway = [entry, exit].every((at) => {
      const gap = wrapGap(at - pits.entry, length);
      return gap > wrapGap(pits.exit - pits.entry, length) + 20 && gap < length - 20;
    });
    if (!isAway || Math.abs(turn) < 1.1 || entry < 20 || exit > length - 20) continue;
    let hasRoom = true;
    for (let at = entry; at <= exit; at += 12) {
      const spot = offset(pointAt(at), side * (offsetFrom + 14));
      hasRoom &&= room.every(spot, 14, (other) => distance(spot, other) > offsetFrom + 5);
    }
    if (!hasRoom) continue;
    return {
      side,
      entry,
      exit,
      ramp: JOKER.ramp,
      offset: offsetFrom,
      width: JOKER.width,
    };
  }
  return null;
}

/** Leans the road into its corners: `bank` is in degrees, positive when the left side is higher. */
function bankCorners(points, corners, steepest, step) {
  const count = points.length;
  const banks = new Float32Array(count);
  if (steepest > 0) {
    for (const { from, to, turn, radius } of corners) {
      // Slow corners stay flat.
      const angle = steepest > 10 ? steepest : steepest * smoothstep(radius, 30, 90);
      for (let i = Math.floor(from / step); i <= Math.ceil(to / step); i += 1) {
        banks[i % count] = Math.sign(turn) * angle;
      }
    }
  }
  // Cars need a moment to lean.
  const reach = Math.round((steepest > 10 ? 72 : 30) / step);
  points.forEach((point, i) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k += 1) sum += banks[(i + k + count) % count];
    point.bank = Math.abs(sum) < 0.01 ? 0 : sum / (reach * 2 + 1);
  });
}

/** Distance from the middle of the road to the barriers, on the left and on the right of each point. */
function measureRunoffs({ points, corners, type, pits, joker, crossings, step, length }) {
  const count = points.length;
  const [near, far] = type.runoff;
  const reaches = [-1, 1].map((side) => {
    const wanted = points.map(({ width }) => width / 2 + near);
    for (const { from, to, turn } of corners) {
      if ((turn > 0 ? -1 : 1) !== side) continue;
      for (let i = Math.floor((from - 5) / step); i <= Math.ceil((to + 45) / step); i += 1) {
        const point = points[(i + count) % count];
        wanted[point.i] = point.width / 2 + far;
      }
    }
    for (const [lane, reach] of [
      [pits, pits.garages],
      [joker, joker && joker.offset + joker.width / 2 + 3],
    ]) {
      if (lane?.side !== side) continue;
      const size = wrapGap(lane.exit - lane.entry, length);
      for (let at = -12; at <= size + 12; at += step) {
        const i = Math.round(wrapGap(lane.entry + at, length) / step) % count;
        const own = getLaneOffset(lane, points[i].at, length, points[i].width);
        const share = smoothstep(own, points[i].width / 2 - 3, lane.offset);
        wanted[i] = Math.max(
          lerp(points[i].width / 2 + near, reach, share),
          own + 5,
          lane === pits ? 0 : wanted[i],
        );
      }
    }
    for (const crossing of crossings) {
      points.forEach(({ i, at }) => {
        const inside = getDepthInside(crossing, at, length);
        wanted[i] = lerp(wanted[i], crossing.reach, smoothstep(inside, -TAPER, -26));
      });
    }
    return wanted;
  });
  // Without steps, which cars could hit head-on. The walls of a street follow it closely.
  const reach = near < 2 ? 1 : 4;
  return reaches.map((wanted) =>
    wanted.map((_, i) => {
      let sum = 0;
      for (let k = -reach; k <= reach; k += 1) sum += wanted[(i + k + count) % count];
      return sum / (reach * 2 + 1);
    }),
  );
}

/** Red and white stones: on the inside of corners, and on the outside where cars come out. */
function placeKerbs(corners, length, circuitType) {
  if (circuitType === 'oval') return [];
  return corners.flatMap(({ from, to, turn, radius }) => {
    const inside = turn > 0 ? 1 : -1;
    const size = to - from;
    const middle = from + size * 0.2;
    const isTight = radius < SAUSAGE_RADIUS && circuitType !== 'street';
    return [
      { from: middle, to: to - size * 0.12, side: inside, type: isTight ? 'sausage' : 'flat' },
      { from: from + size * 0.62, to: to + 34, side: -inside, type: 'flat' },
      { from: from - 24, to: from + size * 0.12, side: -inside, type: 'flat' },
    ];
  });
}

/** Stretches of dirt, away from the grid and the pits. */
function paveRallycross(length, pits, random) {
  const start = pits.exit + 20;
  const end = pits.entry - 20;
  const size = (length * DIRT_SHARE) / 2;
  const free = end - start - size * 2;
  const gap = free * lerp(0.25, 0.4, random());
  const first = start + gap;
  const second = first + size + gap;
  return [
    { from: first, to: first + size },
    { from: second, to: Math.min(second + size, end) },
  ];
}

/** Places to open the rear wing: [{ detection, start, end }] on the longest straights. */
function placeDrs(corners, length) {
  const straights = corners.map((corner, i) => {
    const next = corners[(i + 1) % corners.length];
    const size = wrapGap(next.from - corner.to, length);
    return { from: corner.to, size };
  });
  return straights
    .filter(({ size }) => size > DRS.length)
    .sort((a, b) => b.size - a.size)
    .slice(0, DRS.most)
    .map(({ from, size }) => ({
      detection: round(wrapGap(from - DRS.detection, length)),
      start: round(wrapGap(from + DRS.after, length)),
      end: round(wrapGap(from + size - 25, length)),
    }))
    .sort((a, b) => a.start - b.start);
}

/** Corners of a building, which is `width` along the road and `depth` away from it. */
export const getStructureCorners = ({ x, y, angle, width, depth }) => {
  const turn = (angle * Math.PI) / 180;
  const front = { x: Math.sin(turn), y: Math.cos(turn) };
  const right = { x: front.y, y: -front.x };
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => ({
    x: x + (right.x * a * width + front.x * b * depth) / 2,
    y: y + (right.y * a * width + front.y * b * depth) / 2,
  }));
};

/** Whether a place is inside of a building, or closer than `margin` to it. */
export function isInStructure({ x, y }, { x: left, y: top, angle, width, depth }, margin = 0) {
  const turn = (angle * Math.PI) / 180;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const [dx, dy] = [x - left, y - top];
  const across = Math.abs(dx * cos - dy * sin);
  const along = Math.abs(dx * sin + dy * cos);
  return across < width / 2 + margin && along < depth / 2 + margin;
}

/**
 * Buildings, with their front towards the road: [{ kind, x, y, angle, width, depth, height }]. `angle` is
 * where the front looks.
 */
function placeStructures(circuit, random) {
  const { pointAt, corners, reaches, pits, step, length, circuitType, facilities } = circuit;
  const { room, crossings, footbridges } = circuit;
  const structures = [];
  /** Nothing stands on the slopes of a bridge or tunnel. Houses are over the tunnels of a city. */
  const isTaken = (kind, at, width) =>
    crossings.some((crossing) => {
      const margin = crossing.kind === 'gallery' && kind === 'house' ? -1e6 : 8 + width / 2;
      return getDepthInside(crossing, at, length) > -margin;
    }) || footbridges.some((bridge) => Math.abs(bridge.at - wrapGap(at, length)) < 6 + width / 2);
  const add = (kind, at, side, gap, size) => {
    if (isTaken(kind, at, size.width)) return false;
    const point = pointAt(at);
    const from = gap + size.depth / 2;
    const spot = offset(point, side * from);
    const structure = {
      kind,
      ...roundPoint(spot),
      angle: toAngle(scale(point.right, -side)),
      ...size,
    };
    // Not on the road, nor on another building.
    const outline = [...getStructureCorners(structure), spot];
    const isClear = outline.every((corner) =>
      room.every(corner, 26, (other) => {
        const own = reaches[0][other.i] + reaches[1][other.i];
        return distance(corner, other) > Math.min(own / 2 + 1, gap - 0.5, 24);
      }),
    );
    const isAlone = outline.every((corner) =>
      structures.every((other) => !isInStructure(corner, other, 2)),
    );
    if (isClear && isAlone) structures.push(structure);
    return isClear && isAlone;
  };

  const boxes = PIT_BOXES * pits.boxGap;
  const middle = pits.boxFrom + boxes / 2;
  add('pits', middle, pits.side, pits.garages, { width: boxes, depth: 13, height: 8.5 });

  const { stands, buildings } = FACILITIES[facilities];
  const reachAt = (at, side) => reaches[side < 0 ? 0 : 1][pointAt(at).i];
  const size = { width: 42, depth: 13, height: 9 };
  // In front of the pits first, then on the outside of the corners.
  let left = stands;
  for (const at of [0, 46, -46, 92, -92].slice(0, Math.ceil(stands / 2))) {
    if (add('stand', at, -pits.side, reachAt(at, -pits.side) + 1.5, size)) left -= 1;
  }
  const order = corners.map((corner) => ({ corner, order: random() }));
  for (const { corner } of order.sort((a, b) => a.order - b.order)) {
    if (left <= 0) break;
    const side = corner.turn > 0 ? -1 : 1;
    const at = corner.to + 20;
    if (add('stand', at, side, reachAt(at, side) + 1.5, { ...size, width: 32 })) left -= 1;
  }
  const places = { medical: [22, 9, 5], media: [26, 11, 10], tower: [8, 8, 22] };
  buildings.forEach((kind, i) => {
    const [width, depth, height] = places[kind];
    const at = middle + (i % 2 ? 1 : -1) * (boxes / 2 + 20 + (i > 1 ? 24 : 0));
    add(kind, at, pits.side, reachAt(at, pits.side) + 2, { width, depth, height });
  });

  if (circuitType === 'street') {
    for (let at = 0; at < length; at += step * 3) {
      for (const side of [-1, 1]) {
        const width = lerp(14, 26, random());
        const depth = lerp(10, 15, random());
        const height = lerp(9, 30, random() ** 1.6);
        add('house', at, side, reachAt(at, side) + 2.4, { width, depth, height });
      }
    }
  }
  return structures.map((structure) => ({
    ...structure,
    ...Object.fromEntries(['width', 'depth', 'height'].map((key) => [key, round(structure[key])])),
  }));
}
