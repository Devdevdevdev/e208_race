import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { Entity } from '@/core/Entity.js';

const UP = new Vector3(0, 1, 0);
/** Metres between the edge of the road and the flags. */
const MARGIN = 1.2;
const NEXT_COLOR = '#ff8a1f';
const OTHER_COLOR = '#c9d3cf';

/** Two flags at each checkpoint. Those of the next one to go through are orange. */
export class CheckpointFlags extends Entity {
  #cloths;
  #next = null;
  #nextColor = new Color(NEXT_COLOR);
  #otherColor = new Color(OTHER_COLOR);
  #atmosphere;

  /** `atmosphere` has the light around, see rendering/Atmosphere.js. */
  constructor({ gates, track, atmosphere }) {
    super();
    // The finish line has its own banner.
    this.gates = gates.filter(({ finish }) => !finish);
    this.#atmosphere = atmosphere;

    const count = this.gates.length * 2;
    const cloth = new MeshBasicMaterial();
    // The same object: it follows the light.
    cloth.color = atmosphere.ambient;
    const poles = new InstancedMesh(
      new BoxGeometry(0.07, 2.6, 0.07).translate(0, 1.3, 0),
      new MeshStandardMaterial({ color: '#3a3f42' }),
      count,
    );
    this.#cloths = new InstancedMesh(
      new BoxGeometry(0.75, 1.5, 0.03).translate(0.4, 1.8, 0),
      cloth,
      count,
    );
    poles.castShadow = true;
    this.#cloths.castShadow = true;

    const matrix = new Matrix4();
    const size = new Vector3(1, 1, 1);
    this.gates.forEach(({ position, heading, width }, i) => {
      [1, -1].forEach((side, j) => {
        const reach = side * (width / 2 + MARGIN);
        const place = new Vector3(
          position.x + Math.cos(heading) * reach,
          0,
          position.z - Math.sin(heading) * reach,
        );
        place.y = track.heightAt(place);
        // The cloth points away from the road.
        const turn = new Quaternion().setFromAxisAngle(UP, heading + (side > 0 ? 0 : Math.PI));
        matrix.compose(place, turn, size);
        poles.setMatrixAt(i * 2 + j, matrix);
        this.#cloths.setMatrixAt(i * 2 + j, matrix);
        this.#cloths.setColorAt(i * 2 + j, this.#otherColor);
      });
    });
    this.object3D.add(poles, this.#cloths);
  }

  /** Shows which checkpoint is next. `gate` can also be the finish line. */
  set next(gate) {
    if (gate === this.#next) return;
    this.#paint(this.#next, this.#otherColor);
    // Bright even at night, as if it reflected the headlights.
    const boost = Math.max(0.75 / Math.max(this.#atmosphere.brightness, 0.05), 1);
    this.#paint(gate, this.#nextColor.clone().multiplyScalar(boost));
    this.#next = gate;
    this.#cloths.instanceColor.needsUpdate = true;
  }

  #paint(gate, color) {
    const index = this.gates.indexOf(gate);
    if (index < 0) return;
    this.#cloths.setColorAt(index * 2, color);
    this.#cloths.setColorAt(index * 2 + 1, color);
  }
}
