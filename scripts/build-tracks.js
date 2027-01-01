/**
 * Creates the track files in src/tracks/data from the short layouts below: npm run tracks
 *
 * It overwrites those files, so either change a track here, or edit its file by hand and remove its
 * layout from this list. The settings of a layout are explained in src/tracks/TrackGenerator.js.
 */
import { writeFile } from 'node:fs/promises';
import { generateTrack } from '../src/tracks/TrackGenerator.js';
import { stringifyTrack, validateTrack } from '../src/tracks/trackFormat.js';

const LAYOUTS = {
  'meadow-loop': {
    name: 'Meadow Loop',
    difficulty: 'easy',
    weather: 'clear',
    timeOfDay: 'day',
    lapCount: 3,
    seed: 11,
    points: [
      [0, 0],
      [0, 90],
      [20, 180],
      [90, 230],
      [170, 210],
      [205, 130],
      [260, 60],
      [240, -40],
      [150, -85],
      [60, -90],
      [8, -60],
    ],
    sections: [
      { until: 0.45, type: 'dirt', width: 13 },
      { until: 0.7, type: 'gravel', width: 13 },
      { until: 1, type: 'dirt', width: 13 },
    ],
    checkpoints: 5,
    rocks: 6,
    trees: 11,
  },

  'pine-forest-sprint': {
    name: 'Pine Forest Sprint',
    difficulty: 'medium',
    weather: 'clear',
    timeOfDay: 'day',
    lapCount: 3,
    seed: 22,
    points: [
      [0, 0],
      [0, 110],
      [-40, 180],
      [-20, 260],
      [60, 290],
      [110, 240],
      [125, 170],
      [190, 150],
      [260, 200],
      [330, 170],
      [330, 80],
      [260, 30],
      [190, 45],
      [150, 0],
      [170, -70],
      [120, -120],
      [40, -110],
      [5, -60],
    ],
    sections: [
      { until: 0.22, type: 'dirt', width: 11 },
      { until: 0.38, type: 'gravel', width: 10 },
      { until: 0.62, type: 'asphalt', width: 9 },
      { until: 0.8, type: 'dirt', width: 10 },
      { until: 1, type: 'dirt', width: 11 },
    ],
    patches: [
      { at: 0.12, type: 'mud', offset: 2, size: [16, 5] },
      { at: 0.72, type: 'water', offset: -1.5, size: [10, 5] },
      { at: 0.9, type: 'mud', offset: -2, size: [18, 5] },
    ],
    checkpoints: 7,
    rocks: 14,
    trees: 8,
  },

  'quarry-run': {
    name: 'Quarry Run',
    difficulty: 'hard',
    weather: 'fog',
    timeOfDay: 'dusk',
    lapCount: 3,
    seed: 33,
    points: [
      [0, 0],
      [0, 90],
      [30, 150],
      [100, 160],
      [130, 110],
      [95, 60],
      [115, 10],
      [180, 0],
      [230, 50],
      [230, 130],
      [190, 190],
      [210, 260],
      [290, 280],
      [350, 230],
      [340, 140],
      [310, 60],
      [330, -30],
      [280, -100],
      [190, -90],
      [110, -110],
      [30, -90],
    ],
    sections: [
      { until: 0.15, type: 'gravel', width: 10 },
      { until: 0.5, type: 'gravel', width: 9 },
      { until: 0.72, type: 'asphalt', width: 9 },
      { until: 1, type: 'gravel', width: 9.5 },
    ],
    patches: [
      { at: 0.3, type: 'water', offset: 1.5, size: [9, 5] },
      { at: 0.6, type: 'gravel', offset: 0, size: [22, 7] },
      { at: 0.85, type: 'water', offset: -2, size: [12, 5] },
    ],
    checkpoints: 8,
    rocks: 45,
    trees: 11,
  },

  'muddy-hollow': {
    name: 'Muddy Hollow',
    difficulty: 'hard',
    weather: 'rain',
    timeOfDay: 'day',
    lapCount: 2,
    seed: 44,
    points: [
      [0, 0],
      [10, 80],
      [-30, 140],
      [-100, 155],
      [-140, 210],
      [-110, 280],
      [-30, 290],
      [30, 240],
      [90, 220],
      [140, 270],
      [210, 290],
      [270, 240],
      [260, 160],
      [190, 130],
      [120, 140],
      [80, 90],
      [120, 30],
      [200, 40],
      [270, 10],
      [270, -70],
      [200, -110],
      [120, -80],
      [50, -90],
    ],
    sections: [
      { until: 0.1, type: 'dirt', width: 10 },
      { until: 0.28, type: 'mud', width: 10 },
      { until: 0.5, type: 'dirt', width: 9 },
      { until: 0.66, type: 'mud', width: 9.5 },
      { until: 0.85, type: 'dirt', width: 9 },
      { until: 1, type: 'gravel', width: 9.5 },
    ],
    patches: [
      { at: 0.06, type: 'water', offset: 2, size: [12, 5] },
      { at: 0.2, type: 'water', offset: 0, size: [16, 8] },
      { at: 0.36, type: 'mud', offset: 1, size: [20, 6] },
      { at: 0.45, type: 'water', offset: -1.5, size: [10, 5] },
      { at: 0.58, type: 'water', offset: 1, size: [14, 6] },
      { at: 0.78, type: 'water', offset: 0, size: [12, 7] },
      { at: 0.93, type: 'water', offset: -2, size: [10, 4] },
    ],
    checkpoints: 9,
    rocks: 18,
    trees: 8,
  },

  'midnight-ridge': {
    name: 'Midnight Ridge',
    difficulty: 'expert',
    weather: 'clear',
    timeOfDay: 'night',
    lapCount: 2,
    seed: 55,
    points: [
      [0, 0],
      [0, 80],
      [0, 170],
      [9, 203],
      [41, 203],
      [50, 170],
      [50, 100],
      [60, 67],
      [92, 67],
      [102, 100],
      [102, 180],
      [130, 240],
      [200, 260],
      [260, 220],
      [240, 150],
      [185, 120],
      [170, 60],
      [220, 10],
      [300, 20],
      [350, -30],
      [320, -100],
      [230, -110],
      [160, -70],
      [90, -95],
      [20, -70],
    ],
    sections: [
      { until: 0.3, type: 'gravel', width: 8 },
      { until: 0.5, type: 'dirt', width: 7.5 },
      { until: 0.7, type: 'asphalt', width: 7.5 },
      { until: 0.88, type: 'gravel', width: 7.5 },
      { until: 1, type: 'dirt', width: 8.5 },
    ],
    patches: [
      { at: 0.4, type: 'mud', offset: 1, size: [16, 4] },
      { at: 0.62, type: 'water', offset: -1, size: [10, 4] },
      { at: 0.8, type: 'water', offset: 1.5, size: [9, 4] },
    ],
    checkpoints: 10,
    rocks: 30,
    trees: 7,
  },
};

let failed = false;
for (const [id, layout] of Object.entries(LAYOUTS)) {
  const track = generateTrack(layout);
  const errors = validateTrack(track);
  if (errors.length > 0) {
    failed = true;
    console.error(`${id} is not valid, skipped:\n- ${errors.join('\n- ')}`);
    continue;
  }

  await writeFile(new URL(`../src/tracks/data/${id}.json`, import.meta.url), stringifyTrack(track));
  const { centerline, objects, decorations } = track;
  console.log(
    `${id}: about ${centerline.length * 6} m, ${objects.length} objects, ${decorations.length} decorations`,
  );
}
if (failed) process.exitCode = 1;
