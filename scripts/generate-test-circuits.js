/**
 * Makes circuits of every kind and checks them: npm run circuits
 *
 * They go in the folder test-circuits, or the one that is given: npm run circuits -- my-folder. Put a
 * file in src/tracks/data to have it in the menu. The table says what each one looks like.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { generateCircuit } from '../src/tracks/CircuitGenerator.js';
import { stringifyTrack, validateTrack } from '../src/tracks/trackFormat.js';

const CIRCUITS = [
  { circuitType: 'permanent', trackLength: 5, flowType: 'high-speed', facilities: 'international' },
  { circuitType: 'permanent', trackLength: 4, flowType: 'mixed', theme: 'pine_forest' },
  { circuitType: 'permanent', trackLength: 3.5, flowType: 'flowing', cornerDensity: 'high' },
  { circuitType: 'permanent', trackLength: 4.5, flowType: 'stop-go', weather: 'rain' },
  { circuitType: 'street', trackLength: 3, timeOfDay: 'night' },
  { circuitType: 'street', trackLength: 4, theme: 'tropical', timeOfDay: 'dusk' },
  { circuitType: 'oval', trackLength: 2.5 },
  { circuitType: 'oval', trackLength: 4 },
  { circuitType: 'club', trackLength: 2, facilities: 'basic' },
  { circuitType: 'rallycross', trackLength: 1.2, theme: 'boreal' },
];

const folder = resolve(process.argv[2] ?? 'test-circuits');
await mkdir(folder, { recursive: true });

const rows = [];
for (const [i, options] of CIRCUITS.entries()) {
  const start = performance.now();
  const circuit = generateCircuit({ seed: 100 + i, ...options });
  const time = Math.round(performance.now() - start);
  // Throws if something is wrong.
  validateTrack(circuit);
  const file = `${String(i + 1).padStart(2, '0')}-${options.circuitType}.json`;
  await writeFile(resolve(folder, file), stringifyTrack(circuit));
  rows.push({
    file,
    name: circuit.name,
    grade: circuit.grade,
    km: circuit.length,
    corners: circuit.corners,
    drs: circuit.drsZones.length,
    joker: circuit.jokerLap ? 'yes' : '',
    ms: time,
  });
}
console.table(rows);
console.log(`${rows.length} circuits in ${folder}`);
