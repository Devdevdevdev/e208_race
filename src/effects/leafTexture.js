import { CanvasTexture, SRGBColorSpace } from 'three';

/** Pictures side by side, see LEAF_SPRITES. */
export const LEAF_COUNT = 8;
/** Pixels of each one. */
const TILE = { width: 64, height: 128 };

/** One texture with a leaf of each kind, for those that fall from the trees. */
export function createLeafTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = TILE.width * LEAF_COUNT;
  canvas.height = TILE.height;
  const context = canvas.getContext('2d');
  LEAF_SPRITES.forEach((draw, i) => {
    context.save();
    context.translate((i + 0.5) * TILE.width, TILE.height / 2);
    // From -1 to 1 in both directions, stretched to the tile.
    context.scale((TILE.width / 2) * 0.85, (TILE.height / 2) * 0.9);
    context.fillStyle = '#ffffff';
    context.strokeStyle = '#ffffff';
    draw(context);
    context.restore();
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** An almond shape, pointed at both ends. */
const almond = (context, width) => {
  context.beginPath();
  context.moveTo(0, -1);
  context.bezierCurveTo(width, -0.5, width, 0.4, 0, 1);
  context.bezierCurveTo(-width, 0.4, -width, -0.5, 0, -1);
  context.fill();
};
/** A darker line along the middle. */
const vein = (context) => {
  context.fillStyle = 'rgb(0 0 0 / 35%)';
  context.fillRect(-0.03, -0.9, 0.06, 1.8);
};

/** White, to be tinted. Drawn between -1 and 1. */
const LEAF_SPRITES = [
  // 0: birch
  (context) => {
    almond(context, 1.1);
    vein(context);
  },
  // 1: oak, with lobes
  (context) => {
    for (const [y, size] of [
      [-0.6, 0.4],
      [-0.2, 0.62],
      [0.25, 0.7],
      [0.65, 0.45],
    ]) {
      context.beginPath();
      context.ellipse(0, y, size, 0.28, 0, 0, Math.PI * 2);
      context.fill();
    }
    vein(context);
  },
  // 2: maple, with points
  (context) => {
    context.beginPath();
    for (let i = 0; i <= 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2;
      const size = i % 2 ? 0.42 : 0.98;
      context.lineTo(Math.sin(angle) * size, -Math.cos(angle) * size);
    }
    context.fill();
    vein(context);
  },
  // 3: a pair of pine needles
  (context) => {
    for (const lean of [-0.25, 0.25]) {
      context.beginPath();
      context.moveTo(-0.06, 1);
      context.lineTo(lean * 2 - 0.05, -1);
      context.lineTo(lean * 2 + 0.05, -1);
      context.lineTo(0.06, 1);
      context.fill();
    }
  },
  // 4: a long tropical leaf
  (context) => {
    almond(context, 0.6);
    vein(context);
  },
  // 5: a petal
  (context) => {
    context.beginPath();
    context.ellipse(0, 0.1, 0.65, 0.85, 0, 0, Math.PI * 2);
    context.fill();
  },
  // 6 and 7: free
  () => {},
  () => {},
];
