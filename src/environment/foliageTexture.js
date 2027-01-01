import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
} from 'three';
import { TILE_COUNT } from '@/environment/treeShapes.js';
import { createRandom } from '@/utils/random.js';

/** Pixels of a side of a tile, and of the bark. */
const TILE = 384;
const BARK = 256;

const TURN = Math.PI * 2;

/**
 * Pictures of twigs with leaves, one column for each species. The top row has the leaves, and the
 * bottom row the same twigs without them. They have no colors, which come from the season:
 * - red: brightness
 * - green: 1 on wood, 0 on leaves
 * Each one grows from the middle of the bottom edge.
 */
export function createFoliageTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * TILE_COUNT;
  canvas.height = TILE * 2;
  const context = canvas.getContext('2d');
  context.lineCap = 'round';
  TILES.forEach((draw, column) => {
    [true, false].forEach((hasLeaves, row) => {
      context.save();
      context.beginPath();
      context.rect(column * TILE, row * TILE, TILE, TILE);
      context.clip();
      // From -0.5 to 0.5 across, and from 0 to 1 upwards.
      context.translate((column + 0.5) * TILE, (row + 1) * TILE);
      context.scale(TILE, -TILE);
      draw(new Brush(context, createRandom(column + 1), hasLeaves));
      context.restore();
    });
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  // So that the empty parts, which are black, don't darken the edges of the leaves in smaller sizes.
  texture.premultiplyAlpha = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return texture;
}

class Brush {
  constructor(context, random, hasLeaves) {
    this.context = context;
    this.random = random;
    this.hasLeaves = hasLeaves;
  }

  /** From -1 to 1. */
  spread() {
    return this.random() * 2 - 1;
  }

  twig(points, width) {
    const { context } = this;
    context.strokeStyle = `rgb(${120 + this.random() * 80} 255 0)`;
    context.lineWidth = width;
    context.beginPath();
    points.forEach(([x, y]) => context.lineTo(x, y));
    context.stroke();
  }

  /** A line of needles or a narrow leaflet, from a point towards `angle` (0 is up). */
  needle(x, y, angle, length, width = 0.006, light = 0.45 + this.random() * 0.55) {
    if (!this.hasLeaves) return;
    const { context } = this;
    context.strokeStyle = `rgb(${light * 255} 0 0)`;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + Math.sin(angle) * length, y + Math.cos(angle) * length);
    context.stroke();
  }

  /** `shape` draws a leaf from 0 to 1 upwards, and from -0.5 to 0.5 across. */
  leaf(x, y, angle, size, shape, light = 0.4 + this.random() * 0.6) {
    if (!this.hasLeaves) return;
    const { context } = this;
    context.save();
    context.translate(x, y);
    context.rotate(-angle);
    // Seen at an angle, more or less.
    context.scale(size * (0.6 + this.random() * 0.4), size);
    context.fillStyle = `rgb(${light * 255} 0 0)`;
    shape(context);
    context.strokeStyle = `rgb(${Math.min(light * 1.3, 1) * 255} 0 0)`;
    context.lineWidth = 0.05;
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(0, 0.9);
    context.stroke();
    context.restore();
  }
}

const SHAPES = {
  pointed(context) {
    context.beginPath();
    context.moveTo(0, 0);
    context.bezierCurveTo(0.6, 0.15, 0.45, 0.6, 0, 1);
    context.bezierCurveTo(-0.45, 0.6, -0.6, 0.15, 0, 0);
    context.fill();
  },
  oval(context) {
    context.beginPath();
    context.ellipse(0, 0.5, 0.33, 0.5, 0, 0, TURN);
    context.fill();
  },
  lobed(context) {
    context.beginPath();
    for (const [y, width] of [
      [0.2, 0.2],
      [0.42, 0.34],
      [0.64, 0.38],
      [0.84, 0.24],
    ]) {
      context.ellipse(0, y, width, 0.15, 0, 0, TURN);
    }
    context.fill();
  },
};

/** Twigs that spread out like a fan, with leaves along them. */
function drawFan(brush, { twigs, perTwig, size, shape, curl = 0.25, reach = 0.9 }) {
  const spots = [];
  for (let i = 0; i < twigs; i += 1) {
    const angle = ((i + 0.5) / twigs - 0.5) * 1.9 + brush.spread() * 0.12;
    const length = reach * (1 - Math.abs(angle) * 0.26) * (0.85 + brush.random() * 0.15);
    const bend = brush.spread() * curl;
    const at = (t) => {
      const turn = angle * t ** 0.6 + bend * t;
      return [Math.sin(turn) * length * t * 0.72, Math.cos(turn * 0.8) * length * t];
    };
    brush.twig(
      [0, 0.25, 0.5, 0.75, 1].map((t) => at(t)),
      0.012,
    );
    for (let k = 0; k < perTwig; k += 1) {
      const t = 0.24 + ((k + brush.random()) / perTwig) * 0.76;
      const [x, y] = at(t);
      const side = k % 2 ? 1 : -1;
      const end = [x + side * brush.random() * 0.1, y + brush.random() * 0.05];
      brush.twig([[x, y], end], 0.005);
      spots.push([...end, angle + side * (0.5 + brush.random() * 0.8)]);
    }
  }
  // The brightest leaves are on top.
  spots.sort(() => brush.random() - 0.5);
  spots.forEach(([x, y, angle], i) => {
    const light = 0.36 + 0.5 * (i / spots.length) + brush.random() * 0.14;
    // Not over the edge of the tile.
    const inside = Math.min(size, (0.49 - Math.abs(x)) * 1.6, (0.99 - y) * 1.6);
    if (inside > size * 0.4)
      brush.leaf(x, y, angle, inside * (0.8 + brush.random() * 0.2), shape, light);
  });
}

const TILES = [
  // 0: pine, long needles around the ends of a few twigs
  (brush) => {
    const twigs = [-0.62, -0.3, 0, 0.32, 0.64, -0.12, 0.15];
    twigs.forEach((angle, i) => {
      const length = i < 5 ? 0.66 - Math.abs(angle) * 0.18 : 0.4;
      const end = [Math.sin(angle) * length * 0.62, Math.cos(angle) * length];
      brush.twig([[0, 0], [end[0] * 0.4, end[1] * 0.5], end], 0.014);
      for (let k = 0; k < 95; k += 1) {
        const t = 0.35 + 0.65 * brush.random() ** 0.7;
        const turn = angle + brush.spread() * (t > 0.9 ? 1.5 : 1.05);
        const light = 0.32 + 0.68 * (k / 95) * (0.7 + brush.random() * 0.3);
        brush.needle(end[0] * t, end[1] * t, turn, 0.2 + brush.random() * 0.08, 0.0055, light);
      }
    });
  },
  // 1: spruce, a branch with side twigs covered in short needles
  (brush) => {
    brush.twig(
      [
        [0, 0],
        [0, 0.96],
      ],
      0.018,
    );
    const drawTwig = (y, side, length) => {
      const angle = side * (0.95 - y * 0.3);
      const end = [Math.sin(angle) * length, y + Math.cos(angle) * length];
      brush.twig([[0, y], end], 0.009);
      const count = Math.round(length * 95) + 6;
      for (let k = 0; k < count; k += 1) {
        const t = k / count;
        const light = 0.35 + 0.4 * t + brush.random() * 0.25;
        for (const lean of [-0.75, 0.75]) {
          const turn = angle + lean + brush.spread() * 0.2;
          brush.needle(end[0] * t, y + (end[1] - y) * t, turn, 0.038, 0.006, light);
        }
      }
      brush.needle(...end, angle, 0.04, 0.01, 0.95);
    };
    for (let i = 0; i < 14; i += 1) {
      const y = 0.03 + i * 0.064;
      const length = 0.5 * (1 - y) ** 0.62 * (0.82 + brush.random() * 0.18);
      drawTwig(y, 1, length);
      drawTwig(y + 0.032, -1, length * (0.85 + brush.random() * 0.15));
    }
    for (let k = 0; k < 26; k += 1) {
      brush.needle(0, 0.78 + k * 0.007, brush.spread() * 0.8, 0.05, 0.008);
    }
  },
  // 2: birch, small leaves on thin twigs
  (brush) =>
    drawFan(brush, { twigs: 8, perTwig: 22, size: 0.095, shape: SHAPES.pointed, curl: 0.5 }),
  // 3: beech, dense and even
  (brush) => drawFan(brush, { twigs: 8, perTwig: 22, size: 0.135, shape: SHAPES.oval }),
  // 4: oak, larger leaves in bunches
  (brush) => drawFan(brush, { twigs: 6, perTwig: 19, size: 0.19, shape: SHAPES.lobed, curl: 0.4 }),
  // 5: palm, long leaflets on both sides of a stem
  (brush) => {
    brush.twig(
      [
        [0, 0],
        [0, 0.97],
      ],
      0.022,
    );
    for (let i = 0; i < 52; i += 1) {
      const y = 0.05 + (i / 52) * 0.9;
      const length = 0.52 * Math.sin(Math.min(0.5 + y * 2.6, 3)) ** 0.6 + 0.05;
      for (const side of [1, -1]) {
        const angle = side * (1.1 - y * 0.55) + brush.spread() * 0.1;
        const inside = Math.min(length, 0.48 / Math.sin(Math.abs(angle)));
        brush.needle(0, y, angle, Math.min(inside, (0.99 - y) / Math.cos(angle)), 0.013);
      }
    }
  },
  // 6: kapok, large glossy leaves
  (brush) => drawFan(brush, { twigs: 5, perTwig: 15, size: 0.23, shape: SHAPES.pointed }),
  // 7: bush
  (brush) => drawFan(brush, { twigs: 7, perTwig: 16, size: 0.13, shape: SHAPES.oval, curl: 0.5 }),
];

/**
 * Bark, which repeats in both directions. Each color channel is the brightness of one pattern:
 * red is rough with deep cracks, green white with dark marks, and blue almost smooth.
 */
export function createBarkTexture() {
  const random = createRandom(5);
  const canvases = [drawCracks, drawMarks, drawSmooth].map((draw) => {
    const canvas = document.createElement('canvas');
    canvas.width = BARK;
    canvas.height = BARK;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    draw(context, random);
    return context.getImageData(0, 0, BARK, BARK).data;
  });
  const canvas = document.createElement('canvas');
  canvas.width = BARK;
  canvas.height = BARK;
  const context = canvas.getContext('2d');
  const image = context.createImageData(BARK, BARK);
  for (let i = 0; i < image.data.length; i += 4) {
    canvases.forEach((data, channel) => {
      image.data[i + channel] = data[i];
    });
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Fills the picture, and draws the same thing again on the other side of each edge. */
const fill = (context, light) => {
  context.fillStyle = `hsl(0 0% ${light}%)`;
  context.fillRect(0, 0, BARK, BARK);
};
const repeat = (context, x, y, draw) => {
  for (const dx of [-BARK, 0, BARK]) {
    for (const dy of [-BARK, 0, BARK]) {
      context.save();
      context.translate(x + dx, y + dy);
      draw();
      context.restore();
    }
  }
};

function drawCracks(context, random) {
  fill(context, 14);
  for (let i = 0; i < 330; i += 1) {
    const width = 7 + random() * 15;
    const height = 14 + random() * 42;
    const light = 35 + random() * 55;
    const lean = (random() - 0.5) * 0.3;
    repeat(context, random() * BARK, random() * BARK, () => {
      context.rotate(lean);
      context.fillStyle = `hsl(0 0% ${light * 0.35}%)`;
      context.fillRect(-width / 2 - 1.5, -height / 2 - 1.5, width + 3, height + 3);
      context.fillStyle = `hsl(0 0% ${light}%)`;
      context.fillRect(-width / 2, -height / 2, width, height);
    });
  }
}

function drawMarks(context, random) {
  fill(context, 88);
  for (let i = 0; i < 150; i += 1) {
    const isLarge = i % 11 === 0;
    const width = isLarge ? 26 + random() * 38 : 6 + random() * 30;
    const height = isLarge ? 7 + random() * 12 : 1.5 + random() * 2;
    const light = isLarge ? 8 : 25 + random() * 45;
    repeat(context, random() * BARK, random() * BARK, () => {
      context.fillStyle = `hsl(0 0% ${light}%)`;
      context.beginPath();
      context.ellipse(0, 0, width / 2, height / 2, 0, 0, TURN);
      context.fill();
    });
  }
}

function drawSmooth(context, random) {
  fill(context, 62);
  for (let i = 0; i < 260; i += 1) {
    const radius = 4 + random() * 22;
    const light = random() < 0.5 ? 30 : 95;
    const stretch = 0.25 + random() * 0.4;
    repeat(context, random() * BARK, random() * BARK, () => {
      context.fillStyle = `hsl(0 0% ${light}% / ${8 + random() * 10}%)`;
      context.beginPath();
      context.ellipse(0, 0, radius, radius * stretch, 0, 0, TURN);
      context.fill();
    });
  }
}
