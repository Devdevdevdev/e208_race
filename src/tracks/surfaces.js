import { Color } from 'three';
import { lerp } from '../utils/math.js';

/**
 * What a car can drive on.
 * - tyre: how tyres behave on it, a key of SURFACE_CURVES in vehicles/TyreModel.js
 * - grip: share of the tyres' grip that is available (1 = dry asphalt)
 * - rollingResistance: slowdown in m/s² for each m/s of speed; this is what makes leaving the road
 *   costly
 * - roughness: how much the car shakes, from 0 to 1
 * - spray: what the wheels throw up, a key of PARTICLES in entities/Particles.js
 * - sprayColor, markColor: color of that spray, and of tyre marks
 * - markStrength: opacity of tyre marks, from 0 to 1
 */
export const SURFACES = {
  asphalt: {
    name: 'asphalt',
    tyre: 'asphalt',
    grip: 1.0,
    rollingResistance: 0.005,
    roughness: 0.05,
    color: '#55585c',
    spray: 'tyreSmoke',
    sprayColor: '#d5d7d8',
    markColor: '#0c0c0d',
    markStrength: 0.75,
  },
  dirt: {
    name: 'dirt',
    tyre: 'dirt',
    grip: 0.6,
    rollingResistance: 0.015,
    roughness: 0.4,
    color: '#8a6642',
    spray: 'dust',
    sprayColor: '#b8946a',
    markColor: '#4a321d',
    markStrength: 0.6,
  },
  gravel: {
    name: 'gravel',
    tyre: 'gravel',
    grip: 0.4,
    rollingResistance: 0.02,
    roughness: 0.7,
    color: '#9b917f',
    spray: 'dust',
    sprayColor: '#c9c1b0',
    markColor: '#5d5548',
    markStrength: 0.55,
  },
  mud: {
    name: 'mud',
    tyre: 'mud',
    grip: 0.3,
    rollingResistance: 0.11,
    roughness: 0.6,
    color: '#4a3524',
    spray: 'mud',
    sprayColor: '#38261a',
    markColor: '#1f140c',
    markStrength: 0.8,
  },
  grass: {
    name: 'grass',
    tyre: 'grass',
    grip: 0.2,
    rollingResistance: 0.075,
    roughness: 0.6,
    color: '#4f7a3a',
    spray: 'clods',
    sprayColor: '#4d4a25',
    markColor: '#3f3219',
    markStrength: 0.6,
  },
  /** Red and white stones at the edge of circuits. */
  kerb: {
    name: 'kerb',
    tyre: 'asphalt',
    grip: 0.93,
    rollingResistance: 0.006,
    roughness: 0.75,
    color: '#c8483a',
    spray: 'tyreSmoke',
    sprayColor: '#d5d7d8',
    markColor: '#0c0c0d',
    markStrength: 0.4,
  },
  /** Puddles. */
  water: {
    name: 'water',
    tyre: 'water',
    grip: 0.35,
    rollingResistance: 0.2,
    roughness: 0.2,
    color: '#5f7f8c',
    spray: 'water',
    sprayColor: '#cfe2ea',
    markColor: '#000000',
    markStrength: 0,
  },
};

/** Share of its grip that each surface keeps in bad weather. */
export const WEATHER_GRIP = {
  rain: { asphalt: 0.7, kerb: 0.5, dirt: 0.8, gravel: 0.9, mud: 0.85, grass: 0.8 },
  snow: { asphalt: 0.4, kerb: 0.35, dirt: 0.6, gravel: 0.7, mud: 0.8, grass: 0.9, water: 0.6 },
};
/** How white the snow makes the ground. Cars clear some of it from the road, which stays visible. */
const SNOW_COVER = { grass: 0.85, road: 0.3 };
/** The same for what the wheels throw up. */
const SNOW_SPRAY = 0.7;

const mix = (color, other, amount) =>
  `#${new Color(color).lerp(new Color(other), amount).getHexString()}`;

/** From this wetness on, wheels throw up water rather than dust. */
const WET_SPRAY = 0.45;

/**
 * Changes the surfaces of a track, in place, for a wetness of the ground from 0 to 1. It is for weather that
 * changes: `dry` and `rain` are the same surfaces in each of them, from getSurfaces().
 */
export function setWetness(surfaces, { dry, rain }, wetness) {
  for (const [type, surface] of Object.entries(surfaces)) {
    surface.grip = lerp(dry[type].grip, rain[type].grip, wetness);
    const { spray, sprayColor } = (wetness > WET_SPRAY ? rain : dry)[type];
    surface.spray = spray;
    surface.sprayColor = sprayColor;
  }
}

/** The surfaces as they are in a given weather and theme. */
export const getSurfaces = ({ weather, theme }) => {
  const entries = Object.entries(SURFACES).map(([type, surface]) => {
    const grip = surface.grip * (WEATHER_GRIP[weather]?.[type] ?? 1);
    let color = type === 'grass' ? theme.grass : surface.color;
    let { spray, sprayColor, tyre } = surface;
    if (weather === 'rain' && (spray === 'dust' || spray === 'tyreSmoke')) {
      spray = 'wetSpray';
      sprayColor = mix(sprayColor, '#c3ccd0', 0.6);
    }
    if (weather === 'snow') {
      if (type !== 'water') tyre = 'snow';
      color = mix(color, '#eef3f6', type === 'grass' ? SNOW_COVER.grass : SNOW_COVER.road);
      sprayColor = mix(sprayColor, '#ffffff', SNOW_SPRAY);
    }
    return [type, { ...surface, tyre, grip, color, spray, sprayColor }];
  });
  return Object.fromEntries(entries);
};
