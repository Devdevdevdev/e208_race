/**
 * Small tools to model with code. A surface is { vertices, triangles }: a vertex has a position `p`
 * and a normal `n`, both [x, y, z], and any other numbers, which are kept when the surface is cut.
 */
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const normalize = (a) => {
  const length = Math.hypot(...a) || 1;
  return a.map((value) => value / length);
};
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);

const faceNormal = ({ vertices }, [a, b, c]) =>
  cross(sub(vertices[b].p, vertices[a].p), sub(vertices[c].p, vertices[a].p));

/** A vertex between two others. */
function between(a, b, t) {
  const vertex = {};
  for (const key of Object.keys(a)) {
    vertex[key] = Array.isArray(a[key]) ? mix(a[key], b[key], t) : a[key] + (b[key] - a[key]) * t;
  }
  vertex.n = normalize(vertex.n);
  return vertex;
}

/** A sheet of `columns` by `rows` squares. `place(u, v)` gives a vertex for u and v from 0 to 1. */
export function sheet(columns, rows, place) {
  const vertices = [];
  const triangles = [];
  for (let j = 0; j <= rows; j += 1) {
    for (let i = 0; i <= columns; i += 1) {
      const vertex = place(i / columns, j / rows);
      vertices.push(Array.isArray(vertex) ? { p: vertex, n: [0, 1, 0] } : vertex);
    }
  }
  const at = (i, j) => j * (columns + 1) + i;
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      triangles.push([at(i, j), at(i + 1, j), at(i + 1, j + 1)]);
      triangles.push([at(i, j), at(i + 1, j + 1), at(i, j + 1)]);
    }
  }
  return { vertices, triangles };
}

/** Puts surfaces together, without the vertices that they don't use. */
export function merge(...surfaces) {
  const vertices = [];
  const triangles = [];
  for (const surface of surfaces.flat()) {
    const places = new Map();
    for (const triangle of surface.triangles) {
      triangles.push(
        triangle.map((i) => {
          if (!places.has(i)) places.set(i, vertices.push(surface.vertices[i]) - 1);
          return places.get(i);
        }),
      );
    }
  }
  return { vertices, triangles };
}

const placeOf = (p) => p.map((value) => Math.round(value * 2e4)).join();

/** Joins the vertices that are at the same place. */
export function weld({ vertices, triangles }) {
  const first = new Map();
  vertices.forEach(({ p }, i) => {
    if (!first.has(placeOf(p))) first.set(placeOf(p), i);
  });
  const joined = triangles.map((triangle) =>
    triangle.map((i) => first.get(placeOf(vertices[i].p))),
  );
  return merge({ vertices, triangles: joined.filter((triangle) => new Set(triangle).size === 3) });
}

/** Changes each vertex. `change` returns the properties that are different. */
export const map = ({ vertices, triangles }, change) => ({
  vertices: vertices.map((vertex) => ({ ...vertex, ...change(vertex) })),
  triangles,
});

export const move = (surface, [x, y, z]) =>
  map(surface, ({ p }) => ({ p: [p[0] + x, p[1] + y, p[2] + z] }));

/** Turns the inside out. */
export const flip = ({ vertices, triangles }) => ({
  vertices: vertices.map((vertex) => ({ ...vertex, n: vertex.n.map((value) => -value) })),
  triangles: triangles.map(([a, b, c]) => [a, c, b]),
});

/** The same on the other side of the car. */
export function mirror({ vertices, triangles }) {
  const opposite = ([x, y, z]) => [-x, y, z];
  return {
    vertices: vertices.map((vertex) => ({
      ...vertex,
      p: opposite(vertex.p),
      n: opposite(vertex.n),
    })),
    triangles: triangles.map(([a, b, c]) => [a, c, b]),
  };
}

/** Both sides of the car. */
export const both = (surface) => merge(surface, mirror(surface));

/** Turns around the X axis: from up to the front. */
export function pitch(surface, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turn = ([x, y, z]) => [x, y * cos - z * sin, y * sin + z * cos];
  return map(surface, ({ p, n }) => ({ p: turn(p), n: turn(n) }));
}

/** Only the triangles for which `test({ middle, normal })` is true. */
export function filter(surface, test) {
  const triangles = surface.triangles.filter((triangle) => {
    const corners = triangle.map((i) => surface.vertices[i].p);
    const middle = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3);
    return test({ middle, normal: normalize(faceNormal(surface, triangle)) });
  });
  return { vertices: surface.vertices, triangles };
}

/**
 * Cuts along the line where `side(vertex)` is 0. Returns [where it is negative, the rest]. The line
 * is exact on every edge that it crosses, so the pieces still fit together.
 */
export function cut({ vertices: old, triangles }, side) {
  const vertices = [...old];
  const sides = old.map(side);
  const crossings = new Map();

  const crossing = (a, b) => {
    // Always from the same end, for the triangles on both sides of the edge to agree.
    if (a > b) return crossing(b, a);
    const key = `${a} ${b}`;
    if (!crossings.has(key)) {
      let [low, high] = [0, 1];
      for (let i = 0; i < 24; i += 1) {
        const middle = (low + high) / 2;
        const isSame = side(between(old[a], old[b], middle)) < 0 === sides[a] < 0;
        if (isSame) low = middle;
        else high = middle;
      }
      vertices.push(between(old[a], old[b], (low + high) / 2));
      crossings.set(key, vertices.length - 1);
    }
    return crossings.get(key);
  };

  const inside = [];
  const outside = [];
  for (const triangle of triangles) {
    const parts = [[], []];
    triangle.forEach((a, i) => {
      const b = triangle[(i + 1) % 3];
      const isIn = sides[a] < 0;
      parts[isIn ? 0 : 1].push(a);
      if (isIn === sides[b] < 0) return;
      const middle = crossing(a, b);
      parts[0].push(middle);
      parts[1].push(middle);
    });
    [inside, outside].forEach((list, i) => {
      for (let k = 2; k < parts[i].length; k += 1) {
        list.push([parts[i][0], parts[i][k - 1], parts[i][k]]);
      }
    });
  }
  return [inside, outside].map((list) => merge({ vertices, triangles: list }));
}

/**
 * Cuts out an outline that is thin, but bulges everywhere: `view(vertex)` gives a place on it. The
 * surface can have larger triangles than the outline. Returns [inside, the rest].
 */
export function cutThin(surface, outline, view) {
  const middle = [0, 1].map((k) => outline.reduce((sum, p) => sum + p[k], 0) / outline.length);
  let inside = surface;
  const rest = [];
  outline.forEach((from, i) => {
    const to = outline[(i + 1) % outline.length];
    const beyond = ([a, b]) =>
      (to[0] - from[0]) * (b - from[1]) - (to[1] - from[1]) * (a - from[0]);
    const sign = -Math.sign(beyond(middle));
    const [kept, removed] = cut(inside, (vertex) => sign * beyond(view(vertex)));
    inside = kept;
    rest.push(removed);
  });
  return [inside, merge(rest)];
}

/** Walls from the open edges of a surface, `depth` metres along `direction`. */
export function walls(surface, direction, depth) {
  const { vertices, triangles } = surface;
  const edges = new Map();
  for (const triangle of triangles) {
    triangle.forEach((a, i) => {
      const b = triangle[(i + 1) % 3];
      if (!edges.delete(`${b} ${a}`)) edges.set(`${a} ${b}`, [a, b]);
    });
  }
  const pieces = [];
  for (const [a, b] of edges.values()) {
    const far = (i) => vertices[i].p.map((value, k) => value + direction[k] * depth);
    const corners = [vertices[a].p, far(a), far(b), vertices[b].p];
    pieces.push({
      vertices: corners.map((p) => ({ ...vertices[a], p })),
      triangles: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    });
  }
  return smooth(merge(pieces), 40);
}

/** Computes the normals. Edges sharper than `angle` degrees stay sharp. */
export function smooth(surface, angle = 35) {
  const limit = Math.cos((angle * Math.PI) / 180);
  const around = new Map();
  const normals = surface.triangles.map((triangle) => {
    const area = faceNormal(surface, triangle);
    const face = { area, normal: normalize(area) };
    for (const i of triangle) {
      const place = placeOf(surface.vertices[i].p);
      if (!around.has(place)) around.set(place, []);
      around.get(place).push(face);
    }
    return face;
  });
  const vertices = [];
  const triangles = surface.triangles.map((triangle, t) =>
    triangle.map((i) => {
      const vertex = surface.vertices[i];
      const sum = [0, 0, 0];
      for (const { area, normal } of around.get(placeOf(vertex.p))) {
        if (dot(normal, normals[t].normal) < limit) continue;
        for (let k = 0; k < 3; k += 1) sum[k] += area[k];
      }
      vertices.push({ ...vertex, n: normalize(sum) });
      return vertices.length - 1;
    }),
  );
  return { vertices, triangles };
}

/** A solid whose outline changes along the way: `rings` are lists of points, all as long. */
export function loft(rings, { angle = 35, caps = true } = {}) {
  const size = rings[0].length;
  const skin = sheet(size, rings.length - 1, (u, v) => {
    const ring = rings[Math.round(v * (rings.length - 1))];
    return ring[Math.round(u * size) % size];
  });
  const cap = (ring) => ({
    vertices: ring.map((p) => ({ p, n: [0, 1, 0] })),
    triangles: ring.slice(2).map((_, i) => [0, i + 1, i + 2]),
  });
  const ends = caps ? [flip(cap(rings[0])), cap(rings.at(-1))] : [];
  return smooth(outwards(merge(skin, ends)), angle);
}

/** Turns a closed surface the right way round. */
function outwards(surface) {
  let volume = 0;
  for (const triangle of surface.triangles) {
    const [a, b, c] = triangle.map((i) => surface.vertices[i].p);
    volume += dot(a, cross(b, c));
  }
  return volume < 0 ? flip(surface) : surface;
}

/** A box with cut corners. `taper` is the size of its top, compared to its bottom. */
export function box([width, height, length], place, { bevel = 0.01, taper = 1 } = {}) {
  const outline = (y, inset, scale) => {
    const x = (width / 2 - inset) * scale;
    const z = (length / 2 - inset) * scale;
    const c = Math.min(bevel, x / 2, z / 2);
    return [
      [x, y, z - c],
      [x - c, y, z],
      [c - x, y, z],
      [-x, y, z - c],
      [-x, y, c - z],
      [c - x, y, -z],
      [x - c, y, -z],
      [x, y, c - z],
    ];
  };
  const h = height / 2;
  const rings = [
    outline(-h, bevel, 1),
    outline(-h + bevel, 0, 1),
    outline(h - bevel, 0, taper),
    outline(h, bevel, taper),
  ];
  return move(loft(rings, { angle: 20 }), place);
}

export function ball([x, y, z], place, columns = 14, rows = 9) {
  const surface = sheet(columns, rows, (u, v) => {
    const around = u * Math.PI * 2;
    const down = v * Math.PI;
    const ring = Math.sin(down);
    return [ring * Math.sin(around) * x, Math.cos(down) * y, ring * Math.cos(around) * z];
  });
  return move(smooth(outwards(surface), 80), place);
}

/** A round bar through some points. */
export function tube(points, radius, sides = 6) {
  const rings = points.map((point, i) => {
    const along = normalize(
      sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]),
    );
    const side = normalize(cross(along, Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(side, along);
    return Array.from({ length: sides }, (_, k) => {
      const angle = (k / sides) * Math.PI * 2;
      return point.map(
        (value, axis) =>
          value + (side[axis] * Math.cos(angle) + up[axis] * Math.sin(angle)) * radius,
      );
    });
  });
  return loft(rings, { angle: 80 });
}

/** Turns a line of [x, radius] points around the X axis. Going to +x, it is seen from outside. */
export function lathe(line, segments, angle = 35) {
  const surface = sheet(segments, line.length - 1, (u, v) => {
    const [x, radius] = line[Math.round(v * (line.length - 1))];
    const turn = u * Math.PI * 2;
    return [x, Math.cos(turn) * radius, Math.sin(turn) * radius];
  });
  return smooth(surface, angle);
}

/** An outline of [a, b] points with its corners rounded, by `steps` points each. */
export function rounded(points, radius, steps = 4) {
  return points.flatMap((corner, i) => {
    const ends = [points.at(i - 1), points[(i + 1) % points.length]].map((other) => {
      const length = Math.hypot(other[0] - corner[0], other[1] - corner[1]);
      return mix(corner, other, Math.min(radius / length, 0.45));
    });
    return Array.from({ length: steps }, (_, k) => {
      const t = k / (steps - 1);
      return mix(mix(ends[0], corner, t), mix(corner, ends[1], t), t);
    });
  });
}

/** Distance from [a, b] to an outline, negative inside. */
export function distanceTo(outline, [a, b]) {
  let nearest = Infinity;
  let isInside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[j];
    const [dx, dy] = [bx - ax, by - ay];
    const along = ((a - ax) * dx + (b - ay) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(Math.max(along, 0), 1);
    nearest = Math.min(nearest, Math.hypot(a - ax - dx * t, b - ay - dy * t));
    if (ay > b !== by > b && a < ((bx - ax) * (b - ay)) / (by - ay) + ax) isInside = !isInside;
  }
  return isInside ? -nearest : nearest;
}
