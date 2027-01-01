import { Vector3 } from 'three';
import { EVENTS } from '@/core/events.js';
import { System } from '@/core/System.js';
import { Car } from '@/entities/Car.js';
import { clamp, smoothstep } from '@/utils/math.js';

/**
 * How much each kind of spray a wheel throws up.
 * - rolling: particles per metre driven, from the rear wheels, where the dust of all four comes out
 * - sliding: particles per second for each m/s of tyre slip above `minSlip`
 * - maxRate: most particles per second from one wheel
 * - front: share of `rolling` for the front wheels
 * - sideways: how fast it is thrown away from the car, as a share of its speed
 */
const SPRAY = {
  dust: { rolling: 0.7, sliding: 6, minSlip: 1, maxRate: 80 },
  mud: { rolling: 1.8, sliding: 12, minSlip: 0.5, maxRate: 130, front: 0.5, sideways: 0.08 },
  clods: { rolling: 0.1, sliding: 8, minSlip: 1.5, maxRate: 70 },
  water: { rolling: 11, sliding: 10, minSlip: 1, maxRate: 300, front: 1, sideways: 0.2 },
  wetSpray: { rolling: 1.3, sliding: 6, minSlip: 1, maxRate: 90 },
  tyreSmoke: { rolling: 0, sliding: 6, minSlip: 2, maxRate: 40 },
};

/** Large clouds that stay behind on dry roads: how many per metre, and from which speed (m/s). */
const CLOUDS = 0.09;
const CLOUD_SPEED = 9;

/** Particles from each wheel for each m/s of a landing, and the most there can be. */
const LANDING_SPRAY = 6;
const MAX_LANDING_SPRAY = 30;
/** Splinters or chips for each m/s of an impact, and the most there can be. */
const IMPACT_DEBRIS = 1.5;
const MAX_IMPACT_DEBRIS = 30;
const DEBRIS_COLORS = { tree: '#7a5a3a', rock: '#8b8a84', car: '#3a3b3d', wall: '#c9ccd0' };

const SPARK_COLOR = '#ffb45e';
/** Sparks: from a wall for each m/s, and from the floor each second when the suspension bottoms out. */
const WALL_SPARKS = 2.5;
const FLOOR_SPARKS = 90;
/** Slower than this, the floor doesn't make any (m/s). */
const SPARK_SPEED = 38;
const FLOOR = new Vector3(0, 0.05, -0.6);
/** Dust of the brakes each second when they are hot, and small rubber for each metre off the line. */
const BRAKE_DUST = 26;
const RUBBER = 1.4;

/** Leaves from a bush: when a car hits it, for each m/s, and then for each metre; and the most at once. */
const BUSH_LEAVES = 1.6;
const BUSH_LEAVES_INSIDE = 5;
const MAX_LEAVES = 40;
/** Leaves that a tree loses for each m/s of an impact, and how high they are (m). */
const TREE_LEAVES = 2;
const TREE_LEAF_HEIGHT = [1.6, 3.4];

/** Cars further than this from the player don't create particles, which would hardly be visible (m). */
const VIEW_DISTANCE = 130;

/** Tyre slip (m/s) at which marks appear, and are darkest. */
const MARK_START = 1.5;
const MARK_FULL = 6;
/** How much each metre wears the ground, when wheels roll and when they slide. */
const WEAR = { rolling: 0.08, sliding: 0.25 };

/** Places on the car, relative to it. */
const MOTOR = new Vector3(0, 0.85, 1.2);

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Health under which the car smokes, and smokes black. */
const SMOKING_HEALTH = 50;
const BURNING_HEALTH = 20;

/** Creates particles and tyre marks from what the cars are doing. Add it after the PhysicsSystem. */
export class ParticleSystem extends System {
  #trails = new WeakMap();
  /** The bushes that each car is going through. */
  #bushes = new WeakMap();
  #point = new Vector3();
  #velocity = new Vector3();

  init(game) {
    super.init(game);
    game.events.on(EVENTS.COLLISION, ({ car, speed, point, type }) => {
      const count = Math.min(speed * IMPACT_DEBRIS, MAX_IMPACT_DEBRIS);
      const velocity = this.#velocity.copy(car.velocity).multiplyScalar(0.3);
      for (let i = 0; i < count; i += 1) {
        car.scene.particles?.emit('clods', point, velocity, DEBRIS_COLORS[type]);
      }
      if (type === 'wall') {
        for (let i = Math.min(speed * WALL_SPARKS, MAX_IMPACT_DEBRIS); i > 0; i -= 1) {
          car.scene.particles?.emit('sparks', point, velocity, SPARK_COLOR);
        }
      }
      if (type === 'tree') this.#shakeTree(car, point, speed);
    });
  }

  update(dt, scene) {
    if (!scene.particles) return;
    for (const entity of scene.entities) {
      if (!(entity instanceof Car)) continue;
      if (this.#isFar(entity, scene)) continue;
      this.#updateWheels(entity, scene, dt);
      if (scene.track?.bushesNear) this.#updateBushes(entity, scene, dt);
      if (entity.config.aero) this.#updateCircuit(entity, scene, dt);
      this.#updateDamage(entity, scene.particles, dt);
    }
  }

  #isFar(car, { player }) {
    if (car.position.distanceTo(player.position) < VIEW_DISTANCE) return false;
    // Its tyre marks start again when it comes back.
    this.#trails.delete(car);
    return true;
  }

  #updateWheels(car, { particles, tyreMarks, track }, dt) {
    const { surface, speed } = car;
    const spray = SPRAY[surface.spray];
    if (!this.#trails.has(car)) {
      this.#trails.set(
        car,
        car.wheels.map(() => tyreMarks.createTrail()),
      );
    }

    // Surfaces have another spray when wet.
    const isDusty = surface.spray === 'dust' && track?.weather !== 'snow' && !car.airborne;

    car.wheels.forEach((wheel, index) => {
      const isRear = wheel.z < 0;
      const slip = isRear ? car.tyreSlip.rear : car.tyreSlip.front;
      const point = car.toWorld(wheel, this.#point);

      const rolling = car.airborne ? 0 : spray.rolling * speed * (isRear ? 1 : (spray.front ?? 0));
      const sliding = spray.sliding * Math.max(slip - spray.minSlip, 0);
      const landing = Math.min(car.landingSpeed * LANDING_SPRAY, MAX_LANDING_SPRAY);
      const count =
        this.#count(Math.min(rolling + sliding, spray.maxRate), dt) + Math.round(landing);
      for (let i = 0; i < count; i += 1) {
        // Follows the car a little, and is thrown backwards by spinning wheels.
        const velocity = this.#velocity.copy(car.velocity).multiplyScalar(0.2);
        const thrown = isRear ? 0 : car.wheelspin * 0.35;
        velocity.x -= Math.sin(car.heading) * thrown;
        velocity.z -= Math.cos(car.heading) * thrown;
        const aside = Math.sign(wheel.x) * (spray.sideways ?? 0) * speed * Math.random();
        velocity.x += Math.cos(car.heading) * aside;
        velocity.z -= Math.sin(car.heading) * aside;
        this.#emit(particles, surface.spray, point, 0.12, car, velocity, surface.sprayColor, dt);
      }

      if (isRear && isDusty && speed > CLOUD_SPEED) {
        const velocity = this.#velocity.copy(car.velocity).multiplyScalar(0.12);
        for (let i = this.#count(CLOUDS * speed, dt); i > 0; i -= 1) {
          this.#emit(particles, 'dustCloud', point, 0.3, car, velocity, surface.sprayColor, dt);
        }
      }

      if (!car.airborne && speed > 1) {
        const wear = WEAR.rolling + WEAR.sliding * clamp(slip / MARK_FULL, 0, 1);
        track.addWear(point, wear * speed * dt);
      }

      // A wheel that spins on the spot leaves nothing to draw.
      const moving = speed > 0.5 ? smoothstep(slip, MARK_START, MARK_FULL) : 0;
      const trail = this.#trails.get(car)[index];
      const opacity = moving * surface.markStrength;
      tyreMarks.draw(trail, point, car.velocity, opacity, surface.markColor);
    });
  }

  /** Only on circuits: sparks under the car, dust of the brakes, and small pieces of old rubber. */
  #updateCircuit(car, { particles, track }, dt) {
    const { speed, physics, controls } = car;
    if (car.airborne) return;
    const velocity = this.#velocity.copy(car.velocity);
    if (speed > SPARK_SPEED && physics.suspension.stops.includes(true)) {
      const point = car.toWorld(FLOOR, this.#point);
      velocity.multiplyScalar(0.55);
      for (let i = this.#count(FLOOR_SPARKS, dt); i > 0; i -= 1) {
        this.#emit(particles, 'sparks', point, 0, car, velocity, SPARK_COLOR, dt);
      }
    }
    const heat = controls.brake > 0.3 && speed > 12 ? (physics.discs?.getGlow('front') ?? 0) : 0;
    const { marbles = 0 } = track;
    if (heat === 0 && marbles < 0.05) return;
    car.wheels.forEach((wheel, i) => {
      const point = car.toWorld(wheel, this.#point);
      velocity.copy(car.velocity).multiplyScalar(0.3);
      if (wheel.z > 0 && heat > 0) {
        for (let k = this.#count(BRAKE_DUST * (0.3 + heat), dt); k > 0; k -= 1) {
          this.#emit(particles, 'brakeDust', point, 0.3, car, velocity, '#2b2a29', dt);
        }
      }
      const loose = physics.surfaces[i]?.name === 'asphalt' ? track.getMarbles(point) : 0;
      for (let k = this.#count(RUBBER * loose * speed, dt); k > 0; k -= 1) {
        this.#emit(particles, 'rubber', point, 0.04, car, velocity, '#141414', dt);
      }
    });
  }

  #updateBushes(car, { track, particles }, dt) {
    if (!this.#bushes.has(car)) this.#bushes.set(car, new Set());
    const known = this.#bushes.get(car);
    const touched = new Set();
    if (car.altitude < 1) {
      for (const bush of track.bushesNear(car.position, car.size.length / 2)) {
        if (this.#isTouching(car, bush)) touched.add(bush);
      }
    }
    for (const bush of touched) {
      const { speed } = car;
      const hit = known.has(bush) ? 0 : speed * BUSH_LEAVES;
      const count = Math.min(hit + this.#count(speed * BUSH_LEAVES_INSIDE, dt), MAX_LEAVES);
      const velocity = this.#velocity.copy(car.velocity).multiplyScalar(0.3);
      const { x, z } = bush.position;
      for (let i = 0; i < count; i += 1) {
        const place = this.#point.set(x, (0.2 + Math.random()) * bush.radius, z);
        place.x += (Math.random() - 0.5) * 2 * bush.radius;
        place.z += (Math.random() - 0.5) * 2 * bush.radius;
        particles.emit('leaf', place, velocity, pick(track.leafColors));
      }
    }
    this.#bushes.set(car, touched);
  }

  /** The car is a rectangle and the bush a circle, both seen from above. */
  #isTouching(car, { position, radius }) {
    const dx = position.x - car.position.x;
    const dz = position.z - car.position.z;
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    const aside = Math.max(Math.abs(dx * cos - dz * sin) - car.size.width / 2, 0);
    const along = Math.max(Math.abs(dx * sin + dz * cos) - car.size.length / 2, 0);
    return Math.hypot(aside, along) < radius;
  }

  /** Leaves fall from a tree that was hit. */
  #shakeTree(car, point, speed) {
    const { particles, track } = car.scene;
    if (!particles || !track?.leafColors) return;
    const velocity = this.#velocity.set(0, -1.5, 0);
    const [low, high] = TREE_LEAF_HEIGHT;
    for (let i = Math.min(speed * TREE_LEAVES, MAX_LEAVES); i > 0; i -= 1) {
      const place = this.#point.copy(point);
      place.x += (Math.random() - 0.5) * 3;
      place.y = low + (high - low) * Math.random();
      place.z += (Math.random() - 0.5) * 3;
      particles.emit('leaf', place, velocity, pick(track.leafColors));
    }
  }

  #updateDamage(car, particles, dt) {
    if (car.health >= SMOKING_HEALTH) return;
    const point = car.toWorld(MOTOR, this.#point);
    const velocity = this.#velocity.copy(car.velocity).multiplyScalar(0.4);
    const color = car.health < BURNING_HEALTH ? '#1b1a1a' : '#8b8b8b';
    const count = this.#count(12 + (SMOKING_HEALTH - car.health) * 0.8, dt);
    for (let i = 0; i < count; i += 1) {
      this.#emit(particles, 'damageSmoke', point, 0, car, velocity, color, dt);
    }
  }

  /** Whole number of particles to create in this step to average `rate` per second. */
  #count(rate, dt) {
    return Math.floor(rate * dt + Math.random());
  }

  /** Emits at a random point of the car's path in this step, so that trails are continuous. */
  #emit(particles, type, point, height, car, velocity, color, dt) {
    const start = point.clone().addScaledVector(car.velocity, -Math.random() * dt);
    start.y += height;
    particles.emit(type, start, velocity, color);
  }
}
