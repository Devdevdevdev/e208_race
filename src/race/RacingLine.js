import { getGrip } from '@/entities/Car.js';
import { clamp, lerp } from '@/utils/math.js';
import { getDownforceShare } from '@/vehicles/AeroModel.js';

const GRAVITY = 9.81;
/** Metres between points, first when looking for the line, then more and more precisely. */
const SPACINGS = [24, 12, 6, 3];
const PASSES = 80;
/** Room left between the middle of the car and the edge of the road, in metres. */
const EDGE = 1.7;
/** The same between the walls of a city. */
const WALL_EDGE = 2.6;
/** Curvature is measured over this many points on each side, to ignore small kinks. */
const CURVE_REACH = 3;

/** A corner is where the road is tighter than this radius, for more than this angle in total. */
const CORNER_RADIUS = 70;
const MIN_TURN = 0.35;

/**
 * The fastest way around a course: wide into corners, close to the inside in the middle, and wide
 * again. It is a list of points, each `spacing` metres, with for each one:
 * - x, z: the middle of the road; heading: its direction; width
 * - side: how far to the left of the middle the line goes, in metres
 * - grip: that of the surface there, from 0 to 1
 *
 * `corners` lists the corners: { from, to, turn, radius, grip }. `from` and `to` are distances from
 * the start, `turn` is the angle in radians (positive to the left), and `radius` is the tightest.
 */
export class RacingLine {
  #edge;

  constructor(course, track) {
    const isStreet = track.circuit?.definition.circuitType === 'street';
    this.#edge = isStreet ? WALL_EDGE : EDGE;
    let sides = [0];
    for (const spacing of SPACINGS) {
      this.#sample(course, spacing);
      sides = this.#refine(sides);
    }
    this.sides = sides;
    this.surfaces = this.points.map((point, i) => {
      const x = point.x + point.leftX * sides[i];
      const z = point.z + point.leftZ * sides[i];
      return track.surfaceAt({ x, z });
    });
    this.grips = this.surfaces.map(({ grip }) => grip);
    /** How much higher the left side of the road is, as an angle. For circuits only. */
    this.banks = track.circuit
      ? this.points.map((_, i) => Math.atan(track.circuit.locate(...this.#getPlace(i, sides)).bank))
      : null;
    /** How steep the road is, as an angle: positive when it goes up. Only on circuits with hills. */
    this.slopes = track.circuit?.hasRelief ? this.#measureLand(track.circuit, sides) : null;
    this.corners = this.#findCorners();
  }

  /** Adds the slope of the land from side to side to the banks, and returns the one along the line. */
  #measureLand(circuit, sides) {
    const heights = this.points.map((_, i) => circuit.landAt(...this.#getPlace(i, sides)));
    this.points.forEach((point, i) => {
      const [left, right] = [1, -1].map((by) =>
        circuit.landAt(
          point.x + point.leftX * (sides[i] + by),
          point.z + point.leftZ * (sides[i] + by),
        ),
      );
      this.banks[i] += Math.atan((left - right) / 2);
    });
    return heights.map((height, i) =>
      Math.atan((heights[this.#wrap(i + 1)] - height) / this.spacing),
    );
  }

  get count() {
    return this.points.length;
  }

  /** Number of the point at a distance from the start. */
  indexAt(distance) {
    return this.#wrap(Math.round(distance / this.spacing));
  }

  /** Place in the world at a distance from the start, `side` metres to the left of the middle. */
  placeAt(distance, side, target) {
    const position = distance / this.spacing;
    const index = Math.floor(position);
    const share = position - index;
    const from = this.points[this.#wrap(index)];
    const to = this.points[this.#wrap(index + 1)];
    target.x = lerp(from.x + from.leftX * side, to.x + to.leftX * side, share);
    target.z = lerp(from.z + from.leftZ * side, to.z + to.leftZ * side, share);
    return target;
  }

  /**
   * What one driver does with this line.
   * - adherence: from 0 (stays in the middle of the road) to 1 (uses the whole line)
   * - cornering, braking: share of the grip used in corners, and to slow down
   * - looseCornering: the same as `cornering`, on surfaces with little grip
   * - car: the configuration of the car, see DEFAULT_CAR, with its maxSpeed
   * - tyres: share of the usual grip that its tyres have
   *
   * Returns { sides, speeds }: where to be, and the highest speed at each point. Speeds already
   * include braking: they come down before a corner, from the best point to brake for it.
   */
  plan({ adherence, cornering, looseCornering, braking, car, tyres = 1 }) {
    const { count, spacing, grips } = this;
    const sides = this.sides.map((side) => side * adherence);
    const curves = this.#measureCurves(sides);

    /** The most that the tyres can do at each point, in m/s². */
    const accelerations = this.surfaces.map((surface) => getGrip(car, surface) * GRAVITY * tyres);
    /** Weight of the air for each (m/s)², compared with that of the car. */
    const press = car.aero ? getDownforceShare(car) : 0;
    const speeds = curves.map((curve, i) => {
      const loose = clamp((0.9 - grips[i]) / 0.5, 0, 1);
      const share = lerp(cornering, looseCornering, loose);
      const bend = Math.max(Math.abs(curve), 1e-4);
      if (!press && !this.banks) {
        return Math.min(Math.sqrt((share * accelerations[i]) / bend), car.maxSpeed);
      }
      // A banked road holds the car, and the faster it goes, the more it is pushed down.
      const lean = -Math.sign(curve) * (this.banks?.[i] ?? 0);
      const grip = share * accelerations[i];
      const held = grip * Math.cos(lean) + GRAVITY * Math.sin(lean);
      const left = bend - grip * (press + (bend * Math.sin(lean)) / GRAVITY);
      return left <= 0 ? car.maxSpeed : Math.min(Math.sqrt(held / left), car.maxSpeed);
    });

    // From the end to the start, twice as the course is a loop: how fast can the car be here, to
    // still slow down in time for what comes next?
    for (let i = count * 2 - 1; i >= 0; i -= 1) {
      const here = i % count;
      const next = this.#wrap(here + 1);
      const weight = 1 + press * speeds[next] ** 2;
      const most = accelerations[here] * weight;
      const grip = Math.min(most * car.brakeBite, car.brakeForce / car.mass);
      // A tyre that turns has less left for braking.
      const used = (speeds[next] ** 2 * Math.abs(curves[here])) / most;
      const left = Math.sqrt(Math.max(1 - Math.min(used, 1) ** 2, 0.09));
      const climb = this.slopes ? GRAVITY * Math.sin(this.slopes[here]) : 0;
      const slowing = braking * grip * left + climb;
      const slowest = Math.sqrt(speeds[next] ** 2 + 2 * slowing * spacing);
      speeds[here] = Math.min(speeds[here], slowest);
    }
    return { sides, speeds };
  }

  /** Coordinates of a point of the line. */
  #getPlace(i, sides) {
    const { x, z, leftX, leftZ } = this.points[i];
    return [x + leftX * sides[i], z + leftZ * sides[i]];
  }

  #wrap(index) {
    const { count } = this;
    return ((index % count) + count) % count;
  }

  #sample(course, spacing) {
    const count = Math.max(Math.round(course.length / spacing), 8);
    this.spacing = course.length / count;
    this.points = Array.from({ length: count }, (_, i) => {
      const { position, width } = course.at(i * this.spacing);
      return { x: position.x, z: position.z, width };
    });
    this.points.forEach((point, i) => {
      const before = this.points[this.#wrap(i - 1)];
      const after = this.points[this.#wrap(i + 1)];
      point.heading = Math.atan2(after.x - before.x, after.z - before.z);
      point.leftX = Math.cos(point.heading);
      point.leftZ = -Math.sin(point.heading);
    });
  }

  /**
   * Straightens the line as much as the road allows: each point moves sideways to where the line
   * bends the least, given its neighbours, many times over.
   */
  #refine(coarse) {
    const { points, count } = this;
    const sides = points.map((_, i) => {
      const position = (i / count) * coarse.length;
      const index = Math.floor(position);
      return lerp(coarse[index], coarse[(index + 1) % coarse.length], position - index);
    });
    const along = (i, axis) => {
      const index = this.#wrap(i);
      const point = points[index];
      return axis === 'x'
        ? point.x + point.leftX * sides[index]
        : point.z + point.leftZ * sides[index];
    };
    for (let pass = 0; pass < PASSES; pass += 1) {
      for (let i = 0; i < count; i += 1) {
        const point = points[i];
        const ideal = (axis) =>
          (4 * (along(i - 1, axis) + along(i + 1, axis)) -
            along(i - 2, axis) -
            along(i + 2, axis)) /
          6;
        const side = (ideal('x') - point.x) * point.leftX + (ideal('z') - point.z) * point.leftZ;
        const limit = Math.max(point.width / 2 - this.#edge, 0);
        sides[i] = clamp(side, -limit, limit);
      }
    }
    return sides;
  }

  /** Curvature at each point of a line, in 1/m. Positive to the left. */
  #measureCurves(sides) {
    const place = (i) => {
      const index = this.#wrap(i);
      const point = this.points[index];
      return {
        x: point.x + point.leftX * sides[index],
        z: point.z + point.leftZ * sides[index],
      };
    };
    return this.points.map((_, i) => {
      const a = place(i - CURVE_REACH);
      const b = place(i);
      const c = place(i + CURVE_REACH);
      const [ax, az, bx, bz] = [b.x - a.x, b.z - a.z, c.x - b.x, c.z - b.z];
      const turn = Math.atan2(az * bx - ax * bz, ax * bx + az * bz);
      return turn / ((Math.hypot(ax, az) + Math.hypot(bx, bz)) / 2);
    });
  }

  #findCorners() {
    const { count, spacing } = this;
    const curves = this.#measureCurves(this.points.map(() => 0));
    const isCorner = (i) => Math.abs(curves[this.#wrap(i)]) > 1 / CORNER_RADIUS;
    const isSame = (i, j) => curves[this.#wrap(i)] * curves[this.#wrap(j)] > 0;
    const corners = [];
    for (let i = 0; i < count; i += 1) {
      if (!isCorner(i) || (isCorner(i - 1) && isSame(i, i - 1))) continue;
      let end = i;
      let turn = 0;
      let tightest = 0;
      let grip = 1;
      while (end < i + count && isCorner(end) && isSame(end, i)) {
        const index = this.#wrap(end);
        turn += curves[index] * spacing;
        tightest = Math.max(tightest, Math.abs(curves[index]));
        grip = Math.min(grip, this.grips[index]);
        end += 1;
      }
      if (Math.abs(turn) < MIN_TURN) continue;
      corners.push({
        from: i * spacing,
        to: end * spacing,
        turn,
        radius: 1 / tightest,
        grip,
      });
    }
    return corners;
  }
}
