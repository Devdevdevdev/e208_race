import { createRandom } from '@/utils/random.js';
import { FORMULA_LENGTH, FORMULA_PLACES } from '@/vehicles/formulaShapes.js';

/** Pixels of the picture, which covers 4.1 m from the rear to the front of the car. */
const SIZE = 1024;
const LENGTH = 4.1;
const SCALE = SIZE / LENGTH;

/** Made up, so as not to advertise anyone. */
const SPONSORS = [
  'VOLTA',
  'BOREAL',
  'KESTREL',
  'NORDPINE',
  'TORQ',
  'LUMEN OIL',
  'ARC TYRES',
  'FJELL',
  'MOSSWOOD',
  'HALDEN',
];

const isLight = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.3 + g * 0.59 + b * 0.11 > 140;
};

/**
 * Draws the decals of a car on a canvas that is see-through elsewhere: number, stripes and
 * sponsors. The same `seed` gives the same livery. Where each part of the car is in the picture is
 * set in scripts/build-car.js.
 */
export function createLivery(hex, { number, seed }) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  const random = createRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];

  const ink = isLight(hex) ? '#14171a' : '#f4f3ee';
  const accent = isLight(hex)
    ? pick(['#e60026', '#14171a', '#0a4fa0'])
    : pick(['#f4f3ee', '#ffcc00', '#c9ced2']);
  const design = pick([drawSweep, drawBands, drawBlocks]);
  const main = pick(SPONSORS);
  const second = pick(SPONSORS.filter((name) => name !== main));
  const slant = random() * 0.25;

  context.textAlign = 'center';
  context.textBaseline = 'middle';

  // From each side: x goes to the right in metres from the middle of the car, y down from the ground.
  for (const [isLeft, bottom] of [
    [true, 0.68],
    [false, 0.36],
  ]) {
    const front = isLeft ? -1 : 1;
    context.save();
    context.beginPath();
    context.rect(0, (1 - bottom - 0.3175) * SIZE, SIZE, 0.3175 * SIZE);
    context.clip();
    context.setTransform(SCALE, 0, 0, SIZE / 4, SIZE / 2, (1 - bottom + 0.15 / 4) * SIZE);
    context.fillStyle = accent;
    design(context, front, slant);
    drawNumber(context, number, front * 0.1, -0.62, 0.21);
    context.fillStyle = ink;
    write(context, main, front * -1.28, -0.86, 0.085, 0.52);
    write(context, second, front * -0.42, -0.36, 0.075, 0.5);
    write(context, 'GTI', front * 1.18, -0.79, 0.07, 0.4);
    context.restore();
  }

  // From above: y goes to the left of the car, and x to its front.
  context.setTransform(SCALE, 0, 0, SIZE / 4, SIZE / 2, (1 - 0.18) * SIZE);
  context.fillStyle = accent;
  for (const side of [1, -1]) {
    context.fillRect(-0.95, side * 0.33 - 0.045, 3, 0.09);
  }
  // To be read from behind, where the player is.
  context.rotate(Math.PI / 2);
  drawNumber(context, number, 0, 0.62, 0.24);
  context.fillStyle = ink;
  write(context, main, 0, -1.42, 0.13, 0.52);
  return canvas;
}

/**
 * The same for the single-seater. In its picture, everything is in metres, see FORMULA_PLACES: the body is
 * unrolled from its top, and the pods from their outer side.
 */
export function createFormulaLivery(hex, { number, seed }) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  const random = createRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const ink = isLight(hex) ? '#14171a' : '#f4f3ee';
  const accent = isLight(hex)
    ? pick(['#e60026', '#14171a', '#0a4fa0'])
    : pick(['#f4f3ee', '#ffcc00', '#c9ced2']);
  const main = pick(SPONSORS);
  const second = pick(SPONSORS.filter((name) => name !== main));
  const scale = SIZE / FORMULA_LENGTH;
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  // The body: x to the front, y to the right.
  context.setTransform(scale, 0, 0, scale, SIZE / 2, (1 - FORMULA_PLACES.body) * SIZE);
  context.fillStyle = accent;
  const design = pick(['stripes', 'nose', 'wedge']);
  for (const side of [1, -1]) {
    if (design === 'stripes') context.fillRect(-2.4, side * 0.12 - 0.025, 4.8, 0.05);
    if (design === 'nose') fill(context, 1, [[2.4, 0], [2.4, side * 0.5], [1.2, side * 0.5], [1.55, 0]]); // prettier-ignore
    if (design === 'wedge') fill(context, 1, [[1.9, side * 0.1], [-0.2, side * 0.62], [-0.9, side * 0.62], [0.5, side * 0.2]]); // prettier-ignore
  }
  // On the sides of the air box, to be read from there.
  context.fillStyle = ink;
  for (const side of [1, -1]) {
    context.save();
    context.translate(-1.02, side * 0.42);
    if (side < 0) context.rotate(Math.PI);
    write(context, second, 0, 0, 0.1, 0.62);
    context.restore();
  }
  // From behind, where the player is.
  context.save();
  context.rotate(Math.PI / 2);
  drawNumber(context, number, 0, -1.32, 0.13);
  context.restore();

  // The pods: x to the right as seen from their side, y down.
  for (const [place, front] of [
    [FORMULA_PLACES.leftPod, -1],
    [FORMULA_PLACES.rightPod, 1],
  ]) {
    context.setTransform(scale, 0, 0, scale, SIZE / 2, (1 - place) * SIZE);
    context.fillStyle = accent;
    fill(context, front, [[0.5, -0.19], [0.5, -0.12], [-1.8, -0.02], [-1.8, -0.19]]); // prettier-ignore
    context.fillStyle = ink;
    write(context, main, front * -0.28, -0.035, 0.12, 0.85);
  }
  return canvas;
}

/** Text of a given height and greatest width, in metres. */
function write(context, text, x, y, height, maxWidth, font = 'italic 800') {
  context.save();
  context.translate(x, y);
  // Browsers don't draw letters that are less than a pixel high well.
  context.scale(0.01, 0.01);
  context.font = `${font} ${height * 130}px system-ui, sans-serif`;
  context.fillText(text, 0, 0, maxWidth * 100);
  context.restore();
}

function drawNumber(context, number, x, y, radius) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = '#f7f6f1';
  context.fill();
  context.lineWidth = radius * 0.08;
  context.strokeStyle = '#14171a';
  context.stroke();
  context.fillStyle = '#14171a';
  write(context, String(number), x, y + radius * 0.08, radius * 1.05, radius * 1.6, '800');
}

function fill(context, front, points) {
  context.beginPath();
  for (const [along, up] of points) context.lineTo(along * front, -up);
  context.fill();
}

/** A blade that rises from the front wheel to the rear light. */
function drawSweep(context, front, slant) {
  fill(context, front, [
    [0.85, 0.24],
    [0.85, 0.36],
    [-1.0, 0.86 + slant * 0.4],
    [-2.05, 1.0],
    [-2.05, 0.72],
    [-1.0, 0.62 + slant * 0.4],
  ]);
}

/** Three slanted bands behind the door. */
function drawBands(context, front, slant) {
  for (const i of [0, 1, 2]) {
    const start = -0.62 - i * 0.2;
    fill(context, front, [
      [start, 0.15],
      [start - 0.12 + i * 0.03, 0.15],
      [start - 0.42 + i * 0.03 - slant, 1.05],
      [start - 0.3 - slant, 1.05],
    ]);
  }
}

/** A band along the bottom of the doors, with a step. */
function drawBlocks(context, front, slant) {
  fill(context, front, [
    [2.05, 0.15],
    [2.05, 0.3],
    [0.75, 0.3],
    [0.6 - slant, 0.45],
    [-2.05, 0.45],
    [-2.05, 0.15],
  ]);
}
