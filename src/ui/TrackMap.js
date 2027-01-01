import { SURFACES } from '@/tracks/surfaces.js';

const MARGIN = 12;

/** Fits a track file in a rectangle: { place(point), scale }, from the map to pixels. */
export function createProjection({ boundaries }, width, height, margin = MARGIN) {
  const xs = boundaries.map(({ x }) => x);
  const ys = boundaries.map(({ y }) => y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [bottom, top] = [Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(
    (width - margin * 2) / (right - left),
    (height - margin * 2) / (top - bottom),
  );
  const place = ({ x, y }) => [
    width / 2 + (x - (left + right) / 2) * scale,
    height / 2 - (y - (bottom + top) / 2) * scale,
  ];
  return { place, scale };
}

const trace = (context, place, points) => {
  context.beginPath();
  points.forEach((point) => context.lineTo(...place(point)));
  context.closePath();
};

/** Draws the road as a line of one width, with a border and a mark across the start. */
export function drawRoad(context, { place }, { centerline, startLine }, { width, color, outline }) {
  context.lineJoin = 'round';
  trace(context, place, centerline);
  context.lineWidth = width + 3;
  context.strokeStyle = outline;
  context.stroke();
  context.lineWidth = width;
  context.strokeStyle = color;
  context.stroke();

  context.beginPath();
  context.arc(...place(startLine), width * 0.8, 0, Math.PI * 2);
  context.fillStyle = '#d8432e';
  context.fill();
}

/** Draws a track file on a canvas, seen from above. */
export function drawTrackMap(canvas, definition) {
  const { surfaces, centerline, startLine, jumps = [] } = definition;
  const isCircuit = definition.type === 'circuit';
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  const { place } = createProjection(definition, width, height);
  const dot = (point, radius, color) => {
    context.beginPath();
    context.arc(...place(point), radius, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
  };

  context.clearRect(0, 0, width, height);
  // An outline keeps the road visible on long tracks, where it is only a few pixels wide.
  trace(context, place, centerline);
  context.lineWidth = 9;
  context.lineJoin = 'round';
  context.strokeStyle = '#f2efe4';
  context.stroke();
  // Around circuits, there is more than the road.
  const isRoad = ({ type }) => !isCircuit || type === 'asphalt' || type === 'dirt';
  for (const { type, polygon } of surfaces.filter(isRoad)) {
    trace(context, place, polygon);
    context.fillStyle = SURFACES[type].color;
    context.strokeStyle = SURFACES[type].color;
    context.lineWidth = 3;
    context.fill();
    context.stroke();
  }
  for (const jump of jumps) dot(jump, 6, '#4de1ff');
  dot(startLine, 8, '#d8432e');
}
