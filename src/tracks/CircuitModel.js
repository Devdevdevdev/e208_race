import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SpotLight,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { extendMaterial } from '@/rendering/MaterialManager.js';
import KERBS from '@/shaders/circuitKerbs.glsl';
import CROWD from '@/shaders/grandstand.glsl';
import { createBand, DETAIL } from '@/tracks/circuitBands.js';
import { CircuitLand } from '@/tracks/CircuitLand.js';
import { toHeading, toWorld } from '@/tracks/trackFormat.js';
import { LAYERS } from '@/utils/constants.js';
import { clamp, moveTowards } from '@/utils/math.js';

/** White lines: width, and distance to the edge of the road (m). */
const LINE = { width: 0.14, inset: 0.2 };

/** Shape of the kerbs, from the road outwards: [share of the width, height (m)]. */
const KERB_SHAPES = {
  flat: [
    [0, 0.005],
    [0.35, 0.045],
    [0.85, 0.075],
    [1, -0.02],
  ],
  sausage: [
    [0, 0.005],
    [0.4, 0.04],
    [0.55, 0.17],
    [0.8, 0.17],
    [1, -0.02],
  ],
};

/** Barriers: height and thickness (m), what is painted on them, and the height of the fence on top. */
const BARRIERS = {
  wall: { height: 1.05, depth: 0.35, fence: 2.6 },
  tyres: { height: 1.05, depth: 0.7, fence: 0 },
};
const BARRIER_REPEAT = 6;

/** Signs that count the metres before a corner. */
const BOARDS = [150, 100, 50];
/** Only after a stretch where cars go fast (m). */
const BOARD_STRAIGHT = 200;

/** Lamps that really light the road: the closest ones. */
const LAMPS = 6;
const LAMP = { height: 13, power: 1300, reach: 95, angle: 1.25, color: '#fff1d6' };
const MOST_CHEER = 1;

/** Everything that stands on a circuit: road, kerbs, barriers, pits, stands and lights. */
export class CircuitModel {
  root = new Group();
  #track;
  #layout;
  #surface;
  #crowd = { uTime: { value: 0 }, uCheer: { value: 0.12 } };
  #lamps = [];
  #masts;

  constructor(definition, track, surface) {
    this.#track = track;
    this.#layout = track.circuit;
    this.#surface = surface;
    const { structures, kerbs, lighting } = definition;
    if (this.#layout.hasRelief) {
      this.root.add(new CircuitLand(this.#layout, surface).root);
    }
    this.#buildRoad(definition);
    this.#buildLines();
    if (kerbs.length > 0) this.#buildKerbs(kerbs);
    for (const barrier of this.#layout.barriers) this.#buildBarrier(barrier);
    this.#buildBoards();
    this.#buildStructures(structures);
    this.#masts = lighting.map((mast) => ({ ...toWorld(mast), heading: toHeading(mast.angle) }));
    if (this.#masts.length > 0) this.#buildLights();
  }

  /** `excitement` of the crowd, from 0 to 1; `isDark` turns the lights on; `position` is the player's. */
  update(dt, { excitement = 0, isDark = false, position }) {
    const { uTime, uCheer } = this.#crowd;
    uTime.value += dt;
    uCheer.value = moveTowards(uCheer.value, clamp(0.1 + excitement, 0, MOST_CHEER), dt * 0.7);
    if (this.#lamps.length === 0) return;
    if (this.lampMaterial) this.lampMaterial.emissiveIntensity = isDark ? 14 : 0;
    const closest = isDark
      ? this.#masts
          .map((mast) => ({ mast, gap: Math.hypot(mast.x - position.x, mast.z - position.z) }))
          .sort((a, b) => a.gap - b.gap)
      : [];
    this.#lamps.forEach((lamp, i) => {
      const found = closest[i];
      // They fade before they go to another mast.
      lamp.intensity = found ? LAMP.power * clamp((165 - found.gap) / 45, 0, 1) : 0;
      if (!found) return;
      const { x, z, heading } = found.mast;
      const ground = this.#layout.landAt(x, z);
      lamp.position.set(x, ground + LAMP.height, z);
      lamp.target.position.set(x + Math.sin(heading) * 11, ground, z + Math.cos(heading) * 11);
      lamp.target.updateMatrixWorld();
    });
  }

  #add(geometry, material, { castShadow = false, renderOrder = LAYERS.world } = {}) {
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = castShadow;
    mesh.renderOrder = renderOrder;
    this.root.add(mesh);
    return mesh;
  }

  /** Asphalt and dirt with clean edges, over the ground of the track. */
  #buildRoad({ centerline }) {
    const layout = this.#layout;
    const { length, width, pits, joker } = layout;
    const offsetOptions = (level) => ({
      polygonOffset: true,
      polygonOffsetFactor: -level,
      polygonOffsetUnits: -level * 2,
    });
    const materials = new Map();
    const getMaterial = (type, level) => {
      const key = `${type}${level}`;
      if (!materials.has(key)) {
        materials.set(key, this.#surface.createMaterial(offsetOptions(level), type));
      }
      return materials.get(key);
    };
    const half = width / 2;
    const order = { renderOrder: LAYERS.ground + 1 };

    // The high side of banked corners, which comes down behind the wall.
    if (centerline.some(({ bank }) => bank)) {
      const material = this.#surface.createMaterial(offsetOptions(1));
      for (const { from, to } of findBanks(layout)) {
        for (const side of [1, -1]) {
          const edges = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1].map((share) => [
            side * (half + share * 14),
          ]);
          if (side > 0) edges.reverse();
          this.#add(createBand(layout, from, to, edges), material, order);
        }
      }
    }

    const lanes = [
      { lane: pits, type: 'asphalt', near: -3, far: pits.width - 3 },
      joker && { lane: joker, type: 'dirt', near: -joker.width / 2, far: joker.width / 2 },
    ].filter(Boolean);
    for (const { lane, type, near, far } of lanes) {
      const from = lane.entry;
      const to = from + layout.gap(lane.entry, lane.exit);
      const edges = (at) => {
        const middle = layout.getLaneSide(lane, at);
        const sides = [[middle + lane.side * near], [middle + lane.side * far]];
        return lane.side > 0 ? sides.reverse() : sides;
      };
      this.#add(createBand(layout, from, to, edges), getMaterial(type, 2), order);
    }

    // The road itself: pieces between two changes of surface.
    const type = (at) => {
      const { x, z } = layout.placeAt(at);
      return this.#track.surfaceAt(new Vector3(x, 0, z)).name === 'dirt' ? 'dirt' : 'asphalt';
    };
    let from = 0;
    let current = type(0.5);
    for (let at = DETAIL; at < length + DETAIL; at += DETAIL) {
      const next = at < length ? type(at) : null;
      if (next === current) continue;
      const to = Math.min(at, length);
      this.#add(
        createBand(layout, from, to, [[half], [0], [-half]]),
        getMaterial(current, 3),
        order,
      );
      from = to;
      current = next;
    }
  }

  /** White lines on both sides, for the pits and for the places on the grid. */
  #buildLines() {
    const layout = this.#layout;
    const { length, width, pits } = layout;
    const bands = [];
    const line = (from, to, getSide, size = LINE.width) =>
      bands.push(
        createBand(
          layout,
          from,
          to,
          (at) => {
            const side = getSide(at);
            return [[side + size / 2], [side - size / 2]];
          },
          { lift: 0.004 },
        ),
      );
    for (const side of [1, -1]) line(0, length, () => side * (width / 2 - LINE.inset));

    const { entry, exit, boxFrom, boxGap, boxes, side } = pits;
    const lane = (at) => layout.getLaneSide(pits, at);
    line(
      entry + pits.ramp,
      entry + layout.gap(entry, exit) - pits.ramp,
      (at) => lane(at) + side * 2.6,
    );
    for (let i = 0; i <= boxes; i += 1) {
      const at = boxFrom + i * boxGap;
      const middle = (pits.boxOffset + pits.garages) / 2 - 0.6;
      line(at - 0.07, at + 0.07, () => side * middle, pits.garages - pits.boxOffset + 2.4);
    }
    // In two columns, as Course.gridPlace.
    for (let i = 0; i < 12; i += 1) {
      const middle = (i % 2 ? -1 : 1) * (width / 4);
      const at = length - 6 - i * 5 + 2.4;
      line(at, at + 0.14, () => middle, 2.3);
      for (const edge of [1, -1]) line(at - 0.9, at, () => middle + edge * 1.1);
    }
    const paint = new MeshStandardMaterial({
      color: '#d9d9d4',
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -10,
    });
    this.#add(mergeGeometries(bands), paint, { renderOrder: LAYERS.ground + 2 });
  }

  #buildKerbs(kerbs) {
    const layout = this.#layout;
    const parts = kerbs.map(({ from, to, side: right, type, width }) => {
      const side = -right;
      const edge = this.#layout.width / 2 - 0.06;
      const shape = KERB_SHAPES[type].map(([share, height]) => [
        side * (edge + share * width),
        height,
      ]);
      if (side > 0) shape.reverse();
      const geometry = createBand(layout, from, to, shape);
      const uv = geometry.attributes.uv;
      const values = [];
      for (let i = 0; i < uv.count; i += 1) {
        const across = side > 0 ? 1 - uv.getY(i) : uv.getY(i);
        values.push(uv.getX(i) - from, across, type === 'sausage' && across > 0.4 ? 1 : 0);
      }
      geometry.setAttribute('kerb', new Float32BufferAttribute(values, 3));
      return geometry;
    });
    const material = extendMaterial(
      new MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -5 }),
      {
        name: 'circuit-kerbs',
        vertex: {
          functions: 'attribute vec3 kerb;\nvarying vec3 vKerb;',
          parts: { '#include <begin_vertex>': '#include <begin_vertex>\nvKerb = kerb;' },
        },
        fragment: {
          functions: KERBS,
          parts: {
            '#include <map_fragment>':
              'vec4 stones = kerbColor(vKerb);\ndiffuseColor.rgb *= stones.rgb;',
            '#include <roughnessmap_fragment>': 'float roughnessFactor = stones.a;',
          },
        },
      },
    );
    this.#add(mergeGeometries(parts), material);
  }

  /** A wall, or stacks of tyres behind a belt, along a line. */
  #buildBarrier({ type, isClosed, points }) {
    const { height, depth, fence } = BARRIERS[type];
    const count = points.length;
    const rows = isClosed ? count + 1 : count;
    const normals = points.map((point, i) => {
      const before = points[isClosed ? (i + count - 1) % count : Math.max(i - 1, 0)];
      const after = points[isClosed ? (i + 1) % count : Math.min(i + 1, count - 1)];
      const size = Math.hypot(after.x - before.x, after.z - before.z) || 1;
      return { x: (after.z - before.z) / size, z: -(after.x - before.x) / size };
    });
    const extrude = (profile, repeat) => {
      const places = [];
      const uvs = [];
      const index = [];
      let along = 0;
      for (let k = 0; k < rows; k += 1) {
        const point = points[k % count];
        const normal = normals[k % count];
        if (k > 0) {
          const last = points[k - 1];
          along += Math.hypot(point.x - last.x, point.z - last.z);
        }
        const ground = this.#track.heightAt(point);
        profile.forEach(([across, up, v], j) => {
          places.push(point.x + normal.x * across, ground + up, point.z + normal.z * across);
          // What is written on it can be read from both sides.
          uvs.push(((j < 2 ? -1 : 1) * along) / repeat, v);
          // Points come in pairs, one for each face, to keep the edges sharp.
          if (k === 0 || j % 2 === 0) return;
          const width = profile.length;
          const [a, b] = [(k - 1) * width + j - 1, (k - 1) * width + j];
          const [c, d] = [k * width + j - 1, k * width + j];
          index.push(a, b, d, a, d, c);
        });
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
      geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      return geometry;
    };
    const [front, back] = [depth / 2, -depth / 2];
    const profile = [
      [front, -0.3, -0.2],
      [front, height, 0.86],
      [front, height, 0.86],
      [back, height, 1],
      [back, height, 0.86],
      [back, -0.3, -0.2],
    ];
    const material = new MeshStandardMaterial({
      map: type === 'tyres' ? drawTyres() : drawWall(),
      roughness: 0.85,
      side: DoubleSide,
    });
    this.#add(extrude(profile, BARRIER_REPEAT), material, { castShadow: true });
    if (fence > 0) {
      const wire = new MeshStandardMaterial({
        map: drawFence(),
        alphaTest: 0.35,
        side: DoubleSide,
        roughness: 0.6,
      });
      this.#add(
        extrude(
          [
            [0, height, 0],
            [0, height + fence, 1],
          ],
          3,
        ),
        wire,
      );
    }
  }

  /** How many metres are left before the slow corners, and where the DRS can be used. */
  #buildBoards() {
    const { definition, width } = this.#layout;
    const layout = this.#layout;
    const boards = new Map();
    const place = (text, at, side) => {
      if (layout.crossingAt(layout.gap(0, at))) return;
      if (layout.isAlong(layout.pits, layout.gap(0, at)) && side === layout.pits.side) return;
      const spot = layout.placeAt(at, side * (width / 2 + (layout.type === 'street' ? 0.9 : 3)));
      if (!boards.has(text)) boards.set(text, []);
      const y = this.#track.heightAt(spot) + (layout.type === 'street' ? 1.3 : 0);
      boards.get(text).push({ ...spot, y });
    };
    // A corner is where the kerb on its outside begins.
    const starts = definition.kerbs.map(({ from }) => from).sort((a, b) => a - b);
    const outer = definition.kerbs.filter((kerb, i, all) => i % 3 === 2 || all.length < 3);
    for (const { from, side } of outer) {
      const before = starts.filter((start) => start < from - 5).at(-1) ?? -Infinity;
      if (from - before < BOARD_STRAIGHT) continue;
      for (const metres of BOARDS) place(String(metres), from - metres + 24, -side);
    }
    for (const { start } of layout.drsZones) {
      place('DRS', start, layout.pits.side > 0 ? -1 : 1);
    }
    for (const [text, spots] of boards) {
      const shape = mergeGeometries([
        new BoxGeometry(1.1, 0.9, 0.06).translate(0, 1.35, 0),
        new BoxGeometry(0.08, 1, 0.05).translate(0, 0.45, 0.04),
      ]);
      const mesh = new InstancedMesh(
        shape,
        new MeshStandardMaterial({ map: drawBoard(text), roughness: 0.7 }),
        spots.length,
      );
      const matrix = new Matrix4();
      spots.forEach(({ x, y, z, heading }, i) => {
        // Facing the cars.
        mesh.setMatrixAt(i, matrix.makeRotationY(heading + Math.PI).setPosition(x, y, z));
      });
      mesh.castShadow = true;
      this.root.add(mesh);
    }
  }

  #buildStructures(structures) {
    const solids = [];
    const seats = [];
    const facades = { pits: [], office: [], house: [] };
    for (const { kind, width, depth, height, angle, ...spot } of structures) {
      const { x, z } = toWorld(spot);
      const heading = toHeading(angle);
      const front = { x: Math.sin(heading) * (depth / 2), z: Math.cos(heading) * (depth / 2) };
      const ground = this.#track.heightAt({ x: x + front.x, z: z + front.z });
      const matrix = new Matrix4().makeRotationY(heading).setPosition(x, ground, z);
      const put = (list, geometry) => list.push(geometry.applyMatrix4(matrix));
      const box = (w, h, d, color, [px, py, pz]) =>
        put(solids, paint(new BoxGeometry(w, h, d).translate(px, py, pz), color));

      // The land isn't quite flat under them.
      if (this.#layout.hasRelief) box(width, 4, depth, '#8a8d89', [0, -1.99, 0]);

      if (kind === 'stand') {
        put(seats, createSlope(width, depth, height));
        box(width, height - 1.6, 0.4, '#8d9398', [0, (height - 1.6) / 2, -depth / 2 + 0.2]);
        box(width + 0.6, 1.5, 0.3, '#b9bec2', [0, 0.75, depth / 2 - 0.1]);
        for (const end of [-1, 1]) {
          box(0.35, height * 0.55, depth, '#8d9398', [(end * width) / 2, height * 0.27, 0]);
        }
        box(width + 1, 0.3, depth * 0.85, '#dfe3e6', [0, height + 2.2, -depth * 0.1]);
        for (let i = 0; i <= 4; i += 1) {
          const across = (i / 4 - 0.5) * (width - 0.6);
          box(0.22, height + 2.2, 0.22, '#5c6266', [across, (height + 2.2) / 2, -depth / 2 + 0.7]);
        }
      } else if (kind === 'pits') {
        put(facades.pits, createFacade(width, height, depth, layoutRepeat(width, 9)));
        box(width + 1, 0.35, depth + 5, '#e8ebed', [0, height + 0.15, 1.6]);
        box(width, 0.3, 2.6, '#c9ced1', [0, 4.2, depth / 2 + 1.2]);
      } else {
        const list = kind === 'house' ? facades.house : facades.office;
        put(list, createFacade(width, height, depth, layoutRepeat(width, 6), height / 3.4));
        const color = kind === 'house' ? '#6d6259' : '#dfe3e6';
        box(width + 0.4, 0.4, depth + 0.4, color, [0, height + 0.1, 0]);
        if (kind === 'medical') box(1.6, 0.5, 0.1, '#c4302b', [0, height - 0.8, depth / 2 + 0.06]);
        if (kind === 'medical') box(0.5, 1.6, 0.1, '#c4302b', [0, height - 0.8, depth / 2 + 0.06]);
      }
    }
    const shadow = { castShadow: true };
    if (solids.length > 0) {
      const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
      this.#add(mergeGeometries(solids), material, shadow);
    }
    const { isDark } = this.#track;
    for (const [kind, list] of Object.entries(facades)) {
      if (list.length === 0) continue;
      const { map, light } = drawFacade(kind);
      const material = new MeshStandardMaterial({
        map,
        roughness: 0.6,
        emissiveMap: light,
        emissive: '#ffd9a0',
        emissiveIntensity: isDark ? 0.9 : 0,
      });
      this.#add(mergeGeometries(list), material, shadow);
    }
    if (seats.length > 0) {
      const material = extendMaterial(new MeshStandardMaterial({ roughness: 0.9 }), {
        name: 'grandstand',
        uniforms: this.#crowd,
        vertex: {
          functions: 'attribute vec2 seat;\nvarying vec2 vSeat;',
          parts: { '#include <begin_vertex>': '#include <begin_vertex>\nvSeat = seat;' },
        },
        fragment: {
          functions: CROWD,
          parts: { '#include <map_fragment>': 'diffuseColor.rgb *= crowdColor(vSeat);' },
        },
      });
      this.#add(mergeGeometries(seats), material);
    }
  }

  #buildLights() {
    const parts = [];
    const heads = [];
    for (const { x, z, heading } of this.#masts) {
      const matrix = new Matrix4()
        .makeRotationY(heading)
        .setPosition(x, this.#track.heightAt({ x, z }), z);
      parts.push(
        paint(
          new CylinderGeometry(0.11, 0.2, LAMP.height, 6).translate(0, LAMP.height / 2, 0),
          '#7b8186',
        ).applyMatrix4(matrix),
      );
      heads.push(
        new BoxGeometry(2.4, 0.5, 0.35)
          .rotateX(0.7)
          .translate(0, LAMP.height, 0.3)
          .applyMatrix4(matrix),
      );
    }
    this.#add(
      mergeGeometries(parts),
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
      { castShadow: true },
    );
    this.lampMaterial = new MeshStandardMaterial({
      color: '#d5d8da',
      emissive: LAMP.color,
      emissiveIntensity: 0,
    });
    this.#add(mergeGeometries(heads), this.lampMaterial);
    for (let i = 0; i < LAMPS; i += 1) {
      const lamp = new SpotLight(LAMP.color, 0, LAMP.reach, LAMP.angle, 0.75, 1.6);
      this.root.add(lamp, lamp.target);
      this.#lamps.push(lamp);
    }
  }
}

/** Where the road leans: [{ from, to }], in metres from the start line. */
function findBanks({ points, length }) {
  const banks = [];
  points.forEach(({ at, bank }, i) => {
    const next = points[i + 1] ?? points[0];
    if (bank === 0 && next.bank === 0) return;
    const to = i + 1 < points.length ? next.at : length;
    if (banks.at(-1)?.to === at) banks.at(-1).to = to;
    else banks.push({ from: at, to });
  });
  return banks;
}

const layoutRepeat = (width, size) => Math.max(Math.round(width / size), 1);

/** Gives a shape a color of its own, so that several can be drawn together. */
export function paint(geometry, color) {
  const { r, g, b } = new Color(color);
  const { count } = geometry.attributes.position;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) colors.set([r, g, b], i * 3);
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

/** A box without a bottom, whose sides repeat a picture. */
function createFacade(width, height, depth, columns, rows = 1) {
  const geometry = new BoxGeometry(width, height, depth).translate(0, height / 2, 0);
  const { uv } = geometry.attributes;
  // Faces are in this order: right, left, top, bottom, front, back.
  for (let face = 0; face < 6; face += 1) {
    const isSide = face < 2;
    const isTop = face === 2 || face === 3;
    const across = isSide ? Math.max((columns * depth) / width, 1) : columns;
    for (let i = face * 4; i < face * 4 + 4; i += 1) {
      uv.setXY(i, isTop ? 0.01 : uv.getX(i) * Math.round(across), isTop ? 0.99 : uv.getY(i) * rows);
    }
  }
  return geometry;
}

/** The seats of a stand: they rise away from the road. */
function createSlope(width, depth, height) {
  const [w, d] = [width / 2, depth / 2 - 0.3];
  const size = Math.hypot(depth, height - 1.5);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute([-w, 1.3, d, w, 1.3, d, w, height, -d, -w, height, -d], 3),
  );
  geometry.setAttribute(
    'seat',
    new Float32BufferAttribute([0, 0, width, 0, width, size, 0, size], 2),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

const textures = new Map();
/** Draws a picture once. It repeats in both directions. */
function draw(name, width, height, paintPicture, isColor = true) {
  if (!textures.has(name)) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paintPicture(canvas.getContext('2d'), width, height);
    const texture = new CanvasTexture(canvas);
    if (isColor) texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.anisotropy = 8;
    textures.set(name, texture);
  }
  return textures.get(name);
}

const write = (context, text, x, y, size, color, weight = 800) => {
  context.fillStyle = color;
  context.font = `italic ${weight} ${size}px system-ui, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, x, y);
};

const drawWall = () =>
  draw('wall', 1024, 192, (context, width, height) => {
    context.fillStyle = '#c3c4c0';
    context.fillRect(0, 0, width, height);
    context.fillStyle = 'rgb(60 60 58 / 10%)';
    for (let i = 0; i < 300; i += 1) {
      context.fillRect((i * 397) % width, (i * 131) % height, 3 + (i % 40), 1 + (i % 3));
    }
    context.fillStyle = '#c4302b';
    context.fillRect(0, 26, width / 2, 26);
    context.fillStyle = '#f0f0ec';
    context.fillRect(width / 2, 26, width / 2, 26);
    context.fillStyle = '#4a4b49';
    context.fillRect(0, 0, 4, height);
    write(context, 'FOREST GP', width * 0.27, 112, 66, '#1f3b63');
    write(context, 'VOLT', width * 0.76, 112, 66, '#c4302b');
  });

const drawTyres = () =>
  draw('tyres', 1024, 192, (context, width, height) => {
    context.fillStyle = '#0d0d0e';
    context.fillRect(0, 0, width, height);
    const size = width / 10;
    for (let i = 0; i < 10; i += 1) {
      for (let row = 0; row < 5; row += 1) {
        const y = 26 + row * 34;
        const shade = context.createLinearGradient(i * size, 0, (i + 1) * size, 0);
        shade.addColorStop(0, '#0a0a0b');
        shade.addColorStop(0.5, '#3a3a3c');
        shade.addColorStop(1, '#0a0a0b');
        context.fillStyle = shade;
        context.fillRect(i * size + 2, y, size - 4, 29);
      }
    }
    // A belt holds them together.
    for (let i = 0; i < 4; i += 1) {
      context.fillStyle = i % 2 ? '#e9e9e5' : '#c4302b';
      context.fillRect((i * width) / 4, 60, width / 4, 62);
    }
  });

const drawFence = () =>
  draw('fence', 128, 128, (context, width, height) => {
    context.clearRect(0, 0, width, height);
    context.strokeStyle = '#8b9094';
    context.lineWidth = 1.6;
    for (let i = 0; i <= 8; i += 1) {
      context.beginPath();
      context.moveTo((i / 8) * width, 0);
      context.lineTo((i / 8) * width, height);
      context.moveTo(0, (i / 8) * height);
      context.lineTo(width, (i / 8) * height);
      context.stroke();
    }
    context.fillStyle = '#6d7276';
    context.fillRect(0, 0, 5, height);
  });

const drawBoard = (text) =>
  draw(`board ${text}`, 256, 208, (context, width, height) => {
    const isDrs = text === 'DRS';
    context.fillStyle = isDrs ? '#1c7a3d' : '#f3f3ef';
    context.fillRect(0, 0, width, height);
    context.lineWidth = 14;
    context.strokeStyle = isDrs ? '#f3f3ef' : '#c4302b';
    context.strokeRect(7, 7, width - 14, height - 14);
    write(context, text, width / 2, height / 2 + 6, 112, isDrs ? '#f3f3ef' : '#16181a');
  });

/** The front of a building, and which of its windows are lit at night: { map, light }. */
function drawFacade(kind) {
  const paintFacade = (context, width, height, isLight) => {
    const colors = {
      pits: ['#e4e7e9', '#22282d'],
      office: ['#d6dadd', '#31465a'],
      house: ['#b8a48c', '#2f3b46'],
    }[kind];
    context.fillStyle = isLight ? '#000000' : colors[0];
    context.fillRect(0, 0, width, height);
    const pane = (x, y, w, h, isLit) => {
      context.fillStyle = isLight ? (isLit ? '#ffffff' : '#000000') : colors[1];
      context.fillRect(x * width, y * height, w * width, h * height);
    };
    if (kind === 'pits') {
      // Garages below, and the windows of the guests above.
      pane(0.08, 0.5, 0.84, 0.5, true);
      pane(0.04, 0.1, 0.92, 0.22, true);
      if (!isLight) {
        context.fillStyle = '#c4302b';
        context.fillRect(0, height * 0.4, width, height * 0.045);
      }
    } else {
      for (let i = 0; i < 3; i += 1) pane(0.08 + i * 0.31, 0.24, 0.22, 0.52, i !== 1);
    }
  };
  const size = [256, 256];
  return {
    map: draw(`front ${kind}`, ...size, (context, w, h) => paintFacade(context, w, h, false)),
    light: draw(`light ${kind}`, ...size, (context, w, h) => paintFacade(context, w, h, true)),
  };
}
