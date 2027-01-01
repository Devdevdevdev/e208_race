/** Helpers for points and polygons on a flat map: points are { x, y }. */

export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** `polygon` is a list of points; the last one is joined to the first. */
export const pointInPolygon = ({ x, y }, polygon) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
};

/** Area of a polygon: positive if its points turn anticlockwise (with y pointing up). */
export const signedArea = (polygon) =>
  polygon.reduce((sum, a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    return sum + (a.x * b.y - b.x * a.y) / 2;
  }, 0);

const side = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

const segmentsCross = (a, b, c, d) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

/** First two edges [i, j] of an outline that cross each other, or null if it is clean. */
const findCrossingEdges = (polygon) => {
  const count = polygon.length;
  const at = (i) => polygon[i % count];
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 2; j < count; j += 1) {
      if (segmentsCross(at(i), at(i + 1), at(j), at(j + 1))) return [i, j];
    }
  }
  return null;
};

/** Index of the first edge that crosses another one, or -1 if the outline is clean. */
export const findSelfCrossing = (polygon) => findCrossingEdges(polygon)?.[0] ?? -1;

/** The same outline without its loops: where it crosses itself, the smaller part is cut off. */
export const removeLoops = (polygon) => {
  let outline = polygon;
  for (let edges = findCrossingEdges(outline); edges; edges = findCrossingEdges(outline)) {
    const [i, j] = edges;
    const loop = outline.slice(i + 1, j + 1);
    const rest = [...outline.slice(0, i + 1), ...outline.slice(j + 1)];
    outline = loop.length > rest.length ? loop : rest;
  }
  return outline;
};
