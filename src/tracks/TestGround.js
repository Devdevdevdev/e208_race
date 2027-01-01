import {
  CylinderGeometry,
  GridHelper,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
} from 'three';
import { Entity } from '@/core/Entity.js';
import { TrackSurface } from '@/rendering/TrackSurface.js';
import { SURFACES } from '@/tracks/surfaces.js';
import { clamp } from '@/utils/math.js';

const LANE_WIDTH = 40;
const LENGTH = 4000;

/** Part of the lanes with puddles and tyre tracks: from and to (m). They go on as they are at its ends. */
const MAP = [-60, 420];

/** Posts between the lanes, to see how fast the car goes: every so many metres. */
const POST_SPACING = 20;

/** Puddles on the dirt and asphalt lanes: position and radius in metres. */
const PUDDLES = [
  { x: 5, z: 90, radius: 7 },
  { x: -7, z: 170, radius: 9 },
  { x: 3, z: 260, radius: 8 },
  { x: 80, z: 120, radius: 8 },
];

/**
 * Flat ground with one long lane per surface, side by side, for trying out the car. It can be used
 * in place of a Track, but has no race: no checkpoints, limits or obstacles.
 */
export class TestGround extends Entity {
  start = { position: new Vector3(), heading: 0 };
  weather = 'clear';
  timeOfDay = 'day';
  /** Summer, see environment/seasons.js. */
  season = 1;

  // From the driver's left to right when facing +Z.
  #lanes = [
    SURFACES.asphalt,
    SURFACES.gravel,
    SURFACES.dirt,
    SURFACES.mud,
    SURFACES.grass,
  ].reverse();

  #surface;

  constructor() {
    super();
    const halfWidth = (this.#lanes.length * LANE_WIDTH) / 2;
    const lanes = this.#lanes.map(({ name }, i) => {
      const [left, right] = [i, i + 1].map((edge) => edge * LANE_WIDTH - halfWidth);
      const corners = [
        [left, MAP[0]],
        [right, MAP[0]],
        [right, MAP[1]],
        [left, MAP[1]],
      ];
      return { type: name, points: corners.map(([x, z]) => ({ x, z })) };
    });
    const puddles = PUDDLES.map(({ x, z, radius }) => ({
      type: 'water',
      points: Array.from({ length: 40 }, (_, i) => {
        const angle = (i / 40) * Math.PI * 2;
        return { x: x + Math.cos(angle) * radius, z: z + Math.sin(angle) * radius };
      }),
    }));
    // The two outer lanes are a little wider, for the edge of the map to be inside of them.
    for (const point of lanes[0].points) if (point.x < 0) point.x -= LANE_WIDTH;
    for (const point of lanes.at(-1).points) if (point.x > halfWidth / 2) point.x += LANE_WIDTH;
    this.#surface = new TrackSurface({
      ground: lanes[0].type,
      zones: [...lanes, ...puddles],
      palette: SURFACES,
    });
    const ground = new Mesh(
      new PlaneGeometry(LENGTH, LENGTH).rotateX(-Math.PI / 2),
      this.#surface.createMaterial(),
    );
    ground.receiveShadow = true;
    this.object3D.add(ground);

    this.object3D.add(this.#createPosts(halfWidth));

    // Lines every 10 m give a sense of speed.
    const grid = new GridHelper(LENGTH, LENGTH / 10, '#000000', '#000000');
    grid.material.transparent = true;
    grid.material.opacity = 0.2;
    grid.position.y = 0.03;
    this.object3D.add(grid);
  }

  /** They are only drawn: a car goes through them. */
  #createPosts(halfWidth) {
    const rows = Math.floor(LENGTH / POST_SPACING);
    const lines = this.#lanes.length - 1;
    const posts = new InstancedMesh(
      new CylinderGeometry(0.07, 0.07, 1.1, 6).translate(0, 0.55, 0),
      new MeshStandardMaterial({ color: '#f2efe4' }),
      rows * lines,
    );
    const place = new Matrix4();
    for (let i = 0; i < rows * lines; i += 1) {
      const x = ((i % lines) + 1) * LANE_WIDTH - halfWidth;
      const z = Math.floor(i / lines) * POST_SPACING - LENGTH / 2;
      posts.setMatrixAt(i, place.makeTranslation(x, 0, z));
    }
    return posts;
  }

  addWear(position, amount) {
    this.#surface.addWear(position, amount);
  }

  update(dt) {
    super.update(dt);
    this.#surface.update(dt);
  }

  heightAt() {
    return 0;
  }

  surfaceAt({ x, z }) {
    const inPuddle = PUDDLES.some(
      (puddle) => Math.hypot(x - puddle.x, z - puddle.z) < puddle.radius,
    );
    if (inPuddle) return SURFACES.water;

    const lane = Math.floor(x / LANE_WIDTH + this.#lanes.length / 2);
    return this.#lanes[clamp(lane, 0, this.#lanes.length - 1)];
  }
}
