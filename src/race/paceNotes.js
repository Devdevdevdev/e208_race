import { wrapAngle } from '@/utils/math.js';

/** Metres between the points where the road is looked at, and over which its curve is measured. */
const SPACING = 3;
const CURVE_REACH = 9;

/** A corner is where the road is tighter than this radius (m), for more than this angle (radians). */
const CORNER_RADIUS = 140;
const MIN_TURN = 0.26;
/** Two parts of a corner this close are the same corner (m). */
const CORNER_GAP = 9;

/** Radius in metres under which a corner gets each grade: 1 is the slowest, 6 almost straight. */
const GRADES = [15, 24, 36, 54, 80];
const HAIRPIN = { turn: 2.3, radius: 20 };
/** Longer corners than this (m) are worth telling, if they turn this much. */
const LONG = { length: 75, turn: 1.2 };
/** The end of a corner has to be this much tighter or wider than its start. */
const CHANGE = 1.45;

/** What comes this soon after is said in the same breath (m), up to this many corners and words. */
const LINK_GAP = 28;
const MAX_LINKED = 2;
const MAX_WORDS = 9;
/** Straights longer than this are told, in metres, rounded to a multiple of 10 or 50. */
const MIN_STRAIGHT = 60;
/** A jump lower than this is a crest (m). */
const JUMP_HEIGHT = 0.9;
/** Shorter pieces of another surface are not told (m). They have to be longer if they grip better. */
const MIN_SURFACE = 35;
const MIN_BETTER_SURFACE = 90;
const MIN_WATER = 3;

const getGrade = (radius) => {
  const index = GRADES.findIndex((limit) => radius < limit);
  return index < 0 ? GRADES.length + 1 : index + 1;
};

const countWords = (text) => text.split(' ').length;

const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

/**
 * What a co-driver reads to the driver: [{ distance, text }], in order. `distance` is where the first
 * thing announced begins, in metres from the start. For instance "Left 3, tightens over crest".
 */
export function createPaceNotes(course, track) {
  const road = measureRoad(course, track);
  const jumps = track.jumps.map((jump) => ({
    distance: course.locate(jump.position).distance,
    name: jump.height < JUMP_HEIGHT ? 'crest' : 'jump',
  }));
  const corners = findCorners(road);
  const events = [
    ...corners.map((corner) => describeCorner(corner, jumps, road)),
    // Those that are not part of a corner.
    ...jumps
      .filter(({ distance }) => !corners.some((corner) => isWithin(corner, distance, road.length)))
      .map(({ distance, name }) => ({ from: distance, to: distance, text: name })),
    ...findSurfaces(road),
  ].sort((a, b) => a.from - b.from);
  return link(events, road.length);
}

/** The road every SPACING metres: its curve (1/m, positive to the left) and its surface. */
function measureRoad(course, track) {
  const count = Math.round(course.length / SPACING);
  const spacing = course.length / count;
  const places = Array.from({ length: count }, (_, i) => course.at(i * spacing).position);
  const reach = Math.round(CURVE_REACH / spacing);
  const at = (i) => places[(i + count) % count];
  const headingTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const curves = places.map((place, i) => {
    const before = headingTo(at(i - reach), place);
    const after = headingTo(place, at(i + reach));
    return wrapAngle(after - before) / (reach * spacing);
  });
  const surfaces = places.map((place) => track.surfaceAt(place));
  return { count, spacing, length: course.length, curves, surfaces };
}

function findCorners({ count, spacing, curves }) {
  const signAt = (i) => {
    const curve = curves[i % count];
    return Math.abs(curve) > 1 / CORNER_RADIUS ? Math.sign(curve) : 0;
  };
  // Start on a straight, so that no corner is cut in two by the start line.
  const first = Math.max(
    curves.findIndex((_, i) => signAt(i) === 0),
    0,
  );
  const parts = [];
  for (let i = first; i < first + count; i += 1) {
    const sign = signAt(i);
    if (sign === 0) continue;
    const last = parts.at(-1);
    const isSame = last?.sign === sign && (i - last.to) * spacing <= CORNER_GAP;
    if (isSame) last.to = i;
    else parts.push({ sign, from: i, to: i });
  }
  return parts
    .map(({ sign, from, to }) => {
      const bends = [];
      for (let i = from; i <= to; i += 1) bends.push(Math.abs(curves[i % count]));
      const turn = bends.reduce((sum, bend) => sum + bend * spacing, 0);
      return {
        side: sign > 0 ? 'left' : 'right',
        from: from * spacing,
        to: to * spacing,
        bends,
        turn,
      };
    })
    .filter(({ turn }) => turn > MIN_TURN);
}

/** Is a distance between the start and the end of a corner? Both may be past the end of the lap. */
const isWithin = ({ from, to }, distance, length, margin = 12) =>
  [distance, distance + length].some((place) => place > from - margin && place < to + 4);

function describeCorner({ side, from, to, bends, turn }, jumps, { length }) {
  const radius = 1 / Math.max(...bends);
  const isHairpin = turn > HAIRPIN.turn && radius < HAIRPIN.radius;
  let text = isHairpin ? `hairpin ${side}` : `${side} ${getGrade(radius)}`;
  if (!isHairpin && to - from > LONG.length && turn > LONG.turn) text += ' long';

  const jump = jumps.find(({ distance }) => isWithin({ from, to }, distance, length));
  const change = getChange(bends);
  if (change || jump) {
    const crest = jump && `over ${jump.name}`;
    text += `, ${[change, crest].filter(Boolean).join(' ')}`;
  }
  return { from: from % length, to: (from % length) + (to - from), text, isCorner: true };
}

/** Compares the tightest point of both halves of a corner. */
function getChange(bends) {
  if (bends.length < 8) return null;
  const half = Math.floor(bends.length / 2);
  // Every corner is wide at both ends: they tell nothing.
  const start = Math.max(...bends.slice(0, half));
  const end = Math.max(...bends.slice(-half));
  if (end > start * CHANGE) return 'tightens';
  return start > end * CHANGE ? 'opens' : null;
}

/** Where the road changes to another surface, and puddles. */
function findSurfaces({ count, spacing, length, surfaces }) {
  const isWater = ({ name }) => name === 'water';
  const describe = (pieces, getText) =>
    pieces.map((piece) => ({ from: piece.from, to: piece.from, text: getText(piece) }));
  const puddles = split(surfaces, (a, b) => isWater(a) === isWater(b))
    .filter(({ surface, size }) => isWater(surface) && size * spacing >= MIN_WATER)
    .map(({ from }) => ({ from: (from * spacing) % length }));

  // The same road without its puddles.
  const dry = [...surfaces];
  for (let i = 0; i < count * 2; i += 1) {
    if (isWater(dry[i % count])) dry[i % count] = dry.at((i % count) - 1);
  }
  const pieces = split(dry, (a, b) => a === b).filter(({ surface, size }, i, all) => {
    const isBetter = surface.grip > all.at(i - 1).surface.grip;
    return size * spacing >= (isBetter ? MIN_BETTER_SURFACE : MIN_SURFACE);
  });
  const changes = pieces
    .filter(({ surface }, i) => surface !== pieces.at(i - 1).surface)
    .map(({ surface, from }) => ({ surface, from: (from * spacing) % length }));
  return [
    ...describe(puddles, () => 'caution, water'),
    ...describe(changes, ({ surface }) => `onto ${surface.name}`),
  ];
}

/** Cuts a loop into pieces of similar things: [{ surface, from, size }]. Empty if all are similar. */
function split(items, isSimilar) {
  const { length } = items;
  const first = items.findIndex((item, i) => !isSimilar(item, items.at(i - 1)));
  if (first < 0) return [];
  const pieces = [];
  for (let i = first; i < first + length; i += 1) {
    const item = items[i % length];
    const last = pieces.at(-1);
    if (last && isSimilar(last.surface, item)) last.size += 1;
    else pieces.push({ surface: item, from: i, size: 1 });
  }
  return pieces;
}

/** Groups what comes in quick succession, and adds the length of straights. */
function link(events, length) {
  const notes = [];
  let end = -Infinity;
  let corners = 0;
  events.forEach((event, i) => {
    const last = notes.at(-1);
    const isLinked =
      last &&
      event.from - end < LINK_GAP &&
      corners + (event.isCorner ? 1 : 0) <= MAX_LINKED &&
      countWords(last.text) + countWords(event.text) < MAX_WORDS;
    if (isLinked) {
      const isSurface = event.text.startsWith('onto');
      last.text += `${isSurface ? '' : ' into'} ${event.text}`;
      corners += event.isCorner ? 1 : 0;
    } else {
      notes.push({ distance: event.from, text: event.text });
      corners = event.isCorner ? 1 : 0;
    }
    end = Math.max(isLinked ? end : 0, event.to);
    const next = events[i + 1]?.from ?? events[0].from + length;
    const straight = next - end;
    if (straight >= MIN_STRAIGHT) {
      const step = straight < 100 ? 10 : 50;
      notes.at(-1).text += `, ${Math.floor(straight / step) * step}`;
    }
  });
  return notes.map(({ distance, text }) => ({ distance, text: capitalize(text) }));
}
