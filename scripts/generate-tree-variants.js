/**
 * Grows the trees of the forest with ez-tree: npm run trees
 *
 * There are 45 files in public/assets/trees: 5 species, at 3 ages, in 3 states of health. Each one has
 * two levels of detail, `full` and `simple`, compressed with Draco. How each species grows is in
 * scripts/trees/recipes.js, and its sizes and colors in src/environment/species.js.
 *
 * The colors in the files are for other programs. The game paints the leaves by itself, for every
 * season.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco3d from 'draco3d';
import { Color } from 'three';
import { AGES, HEALTHS, SPECIES } from '../src/environment/species.js';
import { growTree } from './trees/grow.js';
import { RECIPES } from './trees/recipes.js';

const FOLDER = new URL('../public/assets/trees/', import.meta.url);

/** How much of the color of sick leaves there is, and how much paler the bark is, by health. */
const SICKNESS = [0, 0.35, 0.75];

const io = new NodeIO().registerExtensions([KHRDracoMeshCompression]).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const toLinear = (color) => [...color.toArray(), 1];

function createFile(species, age, health) {
  const tree = growTree(species, age, health);
  const { bark, leaves, sick } = SPECIES[species];
  const file = new Document();
  const buffer = file.createBuffer();
  const compression = file.createExtension(KHRDracoMeshCompression).setRequired(true);
  // Keeps the order of the triangles, which the game relies on.
  compression.setEncoderOptions({
    method: KHRDracoMeshCompression.EncoderMethod.SEQUENTIAL,
    quantizationBits: { POSITION: 13, NORMAL: 8, TEX_COORD: 11, GENERIC: 9 },
  });
  const paleness = SICKNESS[health];
  const materials = {
    bark: new Color(bark.light).lerp(new Color('#9a958c'), paleness * 0.6),
    leaves: new Color(leaves[1]).lerp(new Color(sick), paleness),
  };
  const node = file.createNode(`${tree.name}-${HEALTHS[health]}`);
  file.createScene().addChild(node);

  const triangles = {};
  for (const level of ['full', 'simple']) {
    const mesh = file.createMesh(level);
    triangles[level] = 0;
    for (const [name, part] of Object.entries(tree[level])) {
      const material = file
        .createMaterial(name)
        .setBaseColorFactor(toLinear(materials[name]))
        .setMetallicFactor(0)
        .setDoubleSided(true);
      const primitive = file.createPrimitive().setMaterial(material);
      const set = (key, type, numbers) =>
        primitive.setAttribute(
          key,
          file.createAccessor().setType(type).setArray(new Float32Array(numbers)).setBuffer(buffer),
        );
      set('POSITION', 'VEC3', part.position);
      set('NORMAL', 'VEC3', part.normal);
      set('TEXCOORD_0', 'VEC2', part.uv);
      set('_BEND', 'VEC4', part.bend);
      set('_LIGHT', 'SCALAR', part.light);
      primitive.setIndices(
        file
          .createAccessor()
          .setType('SCALAR')
          .setArray(new Uint16Array(part.index))
          .setBuffer(buffer),
      );
      mesh.addPrimitive(primitive);
      triangles[level] += part.index.length / 3;
    }
    node.addChild(file.createNode(level).setMesh(mesh));
  }
  return { file, triangles, trunk: tree.trunk };
}

await mkdir(FOLDER, { recursive: true });
let total = 0;
for (const species of Object.keys(RECIPES)) {
  for (const [age, ageName] of AGES.entries()) {
    const line = [];
    for (const [health, healthName] of HEALTHS.entries()) {
      const { file, triangles, trunk } = createFile(species, age, health);
      const data = await io.writeBinary(file);
      await writeFile(new URL(`${species}-${ageName}-${healthName}.glb`, FOLDER), data);
      total += data.length;
      line.push(`${triangles.full}/${triangles.simple} (${Math.round(data.length / 1024)} kB)`);
      if (health === 0) line.unshift(`trunk ${trunk.real.toFixed(2)}/${trunk.wanted} m`);
    }
    console.log(`${species} ${ageName}: ${line.join(', ')}`);
  }
}
console.log(`45 trees, ${(total / 1024 / 1024).toFixed(1)} MB`);
