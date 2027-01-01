// Works without Vite too, e.g. in a Node script: no "@" imports here.
import { distance } from '../utils/geometry.js';
import { clamp, lerp, smoothstep } from '../utils/math.js';
import { offset, round } from './TrackGenerator.js';

/** Hills and hollows: how many for each square kilometre, how wide (m), and how many at least. */
const HILLS = { density: 7, radius: [130, 270], least: 5 };
/** The land is flat up to this distance from the straight with the pits, and free from the other (m). */
const FLAT = { from: 58, to: 330 };
/** Most metres between the lowest and the highest part of a lap. */
const MAX_CLIMB = 34;

/**
 * Bridges and tunnels: length (m), room between the road and the walls (m), and by how much the land goes
 * down under the bridge, or up over the tunnel (m). Those of a city have no hill: buildings are over them.
 */
const CROSSINGS = {
  bridge: { length: [58, 76], verge: 1.5, rise: -8 },
  tunnel: { length: [110, 170], verge: 1.5, rise: 8.6 },
  gallery: { length: [120, 210], verge: 1.1, rise: 0 },
};
/** Metres over which the barriers come closer before them. */
export const TAPER = 74;
/** The land is changed up to this distance from the middle of the road (m). */
export const LAND_REACH = 40;
/** They are straight, or almost: they turn by less than this (radians). */
const MOST_TURN = 0.07;
/** Between two of them, and room for the cars after a corner (m). */
const APART = 260;
const AFTER_CORNER = 24;
/** Height of the ceiling of the tunnels (m). */
export const CEILING = 5.9;

const wrapGap = (gap, length) => ((gap % length) + length) % length;

/**
 * The shape of the land of a circuit: { flat, hills }, see readRelief(). It is flat along the pits. The
 * steepest slope of the road is `steepest`, as a share: 0.07 is 7%.
 */
export function designHills({ points, pits, pointAt }, steepest, random) {
  if (!steepest) return null;
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, right] = [Math.min(...xs) - 60, Math.max(...xs) + 60];
  const [bottom, top] = [Math.min(...ys) - 60, Math.max(...ys) + 60];
  const area = ((right - left) * (top - bottom)) / 1e6;
  const count = Math.max(Math.round(area * HILLS.density), HILLS.least);
  const hills = Array.from({ length: count }, (_, i) => ({
    x: round(lerp(left, right, random())),
    y: round(lerp(bottom, top, random())),
    radius: round(lerp(...HILLS.radius, random())),
    // One goes up, the next one goes down.
    height: (i % 2 ? -1 : 1) * lerp(0.5, 1, random()),
  }));
  const place = (at) => {
    const { x, y } = pointAt(at);
    return { x: round(x), y: round(y) };
  };
  const flat = { from: place(pits.entry), to: place(pits.exit) };

  // As steep as asked where it is the steepest.
  const height = readRelief({ flat, hills });
  let slope = 0;
  let [low, high] = [Infinity, -Infinity];
  for (const { x, y } of points) {
    const here = height(x, y);
    slope = Math.max(slope, Math.hypot(height(x + 1, y) - here, height(x, y + 1) - here));
    low = Math.min(low, here);
    high = Math.max(high, here);
  }
  const scale = Math.min(steepest / slope, MAX_CLIMB / (high - low));
  return { flat, hills: hills.map((hill) => ({ ...hill, height: round(hill.height * scale) })) };
}

/** Gives a function that tells the height of the land at a place of the map. Far away, it is 0. */
export function readRelief({ flat: { from, to }, hills }) {
  const list = hills.map(({ x, y, radius, height }) => ({ x, y, height, size: 1 / radius ** 2 }));
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const size = dx * dx + dy * dy;
  return (x, y) => {
    const share = clamp(((x - from.x) * dx + (y - from.y) * dy) / size, 0, 1);
    const gap = Math.hypot(x - from.x - dx * share, y - from.y - dy * share);
    if (gap <= FLAT.from) return 0;
    let height = 0;
    for (const hill of list) {
      const far = ((x - hill.x) ** 2 + (y - hill.y) ** 2) * hill.size;
      if (far < 12) height += hill.height * Math.exp(-far);
    }
    return height * smoothstep(gap, FLAT.from, FLAT.to);
  };
}

/**
 * Finds places for bridges and tunnels: [{ kind, from, to, reach, rise }], where `reach` is the distance
 * from the middle of the road to the walls. `kinds` lists the wanted ones.
 */
export function placeCrossings(circuit, kinds, random) {
  const { points, corners, pits, length, step, width, room } = circuit;
  const count = points.length;
  const found = [];
  const isBusy = (from, to) =>
    corners.some(({ from: start, to: end }) => {
      const gap = wrapGap(start - from, length);
      const isInside = gap < to - from + 6 || wrapGap(from - start, length) < end - start;
      return isInside || wrapGap(from - end, length) < AFTER_CORNER;
    });
  for (const kind of kinds) {
    const { length: sizes, verge, rise } = CROSSINGS[kind];
    const reach = width / 2 + verge;
    const start = Math.floor(random() * count);
    const wanted = lerp(...sizes, random());
    // Shorter ones if there is no room.
    for (const size of [wanted, sizes[0]]) {
      let place = null;
      for (let k = 0; k < count && !place; k += 2) {
        const from = ((start + k) % count) * step;
        const to = from + size;
        const margin = kind === 'gallery' ? 12 : 48;
        // Away from the pits, from the start line and from the others.
        if (from < pits.exit + 70 || to > pits.entry - 70) continue;
        if (found.some((other) => from < other.to + APART && to > other.from - APART)) continue;
        if (kind !== 'gallery' && isBusy(from, to)) continue;
        let [turn, sharpest] = [0, 0];
        for (let at = from - 8; at < to + 8; at += step) {
          const bend = points[Math.round(at / step) % count].curvature * step;
          turn += bend;
          sharpest = Math.max(sharpest, Math.abs(turn));
        }
        if (sharpest > MOST_TURN) continue;
        // No other part of the road where the land changes.
        let isAlone = true;
        for (let at = from; at <= to && isAlone; at += 15) {
          const point = points[Math.round(at / step) % count];
          isAlone = [-1, 1].every((side) => {
            const spot = offset(point, side * margin);
            return room.every(spot, margin - 6, (other) => distance(spot, other) > margin - 6);
          });
        }
        if (isAlone) place = { kind, from: round(from), to: round(to), reach: round(reach), rise };
      }
      if (!place) continue;
      found.push(place);
      break;
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

/** How far a place is from the ends of a bridge or tunnel: positive inside of it (m). */
export function getDepthInside({ from, to }, at, length) {
  const middle = (from + to) / 2;
  let gap = wrapGap(at - middle, length);
  if (gap > length / 2) gap -= length;
  return (to - from) / 2 - Math.abs(gap);
}

/**
 * How much higher the land is around a bridge or tunnel than the road: `inside` comes from
 * getDepthInside(), and `side` is the distance from the middle of the road (m).
 */
export function getLandRise({ kind, reach, rise }, inside, side) {
  const across = Math.abs(side);
  if (rise === 0 || inside <= 0 || across >= LAND_REACH) return 0;
  if (kind === 'bridge') {
    const bank = 1 - smoothstep(across, reach + 15, LAND_REACH);
    return rise * smoothstep(inside, 2, 15) * bank;
  }
  // Steep behind the front of the tunnel, and then down to the trees.
  return rise * smoothstep(inside, 0, 13) * (1 - smoothstep(across, reach + 2, LAND_REACH));
}
