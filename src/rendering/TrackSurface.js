import {
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RGFormat,
  Vector2,
  Vector4,
} from 'three';
import { extendMaterial } from '@/rendering/MaterialManager.js';
import { READ_SKY } from '@/rendering/SkyPicture.js';
import SHADER from '@/shaders/trackSurface.glsl';
import { DETAIL_REPEATS, getDetailTexture } from '@/tracks/surfaceTextures.js';

/** In the order of the channels of the mask. Grass is what is left. */
const TYPES = ['asphalt', 'dirt', 'gravel', 'mud', 'grass'];
/** How much water stays on each surface, and how much snow, from 0 to 1. Cars clear it from the road. */
const COVERS = {
  asphalt: [0.95, 0.42],
  dirt: [0.95, 0.5],
  gravel: [0.7, 0.55],
  mud: [1, 0.4],
  grass: [0.25, 0.95],
};

/** Most pixels on a side of the mask and of the wear map, and metres for each pixel if there is room. */
const MASK = { pixels: 2048, detail: 0.2 };
const WEAR = { pixels: 1024, detail: 0.35 };
/** Ground around the zones that the maps cover too (m). */
const MARGIN = 4;
/** Seconds between two updates of the wear map. */
const WEAR_INTERVAL = 0.7;

/** The picture of the sky of the stage on screen, for what reflects it. */
export const SKY = { value: null };
export const setReflectedSky = (texture) => {
  SKY.value = texture;
};

/**
 * What the ground of a track looks like: one material for all of its surfaces, which blend into each other.
 * Cars leave a darker line where they drive.
 *
 * `zones` are { type, points } in world coordinates, the last ones over the first ones, on a ground
 * of type `ground`. `palette` has the surfaces, see tracks/surfaces.js.
 */
export class TrackSurface {
  #uniforms;
  #area;
  #wear;
  #hasNewWear = false;
  #wait = 0;

  constructor({ ground, zones, palette }) {
    const xs = zones.flatMap(({ points }) => points.map(({ x }) => x));
    const zs = zones.flatMap(({ points }) => points.map(({ z }) => z));
    const [left, back] = [Math.min(...xs) - MARGIN, Math.min(...zs) - MARGIN];
    const width = Math.max(...xs) + MARGIN - left;
    const length = Math.max(...zs) + MARGIN - back;
    this.#area = { left, back, width, length };

    this.#wear = this.#createWear(zones);
    this.#uniforms = {
      uMask: { value: this.#createMask(ground, zones) },
      uWear: { value: this.#wear },
      uDetail: { value: getDetailTexture(TYPES) },
      uArea: { value: new Vector4(left, back, 1 / width, 1 / length) },
      uColors: { value: TYPES.map((type) => new Color(palette[type].color)) },
      uRepeats: { value: TYPES.map((type) => DETAIL_REPEATS[type]) },
      uCovers: { value: TYPES.map((type) => new Vector2(...COVERS[type])) },
      uWaterColor: { value: new Color(palette.water.color) },
      uSky: SKY,
      uMarbles: { value: 0 },
    };
  }

  /**
   * `options` are those of a MeshStandardMaterial. With `only`, it is all of that type of surface: the edges
   * of the shape are then those of the road.
   */
  createMaterial(options = {}, only = null) {
    const define = only ? `#define ONLY ${TYPES.indexOf(only)}\n` : '';
    return extendMaterial(new MeshStandardMaterial(options), {
      name: `track-surface${only ?? ''}`,
      uniforms: this.#uniforms,
      fragment: {
        functions: `${define}${READ_SKY}\n${SHADER}`,
        parts: {
          '#include <map_fragment>': /* glsl */ `
            vec3 groundPlace = vAirRay + cameraPosition;
            vec3 groundNormal = inverseTransformDirection(normalize(vNormal), viewMatrix);
            Ground ground = readGround(groundPlace, groundNormal);
            diffuseColor.rgb *= ground.color;`,
          '#include <roughnessmap_fragment>': 'float roughnessFactor = ground.roughness;',
          '#include <normal_fragment_maps>': /* glsl */ `
            float relief = 1.0 - smoothstep(8.0, 45.0, length(vAirRay));
            if (relief > 0.0) normal = bump(normal, -vViewPosition, ground.height, relief);`,
          '#include <opaque_fragment>': /* glsl */ `
            outgoingLight = addWater(outgoingLight, ground, vAirRay, groundPlace.xz);
            #include <opaque_fragment>`,
        },
      },
    });
  }

  /** A wheel went over a place. `amount` is from 0 to 1. */
  addWear({ x, z }, amount) {
    const { left, back, width, length } = this.#area;
    const { data, width: columns, height: rows } = this.#wear.image;
    const column = Math.floor(((x - left) / width) * columns);
    const row = Math.floor(((z - back) / length) * rows);
    if (column < 0 || row < 0 || column >= columns || row >= rows) return;
    const i = (row * columns + column) * 2;
    // Less and less, so that it doesn't reach its limit after a few laps.
    data[i] += Math.round((255 - data[i]) * amount);
    this.#hasNewWear = true;
  }

  /** How much rubber lies there, from 0 to 1. */
  getWear({ x, z }) {
    const { left, back, width, length } = this.#area;
    const { data, width: columns, height: rows } = this.#wear.image;
    const column = Math.floor(((x - left) / width) * columns);
    const row = Math.floor(((z - back) / length) * rows);
    if (column < 0 || row < 0 || column >= columns || row >= rows) return 0;
    return data[(row * columns + column) * 2] / 255;
  }

  /** Bits of rubber that the tyres leave next to the line, from 0 to 1. */
  set marbles(value) {
    this.#uniforms.uMarbles.value = value;
  }

  update(dt) {
    this.#wait -= dt;
    if (this.#wait > 0 || !this.#hasNewWear) return;
    this.#wait = WEAR_INTERVAL;
    this.#hasNewWear = false;
    this.#wear.needsUpdate = true;
  }

  dispose() {
    this.#uniforms.uMask.value.dispose();
    this.#wear.dispose();
  }

  /** Draws all the zones, and gives back one byte per pixel. `getLevel` is their brightness, or null. */
  #draw({ pixels, detail }, base, zones, getLevel) {
    const { left, back, width, length } = this.#area;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(Math.ceil(width / detail), pixels);
    canvas.height = Math.min(Math.ceil(length / detail), pixels);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = base ? '#ffffff' : '#000000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(canvas.width / width, canvas.height / length);
    context.translate(-left, -back);
    for (const { type, points } of zones) {
      const level = getLevel(type);
      if (level === null) continue;
      context.fillStyle = level ? '#ffffff' : '#000000';
      context.beginPath();
      for (const { x, z } of points) context.lineTo(x, z);
      context.fill();
    }
    return context.getImageData(0, 0, canvas.width, canvas.height);
  }

  #createMask(ground, zones) {
    let mask = null;
    TYPES.slice(0, 4).forEach((channel, offset) => {
      // Water lies on what is under it.
      const { data, width, height } = this.#draw(MASK, channel === ground, zones, (type) =>
        type === 'water' ? null : type === channel,
      );
      mask ??= { data: new Uint8Array(width * height * 4), width, height };
      for (let i = 0; i < width * height; i += 1) mask.data[i * 4 + offset] = data[i * 4];
    });
    const texture = new DataTexture(mask.data, mask.width, mask.height);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  }

  /** Two channels: wear, and water. */
  #createWear(zones) {
    const { data, width, height } = this.#draw(WEAR, false, zones, (type) => type === 'water');
    const values = new Uint8Array(width * height * 2);
    for (let i = 0; i < width * height; i += 1) values[i * 2 + 1] = data[i * 4];
    const texture = new DataTexture(values, width, height, RGFormat);
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    return texture;
  }
}
