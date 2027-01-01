import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
} from 'three';

/** Pixels */
const SIZE = 512;

/**
 * Patterns for each surface, in shades of grey: the color comes from the surface.
 * - metres: size of one repeat
 * - base: brightness of the background
 * - draw(brush): see createBrush()
 */
const PATTERNS = {
  asphalt: {
    metres: 6,
    base: 215,
    draw({ blobs, specks, cracks }) {
      blobs(26, [40, 110], [195, 235], 0.12);
      specks(9000, [1, 2.4], [140, 255], 0.5);
      cracks(5, 'rgb(90 90 90 / 55%)');
    },
  },
  dirt: {
    metres: 9,
    base: 222,
    draw({ blobs, specks, stones }) {
      blobs(60, [20, 80], [165, 255], 0.16);
      specks(4200, [1, 4], [150, 255], 0.4);
      stones(90, [2, 5]);
    },
  },
  gravel: {
    metres: 6,
    base: 200,
    draw({ blobs, stones }) {
      blobs(30, [30, 80], [170, 240], 0.15);
      stones(2600, [2.5, 7]);
    },
  },
  mud: {
    metres: 10,
    base: 215,
    draw({ blobs }) {
      blobs(70, [15, 70], [130, 255], 0.22);
      blobs(500, [3, 9], [90, 190], 0.3);
      // Wet spots
      blobs(22, [8, 26], [255, 255], 0.35);
    },
  },
  grass: {
    metres: 8,
    base: 205,
    draw({ blobs, blades }) {
      blobs(50, [25, 80], [150, 245], 0.16);
      blades(5200, [6, 15], [135, 255]);
    },
  },
};

/**
 * Tools that draw on a texture. Everything is drawn again on the other side when it crosses an
 * edge, so that the repeats join up. `sizes` are in pixels and `levels` in brightness, both as a
 * range to pick from.
 */
function createBrush(context) {
  const between = ([min, max]) => min + Math.random() * (max - min);
  const repeat = (reach, draw) => {
    const x = Math.random() * SIZE;
    const y = Math.random() * SIZE;
    for (const dx of [-SIZE, 0, SIZE]) {
      for (const dy of [-SIZE, 0, SIZE]) {
        const [left, top] = [x + dx, y + dy];
        const isInside = left > -reach && left < SIZE + reach && top > -reach && top < SIZE + reach;
        if (isInside) draw(left, top);
      }
    }
  };
  const times = (count, action) => {
    for (let i = 0; i < count; i += 1) action();
  };
  const grey = (level, alpha) => `rgb(${level} ${level} ${level} / ${alpha})`;

  return {
    blobs: (count, sizes, levels, alpha) =>
      times(count, () => {
        const size = between(sizes);
        const level = Math.round(between(levels));
        const squash = 0.5 + Math.random() * 0.5;
        repeat(size, (x, y) => {
          const gradient = context.createRadialGradient(0, 0, 0, 0, 0, size);
          gradient.addColorStop(0, grey(level, alpha * 2));
          gradient.addColorStop(1, grey(level, 0));
          context.save();
          context.translate(x, y);
          context.scale(1, squash);
          context.fillStyle = gradient;
          context.fillRect(-size, -size, size * 2, size * 2);
          context.restore();
        });
      }),
    specks: (count, sizes, levels, alpha) =>
      times(count, () => {
        const size = between(sizes);
        context.fillStyle = grey(Math.round(between(levels)), alpha);
        repeat(size, (x, y) => context.fillRect(x, y, size, size));
      }),
    /** Lit from above, with a shadow under them. */
    stones: (count, sizes) =>
      times(count, () => {
        const size = between(sizes);
        const level = Math.round(between([175, 255]));
        const angle = Math.random() * Math.PI;
        const oval = (x, y, color) => {
          context.beginPath();
          context.ellipse(x, y, size, size * 0.7, angle, 0, Math.PI * 2);
          context.fillStyle = color;
          context.fill();
        };
        repeat(size + 3, (x, y) => {
          oval(x + 1, y + 1.5, 'rgb(60 60 60 / 45%)');
          oval(x, y, grey(level, 1));
        });
      }),
    blades: (count, lengths, levels) =>
      times(count, () => {
        const length = between(lengths);
        const lean = (Math.random() - 0.5) * length;
        context.strokeStyle = grey(Math.round(between(levels)), 0.55);
        context.lineWidth = 1.3;
        repeat(length, (x, y) => {
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(x + lean, y - length);
          context.stroke();
        });
      }),
    cracks: (count, color) =>
      times(count, () => {
        const steps = Array.from({ length: 9 }, () => [between([6, 22]), between([-14, 14])]);
        context.strokeStyle = color;
        context.lineWidth = 1.4;
        repeat(210, (x, y) => {
          context.beginPath();
          context.moveTo(x, y);
          let [left, top] = [x, y];
          for (const [dx, dy] of steps) context.lineTo((left += dx), (top += dy));
          context.stroke();
        });
      }),
  };
}

/** Size of a repeat of each pattern, in metres. */
export const DETAIL_REPEATS = Object.fromEntries(
  Object.entries(PATTERNS).map(([type, { metres }]) => [type, metres]),
);

function drawPattern(type) {
  const { base, draw } = PATTERNS[type];
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = `rgb(${base} ${base} ${base})`;
  context.fillRect(0, 0, SIZE, SIZE);
  draw(createBrush(context));
  return context.getImageData(0, 0, SIZE, SIZE).data;
}

let shared = null;
/** The patterns of some surfaces, as the layers of one texture, for all the tracks. */
export function getDetailTexture(types) {
  if (shared) return shared;
  const data = new Uint8Array(SIZE * SIZE * types.length);
  types.forEach((type, layer) => {
    const pattern = drawPattern(type);
    // From the shades of the screen to amounts of light.
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      data[layer * SIZE * SIZE + i] = Math.round((pattern[i * 4] / 255) ** 2.2 * 255);
    }
  });
  shared = new DataArrayTexture(data, SIZE, SIZE, types.length);
  Object.assign(shared, {
    format: RedFormat,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    anisotropy: 8,
    unpackAlignment: 1,
    needsUpdate: true,
  });
  return shared;
}
