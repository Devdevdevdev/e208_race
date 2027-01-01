import { AGES, HEALTHS, SPECIES, VARIANTS } from '@/environment/species.js';

const FOLDER = `${import.meta.env.BASE_URL}assets/trees/`;
const getKey = (species, { age, health }) => `${species}-${AGES[age]}-${HEALTHS[health]}`;

/** The files made by scripts/generate-tree-variants.js: one for each variant of a species. */
export const TREE_MANIFEST = Object.keys(SPECIES)
  .filter((name) => SPECIES[name].hasFiles)
  .flatMap((name) => VARIANTS.map((variant) => getKey(name, variant)))
  .map((key) => ({ key, type: 'model', url: `${FOLDER}${key}.glb` }));

/** By species: the parts of each variant, for each level of detail. Empty until they are loaded. */
const files = new Map();

/** Takes the shapes out of the loaded files. */
export function prepareTrees(assets) {
  for (const name of Object.keys(SPECIES).filter((key) => SPECIES[key].hasFiles)) {
    const scenes = VARIANTS.map((variant) => assets.get(getKey(name, variant)).scene);
    files.set(
      name,
      ['full', 'simple'].map((level) =>
        scenes.map((scene) => {
          const parts = { bark: null, leaves: null };
          scene.getObjectByName(level).traverse((object) => {
            if (object.isMesh) parts[object.material.name] = object.geometry;
          });
          return parts;
        }),
      ),
    );
  }
}

/** Geometries of a species, { bark, leaves } for each of VARIANTS. `level` is 0 (full) or 1 (simple). */
export function getTreeFiles(name, level) {
  if (!files.has(name)) throw new Error(`Trees not loaded: "${name}"`);
  return files.get(name)[level];
}
