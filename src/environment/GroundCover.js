import {
  BufferAttribute,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshLambertMaterial,
  Vector2,
} from 'three';
import VERTEX from '@/shaders/grassVertex.glsl';
import WIND from '@/shaders/wind.glsl';
import { createRandom } from '@/utils/random.js';

/** Furthest that grass is drawn, and where it starts to get shorter (m). */
const REACH = 34;
const FADE_START = 20;
/** The land is prepared in squares with this side (m), a few per frame. */
const CELL = 6;
const LOADS_PER_FRAME = 3;
/** Tufts for each square metre. */
const DENSITY = 4;
/** Blades of each tuft. */
const BLADES = 9;
const PETALS = 5;
/** Numbers for each tuft: x, z, rotation, height, then tint, color of its flower if it has one, and ground. */
const TUFT_SIZE = 9;

/** Share of the tufts with a flower, in each season. */
const FLOWERS = [0.1, 0.03, 0.004, 0];
const FLOWER_COLORS = ['#fbfaf2', '#ffe04a', '#b79be8', '#f6f2ff', '#ffd23a'];

/** Grass around the camera, and flowers in spring. It moves in the same wind as the trees. */
export class GroundCover {
  #track;
  #cells = new Map();
  #pending = [];
  #center = null;
  #buffer;
  #geometry;
  #flowerShare;
  #density = DENSITY;

  /** `track` tells where there is grass, and `look` is that of its scenery. */
  constructor(track, look) {
    this.#track = track;
    const { season } = track;
    const from = Math.floor(season) % 4;
    const share = season - Math.floor(season);
    this.#flowerShare = FLOWERS[from] + (FLOWERS[(from + 1) % 4] - FLOWERS[from]) * share;

    const reach = Math.ceil(REACH / CELL) + 1;
    const capacity = Math.ceil((2 * reach + 1) ** 2 * CELL ** 2 * DENSITY);
    this.#geometry = createTuft();
    this.#buffer = new InstancedInterleavedBuffer(
      new Float32Array(capacity * TUFT_SIZE),
      TUFT_SIZE,
    ).setUsage(DynamicDrawUsage);
    this.#geometry.setAttribute('iPlace', new InterleavedBufferAttribute(this.#buffer, 4, 0));
    this.#geometry.setAttribute('iLook', new InterleavedBufferAttribute(this.#buffer, 4, 4));
    this.#geometry.setAttribute('iGround', new InterleavedBufferAttribute(this.#buffer, 1, 8));
    this.#geometry.instanceCount = 0;

    // Only the tips come out of the snow.
    const isSnowy = track.weather === 'snow';
    if (isSnowy) this.#density *= 0.3;
    const { color } = isSnowy ? { color: track.theme.grass } : track.surfaces.grass;
    const material = new MeshLambertMaterial({ side: DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        time: look.time,
        windDirection: look.windDirection,
        windSpeed: look.windSpeed,
        uGrass: { value: new Color(color) },
        uReach: { value: new Vector2(FADE_START, REACH) },
      });
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', `${VERTEX.replace('#include <wind>', WIND)}\nvoid main() {`)
        .replace('#include <begin_vertex>', 'vec3 transformed = placeGrass();');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'varying vec3 vGrass;\nvoid main() {')
        .replace('#include <map_fragment>', 'diffuseColor.rgb = vGrass;')
        // Lit like the ground, on both sides.
        .replace(
          '#include <normal_fragment_begin>',
          'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
        );
    };
    this.mesh = new Mesh(this.#geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  /** Call before drawing. */
  update({ position }) {
    const column = Math.floor(position.x / CELL);
    const row = Math.floor(position.z / CELL);
    const last = this.#center;
    const moved = last
      ? Math.max(Math.abs(column - last.column), Math.abs(row - last.row))
      : Infinity;
    if (moved > 0) this.#plan(column, row);
    if (this.#pending.length === 0 && moved === 0) return;

    // Everything at once at the start, or if the camera jumps elsewhere.
    const loads = moved > 2 ? this.#pending.length : LOADS_PER_FRAME;
    for (let i = 0; i < loads && this.#pending.length > 0; i += 1) {
      const next = this.#pending.pop();
      this.#cells.set(`${next.column},${next.row}`, {
        ...next,
        tufts: this.#grow(next.column, next.row),
      });
    }
    this.#send();
  }

  dispose() {
    this.mesh.removeFromParent();
    this.#geometry.dispose();
    this.mesh.material.dispose();
  }

  /** Lists the squares that are missing, from the furthest to the closest. */
  #plan(column, row) {
    this.#center = { column, row };
    const reach = Math.ceil(REACH / CELL);
    for (const [key, cell] of this.#cells) {
      const gap = Math.max(Math.abs(cell.column - column), Math.abs(cell.row - row));
      if (gap > reach + 1) this.#cells.delete(key);
    }
    this.#pending = [];
    for (let i = -reach; i <= reach; i += 1) {
      for (let j = -reach; j <= reach; j += 1) {
        const distance = Math.hypot(i, j);
        const cell = { column: column + i, row: row + j, distance };
        if (distance > reach + 0.5 || this.#cells.has(`${cell.column},${cell.row}`)) continue;
        this.#pending.push(cell);
      }
    }
    this.#pending.sort((a, b) => b.distance - a.distance);
  }

  /** The tufts of a square, always the same, only where the ground is grass. */
  #grow(column, row) {
    const random = createRandom(column * 92_821 + row * 68_917);
    const tufts = [];
    const place = { x: 0, z: 0 };
    const color = new Color();
    for (let i = 0; i < CELL ** 2 * this.#density; i += 1) {
      place.x = (column + random()) * CELL;
      place.z = (row + random()) * CELL;
      const turn = random() * Math.PI * 2;
      const height = 0.11 + random() ** 2 * 0.24;
      const tint = 0.85 + random() * 0.4;
      const flower = random();
      const kind = Math.floor(random() * FLOWER_COLORS.length);
      if (this.#track.surfaceAt(place) !== this.#track.surfaces.grass) continue;
      const hasFlower = flower < this.#flowerShare;
      if (hasFlower) color.set(FLOWER_COLORS[kind]);
      const petals = hasFlower ? [color.r, color.g, color.b] : [-1, 0, 0];
      const ground = this.#track.groundAt?.(place.x, place.z) ?? 0;
      tufts.push(place.x, place.z, turn, height, tint, ...petals, ground);
    }
    return new Float32Array(tufts);
  }

  #send() {
    let count = 0;
    for (const { tufts } of this.#cells.values()) {
      if (count + tufts.length > this.#buffer.array.length) break;
      this.#buffer.array.set(tufts, count);
      count += tufts.length;
    }
    this.#buffer.clearUpdateRanges();
    this.#buffer.addUpdateRange(0, count);
    this.#buffer.needsUpdate = true;
    this.#geometry.instanceCount = count / TUFT_SIZE;
    this.mesh.visible = count > 0;
  }
}

/**
 * Blades of grass, and a flower that only shows on the tufts that have one. Each vertex has
 * its place on a tuft that is 1 m high, and `aPart`: how high it is on the blade (0-1), its shade, and
 * whether it is part of the flower.
 */
function createTuft() {
  const random = createRandom(3);
  const position = [];
  const part = [];
  for (let i = 0; i < BLADES; i += 1) {
    const angle = (i / BLADES) * Math.PI * 2 + random();
    const out = 0.25 + random() * 0.6;
    const height = 0.6 + random() * 0.4;
    const [x, z] = [Math.sin(angle), Math.cos(angle)];
    const width = 0.075;
    const shade = 0.75 + random() * 0.5;
    position.push(x * 0.22 - z * width, 0, z * 0.22 + x * width);
    position.push(x * 0.22 + z * width, 0, z * 0.22 - x * width);
    position.push(x * out, height, z * out);
    part.push(0, shade, 0, 0, shade, 0, 1, shade, 0);
  }
  for (let i = 0; i < PETALS; i += 1) {
    const angle = (i / PETALS) * Math.PI * 2;
    const [x, z] = [Math.sin(angle) * 0.2, Math.cos(angle) * 0.2];
    // They open upwards, from the top of the blades.
    position.push(0, 1, 0, x - z * 0.55, 1.12, z + x * 0.55, x + z * 0.55, 1.12, z - x * 0.55);
    part.push(1, 0.7, 1, 1, 1, 1, 1, 1, 1);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  // Lit like flat ground.
  const up = position.map((_, i) => Number(i % 3 === 1));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(up), 3));
  geometry.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 3));
  return geometry;
}
