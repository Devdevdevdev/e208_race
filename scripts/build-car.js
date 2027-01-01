/**
 * Creates the car's model files in public/assets/models/peugeot-e208-gti: npm run car
 *
 * The car is modelled by the code in scripts/car: its shape in body.js, what is cut into it and added
 * to it in car.js, and the wheels in wheel.js. The game replaces the materials with its own, which it
 * finds by name, see src/vehicles/carMaterials.js.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
} from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createCar, WHEEL_PLACE } from './car/car.js';
import { cross, dot, normalize, sub } from './car/surface.js';
import { WHEEL } from './car/wheel.js';

const FOLDER = new URL('../public/assets/models/peugeot-e208-gti/', import.meta.url);

/** Positions are whole numbers of 1/32767 of this (m), which takes half the space. */
const SCALE = 2.2;
/** Smallest triangle that is checked (mm²). */
const MIN_AREA = 2;
/** Smooth enough for a normal that is less exact to be seen in the reflections. */
const SHINY = ['paint', 'gloss', 'glass'];

/** What other programs show. */
const MATERIALS = {
  paint: new MeshPhysicalMaterial({
    color: '#0066cc',
    roughness: 0.45,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
  }),
  gloss: new MeshStandardMaterial({ roughness: 0.15 }),
  matte: new MeshStandardMaterial({ roughness: 0.8 }),
  metal: new MeshStandardMaterial({ roughness: 0.3, metalness: 1 }),
  glass: new MeshStandardMaterial({
    color: '#0b1014',
    roughness: 0.05,
    transparent: true,
    opacity: 0.6,
  }),
  lamp: new MeshStandardMaterial({ color: '#dfe6ea', roughness: 0.2 }),
  drl: new MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff' }),
  tail: new MeshStandardMaterial({ color: '#7d1512', emissive: '#ff3300', roughness: 0.2 }),
  disc: new MeshStandardMaterial({ color: '#6b6866', roughness: 0.4, metalness: 0.8 }),
  badge: new MeshStandardMaterial({ color: '#d5d8da', roughness: 0.3, metalness: 0.8 }),
};
for (const [name, material] of Object.entries(MATERIALS)) material.name = name;

/**
 * Where a point of the paint is in the picture of a livery. The picture is 4 m wide, from the rear to
 * the front, with the left side at the top, the right side below, and the car from above at the
 * bottom. The front and the rear have no decals: they are all in one corner.
 */
function getLiveryPlace([x, y, z], normal) {
  const along = z / 4.1 + 0.5;
  if (Math.abs(normal[0]) > 0.7) {
    const up = (Math.min(Math.max(y, 0.15), 1.42) - 0.15) / 4;
    // Seen from the left, the front is on the left.
    return x > 0 ? [1 - along, 0.68 + up] : [along, 0.36 + up];
  }
  if (normal[1] > 0.5) return [along, 0.18 + Math.min(Math.max(x, -0.71), 0.71) / 4];
  return [0.002, 0.002];
}

/** Joins equal vertices, and stores them in little space. */
function createGeometry(pieces, material) {
  const places = new Map();
  const data = { position: [], normal: [], color: [], uv: [] };
  const index = [];
  const isColored = ['gloss', 'matte', 'metal'].includes(material);
  const isShiny = SHINY.includes(material);
  const hasPicture = ['paint', 'badge'].includes(material);

  for (const { surface, color } of pieces) {
    const { r, g, b } = new Color(color);
    for (const triangle of surface.triangles) {
      const corners = triangle.map((i) => surface.vertices[i]);
      const points = corners.map(({ p }) => p.map((value) => Math.round((value / SCALE) * 32767)));
      if (new Set(points.map(String)).size < 3) continue;
      const facing = normalize([0, 1, 2].map((k) => corners.reduce((sum, { n }) => sum + n[k], 0)));

      corners.forEach(({ p, n, uv }, i) => {
        const vertex = {
          position: points[i],
          normal: n.map((value) => Math.round(value * (isShiny ? 32767 : 127))),
          color: isColored ? [r, g, b].map((value) => Math.round(value * 255)) : [],
          uv: hasPicture
            ? (uv ?? getLiveryPlace(p, facing)).map((value) => Math.round(value * 65535))
            : [],
        };
        const key = [
          vertex.position,
          vertex.normal.map((value) => (isShiny ? Math.round(value / 160) : value)),
          vertex.color,
          vertex.uv,
        ].join();
        if (!places.has(key)) {
          places.set(key, places.size);
          for (const name of Object.keys(data)) data[name].push(...vertex[name]);
        }
        index.push(places.get(key));
      });
    }
  }

  const geometry = new BufferGeometry();
  const set = (name, type, size) =>
    geometry.setAttribute(name, new BufferAttribute(new type(data[name]), size, true));
  set('position', Int16Array, 3);
  set('normal', isShiny ? Int16Array : Int8Array, 3);
  if (isColored) set('color', Uint8Array, 3);
  if (hasPicture) set('uv', Uint16Array, 2);
  geometry.setIndex(new BufferAttribute(new Uint16Array(index), 1));
  return geometry;
}

/** One mesh for each material, in `parent`. */
function addMeshes(parent, pieces) {
  for (const [material, group] of Map.groupBy(pieces, (piece) => piece.material)) {
    const mesh = new Mesh(createGeometry(group, material), MATERIALS[material]);
    mesh.name = `${parent.name}_${material}`;
    mesh.scale.setScalar(SCALE);
    parent.add(mesh);
  }
}

const createNode = (name, parent) => {
  const node = new Group();
  node.name = name;
  parent.add(node);
  return node;
};

function createModel(level) {
  const { parts, wheel } = createCar(level);
  const root = new Group();
  root.name = 'e-208_GTI';
  for (const [name, pieces] of Map.groupBy(parts, ({ node }) => node)) {
    addMeshes(createNode(name, root), pieces);
  }
  if (!wheel) return root;

  // The four wheels share their meshes. Those on the right are turned around.
  const first = createNode('Wheel_FL', root);
  const spinning = createNode('Wheel_FL_Spin', first);
  addMeshes(
    spinning,
    wheel.filter(({ spins }) => spins),
  );
  addMeshes(
    first,
    wheel.filter(({ spins }) => !spins),
  );
  const { x, z } = WHEEL_PLACE;
  first.position.set(x, WHEEL.radius, z);
  for (const [name, side, end] of [
    ['Wheel_FR', -1, 1],
    ['Wheel_RL', 1, -1],
    ['Wheel_RR', -1, -1],
  ]) {
    const copy = first.clone();
    copy.name = name;
    copy.position.set(x * side, WHEEL.radius, z * end);
    if (side < 0) copy.rotation.y = Math.PI;
    root.add(copy);
  }
  return root;
}

/** The exporter needs this class of the browsers. */
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

/**
 * Counts the surfaces that cannot be seen from the side of their normals. Slivers of less than
 * MIN_AREA are left out: they come from cutting the body, and nobody sees them.
 */
function countWrong(root) {
  const minimum = (2 * MIN_AREA) / (SCALE * 1000) ** 2;
  let wrong = 0;
  root.traverse(({ geometry }) => {
    if (!geometry) return;
    const { position, normal } = geometry.attributes;
    const get = (attribute, i) => [attribute.getX(i), attribute.getY(i), attribute.getZ(i)];
    for (let i = 0; i < geometry.index.count; i += 3) {
      const corners = [0, 1, 2].map((k) => geometry.index.getX(i + k));
      const [a, b, c] = corners.map((k) => get(position, k));
      const face = cross(sub(b, a), sub(c, a));
      const facing = [0, 1, 2].map((k) => corners.reduce((sum, j) => sum + get(normal, j)[k], 0));
      if (Math.hypot(...face) > minimum && dot(face, facing) < 0) wrong += 1;
    }
  });
  return wrong;
}

// The exporter says each time that it corrects the length of the rounded normals.
const { warn } = console;
console.warn = (message, ...details) => {
  if (!message.includes('normalized normal')) warn(message, ...details);
};

await mkdir(FOLDER, { recursive: true });
for (const level of [0, 1, 2]) {
  const root = createModel(level);
  let triangles = 0;
  root.traverse(({ geometry }) => {
    triangles += (geometry?.index.count ?? 0) / 3;
  });
  const wrong = countWrong(root);
  if (wrong > 0) console.warn(`Level ${level}: ${wrong} triangles face the wrong way`);
  const file = await new GLTFExporter().parseAsync(root, { binary: true });
  const name = `e208-gti-lod${level}.glb`;
  await writeFile(new URL(name, FOLDER), new Uint8Array(file));
  console.log(`${name}: ${triangles} triangles, ${Math.round(file.byteLength / 1024)} kB`);
}
