import { TvCamera } from '@/circuit/TvCamera.js';
import { clamp, lerp, lerpAngle } from '@/utils/math.js';
import { placeOnboard } from '@/vehicles/onboard.js';

/** Where the race can be seen from. */
export const REPLAY_VIEWS = {
  tv: 'TV cameras',
  chase: 'Behind the car',
  onboard: 'On board',
  helicopter: 'Helicopter',
  orbit: 'Around the car',
};

/** Behind the car: distance and height (m), and how fast the camera swings, per second. */
const CHASE = { distance: 7.2, height: 2.7, swing: 5, view: 60 };
/** The helicopter stays on one side, and turns slowly (radians per second). */
const HELICOPTER = { distance: 46, height: 40, turn: 0.035, follow: 2.2, view: 30 };
/** Around the car: radians per second on its own, and for each pixel that is dragged. */
const ORBIT = { turn: 0.16, drag: 0.006, distances: [3.6, 24], view: 50 };
/** Never closer to the ground than this (m). */
const CLEARANCE = 0.4;

/** Points the camera of a replay at a car. */
export class ReplayCamera {
  view = 'tv';
  #tv;
  #track;
  #isNew = true;
  #heading = 0;
  #angle = 0.8;
  #orbit = { angle: 2.4, tilt: 0.22, distance: 7, isFree: false };
  /** Where the helicopter looks. */
  #target = { x: 0, y: 0, z: 0 };

  /** `cameras` are the places of the TV cameras. The mouse turns around the car on `canvas`. */
  constructor({ cameras, track, canvas, signal }) {
    this.#tv = new TvCamera(cameras);
    this.#track = track;
    this.#listen(canvas, signal);
  }

  /** Call when the car jumps to another place, or when it is another car. */
  restart() {
    this.#isNew = true;
    this.#tv.restart();
  }

  /** Call once per frame, once the car is placed. `dt` is the time since the last one, in reality. */
  place(camera, car, dt) {
    const { position } = car.object3D;
    if (this.view === 'tv') this.#tv.place(camera, car.object3D, dt);
    else if (this.view === 'onboard') placeOnboard(camera, car);
    else if (this.view === 'chase') this.#chase(camera, car, position, dt);
    else if (this.view === 'helicopter') this.#fly(camera, position, dt);
    else this.#turnAround(camera, position, dt);
    this.#isNew = false;
  }

  #chase(camera, { heading }, position, dt) {
    const share = this.#isNew ? 1 : 1 - Math.exp(-CHASE.swing * dt);
    this.#heading = lerpAngle(this.#heading, heading, share);
    const { distance, height } = CHASE;
    this.#aim(camera, position, {
      x: -Math.sin(this.#heading) * distance,
      y: height,
      z: -Math.cos(this.#heading) * distance,
      up: 1.1,
      view: CHASE.view,
    });
  }

  #fly(camera, position, dt) {
    const share = this.#isNew ? 1 : 1 - Math.exp(-HELICOPTER.follow * dt);
    const target = this.#target;
    for (const axis of ['x', 'y', 'z']) target[axis] = lerp(target[axis], position[axis], share);
    this.#angle += HELICOPTER.turn * dt;
    this.#aim(camera, target, {
      x: Math.sin(this.#angle) * HELICOPTER.distance,
      y: HELICOPTER.height,
      z: Math.cos(this.#angle) * HELICOPTER.distance,
      up: 0,
      view: HELICOPTER.view,
    });
  }

  #turnAround(camera, position, dt) {
    const orbit = this.#orbit;
    if (!orbit.isFree) orbit.angle += ORBIT.turn * dt;
    const across = Math.cos(orbit.tilt) * orbit.distance;
    this.#aim(camera, position, {
      x: Math.sin(orbit.angle) * across,
      y: 0.6 + Math.sin(orbit.tilt) * orbit.distance,
      z: Math.cos(orbit.angle) * across,
      up: 0.6,
      view: ORBIT.view,
    });
  }

  #aim(camera, target, { x, y, z, up, view }) {
    const place = { x: target.x + x, z: target.z + z };
    const ground = this.#track.heightAt(place) + CLEARANCE;
    camera.position.set(place.x, Math.max(target.y + y, ground), place.z);
    camera.lookAt(target.x, target.y + up, target.z);
    camera.fov = view;
    camera.updateProjectionMatrix();
  }

  #listen(canvas, signal) {
    const orbit = this.#orbit;
    const on = (type, action, options) =>
      canvas.addEventListener(type, action, { signal, ...options });
    on('pointermove', ({ buttons, movementX, movementY }) => {
      if (this.view !== 'orbit' || buttons !== 1) return;
      orbit.isFree = true;
      orbit.angle -= movementX * ORBIT.drag;
      orbit.tilt = clamp(orbit.tilt + movementY * ORBIT.drag, -0.05, 1.45);
    });
    on(
      'wheel',
      ({ deltaY }) => {
        if (this.view !== 'orbit') return;
        orbit.distance = clamp(orbit.distance * Math.exp(deltaY * 0.001), ...ORBIT.distances);
      },
      { passive: true },
    );
  }
}
