import { CEILING, getDepthInside, getLandRise, readRelief } from '@/tracks/CircuitRelief.js';
import { getLaneOffset, isInStructure } from '@/tracks/CircuitGenerator.js';
import { toMap, toWorld } from '@/tracks/trackFormat.js';
import { clamp, degToRad, lerp, smoothstep } from '@/utils/math.js';
import { SpatialGrid } from '@/utils/SpatialGrid.js';

/** Metres over which the ground comes back down behind the high side of a banked corner. */
const SHOULDER = 14;
/** Places further from the road than this are flat (m). */
const REACH = 42;
/** Trees stay this far from the barriers and from the buildings (m). */
const TREE_GAP = 5;

/**
 * What a circuit has that a forest road doesn't, in world coordinates: banked corners, a pit lane, a joker
 * lap, walls and DRS zones. Distances go along the middle of the road from the start line, as in Course,
 * and `side` is to the left of it.
 *
 * Lanes are { entry, exit, side, ... }, where `side` is 1 on the left and -1 on the right.
 */
export class CircuitLayout {
  points;
  #grid = new SpatialGrid(24);
  #walls = new SpatialGrid(10);
  #hasBanks;
  #relief;

  constructor(definition) {
    this.definition = definition;
    this.type = definition.circuitType;
    this.grade = definition.grade;
    this.#relief = definition.relief ? readRelief(definition.relief) : null;
    /** Bridges and tunnels: { kind, from, to, reach, rise }, see CircuitRelief.js. */
    this.crossings = definition.crossings ?? [];
    /** Bridges for people: { at, left, right }. */
    this.footbridges = definition.footbridges ?? [];
    this.hasRelief = Boolean(definition.relief);
    const places = definition.centerline.map((point) => ({
      ...toWorld(point),
      width: point.width,
      bank: Math.tan(degToRad(point.bank ?? 0)),
    }));
    const count = places.length;
    let at = 0;
    this.points = places.map((point, i) => {
      const before = places[(i + count - 1) % count];
      const after = places[(i + 1) % count];
      const heading = Math.atan2(after.x - before.x, after.z - before.z);
      const size = Math.hypot(after.x - point.x, after.z - point.z);
      const result = {
        ...point,
        i,
        at,
        size,
        heading,
        left: { x: Math.cos(heading), z: -Math.sin(heading) },
      };
      at += size;
      return result;
    });
    this.length = at;
    this.width = this.points[0].width;
    this.#hasBanks = this.points.some(({ bank }) => bank !== 0);
    for (const point of this.points) this.#grid.add({ x: point.x, y: point.z, point });

    /** For the light in shaders/air.glsl: { x, z, heading, length, width, top }. */
    this.tunnels = this.crossings
      .filter(({ kind }) => kind !== 'bridge')
      .map(({ from, to, reach }) => {
        const [start, end] = [this.placeAt(from), this.placeAt(to)];
        const [x, z] = [(start.x + end.x) / 2, (start.z + end.z) / 2];
        const heading = Math.atan2(end.x - start.x, end.z - start.z);
        const highest = Math.max(this.landAt(start.x, start.z), this.landAt(end.x, end.z));
        // It bends a little, and its walls are thick.
        const top = highest + CEILING + 0.4;
        return { x, z, heading, length: to - from, width: reach * 2 + 3, top };
      });

    const createLane = (lane) => lane && { ...lane, side: -lane.side };
    this.pits = createLane(definition.pitLane);
    this.joker = createLane(definition.jokerLap) ?? null;
    this.drsZones = definition.drsZones ?? [];

    /** { type, isClosed, points: [{ x, z }] } */
    this.barriers = definition.barriers.map((barrier) => ({
      ...barrier,
      points: barrier.points.map(toWorld),
    }));
    for (const { type, isClosed, points: line } of this.barriers) {
      line.forEach((a, i) => {
        if (i === line.length - 1 && !isClosed) return;
        const b = line[(i + 1) % line.length];
        const wall = { type, a, b };
        this.#walls.add({ x: (a.x + b.x) / 2, y: (a.z + b.z) / 2, wall });
      });
    }
  }

  /** Metres from a place along the lap to another one, always forward. */
  gap(from, to) {
    return (((to - from) % this.length) + this.length) % this.length;
  }

  /** Closest place on the road: { at, side, width, bank }, or null if it is far away. */
  locate(x, z) {
    let closest = null;
    let least = REACH ** 2;
    for (const { point } of this.#grid.near({ x, y: z }, REACH)) {
      const gap = (point.x - x) ** 2 + (point.z - z) ** 2;
      if (gap >= least) continue;
      least = gap;
      closest = point;
    }
    if (!closest) return null;
    const { points } = this;
    const dx = x - closest.x;
    const dz = z - closest.z;
    const along = dx * Math.sin(closest.heading) + dz * Math.cos(closest.heading);
    const from = along >= 0 ? closest : points[(closest.i + points.length - 1) % points.length];
    const to = points[(from.i + 1) % points.length];
    const [sx, sz] = [to.x - from.x, to.z - from.z];
    const share = clamp(((x - from.x) * sx + (z - from.z) * sz) / (from.size * from.size), 0, 1);
    const side = ((x - from.x) * sz - (z - from.z) * sx) / from.size;
    return {
      at: from.at + share * from.size,
      side,
      width: from.width,
      bank: lerp(from.bank, to.bank, share),
    };
  }

  /** Height of the road and of its shoulders. `bank` is a slope, positive when the left is higher. */
  getHeight(side, width, bank) {
    if (bank === 0) return 0;
    const up = bank > 0 ? side : -side;
    const half = width / 2;
    if (up <= -half) return 0;
    const slope = Math.abs(bank);
    if (up <= half) return slope * (up + half);
    return slope * width * (1 - smoothstep(up - half, 0, SHOULDER));
  }

  /** Height of the land, on which the road lies: hills, without banked corners. */
  landAt(x, z) {
    return this.#relief ? this.#relief(-x, z) : 0;
  }

  /** Height of what cars drive on. */
  heightAt({ x, z }) {
    const land = this.landAt(x, z);
    if (!this.#hasBanks) return land;
    const place = this.locate(x, z);
    return place ? land + this.getHeight(place.side, place.width, place.bank) : land;
  }

  /** Height of the ground where there is no road: it goes down under bridges, and over tunnels. */
  groundAt(x, z) {
    return this.landAt(x, z) + this.#getRise(x, z);
  }

  #getRise(x, z) {
    if (this.crossings.length === 0) return 0;
    const place = this.locate(x, z);
    const crossing = place && this.crossingAt(place.at);
    if (!crossing) return 0;
    return getLandRise(crossing, getDepthInside(crossing, place.at, this.length), place.side);
  }

  /** The bridge or tunnel at a place along the lap, or undefined. */
  crossingAt(at) {
    return this.crossings.find((crossing) => getDepthInside(crossing, at, this.length) > 0);
  }

  /** The tunnel that a place is in, or null. */
  tunnelAt({ x, z }) {
    if (this.crossings.length === 0) return null;
    const place = this.locate(x, z);
    const crossing = place && this.crossingAt(place.at);
    if (!crossing || crossing.kind === 'bridge') return null;
    return Math.abs(place.side) < crossing.reach ? crossing : null;
  }

  /** How far to the left of the road a lane is, at a place along the lap. */
  getLaneSide(lane, at) {
    return lane.side * getLaneOffset(lane, at, this.length, this.width);
  }

  /** Whether a place along the lap is next to a lane. */
  isAlong({ entry, exit }, at, margin = 0) {
    return this.gap(entry - margin, at) < this.gap(entry, exit) + margin * 2;
  }

  /** Whether a car is on a lane rather than on the road: `place` comes from Course.locate(). */
  isOnLane(lane, { distance, side }) {
    if (!lane || !this.isAlong(lane, distance)) return false;
    return side * lane.side > this.width / 2 + 0.5;
  }

  /** Where car number `index` stops in the pits: { at, side }. */
  getBox(index) {
    const { boxFrom, boxGap, boxOffset, side } = this.pits;
    return { at: (boxFrom + (index + 0.5) * boxGap) % this.length, side: side * boxOffset };
  }

  /** The place in the world for a distance along the lap, and `side` metres to the left. */
  placeAt(at, side = 0) {
    const wrapped = this.gap(0, at);
    const { points } = this;
    let i = Math.min(Math.floor((wrapped / this.length) * points.length), points.length - 1);
    while (i > 0 && points[i].at > wrapped) i -= 1;
    while (i < points.length - 1 && points[i + 1].at <= wrapped) i += 1;
    const from = points[i];
    const to = points[(i + 1) % points.length];
    const share = (wrapped - from.at) / from.size;
    const heading = Math.atan2(to.x - from.x, to.z - from.z);
    const left = {
      x: lerp(from.left.x, to.left.x, share),
      z: lerp(from.left.z, to.left.z, share),
    };
    return {
      x: lerp(from.x, to.x, share) + left.x * side,
      z: lerp(from.z, to.z, share) + left.z * side,
      heading,
    };
  }

  /** Pieces of wall around a point: { type, a, b }. */
  *wallsNear({ x, z }, radius) {
    for (const { wall } of this.#walls.near({ x, y: z }, radius + 4)) yield wall;
  }

  /** Whether a tree can grow there. */
  isWild(x, z) {
    const spot = toMap({ x, z });
    for (const structure of this.definition.structures) {
      if (isInStructure(spot, structure, TREE_GAP)) return false;
    }
    for (const { wall } of this.#walls.near({ x, y: z }, TREE_GAP + 3)) {
      if (Math.hypot(wall.a.x - x, wall.a.z - z) < TREE_GAP + 3) return false;
    }
    const place = this.locate(x, z);
    if (!place) return true;
    // Not in the water under a bridge.
    if (this.#getRise(x, z) < -2.5) return false;
    // Inside of the barriers there is always a wall on the way out.
    return !this.#isInside(x, z, place);
  }

  /** Is there no wall between this place and the road? */
  #isInside(x, z, { at }) {
    const road = this.placeAt(at);
    const middle = { x: (x + road.x) / 2, y: (z + road.z) / 2 };
    for (const { wall } of this.#walls.near(middle, REACH / 2 + 3)) {
      if (crosses({ x, z }, road, wall.a, wall.b)) return false;
    }
    return true;
  }
}

function crosses(a, b, c, d) {
  const turn = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}
