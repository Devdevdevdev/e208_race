import {
  DynamicDrawUsage,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
} from 'three';
import { createTreeMaterial } from '@/environment/treeMaterial.js';
import { getTreeShape } from '@/environment/treeShapes.js';

/** Numbers of a tree: x, y, z, rotation, width, height, age, health, tint, phase in the wind. */
export const TREE_SIZE = 10;
/** Most trees of one species drawn at once, for each level of detail. */
const CAPACITIES = [512, 2048];

/** Writes the numbers of a tree in `array`, starting at `offset`. */
export function writeTree(array, offset, tree) {
  const { x, y = 0, z, rotation, width, height, age, health, tint } = tree;
  const phase = Math.abs(Math.sin(x * 1.7 + z * 2.3));
  array.set([x, y, z, rotation, width, height, age, health, tint, phase], offset);
}

/** A shape of treeShapes.js, to be drawn `capacity` times with a different list of numbers each. */
export function createInstances(shape, capacity) {
  const geometry = new InstancedBufferGeometry();
  geometry.index = shape.geometry.index;
  geometry.setAttribute('normal', shape.geometry.attributes.normal);
  const buffer = new InstancedInterleavedBuffer(new Float32Array(capacity * TREE_SIZE), TREE_SIZE);
  geometry.setAttribute('iPlace', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('iForm', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('iShade', new InterleavedBufferAttribute(buffer, 2, 8));
  geometry.instanceCount = 0;
  return { geometry, buffer };
}

/**
 * Draws the trees that are close enough to have a shape: all those of a species in one go, whatever
 * their age and health, for each of the two levels of detail.
 */
export class TreeInstancer {
  root = new Group();
  /** By species, a list with each level: { mesh, buffer, count, capacity }. */
  #species = new Map();

  /** `getRanges(name)` gives the range of distances of each level, see createTreeMaterial(). */
  constructor({ names, look, getRanges }) {
    for (const name of names) {
      const levels = getRanges(name).map((range, level) => {
        const capacity = CAPACITIES[level];
        const { geometry, buffer } = createInstances(getTreeShape(name, level), capacity);
        buffer.setUsage(DynamicDrawUsage);
        const material = createTreeMaterial(name, look, { level, range });
        const mesh = new Mesh(geometry, material);
        mesh.customDepthMaterial = material.userData.depth;
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.root.add(mesh);
        return { mesh, buffer, count: 0, capacity };
      });
      this.#species.set(name, levels);
    }
  }

  clear() {
    for (const levels of this.#species.values()) for (const level of levels) level.count = 0;
  }

  /** Adds trees from a list of numbers: those from index `from` until `to`. */
  add(name, level, numbers, from, to) {
    const list = this.#species.get(name)[level];
    const end = Math.min(to, from + list.capacity - list.count);
    if (end <= from) return;
    const part = numbers.subarray(from * TREE_SIZE, end * TREE_SIZE);
    list.buffer.array.set(part, list.count * TREE_SIZE);
    list.count += end - from;
  }

  /** Sends the trees to the graphics card. Returns how many there are. */
  send() {
    let total = 0;
    for (const levels of this.#species.values()) {
      for (const { mesh, buffer, count } of levels) {
        mesh.visible = count > 0;
        mesh.geometry.instanceCount = count;
        total += count;
        if (count === 0) continue;
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, count * TREE_SIZE);
        buffer.needsUpdate = true;
      }
    }
    return total;
  }

  dispose() {
    this.root.removeFromParent();
    for (const { mesh } of [...this.#species.values()].flat()) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.customDepthMaterial.dispose();
    }
  }
}
