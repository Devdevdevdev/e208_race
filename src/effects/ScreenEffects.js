import { isTree } from '@/environment/species.js';
import { EVENTS } from '@/core/events.js';
import { CameraShake } from '@/effects/CameraShake.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { clamp, lerp, smoothstep } from '@/utils/math.js';
import { SpatialGrid } from '@/utils/SpatialGrid.js';

/** The corners are a little dark in the open, and darker under the trees. */
const VIGNETTE = [0.16, 0.42];
/** Trees count up to this distance from the car (m), less when further away. From an open road to a dense forest. */
const TREE_REACH = 22;
const DENSITY = [0.5, 2.8];
/** How quickly the light changes, per second. */
const VIGNETTE_SPEED = 1.5;

/** Color fringes at full speed, and after a strong impact, which fades in this time (s). */
const SPEED_ABERRATION = 0.3;
const IMPACT_ABERRATION = 2.2;
const IMPACT_LENGTH = 0.35;

/** Impacts and landings at these speeds (m/s) shake the camera as much as possible. */
const FULL_IMPACT = 16;
const FULL_LANDING = 9;
const MIN_LANDING = 1.5;
const TAKE_OFF_SHAKE = 0.25;
/** Constant vibration: on the roughest ground at full speed, and with the boost. */
const ROUGH_RUMBLE = 0.22;
const BOOST_RUMBLE = 0.28;

/**
 * Large lens while the car waits at the start and after the finish: only the car is sharp, see
 * shaders/depthOfField.glsl. It closes when the race starts. Below MIN_APERTURE, it is not worth it.
 */
const APERTURE = 4.5;
const LENS_SPEED = 1.6;
const MIN_APERTURE = 0.15;

/**
 * What the player feels through the screen: how strong each effect of the PostProcess is, and the
 * shaking of the camera.
 */
export class ScreenEffects {
  /** From 0 to 1: blur from the centre, and speed lines. */
  speed = 0;
  /** How dark the corners are, and how far apart the colors are. */
  vignette = VIGNETTE[0];
  aberration = 0;
  /** Rain on the lens, from 0 to 1. */
  drops = 0;
  /** What is sharp, { distance (m), aperture }, or null if everything is. */
  focus = null;
  /** What moves on its own, and isn't blurred like the ground: entities. */
  cars;

  #scene;
  #isCalm;
  #player;
  #aperture = 0;
  #shake = new CameraShake();
  #trees = new SpatialGrid(TREE_REACH);
  #impact = 0;
  #wasAirborne = false;

  /** `scene` is a GameplayScene. With `isCalm`, nothing shakes and there is no blur. */
  constructor({ scene, cars, isCalm }) {
    const { player, track, signal } = scene;
    this.#scene = scene;
    this.#isCalm = isCalm;
    this.#player = player;
    this.cars = cars;
    for (const { kind, x, z } of track.scenery?.items ?? []) {
      if (isTree(kind)) this.#trees.add({ x, y: z });
    }
    this.vignette = this.#getVignette();

    scene.game.events.on(EVENTS.COLLISION, ({ car, speed }) => car === player && this.#hit(speed), {
      signal,
    });
  }

  /** Call at each step. `speed` goes from 0 to 1. */
  update(dt, speed) {
    const { airborne, landingSpeed, surface, boosting, config } = this.#player;
    this.speed = this.#isCalm ? 0 : speed;
    this.drops = this.#isCalm ? 0 : this.#scene.atmosphere.weather.values.rain;
    this.#updateFocus(dt);
    this.#shake.update(dt);
    if (landingSpeed > MIN_LANDING) this.#shake.add(landingSpeed / FULL_LANDING);
    if (airborne && !this.#wasAirborne) this.#shake.add(TAKE_OFF_SHAKE);
    this.#wasAirborne = airborne;
    const share = clamp(this.#player.speed / config.maxSpeed, 0, 1);
    const rough = airborne ? 0 : surface.roughness * share * ROUGH_RUMBLE;
    this.#shake.rumble = rough + (boosting ? BOOST_RUMBLE : 0);

    this.#impact = Math.max(this.#impact - dt / IMPACT_LENGTH, 0);
    const fringes = SPEED_ABERRATION * speed + IMPACT_ABERRATION * this.#impact ** 2;
    this.aberration = this.#isCalm ? 0 : fringes;
    const change = 1 - Math.exp(-VIGNETTE_SPEED * dt);
    this.vignette = lerp(this.vignette, this.#getVignette(), change);
  }

  shake(camera, time) {
    if (!this.#isCalm) this.#shake.apply(camera, time);
  }

  #updateFocus(dt) {
    const { camera, race } = this.#scene;
    const isWaiting = race && race.state !== RACE_STATES.RACING && !this.#isCalm;
    const change = 1 - Math.exp(-LENS_SPEED * dt);
    this.#aperture = lerp(this.#aperture, isWaiting ? APERTURE : 0, change);
    const distance = camera.position.distanceTo(this.#player.position);
    this.focus = this.#aperture > MIN_APERTURE ? { distance, aperture: this.#aperture } : null;
  }

  #hit(speed) {
    const strength = clamp(speed / FULL_IMPACT, 0, 1);
    this.#shake.add(strength);
    this.#impact = Math.max(this.#impact, strength);
  }

  #getVignette() {
    return lerp(...VIGNETTE, smoothstep(this.#countTrees(), ...DENSITY));
  }

  /** Trees around the car. Those further away count less. */
  #countTrees() {
    const { x, z } = this.#player.position;
    let count = 0;
    for (const tree of this.#trees.near({ x, y: z }, TREE_REACH)) {
      count += Math.max(1 - Math.hypot(tree.x - x, tree.y - z) / TREE_REACH, 0);
    }
    return count;
  }
}
