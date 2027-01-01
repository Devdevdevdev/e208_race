import { distance } from '../utils/geometry.js';

export const SEGMENT_TYPES = [
  'straight',
  'gentle_curve',
  'sharp_curve',
  'hairpin',
  'chicane',
  'jump',
];

/** Radii in metres: anything wider is straight; anything tighter is sharp. */
const STRAIGHT_RADIUS = 160;
const SHARP_RADIUS = 45;
/** Turns smaller than this are ignored. */
const MIN_TURN = Math.PI / 20;
/** A hairpin turns back on itself, in a small space. */
const HAIRPIN = { minTurn: Math.PI * 0.72, maxAverageRadius: 50 };
/** A chicane is made of short opposite turns that follow each other closely. */
const CHICANE = { minTurn: Math.PI / 14, maxTurn: Math.PI * 0.55, maxLength: 90, maxGap: 25 };

/**
 * Splits a road into { type, from, to }, where `from` and `to` are indexes in the centerline and
 * `to` is not included. `points` need a `curvature` (1 / radius, positive to the right), and
 * `jumps` a middle `index` and a `length`.
 */
export function classifySegments(points, jumps = []) {
  const spacing = distance(points[0], points[1]);
  const directions = points.map(({ curvature }) =>
    Math.abs(curvature) < 1 / STRAIGHT_RADIUS ? 0 : Math.sign(curvature),
  );

  // Pieces that keep turning the same way.
  let pieces = [];
  directions.forEach((direction, i) => {
    const last = pieces.at(-1);
    if (last?.direction === direction) last.to = i + 1;
    else pieces.push({ direction, from: i, to: i + 1 });
  });
  for (const piece of pieces) {
    const curvatures = points.slice(piece.from, piece.to).map(({ curvature }) => curvature);
    piece.turn = Math.abs(curvatures.reduce((sum, value) => sum + value, 0) * spacing);
    piece.radius = 1 / Math.max(...curvatures.map(Math.abs), 1e-6);
    piece.averageRadius = ((piece.to - piece.from) * spacing) / piece.turn;
    piece.type = getType(piece);
  }

  pieces = joinStraights(pieces);
  pieces = joinChicanes(pieces, spacing);
  for (const jump of jumps) pieces = insertJump(pieces, jump, spacing, points.length);
  return pieces.map(({ type, from, to }) => ({ type, from, to }));
}

const getType = ({ direction, turn, radius, averageRadius }) => {
  if (direction === 0 || turn < MIN_TURN) return 'straight';
  if (radius >= SHARP_RADIUS) return 'gentle_curve';
  const isHairpin = turn > HAIRPIN.minTurn && averageRadius < HAIRPIN.maxAverageRadius;
  return isHairpin ? 'hairpin' : 'sharp_curve';
};

const joinStraights = (pieces) => {
  const result = [];
  for (const piece of pieces) {
    const last = result.at(-1);
    if (piece.type === 'straight' && last?.type === 'straight') last.to = piece.to;
    else result.push(piece);
  }
  return result;
};

const joinChicanes = (pieces, spacing) => {
  const lengthOf = ({ from, to }) => (to - from) * spacing;
  const canJoin = (piece) =>
    piece !== undefined &&
    piece.type !== 'straight' &&
    piece.turn > CHICANE.minTurn &&
    piece.turn < CHICANE.maxTurn &&
    lengthOf(piece) < CHICANE.maxLength;

  const result = [];
  for (let i = 0; i < pieces.length; i += 1) {
    let last = i;
    while (canJoin(pieces[last])) {
      const isGap =
        pieces[last + 1]?.type === 'straight' && lengthOf(pieces[last + 1]) < CHICANE.maxGap;
      const next = last + (isGap ? 2 : 1);
      if (!canJoin(pieces[next]) || pieces[next].direction === pieces[last].direction) break;
      last = next;
    }
    if (last > i) result.push({ type: 'chicane', from: pieces[i].from, to: pieces[last].to });
    else result.push(pieces[i]);
    i = last;
  }
  return result;
};

/** Cuts the piece of road that has the jump in two, and puts the jump in between. */
const insertJump = (pieces, { index, length }, spacing, count) => {
  const half = Math.ceil(length / 2 / spacing);
  const from = Math.max(index - half, 0);
  const to = Math.min(index + half, count);
  return pieces
    .flatMap((piece) => [
      { ...piece, to: Math.min(piece.to, from) },
      { ...piece, from: Math.max(piece.from, to) },
    ])
    .concat({ type: 'jump', from, to })
    .filter((piece) => piece.to > piece.from)
    .sort((a, b) => a.from - b.from);
};
