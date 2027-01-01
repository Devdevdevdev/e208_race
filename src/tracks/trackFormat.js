// Also used by scripts/build-tracks.js, which runs without Vite: no "@" imports here.
import { findSelfCrossing, pointInPolygon } from '../utils/geometry.js';
import { SEGMENT_TYPES } from './segments.js';
import { SURFACES } from './surfaces.js';
import { SEASONS, THEMES } from './themes.js';

/** From easiest to hardest. */
export const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];
export const WEATHERS = ['clear', 'rain', 'fog', 'snow'];
export const TIMES_OF_DAY = ['dawn', 'day', 'evening', 'dusk', 'night'];
export const OBJECT_TYPES = ['tree', 'rock', 'sign'];
export const DECORATION_TYPES = ['tree', 'pine', 'bush', 'fallen_log'];

/** Surface outside of every zone, unless the track sets `ground`. */
export const DEFAULT_GROUND = 'grass';

/**
 * Track files describe a map seen from above: x points right and y points up, in metres. In the 3D
 * world, the car faces +Z and its right is -X, so the map's x has to be flipped.
 */
export const toWorld = ({ x, y }) => ({ x: -x, z: y });
export const toMap = ({ x, z }) => ({ x: -x, y: z });

/** Track files use compass angles: degrees clockwise from the map's y axis. */
export const toHeading = (angle) => (-angle * Math.PI) / 180;

/** Text of a track file, with one item per line: easy to read, and to compare after a change. */
export const stringifyTrack = (track) => {
  const fields = Object.entries(track).map(([key, value]) => {
    if (!Array.isArray(value)) return `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`;
    const items = value.map((item) => `    ${JSON.stringify(item)}`).join(',\n');
    return `  ${JSON.stringify(key)}: [\n${items}\n  ]`;
  });
  return `{\n${fields.join(',\n')}\n}\n`;
};

/** Lists everything wrong with a track definition; an empty list means that it is valid. */
export function validateTrack(track) {
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
    return Boolean(condition);
  };
  const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
  const isPoint = (value) => isNumber(value?.x) && isNumber(value?.y);

  const checkOneOf = (value, allowed, path) =>
    check(allowed.includes(value), `${path}: "${value}" is not one of ${allowed.join(', ')}`);
  const checkList = (list, path, minimum, checkItem) => {
    if (!check(Array.isArray(list), `${path}: should be a list`)) return false;
    const before = errors.length;
    check(list.length >= minimum, `${path}: needs at least ${minimum} items`);
    list.forEach((item, i) => {
      if (check(isPoint(item), `${path}[${i}]: needs numbers for x and y`)) {
        checkItem?.(item, `${path}[${i}]`);
      }
    });
    return errors.length === before;
  };
  const checkPolygon = (polygon, path) => {
    if (!checkList(polygon, path, 3)) return false;
    const crossing = findSelfCrossing(polygon);
    return check(crossing === -1, `${path}: the outline crosses itself near point ${crossing}`);
  };
  const checkPositive = (value, path) =>
    check(isNumber(value) && value > 0, `${path}: must be > 0`);

  if (!check(track && typeof track === 'object', 'the track is not an object')) return errors;

  check(typeof track.name === 'string' && track.name.trim(), 'name: missing');
  checkOneOf(track.difficulty, DIFFICULTIES, 'difficulty');
  checkOneOf(track.weather, WEATHERS, 'weather');
  checkOneOf(track.timeOfDay, TIMES_OF_DAY, 'timeOfDay');
  check(Number.isInteger(track.lapCount) && track.lapCount > 0, 'lapCount: must be 1 or more');
  if (track.ground !== undefined) checkOneOf(track.ground, Object.keys(SURFACES), 'ground');
  if (track.theme !== undefined) checkOneOf(track.theme, Object.keys(THEMES), 'theme');
  if (track.season !== undefined) checkOneOf(track.season, SEASONS, 'season');

  const hasStart = check(
    isPoint(track.startLine) && isNumber(track.startLine.angle),
    'startLine: needs numbers for x, y and angle',
  );
  const hasBoundaries = checkPolygon(track.boundaries, 'boundaries');
  const hasCenterline = checkList(track.centerline, 'centerline', 3, ({ width }, path) =>
    checkPositive(width, `${path}.width`),
  );
  const hasCheckpoints = checkList(track.checkpoints, 'checkpoints', 1, ({ radius }, path) =>
    checkPositive(radius, `${path}.radius`),
  );

  if (check(Array.isArray(track.surfaces), 'surfaces: should be a list')) {
    track.surfaces.forEach((zone, i) => {
      checkOneOf(zone?.type, Object.keys(SURFACES), `surfaces[${i}].type`);
      checkPolygon(zone?.polygon, `surfaces[${i}].polygon`);
    });
  }

  checkList(track.objects, 'objects', 0, (object, path) => {
    checkOneOf(object.type, OBJECT_TYPES, `${path}.type`);
    if (object.type === 'sign') {
      check(typeof object.text === 'string' && object.text, `${path}.text: missing`);
    } else {
      checkPositive(object.radius, `${path}.radius`);
    }
  });
  checkList(track.decorations, 'decorations', 0, (decoration, path) =>
    checkOneOf(decoration.type, DECORATION_TYPES, `${path}.type`),
  );

  if (track.jumps !== undefined) {
    checkList(track.jumps, 'jumps', 0, (jump, path) => {
      check(isNumber(jump.angle), `${path}.angle: must be a number`);
      for (const key of ['length', 'width', 'height']) checkPositive(jump[key], `${path}.${key}`);
    });
  }
  if (
    track.segments !== undefined &&
    check(Array.isArray(track.segments), 'segments: not a list')
  ) {
    const count = hasCenterline ? track.centerline.length : Infinity;
    track.segments.forEach(({ type, from, to } = {}, i) => {
      checkOneOf(type, SEGMENT_TYPES, `segments[${i}].type`);
      const isRange = Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from < to;
      check(isRange && to <= count, `segments[${i}]: from and to are not a part of the centerline`);
    });
  }

  // The course has to stay inside its own limits.
  if (hasBoundaries) {
    const checkInside = (point, path) =>
      check(pointInPolygon(point, track.boundaries), `${path}: is outside of the boundaries`);
    if (hasStart) checkInside(track.startLine, 'startLine');
    if (hasCenterline) track.centerline.forEach((p, i) => checkInside(p, `centerline[${i}]`));
    if (hasCheckpoints) track.checkpoints.forEach((p, i) => checkInside(p, `checkpoints[${i}]`));
  }
  return errors;
}
