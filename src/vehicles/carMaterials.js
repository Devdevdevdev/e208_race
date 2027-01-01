import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { createPaint, GTI_RED } from '@/vehicles/CarColorSystem.js';

let shared = null;

/** Materials that never change, for all the cars. */
function getShared() {
  shared ??= {
    // Their colors are in the shapes.
    gloss: new MeshStandardMaterial({ roughness: 0.12, vertexColors: true }),
    matte: new MeshStandardMaterial({ roughness: 0.85, vertexColors: true }),
    metal: new MeshStandardMaterial({ roughness: 0.28, metalness: 1, vertexColors: true }),
    glass: new MeshStandardMaterial({
      color: '#070b0d',
      roughness: 0.04,
      transparent: true,
      opacity: 0.55,
    }),
    drl: new MeshStandardMaterial({ color: '#ffffff', emissive: '#f3f8ff', emissiveIntensity: 1 }),
    badge: new MeshStandardMaterial({
      map: createBadges(),
      roughness: 0.35,
      metalness: 0.3,
      alphaTest: 0.5,
    }),
  };
  return shared;
}

/**
 * Materials of a car, by the names they have in the model files. The lights, brakes and paint are its
 * own. `discs` are those of the front and the rear wheels.
 */
export function createCarMaterials({ color, livery, shape }) {
  const createDisc = () =>
    new MeshStandardMaterial({
      color: '#77736f',
      emissive: '#ff1e05',
      emissiveIntensity: 0,
      roughness: 0.4,
      metalness: 0.7,
    });
  return {
    ...getShared(),
    paint: createPaint(color, livery, shape),
    lamp: new MeshStandardMaterial({ color: '#cfd8dd', emissive: '#fff3cf', roughness: 0.15 }),
    tail: new MeshStandardMaterial({ color: '#8a1410', emissive: '#ff2a12', roughness: 0.2 }),
    discs: { front: createDisc(), rear: createDisc() },
  };
}

/**
 * Letters and signs, in one picture. Where each one is, is set by addFittings() in
 * scripts/car/car.js.
 */
function createBadges() {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 384;
  const context = canvas.getContext('2d');
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const write = (text, x, y, size, color, width, font = '800') => {
    context.font = `${font} ${size}px system-ui, sans-serif`;
    context.fillStyle = color;
    context.fillText(text, x, y, width);
  };
  write('P E U G E O T', 256, 66, 92, '#dfe3e6', 500);
  write('e-208', 128, 194, 92, '#dfe3e6', 246, '600');
  // With an outline, for the red cars.
  context.font = 'italic 900 118px system-ui, sans-serif';
  context.lineWidth = 16;
  context.strokeStyle = '#f4f4ef';
  context.strokeText('GTI', 384, 194, 230);
  write('GTI', 384, 194, 118, GTI_RED, 230, 'italic 900');

  // Number plate
  context.fillStyle = '#f4f4ef';
  context.fillRect(0, 256, 512, 128);
  context.fillStyle = '#1c4fa3';
  context.fillRect(0, 256, 40, 128);
  write('GT-208-I', 276, 324, 104, '#16181a', 430, '700');

  // A plain shield
  context.beginPath();
  for (const [x, y] of [
    [520, 8],
    [632, 8],
    [632, 236],
    [576, 376],
    [520, 236],
  ]) {
    context.lineTo(x, y);
  }
  context.closePath();
  context.fillStyle = '#101214';
  context.fill();
  context.lineWidth = 14;
  context.strokeStyle = '#dfe3e6';
  context.stroke();
  context.save();
  context.translate(576, 160);
  context.scale(0.62, 1.7);
  write('208', 0, 0, 72, '#dfe3e6', 140);
  context.restore();

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
