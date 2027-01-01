/**
 * The trees and bushes.
 *
 * Looks:
 * - tile: column of its leaves in the picture of foliageTexture.js
 * - bark: { pattern, dark, light, top }: which pattern of the bark picture, its two colors, and the
 *   color near the top of the tree
 * - leaves: colors in spring, summer, autumn and winter; `late` is a second color in autumn
 * - amounts: share of the leaves on the tree in each season. The rest are bare twigs
 * - sick: color that the leaves turn to when the tree is in bad health
 *
 * Shape:
 * - hasFiles: grown by ez-tree, see scripts/generate-tree-variants.js. Run `npm run trees` after changes
 * - build: for the others, the function of treeShapes.js that makes it
 * - ages: young, mature and old. `trunk` is the radius at the foot of the tree. All in metres
 *
 * Where it grows, see ecology.js:
 * - moisture: of the soil that it likes, from 0 (dry) to 1 (wet)
 * - pioneer: how much it likes open land, rather than the shade of other trees
 */
export const SPECIES = {
  pine: {
    label: 'Scots pine',
    tile: 0,
    bark: { pattern: 0, dark: '#3d2c22', light: '#8a6a52', top: '#c4733a' },
    leaves: ['#6f9a52', '#5b8a48', '#648a48', '#547c4e'],
    late: '#6d8a45',
    amounts: [1, 1, 1, 1],
    sick: '#8a6a38',
    hasFiles: true,
    ages: [
      { height: 8.5, trunk: 0.15 },
      { height: 16.5, trunk: 0.29 },
      { height: 21, trunk: 0.42 },
    ],
    moisture: 0.25,
    pioneer: 0.7,
  },
  spruce: {
    label: 'Norway spruce',
    tile: 1,
    bark: { pattern: 0, dark: '#3a2f29', light: '#77665a', top: '#6b5648' },
    leaves: ['#5c9460', '#41784f', '#44754e', '#3c6a4c'],
    late: '#4b7d50',
    amounts: [1, 1, 1, 1],
    sick: '#7d6340',
    hasFiles: true,
    ages: [
      { height: 7, trunk: 0.13 },
      { height: 16, trunk: 0.27 },
      { height: 22, trunk: 0.4 },
    ],
    moisture: 0.65,
    pioneer: 0.3,
  },
  birch: {
    label: 'Silver birch',
    tile: 2,
    bark: { pattern: 1, dark: '#25221f', light: '#e6e2d8', top: '#cdbfae' },
    leaves: ['#a9d052', '#8bb44c', '#efbd35', '#8a7440'],
    late: '#d08a26',
    amounts: [0.85, 1, 0.8, 0],
    sick: '#b09a48',
    hasFiles: true,
    ages: [
      { height: 7, trunk: 0.09 },
      { height: 14, trunk: 0.19 },
      { height: 17.5, trunk: 0.28 },
    ],
    moisture: 0.5,
    pioneer: 1,
  },
  beech: {
    label: 'European beech',
    tile: 3,
    bark: { pattern: 2, dark: '#5b5a55', light: '#a3a39b', top: '#8f8d84' },
    leaves: ['#a4cc4e', '#659c42', '#e08a34', '#9a663c'],
    late: '#a34e24',
    amounts: [0.9, 1, 0.85, 0],
    sick: '#a08a40',
    hasFiles: true,
    ages: [
      { height: 7.5, trunk: 0.12 },
      { height: 15.5, trunk: 0.31 },
      { height: 20, trunk: 0.5 },
    ],
    moisture: 0.55,
    pioneer: 0.1,
  },
  oak: {
    label: 'Oak',
    tile: 4,
    bark: { pattern: 0, dark: '#33291f', light: '#84745f', top: '#7a6a54' },
    leaves: ['#9dbb52', '#6d953c', '#c88c36', '#8f6c42'],
    late: '#8c5426',
    amounts: [0.8, 1, 0.9, 0],
    sick: '#94803c',
    hasFiles: true,
    ages: [
      { height: 6.5, trunk: 0.13 },
      { height: 13, trunk: 0.36 },
      { height: 16.5, trunk: 0.6 },
    ],
    moisture: 0.4,
    pioneer: 0.4,
  },
  palm: {
    label: 'Coconut palm',
    tile: 5,
    bark: { pattern: 2, dark: '#5a4a38', light: '#a08e74', top: '#93805f' },
    leaves: ['#5b9a40', '#4b8a38', '#4b8a38', '#4b8a38'],
    late: '#5c8c38',
    amounts: [1, 1, 1, 1],
    sick: '#b0913f',
    build: 'palm',
    ages: [
      { height: 4.2, trunk: 0.14, spread: 2.6, crown: 0 },
      { height: 9.5, trunk: 0.2, spread: 3.6, crown: 0 },
      { height: 13.5, trunk: 0.22, spread: 3.4, crown: 0 },
    ],
    moisture: 0.45,
    pioneer: 0.8,
  },
  jungle: {
    label: 'Kapok',
    tile: 6,
    bark: { pattern: 2, dark: '#4c4136', light: '#8b7d6a', top: '#7d6f5b' },
    leaves: ['#3f8a3c', '#2f7434', '#2f7434', '#2f7434'],
    late: '#3f7c34',
    amounts: [1, 1, 1, 1],
    sick: '#8f9440',
    build: 'broadleaf',
    ages: [
      { height: 7.5, trunk: 0.14, spread: 2.4, crown: 0.4, droop: 0, limbs: 0.75 },
      { height: 15, trunk: 0.34, spread: 5, crown: 0.6, droop: 0.1, limbs: 0.62 },
      { height: 21, trunk: 0.55, spread: 7, crown: 0.66, droop: 0.2, limbs: 0.62 },
    ],
    moisture: 0.65,
    pioneer: 0.2,
  },
  bush: {
    label: 'Bush',
    tile: 7,
    bark: { pattern: 0, dark: '#33291f', light: '#74634f', top: '#74634f' },
    leaves: ['#86ab48', '#5f8a3c', '#a8803a', '#7d6844'],
    late: '#99522c',
    amounts: [0.9, 1, 0.85, 0.12],
    sick: '#98853f',
    build: 'bush',
    ages: [
      { height: 0.7, trunk: 0.02, spread: 0.7, crown: 0 },
      { height: 1.15, trunk: 0.03, spread: 0.95, crown: 0 },
      { height: 1.6, trunk: 0.04, spread: 1.05, crown: 0 },
    ],
    moisture: 0.5,
    pioneer: 0.6,
  },
};

export const AGES = ['young', 'mature', 'old'];
export const HEALTHS = ['healthy', 'stressed', 'dying'];

/** Share of its leaves that a tree still has, by health. */
export const HEALTH_LEAVES = [1, 0.74, 0.36];

/** Every combination of an age and a health, in the order of their pictures. */
export const VARIANTS = AGES.flatMap((_, age) => HEALTHS.map((__, health) => ({ age, health })));

/** Bushes grow in the same way, but don't count as trees. */
export const isTree = (kind) => kind in SPECIES && kind !== 'bush';
