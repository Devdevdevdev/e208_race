import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  Float32BufferAttribute,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Ecology } from '@/environment/ecology.js';
import { SPECIES } from '@/environment/species.js';
import { createForestUniforms } from '@/environment/treeMaterial.js';
import { toHeading, toWorld } from '@/tracks/trackFormat.js';

/** Of a bush at scale 1, in metres. */
export const BUSH_RADIUS = 0.8;
/** Metres between the posts that mark the track limits. */
const POST_SPACING = 12;
/** Strength of the wind in each weather, from 0 to 1. */
const WIND = { clear: 0.5, rain: 1, snow: 0.75, fog: 0.2 };

/**
 * Everything that stands along a track, ready for the ForestSystem.
 *
 * - items: [{ kind, x, y, z, rotation, width, height, tint, solid, source }] in world coordinates.
 *   `width` and `height` stretch the shape; `tint` multiplies its color. Trees and bushes, whose kind is
 *   one of environment/species.js, also have an `age` and a `health`
 * - things: shapes of the other kinds, by name: { geometry, hasPicture, distance }. They are drawn up
 *   to a distance (m), and those with a picture are replaced with it beyond
 * - removed: items to take away while driving. The ForestSystem empties this list
 * - ecology: tells which trees grow where, to add more of them
 * - look: season, snow and wind, for the materials of the trees
 * - canGrow: optional, tells whether a tree can be added at (x, z)
 */
export function createScenery(definition, theme, season) {
  const { objects, decorations, boundaries, weather } = definition;
  const ecology = new Ecology(theme.trees);
  const things = {
    rock: {
      geometry: paint(new DodecahedronGeometry(1), theme.rock),
      hasPicture: true,
      distance: 60,
    },
    fallen_log: {
      geometry: paint(new CylinderGeometry(0.28, 0.34, 5, 8).rotateX(Math.PI / 2), '#6b4a30'),
      hasPicture: false,
      distance: 135,
    },
    post: { geometry: createPost(), hasPicture: false, distance: 150 },
  };

  const items = [];
  const add = (item, kind, values) => {
    const { x, z } = toWorld(item);
    // Looks random, but is the same each time the track is loaded.
    const rotation = item.rotation === undefined ? x * 7.3 + z * 3.1 : toHeading(item.rotation);
    items.push({ kind, x, y: 0, z, rotation, solid: false, source: item, ...values });
  };
  /** From 0 to 1, always the same at the same place. */
  const vary = ({ x, y }) => Math.abs(Math.sin(x * 12.9 + y * 78.2));
  /** Slightly different shades avoid a copy-and-paste look. */
  const shade = (item, amount) => 1 - amount * vary(item);

  for (const object of objects) {
    const { type, radius } = object;
    if (type === 'tree') {
      const { x, z } = toWorld(object);
      const tree = ecology.pick(x, z, { radius, gap: 0 });
      // The trunk that is seen is the one that cars hit.
      const width = radius / SPECIES[tree.kind].ages[tree.age].trunk;
      const height = width ** 0.4 * (0.9 + vary(object) * 0.2);
      add(object, tree.kind, { ...tree, width, height, tint: shade(object, 0.26), solid: true });
    }
    if (type === 'rock') {
      const size = { width: radius, height: radius * 0.8, y: radius * 0.35 };
      add(object, 'rock', { ...size, tint: shade(object, 0.35), solid: true });
    }
  }
  for (const decoration of decorations) {
    const { type, scale = 1 } = decoration;
    if (type === 'tree' || type === 'pine') {
      const { x, z } = toWorld(decoration);
      const tree = ecology.pick(x, z);
      if (type === 'pine') tree.kind = 'pine';
      const size = 0.7 + Math.min(scale, 1.6) * 0.3;
      add(decoration, tree.kind, {
        ...tree,
        width: size,
        height: size,
        tint: shade(decoration, 0.26),
      });
    }
    if (type === 'bush') {
      const age = vary(decoration) < 0.4 ? 0 : 1 + Number(vary(decoration) > 0.8);
      const { spread } = SPECIES.bush.ages[age];
      const size = (scale * BUSH_RADIUS) / spread;
      const values = { age, health: 0, width: size, height: size, tint: shade(decoration, 0.3) };
      add(decoration, 'bush', values);
    }
    if (type === 'fallen_log') {
      const size = { width: scale, height: scale, y: 0.28 };
      add(decoration, 'fallen_log', { ...size, tint: shade(decoration, 0.3) });
    }
  }
  // Circuits have barriers instead.
  for (const spot of definition.type === 'circuit' ? [] : placePosts(boundaries)) {
    add(spot, 'post', { rotation: 0, width: 1, height: 1, tint: 1 });
  }

  const snow = weather === 'snow' ? 1 : 0;
  const look = createForestUniforms({ season, snow, wind: WIND[weather] });
  return { things, items, removed: [], ecology, look };
}

/** Gives a geometry a color of its own, so that several can be merged and drawn together. */
function paint(geometry, color) {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  const { r, g, b } = new Color(color);
  const { count } = plain.attributes.position;
  const colors = Array.from({ length: count }, () => [r, g, b]).flat();
  plain.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return plain;
}

/** Red and white posts. */
const createPost = () =>
  mergeGeometries([
    paint(new BoxGeometry(0.14, 0.7, 0.14).translate(0, 0.35, 0), '#f0ede2'),
    paint(new BoxGeometry(0.15, 0.25, 0.15).translate(0, 0.8, 0), '#d8432e'),
  ]);

/** Evenly spaced points along the track limits. */
function placePosts(boundaries) {
  const spots = [];
  let travelled = POST_SPACING;
  boundaries.forEach((point, i) => {
    const next = boundaries[(i + 1) % boundaries.length];
    const length = Math.hypot(next.x - point.x, next.y - point.y);
    while (travelled <= length) {
      const share = travelled / length;
      spots.push({
        x: point.x + (next.x - point.x) * share,
        y: point.y + (next.y - point.y) * share,
      });
      travelled += POST_SPACING;
    }
    travelled -= length;
  });
  return spots;
}
