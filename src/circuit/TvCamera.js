import { toWorld } from '@/tracks/trackFormat.js';
import { clamp, lerp, radToDeg } from '@/utils/math.js';

/** A camera stays on the car until another one is this much closer (m). */
const PATIENCE = 25;
/** The car fills about this share of the picture; view angles (degrees), and how fast they change. */
const FRAMING = 11;
const VIEWS = [9, 55];
const ZOOM_SPEED = 2.2;

/** Metres between the cameras of a rally stage, and how far from the edge of the road they can be. */
const STAGE_SPACING = 55;
const STAGE_SIDES = [2.2, 3.4, 1.2];
/** Their height (m), and the room that they need between the trees. */
const STAGE_HEIGHT = 2.6;
const STAGE_ROOM = 5;

/** Places of the cameras of a circuit, given its CircuitLayout. */
export function getCircuitCameras(circuit) {
  return circuit.definition.cameraPositions.map((camera) => {
    const { x, z } = toWorld(camera);
    return { x, z, height: circuit.landAt(x, z) + (camera.height ?? 5) };
  });
}

/** Places along a rally stage, where there is the most room between the trees. */
export function findStageCameras(course, track) {
  const count = Math.max(Math.round(course.length / STAGE_SPACING), 4);
  return Array.from({ length: count }, (_, i) => {
    const distance = (i * course.length) / count;
    const { width } = course.at(distance);
    const places = STAGE_SIDES.flatMap((gap) => [1, -1].map((way) => way * (width / 2 + gap))).map(
      (side) => {
        const { position } = course.at(distance, side);
        const near = track.obstaclesNear(position, STAGE_ROOM);
        const gaps = [...near].map((one) => position.distanceTo(one.position) - one.radius);
        return { position, room: Math.min(STAGE_ROOM, ...gaps) };
      },
    );
    const { position } = places.reduce((best, one) => (one.room > best.room + 0.4 ? one : best));
    return { x: position.x, z: position.z, height: position.y + STAGE_HEIGHT };
  });
}

/** Cameras next to the track, one after the other, as on television. */
export class TvCamera {
  #cameras;
  #current = null;
  #view = VIEWS[1];

  /** `cameras` are the places: [{ x, z, height }], in world space. */
  constructor(cameras) {
    this.#cameras = cameras;
  }

  /** Takes the best camera at once, as if the car had just come. */
  restart() {
    this.#current = null;
  }

  /** Points `camera` at a car. Call once per frame. */
  place(camera, { position }, dt) {
    const gap = ({ x, z }) => Math.hypot(x - position.x, z - position.z);
    const closest = this.#cameras.reduce((best, one) => (gap(one) < gap(best) ? one : best));
    const isNew = !this.#current || gap(this.#current) > gap(closest) + PATIENCE;
    if (isNew) this.#current = closest;
    const { x, z, height } = this.#current;
    const distance = Math.max(gap(this.#current), 3);
    const wanted = clamp(radToDeg(2 * Math.atan(FRAMING / 2 / distance)), ...VIEWS);
    this.#view = isNew ? wanted : lerp(this.#view, wanted, 1 - Math.exp(-ZOOM_SPEED * dt));
    camera.position.set(x, height, z);
    camera.lookAt(position.x, position.y + 0.6, position.z);
    camera.fov = this.#view;
    camera.updateProjectionMatrix();
  }
}
