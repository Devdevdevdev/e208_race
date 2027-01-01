import {
  box,
  cutThin,
  filter,
  lathe,
  merge,
  move,
  pitch,
  rounded,
  sheet,
  smooth,
  walls,
  weld,
} from './surface.js';

export const WHEEL = { radius: 0.325, width: 0.215 };
const RIM_RADIUS = 0.234;
/** Holes between the spokes. */
const HOLES = 10;

/** Side of the tyre and half of its tread, from the rim to the middle: [x, radius]. */
const SIDE = [
  [0.092, RIM_RADIUS - 0.004],
  [0.103, 0.243],
  [0.1095, 0.268],
  [0.108, 0.292],
  [0.1, 0.313],
  [0.09, 0.322],
  [0.078, 0.325],
];
const GROOVES = [
  [0.036, 0.325],
  [0.033, 0.316],
  [0.018, 0.316],
  [0.015, 0.325],
];

/** From the middle of the rim to its edge. It is hollow, with a raised edge. */
const FACE = [
  [0.07, 0],
  [0.071, 0.034],
  [0.062, 0.075],
  [0.085, 0.21],
  [0.1, 0.222],
  [0.1, 0.233],
  [0.092, 0.236],
];

const opposite = ([x, radius]) => [-x, radius];

/**
 * A wheel of the left side, around the X axis: { tyre, rim, barrel, disc, caliper, cap }. The caliper
 * doesn't turn with the wheel. `segments` sets how round it is.
 */
export function createWheel(segments, isDetailed) {
  const half = isDetailed ? [...SIDE, ...GROOVES] : [SIDE[0], SIDE[2], SIDE[4], SIDE[6]];
  const tyre = lathe([...half.map(opposite), ...half.toReversed()], segments, 50);

  const line = isDetailed ? FACE : [FACE[0], FACE[2], FACE[3], FACE[4], FACE[6]];
  const corners = [
    [-0.018, 0.092],
    [0.018, 0.092],
    [0.045, 0.203],
    [-0.045, 0.203],
  ];
  const slot = isDetailed ? rounded(corners, 0.014, 2) : corners;
  // One hole is cut into a slice of the face, which is then repeated.
  const turn = (Math.PI * 2) / HOLES;
  const slice = sheet(isDetailed ? 4 : 2, line.length - 1, (u, v) => {
    const [x, radius] = line[Math.round((1 - v) * (line.length - 1))];
    const angle = (u - 0.5) * turn;
    return [x, Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
  const [, spoke] = cutThin(slice, slot, ({ p: [, y, z] }) => [z, y]);
  const slices = Array.from({ length: HOLES }, (_, i) => pitch(spoke, i * turn));
  const spokes = smooth(merge(slices), 50);
  const edges = isDetailed
    ? filter(
        walls(weld(spokes), [-1, 0, 0], 0.022),
        ({ middle: [, y, z] }) => Math.hypot(y, z) < 0.22,
      )
    : { vertices: [], triangles: [] };

  const barrel = lathe(
    [
      [-0.098, 0.236],
      [-0.1, 0.226],
      [0.06, 0.212],
      [0.088, 0.216],
    ].toReversed(),
    segments,
  );
  const disc = lathe(
    [
      [0.018, 0.158],
      [0.018, 0.075],
      [0.032, 0.07],
      [0.032, 0],
    ],
    isDetailed ? 28 : 14,
  );
  const back = lathe(
    [
      [-0.02, 0],
      [-0.02, 0.222],
    ].toReversed(),
    segments,
  );
  const caliper = merge(
    [-0.42, 0, 0.42].map((turn) =>
      pitch(move(box([0.07, 0.062, 0.078], [0, 0, 0], { bevel: 0.012 }), [0.012, 0.142, 0]), turn),
    ),
  );
  const cap = lathe(
    [
      [0.079, 0],
      [0.077, 0.024],
      [0.066, 0.027],
    ].toReversed(),
    16,
  );
  return { tyre, rim: spokes, edges, barrel, back, disc, caliper: pitch(caliper, -1.1), cap };
}
