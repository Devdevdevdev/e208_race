import { Group, Quaternion, Vector3 } from 'three';

/**
 * Base class for anything that exists in the game world.
 *
 * `position` and `quaternion` are the simulated state: change these. `object3D` is what gets
 * drawn: add meshes to it, but don't move it, as it is overwritten every frame.
 */
export class Entity {
  #previousPosition = new Vector3();
  #previousQuaternion = new Quaternion();

  constructor({ position, quaternion } = {}) {
    /** Metres. */
    this.position = new Vector3();
    this.quaternion = new Quaternion();
    if (position) this.position.copy(position);
    if (quaternion) this.quaternion.copy(quaternion);

    this.object3D = new Group();
    /** Collision box (a Three.js Box3) relative to the entity, or null if it can't be hit. */
    this.hitbox = null;
    /** Set by Scene.add() and Scene.remove(). */
    this.scene = null;

    // Not savePrevious() and interpolate(): a subclass may override them, and isn't ready yet.
    this.#previousPosition.copy(this.position);
    this.#previousQuaternion.copy(this.quaternion);
    this.object3D.position.copy(this.position);
    this.object3D.quaternion.copy(this.quaternion);
  }

  /** update(dt): advance by dt seconds. */
  update() {}

  /**
   * Remembers the current state as the starting point for interpolation. The game does this
   * before each update; call it after a teleport to avoid a visible slide.
   */
  savePrevious() {
    this.#previousPosition.copy(this.position);
    this.#previousQuaternion.copy(this.quaternion);
  }

  /** Places object3D between the last two updates, for smooth motion at any refresh rate. */
  interpolate(alpha) {
    this.object3D.position.lerpVectors(this.#previousPosition, this.position, alpha);
    this.object3D.quaternion.slerpQuaternions(this.#previousQuaternion, this.quaternion, alpha);
  }
}
