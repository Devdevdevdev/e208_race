/**
 * Kinds of forest.
 * - trees: how common each species of environment/species.js is
 * - season: that of its colors, from 0 (spring) to 3 (winter), unless the track sets another
 * - isEvergreen: there are no seasons
 * - grass, bush, rock: colors
 * - roads: surfaces for generated tracks, from the most common to the rarest
 * - patches: spots on the road of generated tracks
 * - leaves: what falls from the trees: `sprites` from effects/leafTexture.js, how many around the
 *   camera, and their size in metres
 * - names: first words of the names of generated tracks
 */
export const THEMES = {
  pine_forest: {
    label: 'Pine forest',
    trees: { pine: 1, spruce: 0.4, birch: 0.22 },
    season: 1,
    grass: '#4f7a3a',
    bush: '#557f3a',
    rock: '#8d8a82',
    roads: ['dirt', 'gravel', 'asphalt', 'mud'],
    patches: ['mud', 'gravel', 'water'],
    leaves: { sprites: [3], colors: ['#8a6a35', '#5d7a3a', '#a07a40'], count: 260, size: 0.13 },
    names: ['Pine', 'Needle', 'Resin', 'Timber'],
  },
  mixed_woods: {
    label: 'Mixed woods',
    trees: { beech: 1, oak: 0.8, birch: 0.6, spruce: 0.2 },
    season: 1.9,
    grass: '#64893f',
    bush: '#6d8f3c',
    rock: '#908b80',
    roads: ['dirt', 'asphalt', 'gravel', 'mud'],
    patches: ['gravel', 'mud', 'asphalt', 'water'],
    leaves: {
      sprites: [0, 1, 2],
      colors: ['#d9912b', '#c4622a', '#e0b53f', '#8f9a3c'],
      count: 420,
      size: 0.17,
    },
    names: ['Oak', 'Birch', 'Hazel', 'Maple'],
  },
  boreal: {
    label: 'Boreal',
    trees: { spruce: 1, birch: 0.45, pine: 0.35 },
    season: 1.7,
    grass: '#6f7650',
    bush: '#80703c',
    rock: '#7f8589',
    roads: ['gravel', 'dirt', 'mud', 'asphalt'],
    patches: ['mud', 'gravel', 'water'],
    leaves: { sprites: [0, 3], colors: ['#e2bf4a', '#b98f35'], count: 240, size: 0.11 },
    names: ['Taiga', 'Lichen', 'Elk', 'Northern'],
  },
  tropical: {
    label: 'Tropical',
    trees: { palm: 1, jungle: 0.9 },
    season: 1,
    isEvergreen: true,
    grass: '#3f8a41',
    bush: '#3a9648',
    rock: '#6d675c',
    roads: ['dirt', 'mud', 'gravel', 'asphalt'],
    patches: ['water', 'mud', 'water', 'gravel'],
    leaves: { sprites: [4, 5], colors: ['#4f9a3f', '#e58fb4', '#7fb548'], count: 280, size: 0.17 },
    names: ['Palm', 'Monsoon', 'Jungle', 'Mango'],
  },
};

export const DEFAULT_THEME = 'pine_forest';

/** A season is a number: that of its place here, or anything in between. */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
