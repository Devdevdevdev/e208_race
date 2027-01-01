import { Mesh, Quaternion, Vector3 } from 'three';
import { Entity } from '@/core/Entity.js';
import { createInstances, writeTree } from '@/environment/TreeInstancer.js';
import { createTreeMaterial } from '@/environment/treeMaterial.js';
import { getTreeShape } from '@/environment/treeShapes.js';

const UP = new Vector3(0, 1, 0);
/** It ends up almost flat, held by its branches (radians). */
const FINAL_ANGLE = 1.45;
/** How quickly it falls: rotation at the start (rad/s), and how much it speeds up (rad/s²). */
const FIRST_SPEED = 0.9;
const ACCELERATION = 5;

/** A tree that a car knocked down. It falls away from the car, and stays there. */
export class FallenTree extends Entity {
  #angle = 0;
  #speed = FIRST_SPEED;
  #axis;
  #standing = new Quaternion();

  /**
   * `item` is the tree's entry in the scenery, `look` that of the whole forest, and `direction` where
   * it falls.
   */
  constructor({ item, look, direction }) {
    super({ position: item });
    this.#axis = new Vector3().crossVectors(UP, direction).normalize();
    this.#standing.setFromAxisAngle(UP, item.rotation);
    this.quaternion.copy(this.#standing);

    const { geometry, buffer } = createInstances(getTreeShape(item.kind, 0), 1);
    // Placed and turned by this entity, and too low for the wind.
    writeTree(buffer.array, 0, { ...item, x: 0, y: 0, z: 0, rotation: 0 });
    geometry.instanceCount = 1;
    const material = createTreeMaterial(item.kind, { ...look, windSpeed: { value: 0 } });
    const mesh = new Mesh(geometry, material);
    mesh.customDepthMaterial = material.userData.depth;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.object3D.add(mesh);
  }

  update(dt) {
    if (this.#angle >= FINAL_ANGLE) return;
    this.#speed += ACCELERATION * Math.sin(this.#angle + 0.1) * dt;
    this.#angle = Math.min(this.#angle + this.#speed * dt, FINAL_ANGLE);
    this.quaternion.setFromAxisAngle(this.#axis, this.#angle).multiply(this.#standing);
  }
}
