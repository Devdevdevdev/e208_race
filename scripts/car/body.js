import { map, normalize, sheet } from './surface.js';

/**
 * The shape of the left half of the body, as a net of points [x, y, z] that a smooth surface follows
 * without touching them. x goes to the left, y up and z forward, in metres.
 *
 * Each row is a line around the car, from the middle of the front to the middle of the rear, and the
 * rows go from the sill to the middle of the roof. The columns are:
 *
 *   0-3 front · 4-5 front wing · 6-9 doors · 10-11 rear wing · 12-15 rear
 */
// prettier-ignore
const NET = [
  // Under the sill
  [[0, 0.15, 1.84], [0.28, 0.15, 1.83], [0.52, 0.15, 1.77], [0.7, 0.15, 1.64], [0.78, 0.15, 1.48], [0.8, 0.15, 1.25], [0.79, 0.15, 0.85], [0.78, 0.15, 0.35], [0.78, 0.15, -0.1], [0.78, 0.15, -0.55], [0.8, 0.15, -1], [0.8, 0.15, -1.3], [0.77, 0.18, -1.56], [0.66, 0.19, -1.74], [0.36, 0.195, -1.81], [0, 0.195, -1.82]],
  // Sill
  [[0, 0.17, 2], [0.3, 0.17, 1.985], [0.58, 0.17, 1.915], [0.79, 0.17, 1.755], [0.875, 0.17, 1.55], [0.895, 0.17, 1.25], [0.865, 0.17, 0.85], [0.845, 0.17, 0.35], [0.84, 0.17, -0.1], [0.85, 0.17, -0.55], [0.885, 0.17, -1], [0.9, 0.17, -1.3], [0.865, 0.192, -1.65], [0.75, 0.202, -1.86], [0.43, 0.207, -1.95], [0, 0.207, -1.965]],
  [[0, 0.36, 2.05], [0.3, 0.36, 2.035], [0.59, 0.36, 1.965], [0.81, 0.36, 1.8], [0.895, 0.36, 1.57], [0.935, 0.36, 1.25], [0.88, 0.36, 0.85], [0.85, 0.36, 0.35], [0.845, 0.36, -0.1], [0.855, 0.36, -0.55], [0.927, 0.36, -1], [0.945, 0.36, -1.3], [0.89, 0.4, -1.67], [0.78, 0.42, -1.9], [0.44, 0.43, -1.995], [0, 0.43, -2.01]],
  // Middle of the doors
  [[0, 0.53, 2.055], [0.3, 0.53, 2.04], [0.585, 0.53, 1.97], [0.805, 0.53, 1.81], [0.9, 0.54, 1.58], [0.945, 0.55, 1.25], [0.872, 0.55, 0.85], [0.842, 0.55, 0.35], [0.836, 0.55, -0.1], [0.852, 0.55, -0.55], [0.937, 0.55, -1], [0.955, 0.56, -1.3], [0.895, 0.57, -1.67], [0.78, 0.59, -1.895], [0.44, 0.6, -1.99], [0, 0.6, -2.005]],
  [[0, 0.677, 2.05], [0.3, 0.677, 2.03], [0.58, 0.677, 1.96], [0.795, 0.682, 1.805], [0.895, 0.697, 1.573], [0.935, 0.713, 1.251], [0.898, 0.715, 0.85], [0.893, 0.72, 0.35], [0.89, 0.73, -0.1], [0.902, 0.74, -0.55], [0.927, 0.745, -1], [0.945, 0.75, -1.3], [0.885, 0.75, -1.65], [0.77, 0.755, -1.86], [0.44, 0.76, -1.95], [0, 0.76, -1.965]],
  // Shoulder, and front edge of the bonnet
  [[0, 0.795, 2.015], [0.295, 0.795, 1.995], [0.565, 0.797, 1.925], [0.77, 0.81, 1.775], [0.87, 0.828, 1.559], [0.885, 0.853, 1.254], [0.858, 0.87, 0.85], [0.845, 0.88, 0.35], [0.845, 0.89, -0.1], [0.85, 0.9, -0.55], [0.88, 0.91, -1], [0.88, 0.92, -1.3], [0.845, 0.92, -1.61], [0.74, 0.925, -1.8], [0.43, 0.935, -1.885], [0, 0.935, -1.9]],
  [[0, 0.851, 1.93], [0.285, 0.851, 1.91], [0.54, 0.851, 1.845], [0.725, 0.866, 1.705], [0.815, 0.882, 1.508], [0.835, 0.899, 1.228], [0.83, 0.925, 0.85], [0.825, 0.94, 0.35], [0.82, 0.955, -0.1], [0.82, 0.97, -0.55], [0.825, 0.985, -1], [0.82, 1, -1.28], [0.785, 1.01, -1.55], [0.705, 1.018, -1.76], [0.4, 1.018, -1.85], [0, 1.018, -1.865]],
  // Middle of the bonnet, and foot of the side windows
  [[0, 0.93, 1.49], [0.25, 0.93, 1.48], [0.47, 0.927, 1.44], [0.62, 0.93, 1.36], [0.715, 0.928, 1.228], [0.76, 0.929, 1.048], [0.79, 0.945, 0.76], [0.79, 0.96, 0.33], [0.785, 0.975, -0.1], [0.785, 0.99, -0.53], [0.785, 1.01, -0.96], [0.775, 1.025, -1.22], [0.74, 1.04, -1.47], [0.665, 1.053, -1.7], [0.38, 1.058, -1.79], [0, 1.058, -1.805]],
  // Foot of the windscreen
  [[0, 0.993, 1.02], [0.23, 0.993, 1.01], [0.44, 0.99, 0.975], [0.59, 0.986, 0.925], [0.68, 0.976, 0.86], [0.73, 0.965, 0.775], [0.76, 0.967, 0.6], [0.76, 0.987, 0.28], [0.755, 1.002, -0.1], [0.755, 1.017, -0.51], [0.75, 1.037, -0.91], [0.735, 1.052, -1.19], [0.7, 1.067, -1.46], [0.62, 1.078, -1.64], [0.35, 1.083, -1.735], [0, 1.083, -1.75]],
  // Middle of the windows
  [[0, 1.18, 0.6], [0.215, 1.18, 0.59], [0.41, 1.175, 0.565], [0.55, 1.165, 0.525], [0.625, 1.155, 0.47], [0.66, 1.15, 0.41], [0.68, 1.155, 0.31], [0.687, 1.17, 0.12], [0.687, 1.18, -0.15], [0.685, 1.2, -0.52], [0.678, 1.205, -0.88], [0.665, 1.21, -1.15], [0.635, 1.212, -1.41], [0.57, 1.214, -1.595], [0.32, 1.217, -1.69], [0, 1.217, -1.705]],
  // Top of the windows
  [[0, 1.35, 0.2], [0.2, 1.35, 0.19], [0.375, 1.345, 0.17], [0.49, 1.332, 0.14], [0.553, 1.32, 0.1], [0.583, 1.314, 0.05], [0.598, 1.318, -0.02], [0.603, 1.33, -0.12], [0.603, 1.335, -0.27], [0.603, 1.348, -0.52], [0.597, 1.346, -0.83], [0.587, 1.342, -1.09], [0.56, 1.334, -1.34], [0.505, 1.327, -1.525], [0.285, 1.325, -1.62], [0, 1.325, -1.635]],
  // Edge of the roof
  [[0, 1.405, 0], [0.18, 1.405, -0.01], [0.33, 1.4, -0.03], [0.43, 1.39, -0.05], [0.478, 1.385, -0.08], [0.5, 1.382, -0.12], [0.51, 1.383, -0.17], [0.515, 1.388, -0.24], [0.515, 1.392, -0.35], [0.515, 1.405, -0.55], [0.51, 1.403, -0.8], [0.5, 1.4, -1.01], [0.472, 1.392, -1.24], [0.415, 1.385, -1.42], [0.235, 1.381, -1.525], [0, 1.381, -1.54]],
  [[0, 1.42, -0.18], [0.1, 1.42, -0.19], [0.18, 1.418, -0.2], [0.23, 1.415, -0.22], [0.25, 1.413, -0.24], [0.26, 1.412, -0.27], [0.265, 1.413, -0.3], [0.27, 1.416, -0.36], [0.27, 1.418, -0.42], [0.272, 1.424, -0.55], [0.27, 1.423, -0.7], [0.262, 1.421, -0.84], [0.243, 1.417, -1], [0.213, 1.413, -1.13], [0.117, 1.409, -1.22], [0, 1.409, -1.23]],
  // Middle of the roof
  [[0, 1.424, -0.36], [0, 1.424, -0.36], [0, 1.424, -0.37], [0, 1.424, -0.38], [0, 1.424, -0.39], [0, 1.424, -0.4], [0, 1.424, -0.42], [0, 1.424, -0.45], [0, 1.424, -0.48], [0, 1.427, -0.56], [0, 1.427, -0.64], [0, 1.426, -0.72], [0, 1.424, -0.8], [0, 1.422, -0.87], [0, 1.421, -0.92], [0, 1.421, -0.93]],
];

const ROWS = NET.length;
const COLUMNS = NET[0].length;

const opposite = ([x, y, z]) => [-x, y, z];

/** A point of the net. Beyond its edges, it goes on as on the other half of the car. */
function control(row, column) {
  if (column < 0) return opposite(control(row, -column));
  if (column >= COLUMNS) return opposite(control(row, 2 * COLUMNS - 2 - column));
  if (row < 0) return control(0, column).map((value, i) => 2 * value - control(1, column)[i]);
  if (row >= ROWS) return opposite(control(2 * ROWS - 2 - row, column));
  return NET[row][column];
}

/** Weights of four points in a row for a smooth curve (a cubic B-spline), and for its direction. */
const weigh = (t) => [
  (1 - t) ** 3 / 6,
  (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
  (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
  t ** 3 / 6,
];
const weighDirection = (t) => [
  -((1 - t) ** 2) / 2,
  (9 * t ** 2 - 12 * t) / 6,
  (-9 * t ** 2 + 6 * t + 3) / 6,
  t ** 2 / 2,
];

/** The surface at a place of the net: `column` from 0 to 15, `row` from 0 to 13. */
export function bodyAt(column, row) {
  const i = Math.min(Math.floor(column), COLUMNS - 2);
  const j = Math.min(Math.floor(row), ROWS - 2);
  const across = [weigh(column - i), weighDirection(column - i)];
  const up = [weigh(row - j), weighDirection(row - j)];
  const p = [0, 0, 0];
  const du = [0, 0, 0];
  const dv = [0, 0, 0];
  for (let a = 0; a < 4; a += 1) {
    for (let b = 0; b < 4; b += 1) {
      const point = control(j + b - 1, i + a - 1);
      for (let k = 0; k < 3; k += 1) {
        p[k] += point[k] * across[0][a] * up[0][b];
        du[k] += point[k] * across[1][a] * up[0][b];
        dv[k] += point[k] * across[0][a] * up[1][b];
      }
    }
  }
  const n = [
    du[1] * dv[2] - du[2] * dv[1],
    du[2] * dv[0] - du[0] * dv[2],
    du[0] * dv[1] - du[1] * dv[0],
  ];
  // In the middle of the roof, all the columns meet.
  return { p, n: Math.hypot(...n) < 1e-6 ? [0, 1, 0] : normalize(n), column, row };
}

/** Metres around the car from the middle of the front, and from the middle of the rear. */
const AROUND = (() => {
  const steps = 400;
  const lengths = [0];
  let last = bodyAt(0, 4).p;
  for (let i = 1; i <= steps; i += 1) {
    const { p } = bodyAt((i / steps) * (COLUMNS - 1), 4);
    lengths.push(lengths.at(-1) + Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]));
    last = p;
  }
  return (column) => {
    const at = (column / (COLUMNS - 1)) * steps;
    const i = Math.min(Math.floor(at), steps - 1);
    const front = lengths[i] + (lengths[i + 1] - lengths[i]) * (at - i);
    return { front, rear: lengths.at(-1) - front };
  };
})();

/**
 * The left half of the body, as a sheet of `columns` by `rows` squares. Its vertices also have
 * `front` and `rear`: metres around the car from the middle of the front and of the rear.
 */
export const createBody = (columns, rows, [firstRow, lastRow] = [0, ROWS - 1]) =>
  map(
    sheet(columns, rows, (u, v) => bodyAt(u * (COLUMNS - 1), firstRow + v * (lastRow - firstRow))),
    ({ column }) => AROUND(column),
  );

/** Finds where two measures of the surface have the given values, starting from a place of the net. */
function locate(measure, goal, [startColumn, startRow]) {
  let column = startColumn;
  let row = startRow;
  const step = 0.01;
  for (let i = 0; i < 80; i += 1) {
    const now = measure(bodyAt(column, row));
    const right = measure(bodyAt(column + step, row));
    const up = measure(bodyAt(column, row + step));
    column += (((goal[0] - now[0]) / (right[0] - now[0])) * step) / 1.5;
    row += (((goal[1] - now[1]) / (up[1] - now[1])) * step) / 1.5;
    column = Math.min(Math.max(column, 0), COLUMNS - 1.02);
    row = Math.min(Math.max(row, 0.2), 9);
  }
  return bodyAt(column, row);
}

/** The surface seen from the side, for a place along the car and a height. */
export const sideAt = (z, y) => locate(({ p }) => [p[2], p[1]], [z, y], [z > 0 ? 6 : 9, 3]);

/** The front and the rear, for metres around the car from their middle and a height. */
export const frontAt = (front, y) =>
  locate(({ p, column }) => [AROUND(column).front, p[1]], [front, y], [1.5, 3.5]);
export const rearAt = (rear, y) =>
  locate(({ p, column }) => [AROUND(column).rear, p[1]], [rear, y], [13.5, 3.5]);
