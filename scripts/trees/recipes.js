/**
 * What ez-tree is asked for, for each species. Sizes come from src/environment/species.js. In the
 * lists, there is one value for each age: young, mature and old.
 *
 * - type: `evergreen` trees have branches that get shorter towards the top, `deciduous` ones have a
 *   trunk that ends in a crown
 * - levels: how many times the branches divide
 * - trunk: length of the trunk, as a share of the height of the tree
 * - children, angle, start, length, radius: of the branches of each level. Lengths are shares of the
 *   height, and radii shares of that of the parent
 * - sections: along the trunk, then along the branches of each level
 * - gnarliness: how crooked each level is, from the trunk
 * - pull: how much branches turn up (positive) or down
 * - leaves: how many twigs there are on each branch of the last level, and how large they are (m)
 */
export const RECIPES = {
  pine: {
    type: ['evergreen', 'deciduous', 'deciduous'],
    levels: [1, 2, 2],
    trunk: [1, 0.74, 0.7],
    children: [[30], [15, 4], [16, 4]],
    angle: [[72], [70, 48], [76, 52]],
    start: [[0.2], [0.66, 0.35], [0.62, 0.35]],
    length: [[0.27], [0.2, 0.1], [0.21, 0.1]],
    radius: [[0.45], [0.42, 0.6], [0.45, 0.6]],
    sections: [
      [8, 3],
      [9, 3, 2],
      [10, 4, 2],
    ],
    gnarliness: [
      [0.03, 0.06],
      [0.05, 0.14, 0.1],
      [0.08, 0.2, 0.14],
    ],
    pull: [0.01, 0.02, 0.02],
    leaves: { count: [10, 9, 9], size: [0.8, 0.98, 1.1], start: [0.25, 0.35, 0.35], angle: 48 },
  },
  spruce: {
    type: ['evergreen', 'evergreen', 'evergreen'],
    levels: [1, 1, 1],
    trunk: [1, 1, 1],
    children: [[44], [66], [76]],
    angle: [[84], [98], [106]],
    start: [[0.04], [0.09], [0.15]],
    length: [[0.3], [0.25], [0.235]],
    radius: [[0.3], [0.28], [0.28]],
    sections: [
      [8, 2],
      [10, 3],
      [11, 3],
    ],
    gnarliness: [
      [0.01, 0.05],
      [0.012, 0.05],
      [0.02, 0.06],
    ],
    pull: [0.008, 0.012, 0.014],
    leaves: { count: [11, 13, 13], size: [0.75, 1.1, 1.3], start: [0.05, 0.08, 0.1], angle: 46 },
  },
  birch: {
    type: ['deciduous', 'deciduous', 'deciduous'],
    levels: [2, 2, 3],
    trunk: [0.7, 0.68, 0.6],
    children: [
      [13, 3],
      [18, 3],
      [10, 3, 2],
    ],
    angle: [
      [44, 36],
      [46, 42],
      [48, 44, 40],
    ],
    start: [
      [0.3, 0.2],
      [0.34, 0.2],
      [0.4, 0.2, 0.2],
    ],
    length: [
      [0.24, 0.14],
      [0.24, 0.15],
      [0.24, 0.14, 0.12],
    ],
    radius: [
      [0.4, 0.6],
      [0.38, 0.6],
      [0.42, 0.6, 0.7],
    ],
    sections: [
      [8, 3, 2],
      [9, 4, 2],
      [9, 4, 2, 2],
    ],
    gnarliness: [
      [0.03, 0.08, 0.1],
      [0.04, 0.1, 0.12],
      [0.05, 0.1, 0.12, 0.12],
    ],
    // The twigs of old birches hang.
    pull: [0.004, -0.012, -0.022],
    leaves: { count: [8, 8, 5], size: [0.75, 1.05, 1.25], start: [0.1, 0.1, 0.1], angle: 50 },
  },
  beech: {
    type: ['deciduous', 'deciduous', 'deciduous'],
    levels: [2, 2, 3],
    trunk: [0.62, 0.56, 0.44],
    children: [
      [13, 4],
      [15, 4],
      [8, 4, 2],
    ],
    angle: [
      [56, 44],
      [60, 48],
      [56, 48, 44],
    ],
    start: [
      [0.2, 0.2],
      [0.34, 0.2],
      [0.42, 0.25, 0.2],
    ],
    length: [
      [0.3, 0.17],
      [0.31, 0.18],
      [0.27, 0.19, 0.12],
    ],
    radius: [
      [0.42, 0.6],
      [0.45, 0.6],
      [0.52, 0.62, 0.62],
    ],
    sections: [
      [7, 3, 2],
      [8, 4, 2],
      [8, 4, 2, 2],
    ],
    gnarliness: [
      [0.03, 0.08, 0.1],
      [0.04, 0.1, 0.12],
      [0.04, 0.12, 0.14, 0.12],
    ],
    pull: [0.008, 0.008, 0.008],
    leaves: { count: [7, 8, 6], size: [0.95, 1.6, 1.95], start: [0.05, 0.05, 0.05], angle: 56 },
  },
  oak: {
    type: ['deciduous', 'deciduous', 'deciduous'],
    levels: [2, 3, 3],
    trunk: [0.55, 0.44, 0.36],
    children: [
      [11, 4],
      [6, 4, 2],
      [8, 4, 2],
    ],
    angle: [
      [54, 46],
      [60, 50, 42],
      [70, 52, 44],
    ],
    start: [
      [0.32, 0.2],
      [0.48, 0.2, 0.15],
      [0.5, 0.25, 0.15],
    ],
    length: [
      [0.32, 0.18],
      [0.29, 0.21, 0.13],
      [0.35, 0.23, 0.13],
    ],
    radius: [
      [0.5, 0.6],
      [0.6, 0.65, 0.65],
      [0.62, 0.65, 0.65],
    ],
    sections: [
      [6, 3, 2],
      [7, 4, 3, 2],
      [7, 5, 3, 2],
    ],
    gnarliness: [
      [0.05, 0.12, 0.14],
      [0.07, 0.2, 0.2, 0.16],
      [0.1, 0.26, 0.24, 0.16],
    ],
    pull: [0.006, 0.006, 0.004],
    leaves: { count: [8, 6, 6], size: [1, 1.6, 1.95], start: [0.1, 0.05, 0.05], angle: 54 },
  },
};
