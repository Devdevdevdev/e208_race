import {
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Sphere,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three';
import { FallingLeaves } from '@/effects/FallingLeaves.js';
import { GroundCover } from '@/environment/GroundCover.js';
import { ImpostorAtlas, VIEW_COUNT } from '@/environment/ImpostorAtlas.js';
import { isTree, SPECIES } from '@/environment/species.js';
import { TREE_SIZE, TreeInstancer, writeTree } from '@/environment/TreeInstancer.js';
import { AIR } from '@/rendering/air.js';
import FRAGMENT from '@/shaders/impostorFragment.glsl';
import VERTEX from '@/shaders/impostorVertex.glsl';
import { SpatialGrid } from '@/utils/SpatialGrid.js';

/** Side of a chunk, in metres. */
const CHUNK_SIZE = 48;
/** Furthest that the forest is drawn, in metres. Thick fog brings it closer. */
const VIEW_DISTANCE = 600;
/** Chunks prepared per frame while driving, so that it never causes a visible pause. */
const LOADS_PER_FRAME = 4;

/**
 * How trees are drawn, by distance to the camera (m). Each way appears over the first two distances, and
 * disappears over the last two, once the next one is there:
 * - full shapes, with about 2000 triangles
 * - simple shapes, with about 500
 * - flat pictures of each tree
 * - flat pictures of groups of trees
 */
const LEVELS = {
  full: [-2, -1, 32, 35],
  simple: [29, 32, 97, 101],
  picture: [89, 97, 292, 300],
  group: [282, 292],
};
/** The distances are shorter for bushes, and with less detail. */
const BUSH_SCALE = 0.55;
const LIGHT_SCALE = 0.55;
/** Shapes this close are drawn even out of view, as their shadows can be visible (m). */
const SHADOW_REACH = 65;

/** Side of the land that a picture of a group stands for (m): a chunk has several. */
const GROUP_SIZE = 24;
const GROUP_COUNT = 4;
/** Fewest trees on that land for it to have one. */
const GROUP_MIN = 4;

/** Most things of one kind, and pictures of any kind, drawn at once. */
const THING_CAPACITY = 1024;
const PICTURE_CAPACITY = 12288;
/** Numbers per picture: x, y, z, distance where it starts, then width, height, tint, end, and area. */
const PICTURE_SIZE = 12;

/** Distance from the middle of the road at which the forest is added to the track's trees (m). */
const FILL_START = 27;
/** The land knows about the road up to this distance (m). */
const ROAD_REACH = 48;
/** The added trees stay this far from those of the track (m). */
const FILL_GAP = 3.6;

/**
 * Draws everything that stands along a track. There are tens of thousands of trees, so:
 * - the land is cut into chunks. Only those near the camera are kept in memory, and only those in
 *   view are drawn
 * - all the trees of a species are drawn in one go for each level of detail, and so are all the pictures
 * - the graphics card does the rest: ages, health, seasons and wind
 */
export class ForestSystem {
  #root = new Group();
  #scenery;
  #track;
  #atlas;
  #trees;
  #levels = LEVELS;
  #ground = null;
  #atmosphere;
  #leaves = null;
  #road = new SpatialGrid(ROAD_REACH);

  /** Items of the track by chunk, and the chunks that are ready to draw, by key. */
  #itemsByChunk = new Map();
  #chunks = new Map();
  #pending = [];
  /** Column and row of the chunk that the camera is in. */
  #center = null;

  /** By kind: { mesh, count }. */
  #things = new Map();
  #pictureBuffer;
  #pictureGeometry;
  #pictureMaterial;
  #pictureCount = 0;

  #material = new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
  });
  #frustum = new Frustum();
  #matrix = new Matrix4();
  #sphere = new Sphere(new Vector3(), Math.hypot(CHUNK_SIZE / Math.SQRT2 + 5, 16));

  /** What was drawn in the last frame, for debug mode. `trees` are those in memory. */
  stats = { loaded: 0, drawn: 0, trees: 0, models: 0, sprites: 0 };

  /**
   * `scene` needs a track with scenery, and an Atmosphere. `detail` is `full`, or
   * `light` for simpler trees and no grass.
   */
  constructor(renderer, scene, detail = 'full') {
    const { track, atmosphere } = scene;
    if (detail === 'light') {
      const shorten = (range) => range.map((distance) => distance * LIGHT_SCALE);
      const { full, simple, picture, group } = LEVELS;
      this.#levels = {
        full: shorten(full),
        simple: shorten(simple),
        picture: [...shorten(picture.slice(0, 2)), ...picture.slice(2)],
        group,
      };
    }
    this.#scenery = track.scenery;
    this.#track = track;
    this.#atmosphere = atmosphere;
    this.viewDistance = Math.min(atmosphere.viewDistance, VIEW_DISTANCE);
    track.centerline.forEach(({ position: { x, z } }) => this.#road.add({ x, y: z }));

    for (const item of this.#scenery.items) {
      const key = this.#keyAt(item.x, item.z);
      if (!this.#itemsByChunk.has(key)) this.#itemsByChunk.set(key, []);
      this.#itemsByChunk.get(key).push(item);
    }

    const { items, things, look } = this.#scenery;
    const kinds = [
      ...new Set([
        ...Object.keys(track.theme.trees),
        ...items.map(({ kind }) => kind).filter((kind) => kind in SPECIES),
      ]),
    ];
    this.#atlas = new ImpostorAtlas(renderer, {
      kinds,
      groups: this.#growGroups(),
      things: Object.fromEntries(
        Object.entries(things)
          .filter(([, { hasPicture }]) => hasPicture)
          .map(([name, { geometry }]) => [name, geometry]),
      ),
      material: this.#material,
      look,
      lightDirection: atmosphere.lightDirection,
    });
    this.#trees = new TreeInstancer({
      names: kinds,
      look,
      getRanges: (kind) =>
        [this.#levels.full, this.#levels.simple].map((range) =>
          range.map((d) => d * getScale(kind)),
        ),
    });
    this.#root.add(this.#trees.root);
    this.#buildThings();
    this.#buildPictures();

    if (detail === 'full') {
      this.#ground = new GroundCover(track, look);
      this.#root.add(this.#ground.mesh);
    }
    this.#leaves = new FallingLeaves({ leaves: track.theme.leaves, light: atmosphere.ambient });
    this.#root.add(this.#leaves.mesh);
    scene.root.add(this.#root);
  }

  /** Call before drawing. `time` is in seconds, and stops while the game is paused. */
  update(camera, time) {
    const { look } = this.#scenery;
    look.time.value = time;
    look.windSpeed.value = this.#atmosphere.weather.values.wind;
    look.snow.value = this.#atmosphere.snowCover;
    camera.updateMatrixWorld();
    this.#loadChunks(camera.position);
    this.#removeItems();
    this.#frustum.setFromProjectionMatrix(
      this.#matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );

    this.#trees.clear();
    for (const thing of this.#things.values()) thing.count = 0;
    this.#pictureCount = 0;
    let drawn = 0;

    // From front to back, so that hidden pixels are not computed.
    const chunks = [...this.#chunks.values()];
    for (const chunk of chunks) {
      chunk.distance = Math.hypot(chunk.x - camera.position.x, chunk.z - camera.position.z);
    }
    chunks.sort((a, b) => a.distance - b.distance);
    const { radius } = this.#sphere;
    for (const chunk of chunks) {
      const { distance } = chunk;
      if (distance - radius > this.viewDistance) break;
      this.#sphere.center.set(chunk.x, chunk.y + 11, chunk.z);
      const inView = this.#frustum.intersectsSphere(this.#sphere);
      if (!inView && distance - radius > SHADOW_REACH) continue;
      if (inView) drawn += 1;
      this.#collect(chunk, camera.position, inView);
    }

    this.stats.models = this.#trees.send() + this.#sendThings();
    this.#sendPictures();
    this.#leaves.update(time);
    this.#ground?.update(camera);
    this.stats.loaded = this.#chunks.size;
    this.stats.trees = chunks.reduce((sum, { treeCount }) => sum + treeCount, 0);
    this.stats.drawn = drawn;
  }

  dispose() {
    this.#root.removeFromParent();
    this.#trees.dispose();
    for (const { mesh } of this.#things.values()) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.#pictureGeometry.dispose();
    this.#pictureMaterial.dispose();
    this.#material.dispose();
    this.#leaves.dispose();
    this.#ground?.dispose();
    this.#atlas.dispose();
  }

  // Chunks

  #cell(value) {
    return Math.floor(value / CHUNK_SIZE);
  }

  #keyAt(x, z) {
    return `${this.#cell(x)},${this.#cell(z)}`;
  }

  /** Prepares the chunks that come within view distance, and forgets those left far behind. */
  #loadChunks({ x, z }) {
    const [column, row] = [this.#cell(x), this.#cell(z)];
    const last = this.#center;
    const moved = last
      ? Math.max(Math.abs(column - last.column), Math.abs(row - last.row))
      : Infinity;
    if (moved > 0) {
      this.#center = { column, row };
      const reach = Math.ceil(this.viewDistance / CHUNK_SIZE);

      for (const [key, chunk] of this.#chunks) {
        const isFar =
          Math.max(Math.abs(chunk.column - column), Math.abs(chunk.row - row)) > reach + 1;
        if (isFar) this.#chunks.delete(key);
      }
      this.#pending = [];
      for (let i = -reach; i <= reach; i += 1) {
        for (let j = -reach; j <= reach; j += 1) {
          const place = { column: column + i, row: row + j, distance: Math.hypot(i, j) };
          const isNear = place.distance <= reach + 0.7;
          if (isNear && !this.#chunks.has(`${place.column},${place.row}`))
            this.#pending.push(place);
        }
      }
      // The closest ones are taken first, from the end.
      this.#pending.sort((a, b) => b.distance - a.distance);
    }

    // At the start, or if the camera jumps elsewhere, everything is needed at once.
    const loads = moved > 1 ? this.#pending.length : LOADS_PER_FRAME;
    for (let i = 0; i < loads && this.#pending.length > 0; i += 1) {
      const next = this.#pending.pop();
      this.#chunks.set(`${next.column},${next.row}`, this.#createChunk(next.column, next.row));
    }
  }

  /** Takes away the trees that fell, by preparing their chunks again. */
  #removeItems() {
    for (const item of this.#scenery.removed.splice(0)) {
      item.isRemoved = true;
      const key = this.#keyAt(item.x, item.z);
      const chunk = this.#chunks.get(key);
      if (chunk) this.#chunks.set(key, this.#createChunk(chunk.column, chunk.row));
    }
  }

  #createChunk(column, row) {
    const own = this.#itemsByChunk.get(`${column},${row}`) ?? [];
    const items = [...own.filter((item) => !item.isRemoved), ...this.#growTrees(column, row, own)];
    const trees = items.filter(({ kind }) => isTree(kind));
    return {
      column,
      row,
      x: (column + 0.5) * CHUNK_SIZE,
      y: this.#track.groundAt((column + 0.5) * CHUNK_SIZE, (row + 0.5) * CHUNK_SIZE),
      z: (row + 0.5) * CHUNK_SIZE,
      treeCount: trees.length,
      groups: [...Map.groupBy(items, ({ kind }) => kind)].map(([kind, list]) =>
        kind in SPECIES ? this.#createTrees(kind, list) : this.#createThings(kind, list),
      ),
      far: this.#createFarPictures(column, row, trees),
    };
  }

  /** The trees of a species in a chunk, as lists of numbers that can be copied in one go. */
  #createTrees(name, items) {
    const shapes = new Float32Array(items.length * TREE_SIZE);
    const pictures = new Float32Array(items.length * PICTURE_SIZE);
    items.forEach((item, i) => {
      writeTree(shapes, i * TREE_SIZE, item);
      const range = this.#levels.picture.map((distance) => distance * getScale(name));
      this.#writePicture(pictures, i, item, this.#atlas.getTree(item), [range[0], range[3]]);
    });
    return { name, count: items.length, shapes, pictures, scale: getScale(name) };
  }

  #createThings(name, items) {
    const { distance, hasPicture } = this.#scenery.things[name];
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    const pictures = new Float32Array(hasPicture ? items.length * PICTURE_SIZE : 0);
    items.forEach((item, i) => {
      const { x, y, z, rotation, width, height, tint } = item;
      const sin = Math.sin(rotation) * width;
      const cos = Math.cos(rotation) * width;
      matrices.set([cos, 0, -sin, 0, 0, height, 0, 0, sin, 0, cos, 0, x, y, z, 1], i * 16);
      colors.fill(tint, i * 3, i * 3 + 3);
      if (hasPicture)
        this.#writePicture(pictures, i, item, this.#atlas.get(name), [distance - 10, 300]);
    });
    return { name, count: items.length, matrices, colors, pictures, distance };
  }

  /** `range`: distances where it starts to appear, and where it is gone (m). */
  #writePicture(array, index, { x, y, z, width, height, tint }, picture, range) {
    const { u, v, size } = picture;
    const place = [x, y + size.bottom * height, z, range[0]];
    const look = [size.width * width, size.height * height, tint, range[1]];
    array.set([...place, ...look, u, v, picture.width, picture.height], index * PICTURE_SIZE);
  }

  /** Pictures of groups of trees, for when the chunk is far away. */
  #createFarPictures(column, row, trees) {
    const areas = Map.groupBy(trees, ({ x, z }) =>
      [x, z].map((value) => Math.floor(value / GROUP_SIZE)).join(),
    );
    const groups = [...areas.values()].filter((group) => group.length >= GROUP_MIN);
    const array = new Float32Array(groups.length * PICTURE_SIZE);
    groups.forEach((group, i) => {
      const average = (key) => group.reduce((sum, tree) => sum + tree[key], 0) / group.length;
      const place = { x: average('x'), y: average('y'), z: average('z') };
      const seed = Math.abs(Math.sin(place.x * 1.3 + place.z * 2.1));
      const size = { width: 0.85 + seed * 0.25, height: 0.8 + ((seed * 7) % 1) * 0.35 };
      const picture = this.#atlas.get(`group-${Math.floor(seed * 97) % GROUP_COUNT}`);
      const item = { ...place, ...size, tint: 0.88 + ((seed * 13) % 1) * 0.12 };
      this.#writePicture(array, i, item, picture, [this.#levels.group[0], this.viewDistance]);
    });
    return array;
  }

  /** Trees that stand for any group of trees of this forest. */
  #growGroups() {
    const { ecology } = this.#scenery;
    const groups = [];
    // From places all over the land, until there are enough with a dense forest.
    for (let i = 0; groups.length < GROUP_COUNT; i += 1) {
      const place = { size: CHUNK_SIZE, start: 0, getGap: () => Infinity };
      const trees = ecology
        .grow(i * 5, i * 3, place)
        .map((tree) => ({
          ...tree,
          x: tree.x - (i * 5 + 0.5) * CHUNK_SIZE,
          z: tree.z - (i * 3 + 0.5) * CHUNK_SIZE,
        }))
        .filter(({ x, z }) => Math.max(Math.abs(x), Math.abs(z)) < GROUP_SIZE / 2);
      if (trees.length >= GROUP_MIN * 3 || i > 60) groups.push(trees);
    }
    return groups;
  }

  /**
   * Fills the land away from the road with forest. The same chunk always gets the same trees. They
   * are only there to be seen: unlike the track's own, they are not among its obstacles.
   */
  #growTrees(column, row, own) {
    const others = own.filter(({ kind }) => kind !== 'bush' && kind !== 'post');
    return this.#scenery.ecology
      .grow(column, row, {
        size: CHUNK_SIZE,
        start: FILL_START,
        getGap: (x, z) => this.#getRoadGap(x, z),
      })
      .filter(
        ({ x, z }) =>
          !others.some((o) => Math.hypot(o.x - x, o.z - z) < FILL_GAP) &&
          (this.#scenery.canGrow?.(x, z) ?? true),
      )
      .map((tree) => ({ ...tree, y: this.#track.groundAt(tree.x, tree.z) }));
  }

  /** Distance to the middle of the road, or Infinity beyond ROAD_REACH. */
  #getRoadGap(x, z) {
    let gap = Infinity;
    for (const point of this.#road.near({ x, y: z }, ROAD_REACH)) {
      gap = Math.min(gap, Math.hypot(point.x - x, point.y - z));
    }
    return gap;
  }

  // Drawing

  #buildThings() {
    for (const [name, { geometry }] of Object.entries(this.#scenery.things)) {
      const mesh = new InstancedMesh(geometry, this.#material, THING_CAPACITY);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // Creates the buffer for colors.
      mesh.setColorAt(0, this.#material.color);
      mesh.instanceColor.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.#root.add(mesh);
      this.#things.set(name, { mesh, count: 0 });
    }
  }

  #buildPictures() {
    const quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('uv', quad.attributes.uv);
    this.#pictureBuffer = new InstancedInterleavedBuffer(
      new Float32Array(PICTURE_CAPACITY * PICTURE_SIZE),
      PICTURE_SIZE,
    ).setUsage(DynamicDrawUsage);
    ['aPlace', 'aLook', 'aArea'].forEach((name, i) => {
      geometry.setAttribute(name, new InterleavedBufferAttribute(this.#pictureBuffer, 4, i * 4));
    });

    const { time, windDirection, windSpeed } = this.#scenery.look;
    this.#pictureGeometry = geometry;
    this.#pictureMaterial = new ShaderMaterial({
      uniforms: {
        ...UniformsUtils.clone(UniformsLib.fog),
        air: AIR,
        uSkyAtlas: { value: this.#atlas.textures[0] },
        uSunAtlas: { value: this.#atlas.textures[1] },
        uSkylight: { value: this.#atmosphere.skylight },
        uSunlight: { value: this.#atmosphere.sunlight },
        time,
        windDirection,
        windSpeed,
      },
      defines: { VIEW_COUNT: VIEW_COUNT.toFixed(1) },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      fog: true,
    });
    const mesh = new Mesh(geometry, this.#pictureMaterial);
    mesh.frustumCulled = false;
    this.#root.add(mesh);
  }

  /** Sorts the contents of a chunk into shapes and pictures, by distance. */
  #collect({ groups, far, distance }, eye, inView) {
    // The chunk is a square, which reaches this far from its middle.
    const radius = CHUNK_SIZE / Math.SQRT2;
    const nearest = distance - radius;
    const furthest = distance + radius;
    /** Calls `add(from, to)` for the items of a list that are between two distances. */
    const forEachBetween = (group, numbers, size, offset, [start, end], add) => {
      if (furthest < start || nearest > end) return;
      if (nearest > start && furthest < end) {
        add(0, group.count);
        return;
      }
      for (let i = 0; i < group.count; i += 1) {
        const x = numbers[i * size + offset] - eye.x;
        const z = numbers[i * size + offset + 2] - eye.z;
        const gap = Math.hypot(x, z);
        if (gap >= start && gap <= end) add(i, i + 1);
      }
    };

    for (const group of groups) {
      const { name, shapes, pictures, scale } = group;
      let range;
      if (shapes) {
        [this.#levels.full, this.#levels.simple].forEach(([start, , , end], level) => {
          forEachBetween(group, shapes, TREE_SIZE, 0, [start * scale, end * scale], (from, to) =>
            this.#trees.add(name, level, shapes, from, to),
          );
        });
        range = [this.#levels.picture[0] * scale, this.#levels.picture[3] * scale];
      } else {
        const { matrices, distance: end } = group;
        range = [end - 10, this.#levels.picture[3]];
        forEachBetween(group, matrices, 16, 12, [0, end], (from, to) =>
          this.#addThings(group, from, to),
        );
      }
      if (inView && pictures.length > 0) {
        forEachBetween(group, pictures, PICTURE_SIZE, 0, range, (from, to) =>
          this.#addPictures(pictures, from, to),
        );
      }
    }
    if (inView && furthest > this.#levels.group[0])
      this.#addPictures(far, 0, far.length / PICTURE_SIZE);
  }

  #addThings({ name, matrices, colors }, from, to) {
    const thing = this.#things.get(name);
    const end = Math.min(to, from + THING_CAPACITY - thing.count);
    if (end <= from) return;
    thing.mesh.instanceMatrix.array.set(matrices.subarray(from * 16, end * 16), thing.count * 16);
    thing.mesh.instanceColor.array.set(colors.subarray(from * 3, end * 3), thing.count * 3);
    thing.count += end - from;
  }

  #addPictures(pictures, from, to) {
    const end = Math.min(to, from + PICTURE_CAPACITY - this.#pictureCount);
    if (end <= from) return;
    this.#pictureBuffer.array.set(
      pictures.subarray(from * PICTURE_SIZE, end * PICTURE_SIZE),
      this.#pictureCount * PICTURE_SIZE,
    );
    this.#pictureCount += end - from;
  }

  /** Sends what was collected to the graphics card. */
  #sendThings() {
    let total = 0;
    for (const { mesh, count } of this.#things.values()) {
      mesh.count = count;
      mesh.visible = count > 0;
      total += count;
      if (count === 0) continue;
      sendStart(mesh.instanceMatrix, count * 16);
      sendStart(mesh.instanceColor, count * 3);
    }
    return total;
  }

  #sendPictures() {
    this.#pictureGeometry.instanceCount = this.#pictureCount;
    if (this.#pictureCount > 0) sendStart(this.#pictureBuffer, this.#pictureCount * PICTURE_SIZE);
    this.stats.sprites = this.#pictureCount;
  }
}

const getScale = (kind) => (kind === 'bush' ? BUSH_SCALE : 1);

/** Sends the first numbers of a list to the graphics card. */
function sendStart(buffer, length) {
  buffer.clearUpdateRanges();
  buffer.addUpdateRange(0, length);
  buffer.needsUpdate = true;
}
