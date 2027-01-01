import { Vector3 } from 'three';
import { EVENTS } from '@/core/events.js';
import { System } from '@/core/System.js';
import { Car } from '@/entities/Car.js';
import { clamp, degToRad } from '@/utils/math.js';

/** How much a car bounces back, from 0 to 1, and friction along what it hits. */
const BOUNCE = 0.2;
const FRICTION = 0.4;

/** Barriers of circuits: half of their thickness (m), friction, and share of the damage. */
const WALL_DEPTH = { wall: 0.18, tyres: 0.36 };
const WALL_FRICTION = 0.18;
const WALL_DAMAGE = { wall: 0.9, tyres: 0.6 };

/** Speed (m/s) that does no harm, and health lost for each m/s above it. */
const SAFE_SPEED = 3;
const DAMAGE = 1.6;

/** Thin trees fall when hit at this speed (m/s). They take less speed and health away. */
const KNOCK_DOWN_SPEED = 5;
const KNOCK_DOWN_SHARE = 0.25;
/** They fall this far to the side, not to land on the car (radians). */
const FALL_TURN = degToRad(65);

/** A rock's height for its radius: a car that jumps can fly over it. */
const ROCK_HEIGHT = 1.15;

const UP = new Vector3(0, 1, 0);
/** Distance from the middle of a car to its corners. */
const getCornerDistance = ({ size }) => Math.hypot(size.width / 2, size.length / 2);

/** Between two cars: friction, and share of the damage that each one takes. */
const CAR_FRICTION = 0.25;
const CAR_DAMAGE_SHARE = 0.5;
/** Cars don't touch when one jumps this high over the other (m). */
const CAR_HEIGHT = 1.2;

/** Stops cars from going through trees, rocks and each other. Add it after the PhysicsSystem. */
export class CollisionSystem extends System {
  isSimulation = true;
  update(dt, scene) {
    const cars = [...scene.entities].filter((entity) => entity instanceof Car);
    cars.forEach((car, i) => {
      for (const other of cars.slice(i + 1)) this.#collideCars(car, other);
    });
    if (!scene.track?.obstaclesNear) return;
    if (scene.track.circuit) for (const car of cars) this.#collideWalls(car, scene.track.circuit);
    for (const car of cars) {
      for (const obstacle of scene.track.obstaclesNear(car.position, getCornerDistance(car))) {
        this.#collide(car, obstacle, scene.track);
      }
    }
  }

  /**
   * Two rectangles seen from above. They touch if they overlap whichever side they are looked at
   * from, and they are pushed apart in the direction where they overlap the least.
   */
  #collideCars(a, b) {
    const dx = a.position.x - b.position.x;
    const dz = a.position.z - b.position.z;
    if (Math.hypot(dx, dz) > getCornerDistance(a) + getCornerDistance(b)) return;
    if (Math.abs(a.position.y - b.position.y) > CAR_HEIGHT) return;

    const [sidesA, sidesB] = [a, b].map(getAxes);
    let depth = Infinity;
    let normal = null;
    for (const axis of [...sidesA, ...sidesB]) {
      const between = dx * axis.x + dz * axis.z;
      const overlap = getReach(a, sidesA, axis) + getReach(b, sidesB, axis) - Math.abs(between);
      if (overlap <= 0) return;
      if (overlap >= depth) continue;
      depth = overlap;
      const direction = between < 0 ? -1 : 1;
      normal = { x: axis.x * direction, z: axis.z * direction };
    }

    a.position.x += (normal.x * depth) / 2;
    a.position.z += (normal.z * depth) / 2;
    b.position.x -= (normal.x * depth) / 2;
    b.position.z -= (normal.z * depth) / 2;

    // They touch at the corners that are inside of the other car.
    const touching = [
      ...getCornersInside(a, sidesA, b, sidesB),
      ...getCornersInside(b, sidesB, a, sidesA),
    ];
    const contact = touching.length > 0 ? average(touching) : average([a.position, b.position]);
    const bodies = [a, b].map((car, i) => {
      const arm = { x: contact.x - car.position.x, z: contact.z - car.position.z };
      return { car, arm, direction: i === 0 ? 1 : -1, velocity: getVelocityAt(car, arm) };
    });
    const [first, second] = bodies;
    const relative = {
      x: first.velocity.x - second.velocity.x,
      z: first.velocity.z - second.velocity.z,
    };
    const speed = -(relative.x * normal.x + relative.z * normal.z);
    if (speed <= 0) return;

    const turning = (arm, way) => arm.z * way.x - arm.x * way.z;
    /** Impulse needed to change the speed between them by 1 m/s in a direction. */
    const weight = (way) =>
      1 /
      bodies.reduce(
        (sum, { car, arm }) => sum + 1 / car.config.mass + turning(arm, way) ** 2 / car.inertia,
        0,
      );
    const along = { x: -normal.z, z: normal.x };
    const hit = speed * (1 + BOUNCE) * weight(normal);
    const slide = relative.x * along.x + relative.z * along.z;
    const rub = clamp(-slide * weight(along), -CAR_FRICTION * hit, CAR_FRICTION * hit);
    for (const { car, arm, direction } of bodies) {
      car.velocity.x += (direction * (normal.x * hit + along.x * rub)) / car.config.mass;
      car.velocity.z += (direction * (normal.z * hit + along.z * rub)) / car.config.mass;
      const spin = turning(arm, normal) * hit + turning(arm, along) * rub;
      car.angularVelocity += (direction * spin) / car.inertia;
    }

    const harm = Math.max(speed - SAFE_SPEED, 0) * DAMAGE * CAR_DAMAGE_SHARE;
    if (harm <= 0) return;
    // The one who was driving into the other is responsible.
    const approach = ({ velocity, direction }) =>
      -direction * (velocity.x * normal.x + velocity.z * normal.z);
    const responsible = approach(first) > approach(second) ? a : b;
    for (const { car, arm } of bodies) {
      const [left, front] = getAxes(car);
      const point = new Vector3(
        arm.x * left.x + arm.z * left.z,
        0.6,
        arm.x * front.x + arm.z * front.z,
      );
      car.applyDamage(harm, point);
      this.game.events.emit(EVENTS.COLLISION, {
        car,
        speed,
        solid: car === responsible,
        point: car.toWorld(point, new Vector3()),
        type: 'car',
        other: car === a ? b : a,
      });
    }
  }

  /**
   * Walls and stacks of tyres around a circuit: lines that no corner of the car can cross, on whichever side
   * its middle is.
   */
  #collideWalls(car, circuit) {
    const axes = getAxes(car);
    const [left, front] = axes;
    const { size } = car;
    for (const wall of circuit.wallsNear(car.position, getCornerDistance(car))) {
      const { a, b, type } = wall;
      const wallLength = Math.hypot(b.x - a.x, b.z - a.z);
      if (wallLength < 0.01) continue;
      const along = { x: (b.x - a.x) / wallLength, z: (b.z - a.z) / wallLength };
      const dx = car.position.x - a.x;
      const dz = car.position.z - a.z;
      const across = dx * along.z - dz * along.x;
      const way = across < 0 ? -1 : 1;
      const normal = { x: along.z * way, z: -along.x * way };
      const depth = getReach(car, axes, normal) + WALL_DEPTH[type] - Math.abs(across);
      if (depth <= 0) continue;
      // The corner that is the closest to the wall, or both when the car is along it.
      const sideways = left.x * normal.x + left.z * normal.z;
      const lengthways = front.x * normal.x + front.z * normal.z;
      const toEnd = (share, reach) => -clamp(share * 8, -1, 1) * reach;
      const arm = {
        x: left.x * toEnd(sideways, size.width / 2) + front.x * toEnd(lengthways, size.length / 2),
        z: left.z * toEnd(sideways, size.width / 2) + front.z * toEnd(lengthways, size.length / 2),
      };
      const place = (dx + arm.x) * along.x + (dz + arm.z) * along.z;
      const middle = dx * along.x + dz * along.z;
      if ((place < 0 || place > wallLength) && (middle < 0 || middle > wallLength)) continue;

      car.position.x += normal.x * depth;
      car.position.z += normal.z * depth;
      const contactVelocity = getVelocityAt(car, arm);
      const speed = -(contactVelocity.x * normal.x + contactVelocity.z * normal.z);
      if (speed <= 0) continue;
      this.#pushAway(car, {
        normal,
        arm,
        contactVelocity,
        speed,
        share: 1,
        friction: WALL_FRICTION,
      });
      const harm = Math.max(speed - SAFE_SPEED, 0) * DAMAGE * WALL_DAMAGE[type];
      if (harm <= 0) continue;
      const point = new Vector3(
        arm.x * left.x + arm.z * left.z,
        0.6,
        arm.x * front.x + arm.z * front.z,
      );
      car.applyDamage(harm, point);
      const solid = true;
      const hit = { car, speed, solid, point: car.toWorld(point, new Vector3()), type: 'wall' };
      this.game.events.emit(EVENTS.COLLISION, hit);
    }
  }

  /** The car is a rectangle and the obstacle a circle, both seen from above. */
  #collide(car, obstacle, track) {
    const { radius, type, position } = obstacle;
    if (type === 'rock' && car.altitude > radius * ROCK_HEIGHT) return;

    // Relative to the car: x to its left, z to its front.
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    const dx = position.x - car.position.x;
    const dz = position.z - car.position.z;
    const x = dx * cos - dz * sin;
    const z = dx * sin + dz * cos;

    // The closest point of the car.
    const halfWidth = car.size.width / 2;
    const halfLength = car.size.length / 2;
    const contact = {
      x: clamp(x, -halfWidth, halfWidth),
      z: clamp(z, -halfLength, halfLength),
    };
    let push = { x: contact.x - x, z: contact.z - z };
    const gap = Math.hypot(push.x, push.z);
    if (gap >= radius) return;

    let depth = radius - gap;
    if (gap > 0) {
      push = { x: push.x / gap, z: push.z / gap };
    } else {
      // The middle of the obstacle is inside of the car: leave by the closest side.
      const sideways = halfWidth - Math.abs(x);
      const lengthways = halfLength - Math.abs(z);
      const isSide = sideways < lengthways;
      push = isSide ? { x: -Math.sign(x) || 1, z: 0 } : { x: 0, z: -Math.sign(z) || 1 };
      depth = radius + Math.min(sideways, lengthways);
    }

    // In the world: from the obstacle to the car, and from the middle of the car to the contact.
    const normal = { x: push.x * cos + push.z * sin, z: -push.x * sin + push.z * cos };
    const arm = { x: contact.x * cos + contact.z * sin, z: -contact.x * sin + contact.z * cos };
    const { velocity } = car;
    const contactVelocity = {
      x: velocity.x + car.angularVelocity * arm.z,
      z: velocity.z - car.angularVelocity * arm.x,
    };
    const speed = -(contactVelocity.x * normal.x + contactVelocity.z * normal.z);
    const falls = obstacle.destructible && speed > KNOCK_DOWN_SPEED;

    if (!falls) {
      car.position.x += normal.x * depth;
      car.position.z += normal.z * depth;
    }
    // Already moving apart.
    if (speed <= 0) return;

    const share = falls ? KNOCK_DOWN_SHARE : 1;
    this.#pushAway(car, { normal, arm, contactVelocity, speed, share });
    if (falls) {
      const direction = new Vector3(-normal.x, 0, -normal.z);
      track.knockDown(obstacle, direction.applyAxisAngle(UP, x > 0 ? FALL_TURN : -FALL_TURN));
    }

    const harm = Math.max(speed - SAFE_SPEED, 0) * DAMAGE * share;
    if (harm <= 0) return;
    const point = new Vector3(contact.x, 0.6, contact.z);
    car.applyDamage(harm, point);
    this.game.events.emit(EVENTS.COLLISION, {
      car,
      speed,
      solid: !falls,
      point: car.toWorld(point, new Vector3()),
      type,
    });
  }

  /** Changes the speed and rotation of the car, as an impact at the end of `arm` does. */
  #pushAway(car, { normal, arm, contactVelocity, speed, share, friction = FRICTION }) {
    const { mass } = car.config;
    const { inertia } = car;
    const turning = (direction) => arm.z * direction.x - arm.x * direction.z;
    /** Impulse needed at the contact to change its speed by 1 m/s in a direction. */
    const weight = (direction) => 1 / (1 / mass + turning(direction) ** 2 / inertia);

    const hit = speed * (1 + BOUNCE) * weight(normal) * share;
    const along = { x: -normal.z, z: normal.x };
    const slide = contactVelocity.x * along.x + contactVelocity.z * along.z;
    const rub = clamp(-slide * weight(along), -friction * hit, friction * hit);

    car.velocity.x += (normal.x * hit + along.x * rub) / mass;
    car.velocity.z += (normal.z * hit + along.z * rub) / mass;
    car.angularVelocity += (turning(normal) * hit + turning(along) * rub) / inertia;
  }
}

/** Directions of a car's left side and of its front. */
const getAxes = ({ heading }) => {
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  return [
    { x: cos, z: -sin },
    { x: sin, z: cos },
  ];
};

/** How far a car reaches from its middle in a direction. */
const getReach = ({ size }, [left, front], axis) =>
  (size.width / 2) * Math.abs(left.x * axis.x + left.z * axis.z) +
  (size.length / 2) * Math.abs(front.x * axis.x + front.z * axis.z);

/** Corners of a car that are inside of another one, or on its edge. */
const getCornersInside = (car, [left, front], other, [otherLeft, otherFront]) => {
  const corners = [];
  const { width, length } = car.size;
  for (const side of [width / 2, -width / 2]) {
    for (const end of [length / 2, -length / 2]) {
      const x = car.position.x + left.x * side + front.x * end;
      const z = car.position.z + left.z * side + front.z * end;
      const dx = x - other.position.x;
      const dz = z - other.position.z;
      // They were just pushed apart: allow for a small gap.
      const isInside =
        Math.abs(dx * otherLeft.x + dz * otherLeft.z) < other.size.width / 2 + 0.1 &&
        Math.abs(dx * otherFront.x + dz * otherFront.z) < other.size.length / 2 + 0.1;
      if (isInside) corners.push({ x, z });
    }
  }
  return corners;
};

const average = (points) => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
  z: points.reduce((sum, { z }) => sum + z, 0) / points.length,
});

/** Velocity of a point of a car, which also depends on how it turns. */
const getVelocityAt = ({ velocity, angularVelocity }, arm) => ({
  x: velocity.x + angularVelocity * arm.z,
  z: velocity.z - angularVelocity * arm.x,
});
