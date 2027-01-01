import { BufferGeometry, Float32BufferAttribute } from 'three';
import { clamp, lerp } from '@/utils/math.js';

/** Metres between two rows of points along the road. */
export const DETAIL = 2;

/**
 * A band along the road of a CircuitLayout, between two places along the lap. `sides` go from its left to its
 * right, for a band that is seen from above: [[side, height], ...], or a function that gives them for each
 * place. Heights are over the road, or over `getBase({ x, z }, at, side)` if there is one.
 */
export function createBand(layout, from, to, sides, { lift = 0, getBase = null } = {}) {
  const steps = Math.max(Math.ceil((to - from) / DETAIL), 1);
  const places = [];
  const uvs = [];
  const index = [];
  for (let k = 0; k <= steps; k += 1) {
    const at = lerp(from, to, k / steps);
    const list = typeof sides === 'function' ? sides(at) : sides;
    const columns = list.length;
    const { i, share, width, bank } = findPiece(layout, at);
    list.forEach(([side, height = 0], j) => {
      const { x, z } = smoothPlace(layout, i, share, side);
      const base = getBase
        ? getBase({ x, z }, at, side)
        : layout.landAt(x, z) + layout.getHeight(side, width, bank);
      places.push(x, base + height + lift, z);
      uvs.push(at, columns > 1 ? j / (columns - 1) : 0);
      if (k === 0 || j === 0) return;
      const [a, b] = [(k - 1) * columns + j - 1, (k - 1) * columns + j];
      const [c, d] = [k * columns + j - 1, k * columns + j];
      index.push(a, b, d, a, d, c);
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function findPiece(layout, at) {
  const { points, length } = layout;
  const wrapped = layout.gap(0, at);
  let i = Math.min(Math.floor((wrapped / length) * points.length), points.length - 1);
  while (i > 0 && points[i].at > wrapped) i -= 1;
  while (i < points.length - 1 && points[i + 1].at <= wrapped) i += 1;
  const near = points[i];
  const next = points[(i + 1) % points.length];
  const share = clamp((wrapped - near.at) / near.size, 0, 1);
  return { i, share, width: near.width, bank: lerp(near.bank, next.bank, share) };
}

/** On a smooth curve through the points of the road, without corners between its pieces. */
function smoothPlace({ points }, i, t, side) {
  const count = points.length;
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => {
    const { x, z, left } = points[(i + k + count) % count];
    return { x: x + left.x * side, z: z + left.z * side };
  });
  const curve = (key) =>
    0.5 *
    (2 * b[key] +
      (c[key] - a[key]) * t +
      (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key]) * t ** 2 +
      (3 * b[key] - a[key] - 3 * c[key] + d[key]) * t ** 3);
  return { x: curve('x'), z: curve('z') };
}
