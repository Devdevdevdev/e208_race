import { Vector3 } from 'three';
import { Entity } from '@/core/Entity.js';
import { FallenTree } from '@/entities/FallenTree.js';
import { CircuitLayout } from '@/tracks/CircuitLayout.js';
import { jumpHeight, JUMP_SHOULDER } from '@/tracks/jumps.js';
import { BUSH_RADIUS, createScenery } from '@/tracks/scenery.js';
import { getSurfaces, setWetness } from '@/tracks/surfaces.js';
import { DEFAULT_THEME, THEMES } from '@/tracks/themes.js';
import { DEFAULT_GROUND, toHeading, toMap, toWorld } from '@/tracks/trackFormat.js';
import { TrackModel } from '@/tracks/TrackModel.js';
import { pointInPolygon } from '@/utils/geometry.js';
import { applySeason, getSeason } from '@/environment/seasons.js';
import { lerp, smoothstep } from '@/utils/math.js';
import { SpatialGrid } from '@/utils/SpatialGrid.js';

const toVector = (point) => {
  const { x, z } = toWorld(point);
  return new Vector3(x, 0, z);
};

/** How worn the racing line is at the start of a race, and the step used to draw it (m). */
const LINE_WEAR = 0.2;
const LINE_STEP = 0.2;

/** Grip that the rubber on the line of a circuit adds, and that bits of it next to the line take away. */
const LINE_GRIP = 0.03;
const MARBLES_LOSS = 0.09;
/** How much sooner the line dries than the rest. */
const DRY_LINE = 0.75;

/** Temperature of the air for each weather, and how much colder the night is (°C). */
const TEMPERATURES = { clear: 21, fog: 11, rain: 13, snow: -3 };
const COLDER_AT_NIGHT = 8;

const getTemperature = ({ weather, timeOfDay }) =>
  (TEMPERATURES[weather] ?? TEMPERATURES.clear) - (timeOfDay === 'night' ? COLDER_AT_NIGHT : 0);

/**
 * A track in the world, made from a definition (see tracks/README.md). Everything it exposes is in
 * world coordinates.
 */
export class Track extends Entity {
  #model;
  #ground;
  #zones;
  #jumps;
  /** The surfaces when dry and in the rain, once the weather changes. */
  #extremes = null;
  #obstacleGrid = new SpatialGrid(8);
  #bushGrid = new SpatialGrid(8);
  #marbles = 0;

  /** Trees that fell since the start: [{ position, direction }]. */
  fallen = [];

  constructor(definition) {
    super();
    const { startLine, checkpoints, boundaries, centerline, objects, surfaces } = definition;

    this.name = definition.name;
    this.lapCount = definition.lapCount;
    this.weather = definition.weather;
    /** Water on the road, from 0 to 1. */
    this.water = definition.weather === 'rain' ? 1 : 0;
    /** °C, which matters to the tyres. */
    this.airTemperature = getTemperature(definition);
    this.timeOfDay = definition.timeOfDay;
    this.isDark = definition.timeOfDay === 'night' || definition.timeOfDay === 'dusk';
    /** For the stands and the lights of a circuit, see CircuitModel.update(). */
    this.show = { excitement: 0, isDark: this.isDark, position: { x: 0, z: 0 } };

    /** Where the race starts, and which way cars face. */
    this.start = { position: toVector(startLine), heading: toHeading(startLine.angle) };
    /** To drive through in order: { position, radius }. */
    this.checkpoints = checkpoints.map((point) => ({
      position: toVector(point),
      radius: point.radius,
    }));
    /** Line for the AI to follow, joined end to start: { position, width }. */
    this.centerline = centerline.map((point) => ({
      position: toVector(point),
      width: point.width,
    }));
    /** Outline of the area where cars are allowed. */
    this.boundaries = boundaries.map(toVector);

    /** Pits, banked corners and walls, or null for a road in the forest. */
    this.circuit = definition.type === 'circuit' ? new CircuitLayout(definition) : null;

    const theme = THEMES[definition.theme ?? DEFAULT_THEME];
    /** From 0 (spring) to 3 (winter), see environment/seasons.js. */
    this.season = getSeason(definition, theme);
    /** Kind of forest, from tracks/themes.js, in this season. */
    this.theme = applySeason(theme, this.season);
    /** Of the leaves that fly around when something is hit. */
    this.leafColors = [this.theme.bush, this.theme.bush, ...this.theme.leaves.colors];
    /** What the ground is like in this weather. */
    this.surfaces = getSurfaces(this);
    this.#ground = this.surfaces[definition.ground ?? DEFAULT_GROUND];
    // Later zones cover earlier ones, so the last one is looked up first.
    this.#zones = surfaces
      .map(({ type, polygon }) => ({
        surface: this.surfaces[type],
        polygon,
        left: Math.min(...polygon.map(({ x }) => x)),
        right: Math.max(...polygon.map(({ x }) => x)),
        bottom: Math.min(...polygon.map(({ y }) => y)),
        top: Math.max(...polygon.map(({ y }) => y)),
      }))
      .reverse();

    this.#jumps = (definition.jumps ?? []).map((jump) => {
      const heading = toHeading(jump.angle);
      return {
        ...jump,
        position: toVector(jump),
        heading,
        sin: Math.sin(heading),
        cos: Math.cos(heading),
        reach: Math.hypot(jump.length / 2, jump.width / 2 + JUMP_SHOULDER),
      };
    });

    /** Trees and everything else that the ForestSystem draws. */
    this.scenery = createScenery(definition, this.theme, this.season);
    if (this.circuit) this.scenery.canGrow = (x, z) => this.circuit.isWild(x, z);
    const items = new Map(this.scenery.items.map((item) => [item.source, item]));
    /** Solid things: { type, position, radius, destructible, item }, with their scenery item. */
    this.obstacles = objects
      .filter(({ radius }) => radius !== undefined)
      .map((object) => ({
        type: object.type,
        position: toVector(object),
        radius: object.radius,
        destructible: object.destructible ?? false,
        item: items.get(object),
      }));
    for (const obstacle of this.obstacles) {
      const { x, z } = obstacle.position;
      this.#obstacleGrid.add({ x, y: z, obstacle });
    }

    // Cars drive through bushes, but not without a trace.
    for (const decoration of definition.decorations) {
      if (decoration.type !== 'bush') continue;
      const position = toVector(decoration);
      const radius = BUSH_RADIUS * (decoration.scale ?? 1);
      this.#bushGrid.add({ x: position.x, y: position.z, bush: { position, radius } });
    }

    this.#model = new TrackModel(definition, this);
    this.object3D.add(this.#model.root);
  }

  /** The surface under a point of the world. */
  surfaceAt(position) {
    const point = toMap(position);
    const { x, y } = point;
    const zone = this.#zones.find(
      ({ polygon, left, right, bottom, top }) =>
        x >= left && x <= right && y >= bottom && y <= top && pointInPolygon(point, polygon),
    );
    return zone?.surface ?? this.#ground;
  }

  /** How wet the ground is, from 0 to 1, for weather that changes during the race. */
  set wetness(value) {
    this.water = value;
    this.#extremes ??= {
      dry: getSurfaces({ weather: 'clear', theme: this.theme }),
      rain: getSurfaces({ weather: 'rain', theme: this.theme }),
    };
    setWetness(this.surfaces, this.#extremes, value);
  }

  /** Bumps to take off from: { position, heading, length, width, height }. */
  get jumps() {
    return this.#jumps;
  }

  /** Height of the ground where trees and grass grow: not the same as the road, on bridges and in tunnels. */
  groundAt(x, z) {
    return this.circuit?.hasRelief ? this.circuit.groundAt(x, z) : 0;
  }

  /** Height of what cars drive on. It is flat, except for jumps, banked corners and hills on circuits. */
  heightAt({ x, z }) {
    let height = this.circuit?.heightAt({ x, z }) ?? 0;
    for (const jump of this.#jumps) {
      const dx = x - jump.position.x;
      const dz = z - jump.position.z;
      if (Math.abs(dx) > jump.reach || Math.abs(dz) > jump.reach) continue;
      const along = dx * jump.sin + dz * jump.cos;
      const across = dx * jump.cos - dz * jump.sin;
      height = Math.max(height, jumpHeight(jump, along, across));
    }
    return height;
  }

  /** Obstacles still standing around a point, including some a little further than `radius`. */
  *obstaclesNear({ x, z }, radius) {
    for (const { obstacle } of this.#obstacleGrid.near({ x, y: z }, radius + 2)) {
      if (!obstacle.fallen) yield obstacle;
    }
  }

  /** Bushes around a point, { position, radius }, including some a little further than `radius`. */
  *bushesNear({ x, z }, radius) {
    for (const { bush } of this.#bushGrid.near({ x, y: z }, radius + 1.5)) yield bush;
  }

  /** A wheel went over a place: `amount` is how much it wore the ground, from 0 to 1. */
  addWear(position, amount) {
    this.#model.surface.addWear(position, amount);
  }

  /** Others drove here before: their RacingLine shows a little from the start. */
  wearLine(line) {
    const { spacing, count, sides } = line;
    const place = new Vector3();
    for (let i = 0; i < count; i += 1) {
      for (let along = 0; along < spacing; along += LINE_STEP) {
        const side = lerp(sides[i], sides[(i + 1) % count], along / spacing);
        for (const wheel of [-0.75, 0.75]) {
          const spread = (Math.random() - 0.5) * 0.7;
          this.addWear(line.placeAt(i * spacing + along, side + wheel + spread, place), LINE_WEAR);
        }
      }
    }
  }

  update(dt) {
    super.update(dt);
    this.#model.surface.update(dt);
    this.#model.circuit?.update(dt, this.show);
  }

  /** How much rubber the cars left at a place, from 0 to 1. */
  getWear(position) {
    return this.#model.surface.getWear(position);
  }

  /**
   * What the road of a circuit does to tyres at a place: { rubber, water }. The line has more grip when dry,
   * and less in the rain; next to it, there are bits of rubber. The cars also dry their line first.
   */
  getAsphalt(position) {
    const line = Math.min(this.getWear(position) * 1.6, 1);
    const isUnderRoof = this.circuit?.tunnelAt(position);
    const water = isUnderRoof ? 0 : this.water * (1 - DRY_LINE * line * (1 - this.water));
    const rubber =
      1 + LINE_GRIP * line * (1 - 2.4 * water) - MARBLES_LOSS * this.getMarbles(position);
    return { rubber, water };
  }

  /** Bits of rubber at a place, from 0 to 1. */
  getMarbles(position) {
    const line = Math.min(this.getWear(position) * 1.6, 1);
    return this.#marbles * (1 - smoothstep(line, 0.05, 0.4));
  }

  /** Bits of rubber next to the line, from 0 to 1. */
  get marbles() {
    return this.#marbles;
  }

  set marbles(value) {
    this.#marbles = value;
    this.#model.surface.marbles = value;
  }

  /** Makes a tree fall in a direction. It is not an obstacle any more. */
  knockDown(obstacle, direction) {
    const { item } = obstacle;
    obstacle.fallen = true;
    this.scenery.removed.push(item);
    this.fallen.push({ position: obstacle.position, direction });
    this.scene.add(new FallenTree({ item, look: this.scenery.look, direction }));
  }

  /** Shows the limits, checkpoints, racing line and solid objects. Used by debug mode. */
  set debug(visible) {
    this.#model.debug = visible;
  }
}
