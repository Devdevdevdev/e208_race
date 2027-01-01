import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Matrix4,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Length that the picture of the livery covers (m), see createFormulaLivery() in livery.js. */
export const FORMULA_LENGTH = 4.9;
/** Height in the picture of the top of the body, and of the middle of the side pods, from 0 to 1. */
export const FORMULA_PLACES = { body: 0.25, leftPod: 0.62, rightPod: 0.86 };

const CARBON = '#15171a';
const DARK = '#08090a';
const STEEL = '#8d9298';

/** Metres: wheels, from the middle of the car. */
export const FORMULA_WHEELS = {
  front: { radius: 0.345, x: 0.78, width: 0.29 },
  rear: { radius: 0.345, x: 0.76, width: 0.35 },
};
export const FORMULA_AXLES = 1.45;

/** Where the moving flap of the rear wing turns (m). */
export const FORMULA_FLAP = { y: 0.93, z: -2.2, width: 1.02 };

/** Slices of the body, from the nose to the tail: place, width, bottom and top (m). */
const BODY = [
  [2.3, 0.12, 0.25, 0.31],
  [2.2, 0.2, 0.22, 0.36],
  [1.9, 0.27, 0.2, 0.44],
  [1.45, 0.36, 0.18, 0.56],
  [1.0, 0.47, 0.14, 0.64],
  [0.62, 0.56, 0.12, 0.67],
  [0.4, 0.62, 0.11, 0.62],
  [0, 0.66, 0.11, 0.6],
  [-0.34, 0.64, 0.11, 0.62],
  [-0.46, 0.5, 0.11, 0.94],
  [-0.6, 0.46, 0.11, 1.0],
  [-0.95, 0.42, 0.12, 0.93],
  [-1.4, 0.33, 0.14, 0.76],
  [-1.85, 0.24, 0.18, 0.56],
  [-2.15, 0.17, 0.24, 0.42],
];
/** The same for the side pod on the left, with how far its middle is to the side. */
const POD = [
  [0.42, 0.36, 0.24, 0.54, 0.52],
  [0.3, 0.44, 0.17, 0.58, 0.55],
  [-0.1, 0.48, 0.12, 0.58, 0.56],
  [-0.6, 0.45, 0.11, 0.53, 0.53],
  [-1.05, 0.34, 0.11, 0.42, 0.42],
  [-1.45, 0.22, 0.12, 0.31, 0.29],
  [-1.7, 0.12, 0.13, 0.24, 0.2],
];

/** Points around a slice and between two of them, and sides of round parts, by level of detail. */
const DETAILS = [
  { around: 40, between: 4, round: 40, tube: 12 },
  { around: 20, between: 2, round: 20, tube: 6 },
  { around: 10, between: 1, round: 12, tube: 4 },
];

const smooth = (a, b, c, d, t) =>
  0.5 *
  (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);

/** More slices, along a smooth curve through those of the list. */
function refine(slices, between) {
  const result = [];
  for (let i = 0; i < slices.length - 1; i += 1) {
    const at = (k) => slices[Math.min(Math.max(k, 0), slices.length - 1)];
    for (let k = 0; k < between; k += 1) {
      const t = k / between;
      result.push(
        slices[i].map((_, j) => smooth(at(i - 1)[j], at(i)[j], at(i + 1)[j], at(i + 2)[j], t)),
      );
    }
  }
  return [...result, slices.at(-1)];
}

/**
 * A closed tube through the slices, square with round corners. The picture on it is in metres along
 * the car, and around it from its top (or its outer side), so that nothing is stretched.
 */
function loft(slices, { around, between }, { place, from = 0.25, mirrored = false, power = 0.62 }) {
  const rows = refine(slices, between);
  const positions = [];
  const uvs = [];
  const curve = (value) => Math.sign(value) * Math.abs(value) ** power;
  for (const [z, width, bottom, top, x = 0] of rows) {
    const ring = Array.from({ length: around + 1 }, (_, i) => {
      // From the side opposite to `from`, all the way around.
      const angle = (from - 0.5 + i / around) * Math.PI * 2;
      return [
        x + (width / 2) * curve(Math.cos(angle)),
        (bottom + top) / 2 + ((top - bottom) / 2) * curve(Math.sin(angle)),
      ];
    });
    const lengths = [0];
    for (let i = 1; i <= around; i += 1) {
      const step = Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
      lengths.push(lengths[i - 1] + step);
    }
    ring.forEach(([px, py], i) => {
      positions.push(px, py, z);
      const along = (mirrored ? -z : z) / FORMULA_LENGTH + 0.5;
      const across = (lengths[i] - lengths[around] / 2) / FORMULA_LENGTH;
      // On the left side, the ring goes up. On the others, it goes the other way.
      uvs.push(along, place + across * (from === 0 ? 1 : -1));
    });
  }
  const indices = [];
  const size = around + 1;
  for (let row = 0; row < rows.length - 1; row += 1) {
    for (let i = 0; i < around; i += 1) {
      const a = row * size + i;
      // The rows go to the back of the car.
      indices.push(a, a + size, a + 1, a + 1, a + size, a + size + 1);
    }
  }
  for (const [row, isFront] of [
    [0, true],
    [rows.length - 1, false],
  ]) {
    for (let i = 1; i < around - 1; i += 1) {
      const start = row * size;
      indices.push(
        ...(isFront ? [start, start + i, start + i + 1] : [start, start + i + 1, start + i]),
      );
    }
  }
  return build(positions, uvs, indices);
}

function build(positions, uvs, indices) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** The other side of the car. */
function mirror(geometry) {
  const copy = geometry.clone().scale(-1, 1, 1);
  const index = copy.index.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  copy.computeVertexNormals();
  return copy;
}

/** A wing from side to side: `rise` lifts its ends, `sweep` moves them back. */
function blade({ width, chord, y, z, angle, rise = 0, sweep = 0, steps = 10, thickness = 0.1 }) {
  // The outline of a wing upside down, from its front edge along the top and back underneath.
  const outline = [
    [0, 0],
    [0.12, 0.35],
    [0.5, 0.25],
    [1, 0.05],
    [0.6, -0.55],
    [0.25, -0.75],
    [0.06, -0.45],
  ];
  const positions = [];
  const uvs = [];
  const indices = [];
  const count = outline.length;
  for (let i = 0; i <= steps; i += 1) {
    const share = (i / steps) * 2 - 1;
    const end = share * share;
    for (const [along, up] of outline) {
      const back = along * chord;
      const height = up * chord * thickness;
      positions.push(
        (share * width) / 2,
        y + rise * end + back * Math.sin(angle) + height * Math.cos(angle),
        z - sweep * end - back * Math.cos(angle) + height * Math.sin(angle),
      );
      uvs.push(0.02 + 0.03 * along, 0.97 + 0.02 * share);
    }
    if (i === steps) continue;
    for (let k = 0; k < count; k += 1) {
      const a = i * count + k;
      const b = i * count + ((k + 1) % count);
      indices.push(a, b, a + count, b, b + count, a + count);
    }
  }
  for (let k = 1; k < count - 1; k += 1) {
    const last = steps * count;
    indices.push(0, k + 1, k, last, last + k, last + k + 1);
  }
  return build(positions, uvs, indices);
}

/** A plate seen from the side or from above, with some thickness. `points` go around it. */
function plate(points, from, to, toPlace) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const area = points.reduce((sum, [a, b], i) => {
    const [c, d] = points[(i + 1) % points.length];
    return sum + a * d - b * c;
  }, 0);
  const list = area > 0 ? points : [...points].reverse();
  const add = (a, b, depth) => {
    positions.push(...toPlace(a, b, depth));
    uvs.push(0.03 + a * 0.01, 0.97 + b * 0.01);
    return positions.length / 3 - 1;
  };
  const front = list.map(([a, b]) => add(a, b, to));
  const back = list.map(([a, b]) => add(a, b, from));
  for (let i = 1; i < list.length - 1; i += 1) {
    indices.push(front[0], front[i], front[i + 1], back[0], back[i + 1], back[i]);
  }
  list.forEach((point, i) => {
    const next = list[(i + 1) % list.length];
    const corners = [add(...point, from), add(...next, from), add(...next, to), add(...point, to)];
    indices.push(corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]);
  });
  return build(positions, uvs, indices);
}
/** `points` are [z, y], and it stands `x` from the middle. */
const sidePlate = (points, x, thickness = 0.014) =>
  plate(points, x - thickness / 2, x + thickness / 2, (z, y, depth) => [-depth + 2 * x, y, z]);
/** `points` are [x, z]. */
const flatPlate = (points, y, thickness = 0.02) =>
  plate(points, y - thickness, y, (x, z, depth) => [x, 2 * y - thickness - depth, z]);

/** A rod between two points. */
function rod(from, to, radius, sides) {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const along = b.clone().sub(a);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize());
  return new CylinderGeometry(radius, radius, along.length(), Math.max(sides, 4), 1).applyMatrix4(
    new Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)),
  );
}

const both = (geometry) => [geometry, mirror(geometry)];

/** Puts the pieces of each material together: [{ material, geometry }]. */
function collect(pieces) {
  const groups = new Map();
  for (const [material, color, geometry] of pieces) {
    const { r, g, b } = new Color(color ?? '#ffffff');
    const { count } = geometry.attributes.position;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) colors.set([r, g, b], i * 3);
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    if (!groups.has(material)) groups.set(material, []);
    groups.get(material).push(geometry);
  }
  return [...groups].map(([material, list]) => ({ material, geometry: mergeGeometries(list) }));
}

function createBody(detail) {
  const { round, tube } = detail;
  const pieces = [];
  const add = (material, color, ...geometries) => {
    for (const geometry of geometries) pieces.push([material, color, geometry]);
  };
  const places = FORMULA_PLACES;
  add('paint', null, loft(BODY, detail, { place: places.body }));
  // Pictures on the left pod go the other way, to be read from its side.
  add('paint', null, loft(POD, detail, { place: places.leftPod, from: 0, mirrored: true }));
  const right = POD.map(([z, width, bottom, top, x]) => [z, width, bottom, top, -x]);
  add('paint', null, loft(right, detail, { place: places.rightPod, from: 0.5 }));

  // Mouths of the pods and of the air box.
  const mouth = (width, height, x, y, z) =>
    new SphereGeometry(0.5, round, 8).scale(width, height, 0.03).translate(x, y, z);
  add('matte', DARK, mouth(0.3, 0.24, 0.52, 0.39, 0.415), mouth(0.3, 0.24, -0.52, 0.39, 0.415));
  add('matte', DARK, mouth(0.2, 0.14, 0, 0.89, -0.44));

  // Floor, with room for the rear wheels, and what is under the tail.
  const floor = [
    [0.3, 1.15],
    [0.62, 0.7],
    [0.82, 0.2],
    [0.82, -0.75],
    [0.55, -1.02],
    [0.5, -2.0],
  ];
  const outline = [...floor, ...floor.map(([x, z]) => [-x, z]).reverse()];
  add('matte', CARBON, flatPlate(outline, 0.095));
  for (const x of [-0.42, -0.21, 0, 0.21, 0.42]) {
    add(
      'matte',
      CARBON,
      sidePlate([[-1.75, 0.09], [-2.2, 0.12], [-2.2, 0.3], [-1.85, 0.22]], x), // prettier-ignore
    );
  }
  add('matte', CARBON, new BoxGeometry(0.98, 0.016, 0.5).rotateX(0.42).translate(0, 0.21, -1.98));

  // Cockpit: the opening, the driver and what protects them.
  add(
    'matte',
    DARK,
    new SphereGeometry(0.5, round, 8).scale(0.44, 0.06, 0.78).translate(0, 0.62, 0.05),
  );
  const seat = [
    [0.22, 0.66, 0.2],
    [0.24, 0.7, -0.12],
    [0.17, 0.73, -0.34],
    [0, 0.74, -0.38],
  ];
  const along = [
    ...seat,
    ...seat
      .slice(0, -1)
      .map(([x, y, z]) => [-x, y, z])
      .reverse(),
  ];
  const curve = (points) => new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  add('matte', '#1f2226', new TubeGeometry(curve(along), round, 0.05, tube));
  add('matte', '#2b2f36', new BoxGeometry(0.4, 0.16, 0.24).translate(0, 0.62, -0.18));
  add(
    'gloss',
    '#f3f3ee',
    new SphereGeometry(0.135, round, 14).scale(0.95, 1.05, 1.12).translate(0, 0.8, -0.1),
  );
  add('gloss', '#0b0d10', new SphereGeometry(0.128, round, 10, 0.55, Math.PI - 1.1, 1.2, 0.5).scale(1, 1.05, 1.24).rotateY(Math.PI).translate(0, 0.805, -0.1)); // prettier-ignore
  const ring = [
    [0.33, 0.62, -0.42],
    [0.35, 0.86, -0.32],
    [0.33, 0.97, 0],
    [0.23, 0.985, 0.34],
    [0, 0.975, 0.5],
  ];
  const halo = [
    ...ring,
    ...ring
      .slice(0, -1)
      .map(([x, y, z]) => [-x, y, z])
      .reverse(),
  ];
  add('gloss', CARBON, new TubeGeometry(curve(halo), round, 0.028, tube));
  const strut = [
    [0, 0.975, 0.5],
    [0, 0.86, 0.66],
    [0, 0.66, 0.78],
  ];
  add('gloss', CARBON, new TubeGeometry(curve(strut), 8, 0.02, tube));

  // Mirrors
  add('gloss', CARBON, ...both(rod([0.3, 0.6, 0.55], [0.52, 0.72, 0.52], 0.01, tube)));
  add('paint', null, ...both(new BoxGeometry(0.17, 0.07, 0.05).translate(0.58, 0.73, 0.52)));

  // Front wing: the lower blade is of carbon, the others have the color of the car.
  const steps = round / 2;
  add(
    'gloss',
    CARBON,
    blade({ width: 1.78, chord: 0.34, y: 0.1, z: 2.44, angle: 0.08, sweep: 0.2, steps }),
  );
  add(
    'paint',
    null,
    blade({
      width: 1.76,
      chord: 0.2,
      y: 0.14,
      z: 2.24,
      angle: 0.34,
      rise: 0.03,
      sweep: 0.2,
      steps,
    }),
  );
  add(
    'gloss',
    CARBON,
    blade({
      width: 1.74,
      chord: 0.14,
      y: 0.215,
      z: 2.1,
      angle: 0.55,
      rise: 0.04,
      sweep: 0.2,
      steps,
    }),
  );
  add('paint', null, ...both(sidePlate([[2.3, 0.07], [2.3, 0.2], [1.95, 0.36], [1.85, 0.34], [1.85, 0.07]], 0.885))); // prettier-ignore
  add('gloss', CARBON, ...both(sidePlate([[2.32, 0.11], [2.2, 0.28], [2.0, 0.26], [2.1, 0.11]], 0.085))); // prettier-ignore

  // Rear wing, without its flap.
  const { width } = FORMULA_FLAP;
  add('gloss', CARBON, blade({ width, chord: 0.24, y: 0.86, z: -1.98, angle: 0.18, steps }));
  add('paint', null, ...both(sidePlate([[-1.9, 0.98], [-2.4, 1.04], [-2.4, 0.62], [-2.2, 0.5], [-1.95, 0.76]], width / 2 + 0.008))); // prettier-ignore
  add('gloss', CARBON, ...both(sidePlate([[-1.96, 0.88], [-2.08, 0.88], [-2.14, 0.36], [-1.98, 0.36]], 0.09))); // prettier-ignore
  add('gloss', CARBON, blade({ width: 0.95, chord: 0.16, y: 0.46, z: -2.06, angle: 0.3, steps }));
  add('paint', null, sidePlate([[-0.75, 0.96], [-1.75, 0.94], [-1.8, 0.56], [-1.4, 0.72]], 0, 0.012)); // prettier-ignore

  // Suspension
  for (const [z, x, y, inner] of [
    [FORMULA_AXLES, 0.66, 0.35, [0.19, 0.17]],
    [-FORMULA_AXLES, 0.62, 0.35, [0.16, 0.2]],
  ]) {
    for (const [up, ahead] of [
      [0.12, 0.2],
      [0.12, -0.2],
      [-0.12, 0.2],
      [-0.12, -0.2],
    ]) {
      // prettier-ignore
      const foot = [inner[0], y + up * 0.75 - 0.02, z + ahead];
      add('gloss', CARBON, ...both(rod(foot, [x, y + up, z], 0.013, tube)));
    }
    add(
      'gloss',
      CARBON,
      ...both(rod([inner[1], y - 0.02, z + 0.08], [x, y + 0.01, z + 0.09], 0.01, tube)),
    );
  }

  // Lights
  add('tail', null, new BoxGeometry(0.09, 0.13, 0.03).translate(0, 0.32, -2.19));
  add(
    'tail',
    null,
    ...both(new BoxGeometry(0.012, 0.22, 0.03).translate(width / 2 + 0.01, 0.84, -2.4)),
  );
  add(
    'lamp',
    null,
    ...both(new BoxGeometry(0.05, 0.02, 0.09).rotateX(0.5).translate(0.075, 0.375, 2.09)),
  );
  return collect(pieces);
}

/** A wheel with its middle at 0. Its outer side is on the left (+x). */
function createWheel({ radius, width }, { round, tube }) {
  const half = width / 2;
  const rim = radius * 0.68;
  const lathe = (points) =>
    new LatheGeometry(
      points.map(([out, x]) => new Vector2(out, x)),
      round,
    ).rotateZ(-Math.PI / 2);
  const spinning = [
    [
      'matte',
      '#131415',
      lathe([
        [rim, -half * 0.86],
        [radius * 0.86, -half],
        [radius * 0.97, -half * 0.86],
        [radius, -half * 0.55],
        [radius, half * 0.55],
        [radius * 0.97, half * 0.86],
        [radius * 0.86, half],
        [rim, half * 0.86],
      ]),
    ],
    ['metal', '#2c2f34', lathe([[rim, half * 0.86], [rim * 0.95, half * 0.7], [rim * 0.93, -half * 0.86]])], // prettier-ignore
    [
      'gloss',
      '#17191c',
      new CylinderGeometry(0.045, 0.055, 0.05, round)
        .rotateZ(-Math.PI / 2)
        .translate(half * 0.55, 0, 0),
    ],
  ];
  const spokes = 9;
  for (let i = 0; i < spokes; i += 1) {
    const angle = (i / spokes) * Math.PI * 2;
    for (const lean of [-0.14, 0.14]) {
      const at = (out, turn) => [Math.cos(angle + turn) * out, Math.sin(angle + turn) * out];
      const spoke = rod(
        [half * 0.5, ...at(0.03, 0)],
        [half * 0.66, ...at(rim * 0.95, lean)],
        0.011,
        tube,
      );
      spinning.push(['metal', '#6d7278', spoke]);
    }
  }
  const disc = new RingGeometry(rim * 0.4, rim * 0.82, round).rotateY(Math.PI / 2);
  const back = new CylinderGeometry(rim * 0.9, rim * 0.9, 0.02, round).rotateZ(Math.PI / 2);
  return {
    spinning: collect([...spinning, ['disc', null, disc.translate(half * 0.18, 0, 0)]]),
    still: collect([
      ['matte', DARK, back.translate(-half * 0.5, 0, 0)],
      ['gloss', STEEL, new BoxGeometry(0.06, 0.13, 0.08).translate(half * 0.18, 0.02, -rim * 0.68)],
    ]),
  };
}

let levels = null;

/** Levels of detail of the single-seater, as those of vehicles/carAssets.js. Made once, for all the cars. */
export function getFormulaLevels() {
  levels ??= DETAILS.map((detail) => ({
    body: createBody(detail),
    front: createWheel(FORMULA_WHEELS.front, detail),
    rear: createWheel(FORMULA_WHEELS.rear, detail),
  }));
  return levels;
}

/** The flap of the rear wing. It turns around its front edge. */
export const createFormulaFlap = () =>
  collect([
    [
      'paint',
      null,
      blade({ width: FORMULA_FLAP.width, chord: 0.2, y: 0, z: 0, angle: 0, steps: 4 }),
    ],
  ])[0].geometry;
