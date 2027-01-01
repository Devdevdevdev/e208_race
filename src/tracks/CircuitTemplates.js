/**
 * What kinds of circuits there are, for CircuitGenerator.js.
 * - lengths: shortest and longest lap (m)
 * - grade: best FIA grade that they can have, see GRADES
 * - width: narrowest and widest road (m)
 * - clearance: room between two parts of the road (m), for the run-off areas and the pits
 * - bend: how far the grid of the tiles is bent, in cells. Streets stay at right angles
 * - runoff: room between the road and the barriers on the inside, and on the outside of corners (m)
 * - ground: what that room is made of, on the inside, and on the outside of corners
 * - barrier: what stops the cars
 * - bank: steepest corner (degrees)
 * - boxes: metres of pit lane for each car
 * - slope: steepest part of the road, up or down, as a share: 0.07 is 7%
 * - crossings: bridges and tunnels, if there is room, see CircuitRelief.js; footbridges: how many over the road
 * - tiles: how common each kind of corner is, compared with trackTiles.js
 */
export const CIRCUIT_TYPES = {
  permanent: {
    label: 'permanent',
    lengths: [3400, 7000],
    grade: 1,
    width: [12.5, 14.5],
    clearance: 48,
    bend: 0.16,
    runoff: [8, 17],
    ground: ['grass', 'gravel'],
    barrier: 'tyres',
    bank: 5,
    boxes: 9,
    slope: 0.078,
    crossings: ['tunnel', 'bridge'],
    footbridges: 2,
    names: ['Ring', 'Raceway', 'Circuit', 'Grand Prix Circuit'],
  },
  street: {
    label: 'street',
    lengths: [2500, 5000],
    grade: 2,
    width: [12, 13],
    clearance: 42,
    bend: 0.03,
    runoff: [1.1, 1.1],
    ground: ['asphalt', 'asphalt'],
    barrier: 'wall',
    bank: 0,
    boxes: 9,
    slope: 0.045,
    crossings: ['gallery', 'bridge'],
    footbridges: 1,
    tiles: { 'corner-90': 3, 'corner-45': 1.4, 'corner-wide': 0.2, esses: 0.3 },
    names: ['Street Circuit', 'Harbour Circuit', 'City Circuit'],
  },
  oval: {
    label: 'oval',
    lengths: [2000, 4200],
    grade: 1,
    width: [15, 15],
    clearance: 60,
    bend: 0,
    runoff: [12, 1.2],
    ground: ['grass', 'asphalt'],
    barrier: 'wall',
    bank: 33,
    boxes: 9,
    slope: 0,
    crossings: [],
    footbridges: 0,
    names: ['Speedway', 'Superspeedway', 'Motor Oval'],
  },
  club: {
    label: 'club',
    lengths: [1600, 3200],
    grade: 3,
    width: [12, 12.5],
    clearance: 42,
    bend: 0.12,
    runoff: [7, 12],
    ground: ['grass', 'gravel'],
    barrier: 'tyres',
    bank: 2,
    boxes: 7,
    slope: 0.065,
    crossings: ['bridge'],
    footbridges: 1,
    names: ['Club Circuit', 'Park', 'Short Circuit'],
  },
  rallycross: {
    label: 'rallycross',
    lengths: [1000, 1600],
    grade: 3,
    width: [12, 13],
    clearance: 42,
    bend: 0.12,
    runoff: [7, 10],
    ground: ['grass', 'dirt'],
    barrier: 'tyres',
    bank: 0,
    boxes: 7,
    slope: 0.055,
    crossings: [],
    footbridges: 1,
    names: ['Rallycross', 'Cross Arena'],
  },
};

/** By FIA grade: tightest corner (m), and shortest circuit that can have the grade (m). */
export const GRADES = {
  1: { minRadius: 50, length: 4500 },
  2: { minRadius: 28, length: 3300 },
  3: { minRadius: 15, length: 0 },
};

/**
 * Character of a circuit: how common tiles are, by the start of their name, and those that
 * trackTiles.js counts per kilometre.
 */
export const FLOW_TYPES = {
  flowing: {
    label: 'flowing (fast bends)',
    tiles: { esses: 3, kink: 3, 'corner-wide': 3, 'double-corner': 1.5 },
    chicanes: 0.3,
    hairpins: 0.4,
    difficulty: 'hard',
  },
  'stop-go': {
    label: 'stop and go (tight corners)',
    tiles: { 'corner-90': 2, esses: 0.3, kink: 0.3 },
    chicanes: 1.5,
    hairpins: 1.6,
    difficulty: 'medium',
  },
  'high-speed': {
    label: 'high speed (long straights)',
    tiles: { straight: 4, kink: 1.5, 'corner-wide': 2, esses: 0.4 },
    chicanes: 0.6,
    hairpins: 0.2,
    difficulty: 'medium',
  },
  mixed: {
    label: 'a bit of everything',
    tiles: {},
    chicanes: 0.8,
    hairpins: 0.7,
    difficulty: 'hard',
  },
};

/** Size of the tiles for each number of corners, compared with the smallest that fits them. */
export const CORNER_DENSITIES = {
  low: { label: 'few corners', size: 1.55 },
  medium: { label: 'medium', size: 1.25 },
  high: { label: 'many corners', size: 1 },
};

/** How much the road climbs: a share of the `slope` of the type. Flat land has no bridges nor tunnels. */
export const RELIEFS = {
  flat: { label: 'flat', slope: 0 },
  gentle: { label: 'gentle slopes', slope: 0.5 },
  hilly: { label: 'hills, bridges and tunnels', slope: 1 },
};

/** What stands around the track: seats, and other buildings than the pits. */
export const FACILITIES = {
  basic: { label: 'paddock only', stands: 1, buildings: [] },
  national: { label: 'grandstands', stands: 4, buildings: ['medical'] },
  international: {
    label: 'grandstands, media and medical centre',
    stands: 8,
    buildings: ['medical', 'media', 'tower'],
  },
};
