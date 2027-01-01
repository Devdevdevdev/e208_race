import { BufferGeometry, Float32BufferAttribute, Matrix4 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FOLDER = `${import.meta.env.BASE_URL}assets/models/peugeot-e208-gti/`;
const KEYS = [0, 1, 2].map((level) => `e208-gti-lod${level}`);

/** The files made by scripts/build-car.js, from the finest to the simplest. */
export const CAR_MANIFEST = KEYS.map((key) => ({
  key,
  type: 'model',
  url: `${FOLDER}${key}.glb`,
}));

/** Shapes shared by all the cars, by level of detail. Empty until the files are loaded. */
let levels = [];

/**
 * Levels of detail of the car. In each: `body`, `spinning` and `still`, the parts of the body and of
 * the front left wheel, turning or not, as lists of { material, geometry }. The simplest level has
 * its wheels in the body.
 */
export const getCarLevels = () => levels;

/** Takes the shapes out of the loaded files. */
export function prepareCars(assets) {
  levels = KEYS.map((key) => {
    const { scene } = assets.get(key);
    scene.updateMatrixWorld(true);
    const wheel = scene.getObjectByName('Wheel_FL');
    const spin = scene.getObjectByName('Wheel_FL_Spin');
    const groups = { body: new Map(), spinning: new Map(), still: new Map() };
    scene.traverse((object) => {
      if (!object.isMesh) return;
      const parents = [];
      object.traverseAncestors((parent) => parents.push(parent));
      const isWheel = parents.some(({ name }) => /^Wheel_[FR][LR]$/.test(name));
      // The other wheels are the same.
      if (isWheel && !parents.includes(wheel)) return;
      const group = !isWheel ? 'body' : parents.includes(spin) ? 'spinning' : 'still';
      const place = new Matrix4();
      if (isWheel) place.copy(wheel.matrixWorld).invert();
      const { name } = object.material;
      if (!groups[group].has(name)) groups[group].set(name, []);
      groups[group].get(name).push(unpack(object, place.multiply(object.matrixWorld)));
    });
    return Object.fromEntries(
      Object.entries(groups).map(([group, parts]) => [
        group,
        [...parts].map(([material, pieces]) => ({
          material,
          geometry: pieces.length > 1 ? mergeGeometries(pieces) : pieces[0],
        })),
      ]),
    );
  });
}

/** The files have whole numbers, to be small. Dents need real ones. */
function unpack({ geometry }, matrix) {
  const unpacked = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const isPlace = name === 'position' || name === 'normal';
    if (!isPlace) {
      unpacked.setAttribute(name, attribute);
      continue;
    }
    const values = new Float32BufferAttribute(attribute.count * 3, 3);
    for (let i = 0; i < attribute.count; i += 1) {
      values.setXYZ(i, attribute.getX(i), attribute.getY(i), attribute.getZ(i));
    }
    unpacked.setAttribute(name, values);
  }
  unpacked.setIndex(geometry.index);
  return unpacked.applyMatrix4(matrix);
}
