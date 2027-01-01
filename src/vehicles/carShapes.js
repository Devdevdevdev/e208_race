import { getCarLevels } from '@/vehicles/carAssets.js';
import { FORMULA_WHEELS, getFormulaLevels } from '@/vehicles/formulaShapes.js';

/**
 * What the cars look like. Sizes are in metres, from the middle of the car on the ground.
 * - size: of the box around it, for collisions
 * - wheels: radius, and how far they are from the middle, for each axle
 * - lamps: place of the one on the left; halo: how far the light around the brake discs is from the
 *   middle of the wheel
 * - onboard: height and place along the car of the camera on it
 * - getLevels(): shapes for each level of detail: `body`, and `front` and `rear`, the left wheels, with the
 *   parts that turn (`spinning`) and those that don't (`still`)
 */
export const CAR_SHAPES = {
  // The sizes are those of scripts/car.
  hatchback: {
    size: { width: 1.8, height: 1.42, length: 4 },
    wheels: { front: { radius: 0.325, x: 0.785 }, rear: { radius: 0.325, x: 0.785 } },
    lamps: { x: 0.7, y: 0.72, z: 1.82 },
    halo: 0.2,
    onboard: { y: 1.16, z: 0.98 },
    getLevels: () =>
      getCarLevels().map(({ body, ...wheel }) => ({ body, front: wheel, rear: wheel })),
  },
  formula: {
    size: { width: 1.86, height: 1.04, length: 4.8 },
    wheels: FORMULA_WHEELS,
    lamps: { x: 0.075, y: 0.38, z: 2.1 },
    halo: 0.17,
    onboard: { y: 1.17, z: -0.42 },
    getLevels: getFormulaLevels,
  },
};

export const getCarShape = (id = 'hatchback') => CAR_SHAPES[id];
