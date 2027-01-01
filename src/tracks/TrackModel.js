import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Group,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { TrackSurface } from '@/rendering/TrackSurface.js';
import { CircuitModel } from '@/tracks/CircuitModel.js';
import { JUMP_SHOULDER } from '@/tracks/jumps.js';
import { DEFAULT_GROUND, toWorld } from '@/tracks/trackFormat.js';
import { LAYERS } from '@/utils/constants.js';

/** Ground drawn around the track, in metres. */
const GROUND_MARGIN = 1000;
/** Size of the squares that jumps are made of, in metres. */
const JUMP_DETAIL = 0.5;

const DEBUG_COLORS = {
  boundaries: '#ff4d4d',
  centerline: '#4de1ff',
  checkpoints: '#ffe14d',
  obstacles: '#ff9d4d',
};

/** The ground, start line and signs of a track. The ForestSystem draws the rest. */
export class TrackModel {
  #debug = null;
  #track;
  #surface;

  /** `definition` is the track file; `track` is the Track made from it, in world coordinates. */
  constructor(definition, track) {
    this.#track = track;
    this.root = new Group();
    this.#buildGround(definition);
    this.#buildJumps();
    if (track.circuit) {
      this.circuit = new CircuitModel(definition, track, this.#surface);
      this.root.add(this.circuit.root);
    }
    this.#buildStart(definition, track);
    this.#buildSigns(definition.objects, track.centerline);
  }

  set debug(visible) {
    if (visible && !this.#debug) {
      this.#debug = this.#buildDebug(this.#track);
      this.root.add(this.#debug);
    }
    if (this.#debug) this.#debug.visible = visible;
  }

  /** What the ground looks like, see rendering/TrackSurface.js. */
  get surface() {
    return this.#surface;
  }

  /** One large sheet: its material knows where each surface is. */
  #buildGround({ ground = DEFAULT_GROUND, surfaces, boundaries }) {
    this.#surface = new TrackSurface({
      ground,
      // The kerbs of circuits have shapes of their own.
      zones: surfaces
        .filter(({ type }) => type !== 'kerb')
        .map(({ type, polygon }) => ({ type, points: polygon.map(toWorld) })),
      palette: this.#track.surfaces,
    });
    // That of circuits with hills is in CircuitLand.js.
    if (this.#track.circuit?.hasRelief) return;
    const outline = boundaries.map(toWorld);
    const xs = outline.map(({ x }) => x);
    const zs = outline.map(({ z }) => z);
    const [left, right] = [Math.min(...xs) - GROUND_MARGIN, Math.max(...xs) + GROUND_MARGIN];
    const [back, front] = [Math.min(...zs) - GROUND_MARGIN, Math.max(...zs) + GROUND_MARGIN];
    const mesh = new Mesh(
      new PlaneGeometry(right - left, front - back).rotateX(-Math.PI / 2),
      this.#surface.createMaterial(),
    );
    mesh.position.set((left + right) / 2, 0, (back + front) / 2);
    mesh.renderOrder = LAYERS.ground;
    mesh.receiveShadow = true;
    this.root.add(mesh);
  }

  /** Bumps over the flat ground, with the surfaces that are under them. */
  #buildJumps() {
    const point = new Vector3();
    // Their edges are level with the ground: this keeps them from flickering.
    const material = this.#surface.createMaterial({
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    for (const { position, heading, length, width } of this.#track.jumps) {
      const across = width + JUMP_SHOULDER * 2;
      const geometry = new PlaneGeometry(
        across,
        length,
        Math.ceil(across / JUMP_DETAIL),
        Math.ceil(length / JUMP_DETAIL),
      )
        .rotateX(-Math.PI / 2)
        .rotateY(heading)
        .translate(position.x, 0, position.z);

      const vertices = geometry.attributes.position;
      for (let i = 0; i < vertices.count; i += 1) {
        vertices.setY(i, this.#track.heightAt(point.fromBufferAttribute(vertices, i)));
      }
      geometry.computeVertexNormals();
      const mesh = new Mesh(geometry, material);
      mesh.receiveShadow = true;
      this.root.add(mesh);
    }
  }

  /** A chequered line across the road, under a banner. */
  #buildStart({ name }, { start, centerline }) {
    const { width } = centerline[0];
    const group = new Group();
    group.position.copy(start.position);
    group.rotation.y = start.heading;

    const squares = Math.round(width);
    const line = new Mesh(
      new PlaneGeometry(width, 2).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({
        map: createTexture(squares * 16, 32, (context) => {
          for (let x = 0; x < squares; x += 1) {
            for (let y = 0; y < 2; y += 1) {
              context.fillStyle = (x + y) % 2 ? '#111111' : '#f4f4f0';
              context.fillRect(x * 16, y * 16, 16, 16);
            }
          }
        }),
        depthTest: false,
        depthWrite: false,
      }),
    );
    line.renderOrder = LAYERS.startLine;
    line.receiveShadow = true;
    group.add(line);

    const span = width + 3;
    const metal = new MeshStandardMaterial({ color: '#3a3f42' });
    for (const side of [1, -1]) {
      const post = new Mesh(new BoxGeometry(0.25, 6, 0.25), metal);
      post.position.set((side * span) / 2, 3, 0);
      post.castShadow = true;
      group.add(post);
    }
    const banner = createTexture(1024, 96, (context, w, h) => {
      context.fillStyle = '#c93a28';
      context.fillRect(0, 0, w, h);
      writeCentered(context, name.toUpperCase(), w, h, '#ffffff', 60);
    });
    for (const facing of [0, Math.PI]) {
      const face = new Mesh(
        new PlaneGeometry(span, 1.2),
        new MeshStandardMaterial({ map: banner, roughness: 0.8 }),
      );
      face.position.y = 5.4;
      face.rotation.y = facing;
      face.translateZ(0.13);
      face.castShadow = true;
      group.add(face);
    }
    this.root.add(group);
  }

  /** Signs face the drivers who come from the closest piece of road. */
  #buildSigns(objects, centerline) {
    const wood = new MeshStandardMaterial({ color: '#5a4632' });
    // Long tracks have dozens of signs, but only a few different ones.
    const faces = new Map();
    const getFace = (text) => {
      if (!faces.has(text)) {
        const map = createTexture(512, 192, (context, width, height) => {
          context.fillStyle = '#1b1b1b';
          context.fillRect(0, 0, width, height);
          context.fillStyle = '#ffce1f';
          context.fillRect(10, 10, width - 20, height - 20);
          writeCentered(context, text, width, height, '#1b1b1b', 84);
        });
        faces.set(text, new MeshStandardMaterial({ map, roughness: 0.7 }));
      }
      return faces.get(text);
    };

    for (const sign of objects.filter(({ type }) => type === 'sign')) {
      const { x, z } = toWorld(sign);
      const group = new Group();
      group.position.set(x, 0, z);

      const gaps = centerline.map(({ position }) => position.distanceTo(group.position));
      const closest = gaps.indexOf(Math.min(...gaps));
      const count = centerline.length;
      const before = centerline[(closest + count - 1) % count].position;
      const after = centerline[(closest + 1) % count].position;
      group.rotation.y = Math.atan2(before.x - after.x, before.z - after.z);

      const board = new Mesh(new BoxGeometry(2.6, 0.98, 0.06), [
        wood,
        wood,
        wood,
        wood,
        getFace(sign.text),
        wood,
      ]);
      board.position.y = 1.75;
      board.castShadow = true;
      group.add(board);
      for (const side of [1, -1]) {
        const post = new Mesh(new BoxGeometry(0.1, 1.9, 0.08), wood);
        post.position.set(side * 0.95, 0.95, -0.08);
        group.add(post);
      }
      this.root.add(group);
    }
  }

  #buildDebug({ boundaries, centerline, checkpoints, obstacles }) {
    const group = new Group();
    const lift = (point, height) => new Vector3(point.x, height, point.z);
    const material = (color) =>
      new LineBasicMaterial({ color, depthTest: false, transparent: true });
    const loop = (points, color) => {
      const line = new LineLoop(new BufferGeometry().setFromPoints(points), material(color));
      line.renderOrder = LAYERS.debug;
      group.add(line);
    };
    const circle = ({ position, radius }, segments, height) =>
      Array.from({ length: segments }, (_, i) => {
        const angle = (i / segments) * Math.PI * 2;
        return new Vector3(
          position.x + Math.cos(angle) * radius,
          height,
          position.z + Math.sin(angle) * radius,
        );
      });

    loop(
      boundaries.map((point) => lift(point, 0.5)),
      DEBUG_COLORS.boundaries,
    );
    loop(
      centerline.map(({ position }) => lift(position, 0.1)),
      DEBUG_COLORS.centerline,
    );
    for (const checkpoint of checkpoints) {
      loop(circle(checkpoint, 32, 0.3), DEBUG_COLORS.checkpoints);
    }

    // Hundreds of circles, so they share one object.
    const edges = obstacles.flatMap((obstacle) => {
      const points = circle(obstacle, 10, 0.6);
      return points.flatMap((point, i) => [point, points[(i + 1) % points.length]]);
    });
    const circles = new LineSegments(
      new BufferGeometry().setFromPoints(edges),
      material(DEBUG_COLORS.obstacles),
    );
    circles.renderOrder = LAYERS.debug;
    group.add(circles);
    return group;
  }
}

function createTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function writeCentered(context, text, width, height, color, size) {
  context.fillStyle = color;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `700 ${size}px system-ui, sans-serif`;
  // The last argument squeezes long texts to fit.
  context.fillText(text, width / 2, height / 2 + size * 0.05, width - 50);
}
