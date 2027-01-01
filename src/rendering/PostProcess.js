import {
  Color,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { AIR, AIR_SHADER, setAir } from '@/rendering/air.js';
import { Bloom } from '@/rendering/Bloom.js';
import { ColorGrade } from '@/rendering/ColorGrade.js';
import { createScreenMaterial } from '@/rendering/MaterialManager.js';
import { TemporalUpscale } from '@/rendering/TemporalUpscale.js';
import FOCUS from '@/shaders/depthOfField.glsl';
import MOTION from '@/shaders/motion.glsl';
import FINAL from '@/shaders/postProcess.glsl';
import FINAL_VERTEX from '@/shaders/postProcessVertex.glsl';
import FOG from '@/shaders/volumetricFog.glsl';

/** Smooths the edges of what is drawn, as the browser does for the canvas. */
const SAMPLES = 4;

/** The blur is what a camera would catch with its shutter open for this long (s). */
const SHUTTER = 1 / 80;
/** The camera is somewhere else, and did not move there, when it goes faster than this (m/s). */
const MAX_CAMERA_SPEED = 150;
/** While a replay is stopped: length of a frame (s), and share of the movement of the camera that is blurred. */
const STILL_FRAME = 1 / 60;
const STILL_BLUR = 0.01;

/** Cars don't blur like the ground does. Only the closest ones are looked at, up to a distance (m). */
const MAX_CARS = 8;
const CAR_REACH = 70;
/** From places relative to a car to those in the box around it, from -1 to 1. The box starts just above the ground. */
function setCarBox(matrix, { width, height, length }) {
  const half = [width / 2 + 0.12, height / 2 + 0.05, length / 2 + 0.15];
  matrix.makeScale(...half.map((side) => 1 / side));
  return matrix.multiply(new Matrix4().makeTranslation(0, -height / 2 - 0.09, 0));
}

/** Brightness of the picture, before the curve of the film. */
const EXPOSURE = 1.12;
/** Steps along each ray for the light in the air, in full quality and in light quality. */
const FOG_STEPS = { full: 20, light: 9 };
/** Share of them that is enough when several frames are put together. */
const TEMPORAL_STEPS = 0.5;
/** Patterns of dots move by this much in each frame, and start again after a while. */
const DOTS_STEP = 5.588238;
const DOTS_FRAMES = 64;
/** How visible the beams of light are, compared to reality. */
const BEAMS = 2.4;
const BLOOM = 0.16;
/** Grain by day, and added at night, when a camera is more sensitive. */
const GRAIN = [0.018, 0.03];

/** What a scene without `screen` looks like: nothing moves but what is in it. */
const STILL = { speed: 0, aberration: 0, vignette: 0.22, drops: 0, focus: null, cars: [] };

/**
 * From the light of the scene to the picture on the screen. The scene is drawn to a texture first, in
 * which colors can be much brighter than white. Then come:
 * - motion: how far each pixel moved since the last picture, from its depth and the movement of the
 *   camera. The final pass blurs it in that direction, whatever the frame rate
 * - light in the air: beams between the trees, see shaders/volumetricFog.glsl
 * - bloom, and depth of field if the scene has a focus
 * - the final pass, which adds it all up: see shaders/postProcess.glsl
 *
 * When `scale` is less than 1, the picture is smaller than the screen, and the TemporalUpscale puts the last
 * ones together.
 *
 * Their strength comes from the scene: its `atmosphere` and its `screen`, see effects/ScreenEffects.js.
 */
export class PostProcess {
  #picture = null;
  #motion = null;
  #air = null;
  #focus = null;
  /** The finished picture before it is made larger, or null if it goes right to the screen. */
  #film = null;
  #upscale = new TemporalUpscale();
  #fogSteps;
  /** From the lengths in #motion to movements since the last frame, or null after a cut. */
  #moveScale = null;
  #size = new Vector2();
  #bloom = new Bloom();
  #grade = new ColorGrade();

  #motionQuad = new FullScreenQuad(
    createScreenMaterial(
      MOTION,
      {
        tDepth: null,
        uToWorld: new Matrix4(),
        uToPrevious: new Matrix4(),
        uScale: 0,
        uCarCount: 0,
        uToCar: Array.from({ length: MAX_CARS }, () => new Matrix4()),
        uCarBefore: Array.from({ length: MAX_CARS }, () => new Matrix4()),
      },
      { defines: { MAX_CARS } },
    ),
  );
  #fogQuad;
  #focusQuad = new FullScreenQuad(
    createScreenMaterial(FOCUS, {
      tPicture: null,
      tDepth: null,
      uSize: new Vector2(),
      uRange: new Vector2(),
      uFocus: 1,
      uAperture: 0,
    }),
  );
  #finalQuad = new FullScreenQuad(
    createScreenMaterial(
      FINAL,
      {
        tPicture: null,
        tMotion: null,
        tAir: null,
        tBloom: null,
        tFocus: null,
        tDepth: null,
        tLut: this.#grade.texture,
        uSize: this.#size,
        uSunPlace: new Vector3(),
        uSunColor: new Color(),
        uHasFocus: 0,
        uSpeed: 0,
        uAberration: 0,
        uVignette: 0,
        uBloom: BLOOM,
        uGrain: 0,
        uDrops: 0,
        uTime: 0,
        uDots: 0,
        uLight: 1,
      },
      { vertexShader: FINAL_VERTEX, defines: { EXPOSURE: EXPOSURE.toFixed(3) } },
    ),
  );

  /** What was where in the last frame, or null: { time, view, position, cars }. */
  #last = null;
  #toBox = new Matrix4();

  /** Size of the picture compared to the screen: up to 1. */
  scale = 1;

  /** `quality` is `full` or `light`. */
  constructor(quality = 'full') {
    const material = createScreenMaterial(`${AIR_SHADER}\n${FOG}`, {
      tDepth: null,
      uToWorld: null,
      uEye: new Vector3(),
      uShadows: [],
      uToShadow: [],
      uStrength: BEAMS,
      uSteps: FOG_STEPS[quality],
    });
    this.#fogSteps = FOG_STEPS[quality];
    material.uniforms.air = AIR;
    this.#fogQuad = new FullScreenQuad(material);
  }

  /** `shadows` is the CascadedShadows of the scene. */
  render(renderer, scene, shadows) {
    const { root, camera, atmosphere, drawnTime: time } = scene;
    const screen = scene.screen ?? STILL;
    this.#prepare(renderer);
    const dots = this.#film ? (this.#upscale.frame % DOTS_FRAMES) * DOTS_STEP : 0;
    setAir(6, [dots, 0, 0], 0);
    this.#fogQuad.material.uniforms.uSteps.value = Math.ceil(
      this.#fogSteps * (this.#film ? TEMPORAL_STEPS : 1),
    );
    const unshift = this.#film ? this.#upscale.shift(camera) : null;
    renderer.setRenderTarget(this.#picture);
    renderer.render(root, camera);
    unshift?.();

    this.#measure(scene, screen.cars);
    renderer.setRenderTarget(this.#motion);
    this.#motionQuad.render(renderer);
    this.#drawAir(renderer, camera, shadows);
    this.#bloom.render(renderer, this.#picture);
    if (screen.focus) this.#drawFocus(renderer, camera, screen.focus);

    const { uniforms } = this.#finalQuad.material;
    this.#grade.update(atmosphere.look);
    this.#placeSun(camera, atmosphere);
    uniforms.uHasFocus.value = screen.focus ? 1 : 0;
    uniforms.uSpeed.value = screen.speed;
    uniforms.uAberration.value = screen.aberration;
    uniforms.uVignette.value = screen.vignette;
    uniforms.uDrops.value = screen.drops;
    const grain = GRAIN[0] + GRAIN[1] * (1 - atmosphere.brightness);
    uniforms.uGrain.value = this.#film ? 0 : grain;
    uniforms.uDots.value = dots;
    uniforms.uTime.value = time;
    uniforms.uLight.value = atmosphere.brightness;
    renderer.setRenderTarget(this.#film);
    this.#finalQuad.render(renderer);
    if (!this.#film) return;
    const [picture, motion] = [this.#film.texture, this.#motion.texture];
    this.#upscale.render(renderer, { picture, motion, moveScale: this.#moveScale, grain, time });
  }

  /** Gives the memory of the textures back. They are made again when needed. */
  free() {
    this.#freePictures();
    this.#upscale.free();
  }

  #freePictures() {
    this.#last = null;
    this.#picture?.depthTexture.dispose();
    for (const target of [this.#picture, this.#motion, this.#air, this.#focus, this.#film]) {
      target?.dispose();
    }
    this.#bloom.free();
    this.#picture = null;
    this.#motion = null;
    this.#air = null;
    this.#focus = null;
    this.#film = null;
  }

  /** Makes textures of the size of the picture. */
  #prepare(renderer) {
    renderer.getDrawingBufferSize(this.#size);
    const screen = this.#size.toArray();
    const isSmaller = this.scale < 0.999;
    this.#size.multiplyScalar(this.scale).round();
    const { x: width, y: height } = this.#size;
    if (
      this.#picture?.width === width &&
      this.#picture.height === height &&
      isSmaller === !!this.#film
    ) {
      return;
    }
    const last = this.#last;
    this.#freePictures();
    this.#last = last;

    this.#picture = new WebGLRenderTarget(width, height, {
      samples: isSmaller ? 0 : SAMPLES,
      type: HalfFloatType,
      depthTexture: new DepthTexture(width, height),
    });
    const half = [Math.ceil(width / 2), Math.ceil(height / 2)];
    const options = { type: HalfFloatType, minFilter: LinearFilter, depthBuffer: false };
    // Edges have to be exact to put several pictures together.
    const motionSize = isSmaller ? [width, height] : half;
    this.#motion = new WebGLRenderTarget(...motionSize, options);
    this.#air = new WebGLRenderTarget(...half, options);
    this.#bloom.setSize(width, height);
    if (isSmaller) {
      this.#film = new WebGLRenderTarget(width, height, { depthBuffer: false });
      this.#upscale.setSize([width, height], screen);
    } else this.#upscale.free();

    const { depthTexture, texture } = this.#picture;
    const { uniforms } = this.#finalQuad.material;
    for (const quad of [this.#motionQuad, this.#fogQuad, this.#focusQuad, this.#finalQuad]) {
      quad.material.uniforms.tDepth.value = depthTexture;
    }
    this.#focusQuad.material.uniforms.tPicture.value = texture;
    uniforms.tPicture.value = texture;
    uniforms.tMotion.value = this.#motion.texture;
    uniforms.tAir.value = this.#air.texture;
    uniforms.tBloom.value = this.#bloom.texture;
    uniforms.tFocus.value = null;
  }

  #drawAir(renderer, camera, shadows) {
    const { uniforms } = this.#fogQuad.material;
    uniforms.uToWorld.value = this.#motionQuad.material.uniforms.uToWorld.value;
    uniforms.uEye.value.copy(camera.position);
    uniforms.uShadows.value = shadows.shadows.map(({ map }) => map.depthTexture);
    uniforms.uToShadow.value = shadows.shadows.map(({ matrix }) => matrix);
    renderer.setRenderTarget(this.#air);
    this.#fogQuad.render(renderer);
  }

  #drawFocus(renderer, camera, { distance, aperture }) {
    if (!this.#focus) {
      const { width, height } = this.#air;
      this.#focus = new WebGLRenderTarget(width, height, {
        type: HalfFloatType,
        minFilter: LinearFilter,
        depthBuffer: false,
      });
      this.#finalQuad.material.uniforms.tFocus.value = this.#focus.texture;
    }
    const { uniforms } = this.#focusQuad.material;
    uniforms.uSize.value.set(this.#focus.width, this.#focus.height);
    uniforms.uRange.value.set(camera.near, camera.far);
    uniforms.uFocus.value = distance;
    uniforms.uAperture.value = aperture;
    renderer.setRenderTarget(this.#focus);
    this.#focusQuad.render(renderer);
  }

  /** Where the sun is on the screen. */
  #placeSun(camera, { sky }) {
    const { uSunPlace, uSunColor } = this.#finalQuad.material.uniforms;
    const place = uSunPlace.value.copy(sky.uSun.value).multiplyScalar(500).add(camera.position);
    const isAhead = place.clone().applyMatrix4(camera.matrixWorldInverse).z < 0;
    place.project(camera);
    place.set(place.x * 0.5 + 0.5, place.y * 0.5 + 0.5, isAhead ? 1 : 0);
    uSunColor.value.copy(sky.uDisc.value);
  }

  /** Works out the movements since the last frame. */
  #measure({ camera, drawnTime: time, timeScale, isReplay }, cars) {
    const last = this.#last;
    // Paused: the picture stays as it was. In a replay, the camera still moves.
    if (last && time === last.time && !isReplay) {
      this.#moveScale = 0;
      return;
    }

    const { uniforms } = this.#motionQuad.material;
    const position = camera.position.clone();
    const toCamera = new Matrix4().makeTranslation(position);
    const fromCamera = toCamera.clone().invert();
    const view = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uniforms.uToWorld.value.multiplyMatrices(view, toCamera).invert();

    const isStill = last !== null && time === last.time;
    // In slow motion, as with a fast camera, there is less blur.
    const pace = Math.min(timeScale, 1) || 1;
    const elapsed = isStill ? STILL_FRAME : last ? (time - last.time) / pace : 0;
    const isCut = elapsed <= 0 || position.distanceTo(last.position) > MAX_CAMERA_SPEED * elapsed;
    const scale = isStill ? STILL_BLUR : SHUTTER / elapsed;
    uniforms.uScale.value = isCut ? 0 : scale;
    this.#moveScale = isCut ? null : 1 / scale;
    uniforms.uToPrevious.value.multiplyMatrices(last?.view ?? view, toCamera);

    const places = new Map(cars.map((car) => [car, car.object3D.matrixWorld.clone()]));
    const close = cars
      .filter(({ object3D }) => object3D.visible)
      .map((car) => ({ car, distance: car.object3D.position.distanceTo(position) }))
      .filter(({ distance }) => distance < CAR_REACH)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_CARS);
    uniforms.uCarCount.value = close.length;
    close.forEach(({ car }, i) => {
      const toCar = uniforms.uToCar.value[i].copy(car.object3D.matrixWorld).invert();
      toCar.premultiply(setCarBox(this.#toBox, car.size)).multiply(toCamera);
      const before = uniforms.uCarBefore.value[i].copy(car.object3D.matrixWorld).invert();
      before.premultiply(last?.cars.get(car) ?? car.object3D.matrixWorld);
      before.multiply(toCamera).premultiply(fromCamera);
    });
    this.#last = { time, view, position, cars: places };
  }
}
