import { Vector3 } from 'three';
import { lerp } from '@/utils/math.js';

export const SECTOR_COUNT = 3;
/** Room on each side of the road that still counts as going through a gate, in metres. */
const GATE_MARGIN = 4;
/** Pieces of centerline searched before and after the last known place. */
const SEARCH_REACH = 8;

/**
 * The lap as a line to follow: tells how far along it a car is, and where its gates are. Distances
 * are in metres from the start line.
 *
 * `gates` are the checkpoints, then the finish line, in driving order:
 * - distance, gap: how far it is from the start, and from the gate before
 * - position, heading, width: the middle of the road there
 * - radius: how far from it a car can pass
 * - endsSector: whether a sector time is taken there; finish: whether it is the finish line
 */
export class Course {
  #points;
  #starts = [];
  /** Distance of the start line from the first point of the centerline. */
  #offset = 0;
  /** Circuits have hills: { heightAt }. */
  #land;

  constructor(track) {
    this.#points = track.centerline;
    this.#land = track.circuit ?? null;
    let length = 0;
    this.#points.forEach(({ position }, i) => {
      this.#starts.push(length);
      length += position.distanceTo(this.#next(i).position);
    });
    this.length = length;
    this.boundaries = track.boundaries.map(({ x, z }) => ({ x, y: z }));

    this.#offset = this.locate(track.start.position).distance;
    this.gates = this.#buildGates(track.checkpoints);
  }

  /**
   * Where a point of the world is on the course: { index, distance, offset, side, width }. `offset` is
   * how far it is from the middle of the road, and `side` how far to the left of it. Pass the last known `index` when following a car:
   * it then stays on its own part of the road, even if another part comes close.
   */
  locate(position, index) {
    if (index === undefined) return this.#search(position, 0, this.#points.length);
    const place = this.#search(position, index - SEARCH_REACH, SEARCH_REACH * 2 + 1);
    if (place.offset < place.width / 2 + 2) return place;
    // Off the road: it may have come out on another part of it.
    const other = this.#search(position, 0, this.#points.length);
    return other.offset < other.width / 2 ? other : place;
  }

  /** The middle of the road at a distance from the start, moved `side` metres to the left. */
  at(distance, side = 0) {
    const target = this.#wrap(distance + this.#offset);
    let index = this.#starts.findLastIndex((start) => start <= target);
    if (index < 0) index = 0;
    const from = this.#points[index];
    const to = this.#next(index);
    const direction = new Vector3().subVectors(to.position, from.position);
    const share = (target - this.#starts[index]) / direction.length();
    const heading = Math.atan2(direction.x, direction.z);
    const position = new Vector3().lerpVectors(from.position, to.position, share);
    position.x += Math.cos(heading) * side;
    position.z -= Math.sin(heading) * side;
    if (this.#land) position.y = this.#land.heightAt(position);
    return { position, heading, width: lerp(from.width, to.width, share) };
  }

  /** Metres from one distance to another, the shortest way: negative when it is backwards. */
  between(from, to) {
    const gap = this.#wrap(to - from);
    return gap > this.length / 2 ? gap - this.length : gap;
  }

  /**
   * Place on the starting grid of car number `index`: in two columns, or in the middle of the road
   * if there is only one car.
   */
  gridPlace(index, count) {
    const { width } = this.at(0);
    const side = count === 1 ? 0 : (index % 2 ? -1 : 1) * (width / 4);
    return this.at(-6 - index * 5, side);
  }

  #next(index) {
    return this.#points[(index + 1) % this.#points.length];
  }

  #wrap(distance) {
    return ((distance % this.length) + this.length) % this.length;
  }

  /** Closest place on `count` pieces of the centerline, starting from number `first`. */
  #search({ x, z }, first, count) {
    const total = this.#points.length;
    let closest = null;
    let least = Infinity;
    for (let i = first; i < first + count; i += 1) {
      const index = ((i % total) + total) % total;
      const from = this.#points[index].position;
      const to = this.#next(index).position;
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const along = ((x - from.x) * dx + (z - from.z) * dz) / (dx * dx + dz * dz);
      const share = Math.min(Math.max(along, 0), 1);
      const gap = (x - from.x - dx * share) ** 2 + (z - from.z - dz * share) ** 2;
      if (gap >= least) continue;
      least = gap;
      const size = Math.hypot(dx, dz);
      const side = ((x - from.x) * dz - (z - from.z) * dx) / size;
      closest = { index, share, size, side };
    }
    const { index, share, size, side } = closest;
    return {
      index,
      distance: this.#wrap(this.#starts[index] + share * size - this.#offset),
      offset: Math.sqrt(least),
      side,
      width: lerp(this.#points[index].width, this.#next(index).width, share),
    };
  }

  #buildGates(checkpoints) {
    const gates = checkpoints
      .map(({ position, radius }) => ({ distance: this.locate(position).distance, radius }))
      .sort((a, b) => a.distance - b.distance);
    // Each sector ends at a checkpoint, so there have to be enough of them.
    if (gates.length < SECTOR_COUNT - 1) {
      gates.length = 0;
      for (let i = 1; i < SECTOR_COUNT; i += 1) {
        gates.push({ distance: (this.length * i) / SECTOR_COUNT });
      }
    }

    // The checkpoints that are closest to thirds of the lap, each one after the last.
    let used = -1;
    for (let sector = 1; sector < SECTOR_COUNT; sector += 1) {
      const target = (this.length * sector) / SECTOR_COUNT;
      const lastUsable = gates.length - (SECTOR_COUNT - 1 - sector);
      const usable = gates.slice(used + 1, lastUsable);
      const miss = ({ distance }) => Math.abs(distance - target);
      const best = usable.reduce((a, b) => (miss(b) < miss(a) ? b : a));
      best.endsSector = true;
      used = gates.indexOf(best);
    }

    gates.push({ distance: this.length, endsSector: true, finish: true });
    return gates.map(({ distance, radius, endsSector = false, finish = false }, i) => {
      const place = this.at(distance);
      return {
        ...place,
        distance,
        gap: distance - (gates[i - 1]?.distance ?? 0),
        radius: radius ?? place.width / 2 + GATE_MARGIN,
        endsSector,
        finish,
      };
    });
  }
}
