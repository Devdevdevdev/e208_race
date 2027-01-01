import { Euler } from 'three';
import { Entity } from '@/core/Entity.js';
import { CarModel } from '@/entities/CarModel.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { smoothstep } from '@/utils/math.js';
import { getCarShape } from '@/vehicles/carShapes.js';

const OPACITY = 0.38;
/** It fades out between these distances from the player, so as not to hide the road (m). */
const FADE = [3, 9];
/** Between two updates, a longer move than this is a jump to another place (m). */
const MAX_STEP = 5;

const angles = new Euler(0, 0, 0, 'YXZ');

/** Drives the best lap again, next to the player. It can't be hit. */
export class GhostCar extends Entity {
  #model;
  /** Filled by the recording. */
  #pose = { position: this.position, heading: 0, pitch: 0, roll: 0 };

  /** Follows the best lap of a race. */
  constructor(race) {
    super();
    this.race = race;
    const { axleDistance, shape } = race.player.car.config;
    this.#model = new CarModel({ axleDistance, shape, ghost: true });
    this.object3D.add(this.#model.root);
    this.object3D.visible = false;
  }

  /** Of the box around it, in metres. */
  get size() {
    return getCarShape(this.race.player.car.config.shape).size;
  }

  setReflections(texture) {
    this.#model.setReflections(texture);
  }

  update() {
    const { player, record, state } = this.race;
    const last = this.position.clone();
    const isShown =
      state === RACE_STATES.RACING &&
      Boolean(record?.recording.placeAt(player.lapTime, this.#pose));
    const wasShown = this.object3D.visible;
    this.object3D.visible = isShown;
    if (!isShown) return;

    const { heading, pitch, roll } = this.#pose;
    this.quaternion.setFromEuler(angles.set(-pitch, heading, roll));
    // Don't slide from the finish line to the start of the next lap.
    if (!wasShown || last.distanceTo(this.position) > MAX_STEP) this.savePrevious();
    const gap = this.position.distanceTo(player.car.position);
    this.#model.opacity = OPACITY * smoothstep(gap, ...FADE);
  }
}
