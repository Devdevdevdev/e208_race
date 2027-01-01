import { bodyAt, createBody, frontAt, rearAt, sideAt } from './body.js';
import { createWheel, WHEEL } from './wheel.js';
import {
  ball,
  both,
  box,
  cut,
  cutThin,
  distanceTo,
  filter,
  flip,
  lathe,
  loft,
  map,
  merge,
  move,
  rounded,
  sheet,
  smooth,
  tube,
} from './surface.js';

/** Place of the wheels: metres from the middle of the car, to the side and along it. */
export const WHEEL_PLACE = { x: 0.785, z: 1.25 };
const ARCH_RADIUS = 0.372;

/** Colors of what isn't painted. */
const BLACK = '#0b0c0e';
const DARK = '#17191b';
const RED = '#e60026';

/** How finely each level of detail is made. The first one is for close cars. */
const DETAILS = [
  { body: [40, 32], wheel: 28, isDetailed: true, hasWheels: true },
  { body: [30, 24], wheel: 16, isDetailed: false, hasWheels: true },
  { body: [16, 13], wheel: 9, isDetailed: false, hasWheels: false },
];

/** Outlines from the side: [z, y]. */
const WINDOW_FRAME = rounded(
  [
    [0.68, 0.975],
    [0.33, 1.172],
    [0.07, 1.3],
    [-0.06, 1.33],
    [-0.5, 1.337],
    [-0.92, 1.33],
    [-1.16, 1.28],
    [-1.34, 1.15],
    [-1.25, 1.055],
    [-0.5, 1.005],
  ],
  0.04,
);
const SIDE_WINDOWS = [
  [
    [0.6, 0.992],
    [0.31, 1.158],
    [0.06, 1.28],
    [-0.06, 1.309],
    [-0.44, 1.316],
    [-0.44, 1.022],
  ],
  [
    [-0.5, 1.026],
    [-0.5, 1.316],
    [-0.91, 1.309],
    [-1.135, 1.263],
    [-1.3, 1.145],
    [-1.235, 1.075],
  ],
].map((points) => rounded(points, 0.03));
const DOORS = [
  [
    [0.82, 0.25],
    [0.84, 0.72],
    [0.7, 0.97],
    [0.5, 1.05],
    [-0.47, 1.05],
    [-0.47, 0.25],
  ],
  [
    [-0.47, 0.25],
    [-0.47, 1.05],
    [-1.12, 1.1],
    [-1.18, 1.0],
    [-1.12, 0.83],
    [-0.93, 0.7],
    [-0.8, 0.46],
    [-0.8, 0.25],
  ],
].map((points) => rounded(points, 0.05));
const HANDLES = [-0.32, -1.0].map((z) => [
  [z - 0.08, 0.875],
  [z + 0.08, 0.868],
  [z + 0.08, 0.895],
  [z - 0.08, 0.902],
]);

/** From the front and the rear: [x, y]. */
const WINDSCREEN = rounded(
  [
    [-0.3, 0.985],
    [0.5, 0.98],
    [0.665, 0.985],
    [0.6, 1.15],
    [0.515, 1.31],
    [0.46, 1.335],
    [-0.3, 1.355],
  ],
  0.04,
);
const REAR_WINDOW = rounded(
  [
    [-0.3, 1.075],
    [0.49, 1.072],
    [0.615, 1.085],
    [0.565, 1.2],
    [0.49, 1.305],
    [-0.3, 1.318],
  ],
  0.05,
);
const TAILGATE = rounded(
  [
    [-0.3, 0.655],
    [0.52, 0.655],
    [0.63, 0.74],
    [0.68, 0.93],
    [0.655, 1.08],
    [0.535, 1.35],
    [-0.3, 1.36],
  ],
  0.05,
);
/** From above: [x, z]. */
const BONNET = rounded(
  [
    [-0.3, 1.94],
    [0.46, 1.89],
    [0.68, 1.72],
    [0.755, 1.36],
    [0.735, 0.95],
    [0.45, 1.03],
    [-0.3, 1.075],
  ],
  0.06,
);

/** Around the front: [metres from its middle, height]. */
const HEADLIGHT = rounded(
  [
    [0.45, 0.674],
    [0.49, 0.722],
    [0.74, 0.779],
    [1.0, 0.825],
    [1.17, 0.844],
    [1.11, 0.79],
    [0.93, 0.734],
    [0.7, 0.677],
    [0.55, 0.657],
  ],
  0.02,
);
const LAMPS = [0.6, 0.73, 0.86].map((x) => [
  [x, 0.689 + (x - 0.6) * 0.24],
  [x + 0.09, 0.706 + (x - 0.6) * 0.24],
  [x + 0.095, 0.737 + (x - 0.6) * 0.24],
  [x + 0.012, 0.718 + (x - 0.6) * 0.24],
]);
/** Black surface below each headlight, where the three claws are. */
const CLAW_PANEL = rounded(
  [
    [0.66, 0.655],
    [0.98, 0.737],
    [0.965, 0.435],
    [0.88, 0.375],
    [0.7, 0.485],
  ],
  0.03,
);
const CLAWS = [
  [0.715, 0.5],
  [0.8, 0.455],
  [0.885, 0.41],
].map(([x, bottom]) => [
  [x, 0.65 + (x - 0.7) * 0.27],
  [x + 0.026, 0.657 + (x - 0.7) * 0.27],
  [x + 0.012, bottom],
  [x - 0.006, bottom + 0.022],
]);
const GRILLE = rounded(
  [
    [-0.3, 0.644],
    [0.4, 0.632],
    [0.56, 0.597],
    [0.6, 0.532],
    [0.5, 0.372],
    [0.42, 0.347],
    [-0.3, 0.347],
  ],
  0.04,
);
const INTAKE = rounded(
  [
    [-0.3, 0.292],
    [0.52, 0.292],
    [0.72, 0.31],
    [0.66, 0.222],
    [-0.3, 0.215],
  ],
  0.02,
);

/** Around the rear: [metres from its middle, height]. */
const REAR_BAND = rounded(
  [
    [-0.3, 0.8],
    [0.55, 0.795],
    [1.06, 0.8],
    [1.1, 0.86],
    [1.05, 0.918],
    [0.5, 0.92],
    [-0.3, 0.912],
  ],
  0.03,
);
const TAIL_LIGHTS = [0.815, 0.848, 0.881].map((y, i) => [
  [0.5 - i * 0.012, y],
  [1.03, y],
  [1.045, y + 0.021],
  [0.495 - i * 0.012, y + 0.021],
]);
const DIFFUSER = rounded(
  [
    [-0.3, 0.1],
    [-0.3, 0.41],
    [0.6, 0.41],
    [0.8, 0.37],
    [0.98, 0.3],
    [1.02, 0.1],
  ],
  0.03,
);

const fromSide = ({ p }) => [p[2], p[1]];
const fromFront = ({ p }) => [p[0], p[1]];
const fromAbove = ({ p }) => [p[0], p[2]];
const aroundFront = ({ front, p }) => [front, p[1]];
const aroundRear = ({ rear, p }) => [rear, p[1]];

/** Tells inside from outside of an outline, only where `limit(vertex)` is negative. */
const within = (outline, view, limit) => (vertex) =>
  Math.max(distanceTo(outline, view(vertex)), limit(vertex));
const onSide = ({ column, row }) => Math.max(5 - column, column - 12.4, 7 - row);
const onDoors = ({ column }) => Math.max(5.3 - column, column - 12);
const onWindscreen = ({ column, row }) => Math.max(column - 5.6, 7.4 - row);
const onRear = ({ column }) => 11.4 - column;
const onFront = ({ column }) => column - 5.4;
const onBonnet = ({ column, row }) => Math.max(column - 6.3, 4.3 - row, row - 8.4);

/** Collects the parts: { node, material, color, surface }. `node` is where it goes in the file. */
class Parts {
  list = [];

  add(node, material, surface, color = '#ffffff') {
    if (surface.triangles.length > 0) this.list.push({ node, material, surface, color });
  }
}

/** Cuts the left half of the body into paint, windows, lights and black parts. */
function addBody(parts, { body: [columns, rows], isDetailed }) {
  let paint = createBody(columns, rows);
  /** Takes a region out of the paint. */
  const take = (side) => {
    const [inside, rest] = cut(paint, side);
    paint = rest;
    return inside;
  };
  const addHalf = (node, material, surface, color) =>
    parts.add(node, material, both(surface), color);

  for (const z of [WHEEL_PLACE.z, -WHEEL_PLACE.z]) {
    take(({ p }) => Math.hypot(p[2] - z, p[1] - WHEEL.radius) - ARCH_RADIUS);
  }

  // Windows
  const glass = isDetailed ? ['Glass', 'glass'] : ['Glass', 'gloss', '#0d1216'];
  const addGlass = (surface) => addHalf(glass[0], glass[1], surface, glass[2]);
  let frame = take(within(WINDOW_FRAME, fromSide, onSide));
  if (isDetailed) {
    for (const outline of SIDE_WINDOWS) {
      const [pane, rest] = cut(frame, within(outline, fromSide, onSide));
      addGlass(pane);
      frame = rest;
    }
  }
  addHalf('Body', 'gloss', frame, BLACK);
  addGlass(take(within(WINDSCREEN, fromFront, onWindscreen)));
  addGlass(take(within(REAR_WINDOW, fromFront, onRear)));

  // Front
  let lamp = take(within(HEADLIGHT, aroundFront, onFront));
  let panel = take(within(CLAW_PANEL, aroundFront, onFront));
  for (const outline of LAMPS) {
    if (!isDetailed) break;
    const [light, rest] = cutThin(lamp, outline, aroundFront);
    addHalf('Lights_Front', 'lamp', light);
    lamp = rest;
  }
  if (isDetailed) {
    for (const outline of CLAWS) {
      const [light, rest] = cutThin(panel, outline, aroundFront);
      addHalf('Lights_Front', 'drl', light);
      panel = rest;
    }
    addHalf('Lights_Front', 'gloss', lamp, '#23272b');
  } else {
    // From afar, only a bright spot is left.
    addHalf('Lights_Front', 'lamp', lamp);
  }
  addHalf('Body', 'gloss', panel, BLACK);
  addHalf('Body', 'gloss', take(within(GRILLE, aroundFront, onFront)), BLACK);
  addHalf('Body', 'matte', take(within(INTAKE, aroundFront, onFront)), BLACK);

  // Rear
  let band = take(within(REAR_BAND, aroundRear, onRear));
  if (isDetailed) {
    for (const outline of TAIL_LIGHTS) {
      const [light, rest] = cutThin(band, outline, aroundRear);
      addHalf('Lights_Rear', 'tail', light);
      band = rest;
    }
  } else {
    const [light, rest] = cut(band, ({ rear }) => 0.5 - rear);
    addHalf('Lights_Rear', 'tail', light);
    band = rest;
  }
  addHalf('Body', 'gloss', band, BLACK);
  addHalf('Aero', 'matte', take(within(DIFFUSER, aroundRear, onRear)), DARK);

  if (isDetailed) {
    for (const outline of HANDLES) {
      // Only on the doors: the other end of the car is as high.
      const [door, elsewhere] = cut(paint, ({ column, row }) =>
        Math.max(5.3 - column, column - 12, row - 7),
      );
      const [handle, rest] = cutThin(door, outline, fromSide);
      addHalf('Body', 'gloss', handle, BLACK);
      paint = merge(elsewhere, rest);
    }
    // Gaps between the panels: thin dark lines.
    const gaps = [
      ...DOORS.map((outline) => [outline, fromSide, onDoors]),
      [BONNET, fromAbove, onBonnet],
      [TAILGATE, fromFront, onRear],
    ];
    for (const [outline, view, limit] of gaps) {
      const width = 0.0032;
      const [around, outside] = cut(paint, (vertex) =>
        Math.max(distanceTo(outline, view(vertex)) - width, limit(vertex)),
      );
      const [inside, gap] = cut(around, (vertex) => distanceTo(outline, view(vertex)) + width);
      paint = merge(outside, inside);
      addHalf('Body', 'matte', gap, '#050506');
    }
  }
  addHalf('Body', 'paint', paint);
}

/** Follows the body: `profile` lists [out of the body, up] for each corner of a bar. */
function sweep(places, profile) {
  return loft(
    places.map(({ p, n }) => {
      const length = Math.hypot(n[0], n[2]);
      return profile.map(([out, up]) => [
        p[0] + (n[0] / length) * out,
        p[1] + up,
        p[2] + (n[2] / length) * out,
      ]);
    }),
    { angle: 30 },
  );
}

const spread = (from, to, count) =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

/** Black arches around the wheels, wider than the body. */
function createArch(z, segments) {
  const turns = spread(-0.12, Math.PI + 0.12, segments);
  // The left wheel: how far each corner is from the wheel's axle, and out of the body.
  const profile = [
    [ARCH_RADIUS - 0.004, -0.08],
    [ARCH_RADIUS - 0.004, 0.013],
    [ARCH_RADIUS + 0.012, 0.019],
    [ARCH_RADIUS + 0.042, 0.012],
    [ARCH_RADIUS + 0.05, -0.012],
  ];
  return loft(
    turns.map((turn) => {
      const at = (radius) => [
        z + Math.cos(turn) * radius,
        Math.max(WHEEL.radius + Math.sin(turn) * radius, 0.17),
      ];
      const x = sideAt(...at(ARCH_RADIUS + 0.04)).p[0];
      return profile.map(([radius, out]) => {
        const [along, y] = at(radius);
        return [x + out, y, along];
      });
    }),
    { angle: 40 },
  );
}

/** An upright blade under the rear bumper. */
function createFin(x) {
  const outline = [
    [-1.72, 0.2],
    [-1.95, 0.185],
    [-1.99, 0.22],
    [-1.98, 0.36],
    [-1.72, 0.36],
  ];
  return loft([-0.006, 0.006].map((side) => outline.map(([z, y]) => [x + side, y, z])));
}

/** What hides the inside of the car around the wheels, and from below. */
function createUnderside(segments) {
  const wells = [WHEEL_PLACE.z, -WHEEL_PLACE.z].flatMap((z) => {
    const arc = sheet(segments, 1, (u, v) => {
      const turn = -0.4 + u * (Math.PI + 0.8);
      const radius = ARCH_RADIUS + 0.004;
      return [0.5 + v * 0.38, WHEEL.radius + Math.sin(turn) * radius, z + Math.cos(turn) * radius];
    });
    const back = sheet(segments, 1, (u, v) => {
      const turn = -0.4 + u * (Math.PI + 0.8);
      const radius = (ARCH_RADIUS + 0.004) * v;
      return [0.5, WHEEL.radius + Math.sin(turn) * radius, z + Math.cos(turn) * radius];
    });
    const facing = ({ vertices, triangles }) => ({
      vertices,
      triangles: triangles.map(([a, b, c]) => [a, b, c]),
    });
    return [smooth(facing(arc), 60), smooth(facing(back), 60)];
  });
  const floor = smooth(
    sheet(1, 1, (u, v) => [u * 0.8, 0.17, -1.8 + v * 3.6]),
    10,
  );
  return { wells: merge(wells), floor: flip(floor) };
}

function addAero(parts, isDetailed) {
  const count = isDetailed ? 14 : 5;
  const front = spread(0, 3.7, count).map((column) => bodyAt(column, 1));
  const lip = [
    [-0.1, -0.035],
    [0.045, -0.035],
    [0.05, -0.02],
    [-0.1, -0.012],
  ];
  parts.add('Aero', 'matte', both(sweep(front, lip)), DARK);

  const sides = spread(5.95, 9.6, isDetailed ? 8 : 2).map((column) => bodyAt(column, 1));
  const skirt = [
    [-0.06, -0.04],
    [0.028, -0.04],
    [0.034, -0.01],
    [0.0, 0.05],
    [-0.06, 0.05],
  ];
  parts.add('Aero', 'matte', both(sweep(sides, skirt)), DARK);

  if (isDetailed) {
    // Thin red lines: a mark of the GTI.
    const line = [
      [0.02, -0.022],
      [0.0515, -0.022],
      [0.0515, -0.018],
      [0.02, -0.018],
    ];
    parts.add('Aero', 'gloss', both(sweep(front, line)), RED);
    const sideLine = [
      [0.02, -0.018],
      [0.0365, -0.018],
      [0.0365, -0.012],
      [0.02, -0.012],
    ];
    parts.add('Aero', 'gloss', both(sweep(sides, sideLine)), RED);

    const fins = [0.09, 0.24, 0.6].map((x) => createFin(x));
    parts.add('Aero', 'matte', both(merge(fins)), BLACK);
  }

  // A long wing on the edge of the roof.
  const across = isDetailed ? [0, 0.2, 0.38, 0.49, 0.545, 0.56] : [0, 0.4, 0.55];
  const wing = across.map((x) => {
    const bend = (x / 0.56) ** 2;
    const y = 1.374 - 0.024 * bend;
    const z = 0.1 * bend;
    const thin = x > 0.55 ? 0.4 : 1;
    return [
      [x, y + 0.004, -1.42 + z],
      [x, y + 0.012 * thin, -1.6 + z * 0.8],
      [x, y + 0.006 * thin, -1.79 + z * 0.6],
      [x, y - 0.012 * thin, -1.795 + z * 0.6],
      [x, y - 0.034 * thin, -1.65 + z * 0.8],
      [x, y - 0.06, -1.49 + z],
    ];
  });
  parts.add('Aero', 'gloss', both(loft(wing, { angle: 40 })), BLACK);
}

function addFittings(parts) {
  // Mirrors
  const mirror = loft(
    [
      [0.835, 0.02, 0.03],
      [0.86, 0.048, 0.07],
      [0.915, 0.058, 0.08],
      [0.965, 0.05, 0.066],
      [0.99, 0.028, 0.038],
    ].map(([x, height, length]) =>
      Array.from({ length: 12 }, (_, i) => {
        const turn = (i / 12) * Math.PI * 2;
        const back = Math.cos(turn) < 0 ? 0.55 : 1;
        return [x, 1.04 + Math.sin(turn) * height, 0.55 + Math.cos(turn) * length * back];
      }),
    ),
    { angle: 60 },
  );
  parts.add('Mirrors', 'gloss', both(mirror), BLACK);
  const stalk = box([0.12, 0.024, 0.055], [0.8, 1.0, 0.55], { bevel: 0.006 });
  parts.add('Mirrors', 'gloss', both(stalk), BLACK);

  // Wipers, on the foot of the windscreen
  const wiper = (from, to) =>
    tube(
      [from, to].map(([x, y, z]) => [x, y, z]),
      0.007,
      5,
    );
  parts.add(
    'Wipers',
    'matte',
    merge(
      wiper([0.58, 0.99, 0.92], [0.02, 1.0, 0.965]),
      wiper([-0.02, 0.985, 0.99], [-0.52, 1.0, 0.94]),
      wiper([0.0, 1.095, -1.75], [0.29, 1.103, -1.735]),
    ),
    BLACK,
  );

  const fin = loft(
    [
      [0.022, 1.4, -1.2, -1.34],
      [0.014, 1.44, -1.25, -1.34],
      [0.003, 1.46, -1.3, -1.345],
    ].map(([x, y, start, end]) => [
      [0, y, start],
      [x, y, (start + end) / 2],
      [x * 0.6, y, end],
      [-x * 0.6, y, end],
      [-x, y, (start + end) / 2],
    ]),
  );
  parts.add('Antenna', 'gloss', fin, BLACK);

  // Small painted bars in the grille, which fade away from the edge.
  const bars = [];
  for (let row = 0; row < 7; row += 1) {
    for (let i = 0; i < 13; i += 1) {
      const front = 0.022 + i * 0.044;
      const y = 0.612 - row * 0.038;
      if (distanceTo(GRILLE, [front, y]) > -0.022) continue;
      const size = 0.3 + 0.7 * (i / 12) ** 0.8;
      bars.push(createBar(front, y, 0.03 * size, 0.013 * size));
    }
  }
  parts.add('Body', 'paint', both(merge(bars)));

  // Letters and signs, drawn by the game: a flat piece for each, just above the body.
  addBadge(parts, [-0.17, 0.17], [0.842, 0.874], [0, 0.667, 0.8, 1], rearAt);
  addBadge(parts, [0.33, 0.47], [0.715, 0.755], [0, 0.333, 0.4, 0.667], rearAt);
  addBadge(parts, [-0.47, -0.3], [0.715, 0.745], [0.4, 0.333, 0.8, 0.667], rearAt);
  addBadge(parts, [-0.26, 0.26], [0.49, 0.6], [0, 0, 0.8, 0.333], rearAt);
  addBadge(parts, [-0.05, 0.05], [0.685, 0.765], [0.8, 0, 1, 1], frontAt);
}

/** A small bar on the front, tilted with the body. */
function createBar(front, y, width, height) {
  const corners = [
    [-0.5, -1],
    [0.5, -1],
    [0.5, 1],
    [-0.5, 1],
  ].map(([a, b]) => frontAt(front + a * width, y + (b * height) / 1));
  const vertices = corners.map(({ p, n }) => ({
    p: p.map((value, i) => value + n[i] * 0.004),
    n,
  }));
  return {
    vertices,
    triangles: [
      [0, 1, 2],
      [0, 2, 3],
    ],
  };
}

/** `area` is its place in the picture with all of them: [left, bottom, right, top]. */
function addBadge(parts, [left, right], [bottom, top], [u0, v0, u1, v1], find) {
  const isRear = find === rearAt;
  const surface = sheet(8, 1, (u, v) => {
    const x = left + (right - left) * u;
    const { p, n } = find(Math.abs(x), bottom + (top - bottom) * v);
    const side = x < 0 ? -1 : 1;
    // Seen from the front, the car's left is on the right.
    const across = isRear ? 1 - u : u;
    return {
      p: [(p[0] + n[0] * 0.003) * side, p[1] + n[1] * 0.003, p[2] + n[2] * 0.003],
      n: [n[0] * side, n[1], n[2]],
      uv: [u0 + (u1 - u0) * across, v0 + (v1 - v0) * v],
    };
  });
  parts.add('Badges', 'badge', isRear ? turnOver(surface) : surface);
}
const turnOver = ({ vertices, triangles }) => ({
  vertices,
  triangles: triangles.map(([a, b, c]) => [a, c, b]),
});

/** What can be seen through the windows: seats, a cage, and the two people of a rally crew. */
function addInterior(parts) {
  const add = (surface, color, material = 'matte') =>
    parts.add('Interior', material, surface, color);

  // The inside of the body, seen through the windows on the other side.
  const shell = createBody(18, 9, [6, 13]);
  const holes = [
    ...SIDE_WINDOWS.map((outline) => within(outline, fromSide, onSide)),
    within(WINDSCREEN, fromFront, onWindscreen),
    within(REAR_WINDOW, fromFront, onRear),
  ];
  let lining = shell;
  for (const hole of holes) [, lining] = cut(lining, hole);
  const inwards = map(lining, ({ p, n }) => ({ p: p.map((value, i) => value - n[i] * 0.02) }));
  const cabin = filter(inwards, ({ middle }) => middle[2] < 0.98 && middle[1] > 0.9);
  add(both(flip(cabin)), '#1a1a1a');

  // Narrower than the car, so as not to come out of a dented door.
  add(box([1.1, 0.06, 2.6], [0, 0.6, -0.3]), '#101112');
  add(box([1.42, 0.2, 0.42], [0, 0.9, 0.56], { bevel: 0.05 }), '#1a1a1a');
  add(box([0.34, 0.09, 0.2], [0.36, 1.0, 0.42], { bevel: 0.03 }), '#141516');
  add(box([1.4, 0.32, 0.06], [0, 0.88, -1.0], { bevel: 0.02 }), '#141516');

  for (const x of [0.36, -0.36]) {
    add(box([0.46, 0.16, 0.46], [x, 0.68, -0.18], { bevel: 0.05 }), '#1b1c1e');
    const back = box([0.46, 0.62, 0.12], [0, 0, 0], { bevel: 0.05, taper: 0.8 });
    const leaning = map(back, ({ p }) => ({ p: [p[0], p[1], p[2] - p[1] * 0.22] }));
    add(move(smooth(leaning, 30), [x, 0.95, -0.47]), '#1b1c1e');
    // Red belts
    for (const side of [0.09, -0.09]) {
      add(box([0.045, 0.34, 0.02], [x + side, 0.94, -0.21], { bevel: 0.004 }), RED);
    }
    // Driver on the left, co-driver on the right
    add(ball([0.2, 0.25, 0.13], [x, 0.9, -0.32], 12, 8), '#2a3038');
    add(ball([0.128, 0.138, 0.15], [x, 1.19, -0.29], 14, 10), '#e9e9e6', 'gloss');
    add(ball([0.105, 0.05, 0.1], [x, 1.195, -0.215], 12, 6), '#0a0b0c', 'gloss');
    for (const side of [0.19, -0.19]) {
      const hand = x > 0 ? [x + side * 0.8, 0.99, 0.2] : [x + side * 0.5, 0.84, 0.05];
      add(tube([[x + side, 1.02, -0.32], [x + side * 1.35, 0.86, -0.12], hand], 0.045), '#2a3038');
    }
  }
  const wheel = spread(0, Math.PI * 2, 20).map((turn) => [
    0.36 + Math.cos(turn) * 0.17,
    0.99 + Math.sin(turn) * 0.16,
    0.24 + Math.sin(turn) * 0.05,
  ]);
  parts.add('Steering_Wheel', 'matte', tube(wheel, 0.014, 6), '#111213');

  // Safety cage
  const bar = (...points) => tube(points, 0.019, 5);
  add(
    both(
      merge(
        bar([0.6, 0.65, -0.62], [0.6, 1.1, -0.62], [0.52, 1.3, -0.62], [0, 1.335, -0.62]),
        bar([0.52, 1.3, -0.62], [0.51, 1.29, 0.0], [0.6, 1.08, 0.43], [0.63, 0.9, 0.6]),
        bar([0.51, 1.28, -0.62], [0.54, 0.95, -1.25]),
      ),
    ),
    '#c9ccd0',
  );
  add(both(bar([0.5, 1.28, -0.63], [0, 0.95, -0.63])), '#c9ccd0');
}

/** The parts of one wheel: { material, color, surface, spins }. */
function getWheelParts({ wheel, isDetailed }) {
  const { tyre, rim, edges, barrel, back, disc, caliper, cap } = createWheel(wheel, isDetailed);
  const spinning = [
    { name: 'Tire', material: 'matte', color: '#131415', surface: tyre },
    { name: 'Rim', material: 'metal', color: '#b9bdc2', surface: merge(rim, edges) },
    { name: 'Rim', material: 'metal', color: '#3a3d41', surface: barrel },
    { name: 'Rim', material: 'matte', color: '#08090a', surface: back },
    { name: 'Brake_Disc', material: 'disc', color: '#ffffff', surface: disc },
  ].map((part) => ({ ...part, spins: true }));
  if (!isDetailed) return spinning;
  return [
    ...spinning,
    { name: 'Rim', material: 'gloss', color: RED, surface: cap, spins: true },
    { name: 'Brake_Caliper', material: 'gloss', color: RED, surface: caliper, spins: false },
  ];
}

/** From very far, a wheel is a black drum with a grey disc, and doesn't turn. */
function addSimpleWheels(parts) {
  const { x, z } = WHEEL_PLACE;
  const half = WHEEL.width / 2;
  const tyre = lathe(
    [
      [-half, 0.2],
      [-half, WHEEL.radius],
      [half, WHEEL.radius],
      [half, 0.2],
    ].toReversed(),
    10,
  );
  const face = lathe(
    [
      [half, 0.2],
      [half - 0.01, 0],
    ],
    10,
  );
  for (const place of [z, -z]) {
    const at = [x, WHEEL.radius, place];
    parts.add('Wheels', 'matte', both(move(tyre, at)), '#131415');
    parts.add('Wheels', 'matte', both(move(face, at)), '#63666a');
  }
}

/** A level of detail of the car, from 0 (close) to 2 (far): { parts, wheel }. */
export function createCar(level) {
  const detail = DETAILS[level];
  const { isDetailed, hasWheels } = detail;
  const parts = new Parts();
  addBody(parts, detail);

  const segments = isDetailed ? 24 : 9;
  if (hasWheels) {
    const arches = [WHEEL_PLACE.z, -WHEEL_PLACE.z].map((z) => createArch(z, segments));
    parts.add('Body', 'gloss', both(merge(arches)), BLACK);
    addAero(parts, isDetailed);
  }
  const { wells, floor } = createUnderside(hasWheels ? segments : 5);
  parts.add('Body', 'matte', both(wells), '#060607');
  parts.add('Body', 'matte', both(floor), '#060607');
  if (isDetailed) {
    addFittings(parts);
    addInterior(parts);
  }
  if (!hasWheels) addSimpleWheels(parts);
  return { parts: parts.list, wheel: hasWheels ? getWheelParts(detail) : null };
}
