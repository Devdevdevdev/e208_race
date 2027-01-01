import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
  CanvasTexture,
  Group,
  RepeatWrapping,
  Vector3,
  CatmullRomCurve3,
  TubeGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { extendMaterial } from '@/rendering/MaterialManager.js';
import { READ_SKY } from '@/rendering/SkyPicture.js';
import { SKY } from '@/rendering/TrackSurface.js';
import POND from '@/shaders/pond.glsl';
import { createBand } from '@/tracks/circuitBands.js';
import { CEILING, getDepthInside, getLandRise } from '@/tracks/CircuitRelief.js';
import { LAYERS } from '@/utils/constants.js';
import { lerp } from '@/utils/math.js';

/** The land is made of squares with this side, up to this distance from the circuit; then it is flat (m). */
const CELL = 12;
const MARGIN = 540;
const FAR = 1000;
/** It lies a little lower than the road, which is over it (m). */
const DROP = 0.03;
/** Around a bridge or tunnel, a finer piece of land replaces the squares: reach along and across (m). */
const PATCH = { along: 18, across: 58 };
/** Columns of that piece, from the wall outwards (m). */
const COLUMNS = [0, 2, 5, 9, 14, 19, 24, 29, 34, 42, 50];

/** Depth of the water under a bridge (m). */
const WATER = 4;

/** Thickness of the deck of a bridge, and of the walls of a tunnel (m). */
const DECK = 1.25;
const SHELL = 0.6;
/** Lamps of a tunnel: metres between two of them. The light in shaders/air.glsl follows them. */
const LAMP_GAP = 9;
/** How far the front of a tunnel goes to each side of the road (m). */
const WINGS = { tunnel: 9, gallery: 1.4 };
/** Free height under the bridges for people (m). */
const FOOTBRIDGE = 6;

const CONCRETE = '#8f938f';

/** The land of a circuit with hills, and its bridges and tunnels. */
export class CircuitLand {
  root = new Group();
  #layout;
  #surface;
  #concrete = new MeshStandardMaterial({ map: drawConcrete(), roughness: 0.9 });
  #steel = new MeshStandardMaterial({ color: '#a33a2c', roughness: 0.5, metalness: 0.2 });

  /** `surface` is the TrackSurface of the circuit. */
  constructor(layout, surface) {
    this.#layout = layout;
    this.#surface = surface;
    this.#buildLand();
    for (const crossing of layout.crossings) {
      if (crossing.kind === 'bridge') this.#buildBridge(crossing);
      else this.#buildTunnel(crossing);
    }
    for (const bridge of layout.footbridges) this.#buildFootbridge(bridge);
  }

  #add(geometry, material, { castShadow = false, renderOrder = LAYERS.world } = {}) {
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = castShadow;
    mesh.renderOrder = renderOrder;
    this.root.add(mesh);
    return mesh;
  }

  #buildLand() {
    const layout = this.#layout;
    const xs = layout.points.map(({ x }) => x);
    const zs = layout.points.map(({ z }) => z);
    const start = (values) => Math.min(...values) - MARGIN;
    const [left, back] = [start(xs), start(zs)];
    const columns = Math.ceil((Math.max(...xs) + MARGIN - left) / CELL);
    const rows = Math.ceil((Math.max(...zs) + MARGIN - back) / CELL);
    const places = new Float32Array((columns + 1) * (rows + 1) * 3);
    for (let row = 0; row <= rows; row += 1) {
      for (let column = 0; column <= columns; column += 1) {
        const [x, z] = [left + column * CELL, back + row * CELL];
        const i = (row * (columns + 1) + column) * 3;
        places.set([x, layout.landAt(x, z) - DROP, z], i);
      }
    }
    // Which corners are on the finer pieces around bridges and tunnels.
    const taken = new Set();
    for (const crossing of layout.crossings) {
      if (crossing.rise === 0) continue;
      this.#eachCorner(crossing, { left, back, columns }, (corner) => taken.add(corner));
    }
    const index = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const a = row * (columns + 1) + column;
        const [b, c, d] = [a + 1, a + columns + 1, a + columns + 2];
        if (taken.size > 0 && [a, b, c, d].every((corner) => taken.has(corner))) continue;
        index.push(a, c, b, b, c, d);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const material = this.#surface.createMaterial();
    const order = { renderOrder: LAYERS.ground };
    this.#add(geometry, material, order);

    // All around, up to the horizon.
    const [width, depth] = [columns * CELL, rows * CELL];
    const frame = [
      [left - FAR, back - FAR, width + FAR * 2, FAR],
      [left - FAR, back + depth, width + FAR * 2, FAR],
      [left - FAR, back, FAR, depth],
      [left + width, back, FAR, depth],
    ].map(([x, z, w, d]) =>
      new PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x + w / 2, -DROP, z + d / 2),
    );
    this.#add(mergeGeometries(frame), material, order);

    for (const crossing of layout.crossings) {
      if (crossing.rise !== 0) this.#buildPatch(crossing, material, order);
    }
  }

  /** Calls `visit` with the number of each corner of the grid that is around a bridge or tunnel. */
  #eachCorner({ from, to }, { left, back, columns }, visit) {
    const layout = this.#layout;
    const line = [];
    for (let at = from - PATCH.along; at <= to + PATCH.along; at += 3)
      line.push(layout.placeAt(at));
    const [first, last] = [line[0], line.at(-1)];
    const reach = PATCH.across - 1;
    const range = (key, start) => {
      const values = line.map((place) => place[key]);
      return [
        Math.floor((Math.min(...values) - reach - start) / CELL),
        Math.ceil((Math.max(...values) + reach - start) / CELL),
      ];
    };
    const ahead = ({ x, z, heading }, px, pz) =>
      (px - x) * Math.sin(heading) + (pz - z) * Math.cos(heading);
    const [fromColumn, toColumn] = range('x', left);
    const [fromRow, toRow] = range('z', back);
    for (let row = fromRow; row <= toRow; row += 1) {
      for (let column = fromColumn; column <= toColumn; column += 1) {
        const [x, z] = [left + column * CELL, back + row * CELL];
        if (ahead(first, x, z) < 1 || ahead(last, x, z) > -1) continue;
        const gap = Math.min(...line.map((place) => Math.hypot(place.x - x, place.z - z)));
        if (gap < reach) visit(row * (columns + 1) + column);
      }
    }
  }

  /** The hollow under a bridge, or the hill over a tunnel. */
  #buildPatch(crossing, material, order) {
    const layout = this.#layout;
    const { kind, from, to, reach } = crossing;
    const [start, end] = [from - PATCH.along, to + PATCH.along];
    const wall = reach + SHELL - 0.1;
    const getBase = ({ x, z }, at, side) =>
      layout.landAt(x, z) -
      DROP +
      getLandRise(crossing, getDepthInside(crossing, at, layout.length), side);
    const outer = COLUMNS.map((gap) => [wall + gap]);
    outer.push([PATCH.across]);
    const left = [...outer].reverse();
    const right = outer.map(([side]) => [-side]);
    const bands =
      kind === 'bridge'
        ? [[...left, [wall / 2], [0], [-wall / 2], ...right]]
        : [left, [[wall], [0], [-wall]], right];
    bands.forEach((sides, i) => {
      const isFloor = bands.length > 1 && i === 1;
      this.#add(
        createBand(layout, start, end, sides, {
          getBase: isFloor ? ({ x, z }) => layout.landAt(x, z) - DROP : getBase,
        }),
        material,
        order,
      );
    });
  }

  #buildBridge(crossing) {
    const layout = this.#layout;
    const { from, to, reach, rise } = crossing;
    const edge = reach + 0.55;
    const offset = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };
    this.#add(
      createBand(layout, from, to, [[edge], [0], [-edge]]),
      this.#surface.createMaterial(offset, 'asphalt'),
      { renderOrder: LAYERS.ground + 1 },
    );
    const outline = [
      [edge, -DECK],
      [edge, 0.02],
      [edge, 0.02],
      [edge - 0.3, 0.02],
    ];
    const other = outline.map(([side, height]) => [-side, height]).reverse();
    const under = [
      [-edge, -DECK],
      [edge, -DECK],
    ];
    const solids = [outline, other, under].map((sides) => createBand(layout, from, to, sides));

    const middle = (from + to) / 2;
    const water = layout.placeAt(middle);
    const bottom = layout.landAt(water.x, water.z) + rise;
    const pillars = Math.max(Math.round((to - from) / 18), 2);
    for (let i = 0; i < pillars; i += 1) {
      const at = lerp(from + 12, to - 12, pillars === 1 ? 0.5 : i / (pillars - 1));
      for (const side of [-0.62, 0.62]) {
        const { x, z } = layout.placeAt(at, side * reach);
        const top = layout.landAt(x, z) - DECK + 0.1;
        const height = top - bottom + 1;
        solids.push(
          new CylinderGeometry(0.62, 0.74, height, 14)
            .translate(x, top - height / 2, z)
            .toNonIndexed(),
        );
      }
    }
    const shadow = { castShadow: true };
    for (const geometry of solids) this.#add(geometry, this.#concrete, shadow);

    // An arch on each side holds the deck.
    const steel = [];
    const arch = (share) => 0.4 + 7.4 * (1 - (share * 2 - 1) ** 2);
    const steps = 14;
    for (const side of [edge + 0.1, -edge - 0.1]) {
      const line = Array.from({ length: steps + 1 }, (_, i) => {
        const { x, z } = layout.placeAt(lerp(from, to, i / steps), side);
        return new Vector3(x, layout.landAt(x, z) + arch(i / steps), z);
      });
      steel.push(new TubeGeometry(new CatmullRomCurve3(line), steps * 3, 0.24, 8).toNonIndexed());
      line.slice(1, -1).forEach(({ x, y, z }, i) => {
        const height = arch((i + 1) / steps);
        steel.push(
          new CylinderGeometry(0.05, 0.05, height, 5)
            .translate(x, y - height / 2, z)
            .toNonIndexed(),
        );
      });
    }
    this.#add(mergeGeometries(steel), this.#steel, shadow);

    const pond = new PlaneGeometry(76, to - from).rotateX(-Math.PI / 2).rotateY(water.heading);
    this.#add(pond.translate(water.x, bottom + WATER, water.z), createWater());
  }

  #buildTunnel(crossing) {
    const layout = this.#layout;
    const { kind, from, to, reach, rise } = crossing;
    const inner = reach - (kind === 'gallery' ? 0.04 : 0.22);
    const outer = reach + SHELL;
    const half = [
      [inner, -0.1],
      [inner, 3.9],
      [inner - 0.7, 5.1],
      [inner - 2.2, CEILING],
    ];
    // From the bottom on the right, over the ceiling, and down on the left: seen from inside.
    const inside = [...half.map(([side, height]) => [-side, height]), ...[...half].reverse()];
    const lining = new MeshStandardMaterial({ map: drawLining(), roughness: 0.55 });
    this.#add(createBand(layout, from, to, inside), lining);

    const top = CEILING + SHELL;
    const walls = [
      [
        [outer, -0.5],
        [outer, top],
      ],
      [
        [-outer, top],
        [-outer, -0.5],
      ],
    ];
    const shadow = { castShadow: true };
    for (const sides of walls)
      this.#add(createBand(layout, from, to, sides), this.#concrete, shadow);
    // The roof: the hill goes on over it.
    const getBase = ({ x, z }, at, side) => {
      const hill = getLandRise(crossing, getDepthInside(crossing, at, layout.length), side);
      return layout.landAt(x, z) + Math.max(top, hill);
    };
    const roof = createBand(layout, from, to, [[outer + 0.2], [0], [-outer - 0.2]], { getBase });
    this.#add(roof, rise > 0 ? this.#surface.createMaterial({}, 'grass') : this.#concrete, shadow);

    for (const [at, facing] of [
      [from, Math.PI],
      [to, 0],
    ]) {
      this.#buildFront(at, facing, {
        half,
        width: outer + WINGS[kind],
        height: rise > 0 ? 9.2 : 7.4,
      });
    }
    this.#buildLamps(crossing, inner);
  }

  /** The wall around the mouth of a tunnel. */
  #buildFront(at, facing, { half, width, height }) {
    const layout = this.#layout;
    const { x, z, heading } = layout.placeAt(at);
    const matrix = new Matrix4()
      .makeRotationY(heading + facing)
      .setPosition(x, layout.landAt(x, z), z);
    const shape = new Shape();
    const corners = [
      [-width, -1.2],
      [width, -1.2],
      [width, height - 2.2],
      [width * 0.72, height],
      [-width * 0.72, height],
      [-width, height - 2.2],
    ];
    corners.forEach(([a, b], i) => (i === 0 ? shape.moveTo(a, b) : shape.lineTo(a, b)));
    const mouth = new Path();
    const line = [...half.map(([a, b]) => [a, b]), ...half.map(([a, b]) => [-a, b]).reverse()];
    line[0][1] = -1.1;
    line.at(-1)[1] = -1.1;
    line.forEach(([a, b], i) => (i === 0 ? mouth.moveTo(a, b) : mouth.lineTo(a, b)));
    shape.holes.push(mouth);
    const wall = new ExtrudeGeometry(shape, { depth: 0.9, bevelEnabled: false }).translate(
      0,
      0,
      -0.7,
    );
    const uv = wall.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i), uv.getY(i) / 6);
    this.#add(wall.applyMatrix4(matrix), this.#concrete, { castShadow: true });

    // Red and white signs over the mouth.
    const pieces = [];
    const count = 10;
    const [inner] = half[0];
    for (let i = 0; i < count; i += 1) {
      const place = ((i + 0.5) / count) * 2 - 1;
      const piece = new BoxGeometry((inner * 1.5) / count, 0.55, 0.08).translate(
        place * inner * 0.75,
        CEILING + 0.62,
        0.25,
      );
      pieces.push([piece, i % 2]);
    }
    for (const isRed of [0, 1]) {
      const list = pieces.filter(([, value]) => value === isRed).map(([piece]) => piece);
      this.#add(
        mergeGeometries(list).applyMatrix4(matrix),
        new MeshStandardMaterial({ color: isRed ? '#c4302b' : '#eeeeea', roughness: 0.6 }),
      );
    }
  }

  #buildLamps({ from, to }, inner) {
    const layout = this.#layout;
    const middle = (from + to) / 2;
    const count = Math.floor((to - from) / 2 / LAMP_GAP - 0.2);
    const places = [];
    for (let i = -count; i <= count; i += 1) {
      for (const side of [1, -1])
        places.push(layout.placeAt(middle + i * LAMP_GAP, side * (inner - 1.35)));
    }
    const material = new MeshStandardMaterial({
      color: '#fff3da',
      emissive: '#ffd9a0',
      emissiveIntensity: 9,
    });
    const lamps = new InstancedMesh(new BoxGeometry(0.34, 0.1, 1.9), material, places.length);
    const matrix = new Matrix4();
    places.forEach(({ x, z, heading }, i) => {
      matrix.makeRotationY(heading).setPosition(x, layout.landAt(x, z) + CEILING - 0.5, z);
      lamps.setMatrixAt(i, matrix);
    });
    this.root.add(lamps);
  }

  /** A bridge for people, with its stairs behind the barriers. */
  #buildFootbridge({ at, left, right }) {
    const layout = this.#layout;
    const { x, z, heading } = layout.placeAt(at);
    const base = layout.landAt(x, z);
    const matrix = new Matrix4().makeRotationY(heading).setPosition(x, base, z);
    const span = left + right + 7;
    const middle = (left - right) / 2;
    const parts = [
      new BoxGeometry(span, 0.35, 2.6).translate(middle, FOOTBRIDGE + 0.17, 0),
      new BoxGeometry(span, 0.12, 2.8).translate(middle, FOOTBRIDGE + 3.1, 0),
    ];
    const posts = Math.round(span / 4);
    for (let i = 0; i <= posts; i += 1) {
      for (const end of [-1.25, 1.25]) {
        const post = new BoxGeometry(0.1, 2.9, 0.1);
        parts.push(
          post.translate(middle + (i / posts - 0.5) * (span - 0.2), FOOTBRIDGE + 1.6, end),
        );
      }
    }
    for (const side of [left + 2.4, -right - 2.4]) {
      const outward = Math.sign(side);
      for (const [px, pz] of [
        [side, 1.1],
        [side, -1.1],
        [side + outward * 1.4, 1.1],
        [side + outward * 1.4, -1.1],
      ]) {
        parts.push(
          new BoxGeometry(0.28, FOOTBRIDGE + 3, 0.28).translate(px, FOOTBRIDGE / 2 - 1.5, pz),
        );
      }
      // Stairs along the road.
      const steps = 14;
      for (let i = 0; i < steps; i += 1) {
        const height = (FOOTBRIDGE * (i + 1)) / steps;
        const step = new BoxGeometry(1.5, 0.16, 0.5);
        parts.push(step.translate(side + outward * 0.7, height, 1.6 + (steps - i) * 0.44));
      }
    }
    const metal = new MeshStandardMaterial({ color: '#c8ccd0', roughness: 0.5, metalness: 0.3 });
    this.#add(mergeGeometries(parts).applyMatrix4(matrix), metal, { castShadow: true });
    const banner = new MeshStandardMaterial({ map: drawBanner(), roughness: 0.7 });
    for (const facing of [0, Math.PI]) {
      const face = new PlaneGeometry(left + right, 1.15)
        .translate(0, FOOTBRIDGE + 0.75, 1.42)
        .rotateY(facing)
        .translate(middle, 0, 0);
      this.#add(face.applyMatrix4(matrix), banner, { castShadow: true });
    }
  }
}

function createWater() {
  return extendMaterial(new MeshStandardMaterial({ color: '#16302c', roughness: 0.35 }), {
    name: 'pond',
    uniforms: { uSky: SKY },
    fragment: {
      functions: `${READ_SKY}\n${POND}`,
      parts: {
        '#include <opaque_fragment>': /* glsl */ `
          outgoingLight = pondColor(outgoingLight, vAirRay, vAirRay.xz + cameraPosition.xz);
          #include <opaque_fragment>`,
      },
    },
  });
}

const textures = new Map();
function draw(name, width, height, paintPicture) {
  if (!textures.has(name)) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paintPicture(canvas.getContext('2d'), width, height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.anisotropy = 8;
    textures.set(name, texture);
  }
  return textures.get(name);
}

/** Panels of 6 m along the road: what is drawn is one of them. */
function perPanel(texture) {
  texture.repeat.set(1 / 6, 1);
  return texture;
}

const speckle = (context, width, height, count, strength) => {
  for (let i = 0; i < count; i += 1) {
    context.fillStyle = `rgb(40 42 40 / ${(i % 5) * strength}%)`;
    context.fillRect((i * 397) % width, (i * 131) % height, 2 + (i % 17), 1 + (i % 5));
  }
};

function drawConcrete() {
  return perPanel(
    draw('concrete', 512, 512, (context, width, height) => {
      context.fillStyle = CONCRETE;
      context.fillRect(0, 0, width, height);
      speckle(context, width, height, 700, 2);
      context.fillStyle = 'rgb(30 32 30 / 45%)';
      context.fillRect(0, 0, 4, height);
    }),
  );
}

/** Tiles on the walls, and concrete on the ceiling. From one side to the other. */
function drawLining() {
  return perPanel(
    draw('lining', 512, 1024, (context, width, height) => {
      context.fillStyle = '#74776f';
      context.fillRect(0, 0, width, height);
      speckle(context, width, height, 900, 2);
      // Columns are at sevenths: the first and the last one are the walls.
      const wall = height / 7;
      for (const [from, up] of [
        [0, 1],
        [height, -1],
      ]) {
        const band = (start, end, color) => {
          context.fillStyle = color;
          const [a, b] = [from + up * wall * start, from + up * wall * end];
          context.fillRect(0, Math.min(a, b), width, Math.abs(b - a));
        };
        band(0, 1, '#c9cbc0');
        band(0, 0.32, '#3c4043');
        band(0.62, 0.72, '#c4302b');
        context.fillStyle = 'rgb(60 62 58 / 35%)';
        for (let i = 1; i < 9; i += 1) context.fillRect(0, from + (up * wall * i) / 9, width, 1.5);
      }
      context.fillStyle = 'rgb(20 22 20 / 55%)';
      context.fillRect(0, 0, 5, height);
    }),
  );
}

const drawBanner = () =>
  draw('footbridge', 1024, 64, (context, width, height) => {
    context.fillStyle = '#1f3b63';
    context.fillRect(0, 0, width, height);
    context.font = 'italic 800 44px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    ['FOREST GP', 'VOLT', 'FOREST GP'].forEach((text, i) => {
      context.fillStyle = i === 1 ? '#ffce1f' : '#f4f4f0';
      context.fillText(text, width * (0.2 + i * 0.3), height / 2 + 3);
    });
  });
