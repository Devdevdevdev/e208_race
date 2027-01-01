import { Vector3 } from 'three';

/** Radius of a dent (m), its depth for each point of damage (m), and the deepest there can be (m). */
const RADIUS = 0.9;
const DEPTH = 0.009;
const MAX_DEPTH = 0.24;
/** Distance over which the slope of a dent is measured (m). */
const STEP = 0.01;

/** Copy of a shape that can be dented without changing that of the other cars. */
export function createDentable(geometry) {
  const copy = geometry.clone();
  // A new object: clones share that of the original.
  const { position, normal } = geometry.attributes;
  copy.userData = { original: position.array, originalNormals: normal.array };
  return copy;
}

/** Gives a shape that was dented its first look back. */
export function straighten({ attributes: { position, normal }, userData }) {
  if (!userData.original) return;
  position.array.set(userData.original);
  normal.array.set(userData.originalNormals);
  position.needsUpdate = true;
  normal.needsUpdate = true;
}

/**
 * Pushes the metal in around `point`, more for a higher `damage`. How far a point moves only depends
 * on where it is, so that parts stay joined at their edges.
 */
export function dent({ attributes, userData }, point, damage) {
  const { position, normal } = attributes;
  const { original } = userData;
  const inwards = new Vector3(-point.x, 0, -point.z).normalize();
  const start = new Vector3();
  const place = new Vector3();
  const n = new Vector3();
  const slope = new Vector3();

  const getDepth = (x, y, z) => {
    const distance = Math.hypot(x - point.x, y - point.y, z - point.z) / RADIUS;
    if (distance >= 1) return 0;
    // Uneven, so that the metal looks crumpled, with folds that are wide enough for the mesh.
    const crumple = 0.85 + 0.15 * Math.sin(x * 11 + y * 9) * Math.sin(z * 12 - y * 7);
    return damage * DEPTH * (1 - distance ** 2) ** 2 * crumple;
  };

  for (let i = 0; i < position.count; i += 1) {
    start.fromArray(original, i * 3);
    const { x, y, z } = start;
    const depth = getDepth(x, y, z);
    if (depth === 0) continue;

    // Repeated hits must not fold the car in on itself.
    place.fromBufferAttribute(position, i);
    const room = Math.max(1 - place.distanceTo(start) / MAX_DEPTH, 0);
    place.addScaledVector(inwards, Math.min(depth, MAX_DEPTH) * room);
    position.setXYZ(i, place.x, place.y, place.z);

    // The surface turns with the slope of the dent.
    slope
      .set(
        getDepth(x + STEP, y, z) - depth,
        getDepth(x, y + STEP, z) - depth,
        getDepth(x, y, z + STEP) - depth,
      )
      .multiplyScalar(room / STEP);
    n.fromBufferAttribute(normal, i);
    n.addScaledVector(slope, -inwards.dot(n)).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
}
