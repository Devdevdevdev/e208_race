import { DirectionalLight, OrthographicCamera, Vector3 } from 'three';
import { CASCADES, SHADOW_DEPTH, SHADOW_PIXELS } from '@/rendering/shaderChunks.js';

/** How far ahead of the camera the middle of each map is, as a share of its side. */
const AHEAD = [0.42, 0.36, 0.34, 0.33];
/** Each map is drawn again every so many frames. Far away, movements are small. */
const PERIODS = [1, 2, 3, 6];
const TURNS = [0, 1, 2, 4];
/** Lifts the shadows off what casts them, or it would have stripes: metres along the surface. */
const OFFSETS = [0.02, 0.05, 0.12, 0.28];
const BIAS = -0.05 / SHADOW_DEPTH;
/** Shadows follow the sun in small steps (radians): turning all the time would make them shimmer. */
const STEP = 0.0008;

/** Metres of blur for each metre of height, in full sun and under a cloudy sky. */
const SHARP = 0.016;
const SOFT = 0.12;

/**
 * Shadows of the sun, from close to the camera to 200 m away. Each map covers a larger area than the one
 * before. The first light of a scene is its sun, and has the first map. The
 * others have no light, and only bring their maps.
 */
export class CascadedShadows {
  #lights;
  #direction = new Vector3();
  #right = new Vector3();
  #up = new Vector3();
  #center = new Vector3();
  #frame = 0;

  /** `count`: how often the maps are drawn, for slower computers. */
  constructor(root, sun, { isLight = false } = {}) {
    this.#lights = CASCADES.map((side, i) => {
      const light = i === 0 ? sun : new DirectionalLight('#ffffff', 0);
      light.castShadow = true;
      const { shadow } = light;
      shadow.mapSize.setScalar(SHADOW_PIXELS[i]);
      const half = side / 2;
      shadow.camera = new OrthographicCamera(-half, half, half, -half, 1, 1 + SHADOW_DEPTH);
      shadow.normalBias = OFFSETS[i];
      shadow.bias = BIAS;
      shadow.autoUpdate = false;
      shadow.needsUpdate = true;
      if (i > 0) root.add(light);
      root.add(light.target);
      return light;
    });
    this.periods = isLight ? PERIODS.map((period) => period * 2) : PERIODS;
  }

  /** The maps and their matrices, for what is not a material of Three.js. */
  get shadows() {
    return this.#lights.map(({ shadow }) => shadow);
  }

  /** Metres of blur for each metre of height. */
  get spread() {
    return this.#lights[0].shadow.radius;
  }

  /** Call before drawing. `atmosphere` has the light. */
  update(camera, { lightDirection, sunlight, sky }) {
    const [sun] = this.#lights;
    sun.color.copy(sunlight);
    sun.intensity = 1;
    const hasTurned = this.#direction.angleTo(lightDirection) > STEP;
    // From one side of the sky to the other, when the moon takes over.
    const hasJumped = this.#direction.angleTo(lightDirection) > 0.1;
    if (hasTurned || this.#frame === 0) this.#direction.copy(lightDirection);
    this.#right.set(0, 1, 0).cross(this.#direction).normalize();
    this.#up.crossVectors(this.#direction, this.#right);

    camera.getWorldDirection(this.#center).setY(0).normalize();
    const { x: aheadX, z: aheadZ } = this.#center;
    this.#lights.forEach((light, i) => {
      light.shadow.radius = SHARP + (SOFT - SHARP) * sky.uOvercast.value;
      const isDue = this.#frame % this.periods[i] === TURNS[i] % this.periods[i];
      if (!isDue && !hasJumped && this.#frame > 0) return;
      const side = CASCADES[i];
      const center = light.target.position.set(
        camera.position.x + aheadX * side * AHEAD[i],
        0,
        camera.position.z + aheadZ * side * AHEAD[i],
      );
      // Moving by whole pixels of the map keeps the edges of the shadows still.
      const pixel = side / SHADOW_PIXELS[i];
      for (const axis of [this.#right, this.#up]) {
        const along = center.dot(axis);
        center.addScaledVector(axis, Math.round(along / pixel) * pixel - along);
      }
      light.position.copy(center).addScaledVector(this.#direction, SHADOW_DEPTH * 0.6);
      light.shadow.needsUpdate = true;
    });
    this.#frame += 1;
  }
}
