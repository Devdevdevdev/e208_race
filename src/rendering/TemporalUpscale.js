import { HalfFloatType, LinearFilter, Vector2, WebGLRenderTarget } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { createScreenMaterial } from '@/rendering/MaterialManager.js';
import SHARPEN from '@/shaders/sharpen.glsl';
import TEMPORAL from '@/shaders/temporal.glsl';

/** Different offsets for each pixel of the screen inside a pixel of the small picture, and the most there are. */
const OFFSETS_PER_PIXEL = 8;
const MAX_OFFSETS = 48;
const SHARPNESS = 0.14;

/** Numbers from 0 to 1 that fill the space between them evenly. */
function halton(index, base) {
  let result = 0;
  let share = 1;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    share /= base;
    result += share * (i % base);
  }
  return result;
}

/**
 * Makes the picture for a large screen out of smaller ones. Each frame is drawn from a place that is a
 * fraction of a pixel to the side: together, the last ones have the details of a picture of the full size,
 * with smooth edges. It costs much less than drawing all of the pixels each time.
 */
export class TemporalUpscale {
  #targets = [];
  #size = new Vector2();
  #frame = 0;
  #isNew = true;
  #offset = new Vector2();

  #buildQuad = new FullScreenQuad(
    createScreenMaterial(TEMPORAL, {
      tPicture: null,
      tHistory: null,
      tMotion: null,
      uSize: this.#size,
      uScreen: new Vector2(),
      uOffset: this.#offset,
      uMoveScale: 0,
      uIsNew: 1,
    }),
  );
  #sharpenQuad = new FullScreenQuad(
    createScreenMaterial(SHARPEN, { tPicture: null, uSharpness: SHARPNESS, uGrain: 0, uTime: 0 }),
  );

  /** Sizes in pixels: [width, height] of what is drawn, and of the screen. */
  setSize([width, height], [screenWidth, screenHeight]) {
    this.#size.set(width, height);
    const { uScreen } = this.#buildQuad.material.uniforms;
    if (this.#targets.length > 0 && uScreen.value.equals({ x: screenWidth, y: screenHeight }))
      return;
    this.free();
    uScreen.value.set(screenWidth, screenHeight);
    this.#targets = [0, 1].map(
      () =>
        new WebGLRenderTarget(screenWidth, screenHeight, {
          type: HalfFloatType,
          minFilter: LinearFilter,
          depthBuffer: false,
        }),
    );
  }

  /** Number of the picture: patterns of dots should be different in each. */
  get frame() {
    return this.#frame;
  }

  /** Moves what the camera sees by a part of a pixel. Call the function that it returns after drawing. */
  shift(camera) {
    const { x: width, y: height } = this.#size;
    const { x: screenWidth } = this.#buildQuad.material.uniforms.uScreen.value;
    const count = Math.min(Math.ceil(OFFSETS_PER_PIXEL * (screenWidth / width) ** 2), MAX_OFFSETS);
    this.#frame += 1;
    const index = (this.#frame % count) + 1;
    this.#offset.set(halton(index, 2) - 0.5, halton(index, 3) - 0.5);
    const { elements } = camera.projectionMatrix;
    const [x, y] = [elements[8], elements[9]];
    elements[8] -= (2 * this.#offset.x) / width;
    elements[9] -= (2 * this.#offset.y) / height;
    return () => {
      elements[8] = x;
      elements[9] = y;
    };
  }

  /**
   * Draws to the screen.
   * - picture, motion: textures; moveScale: how long the movements are in `motion`, or null if the
   *   camera is suddenly somewhere else
   * - grain, time: of the film
   */
  render(renderer, { picture, motion, moveScale, grain, time }) {
    const [target, history] = this.#targets;
    const { uniforms } = this.#buildQuad.material;
    uniforms.tPicture.value = picture;
    uniforms.tHistory.value = history.texture;
    uniforms.tMotion.value = motion;
    uniforms.uMoveScale.value = moveScale ?? 0;
    uniforms.uIsNew.value = this.#isNew || moveScale === null ? 1 : 0;
    renderer.setRenderTarget(target);
    this.#buildQuad.render(renderer);
    this.#isNew = false;
    this.#targets.reverse();

    const sharpen = this.#sharpenQuad.material.uniforms;
    sharpen.tPicture.value = target.texture;
    sharpen.uGrain.value = grain;
    sharpen.uTime.value = time;
    renderer.setRenderTarget(null);
    this.#sharpenQuad.render(renderer);
  }

  free() {
    for (const target of this.#targets) target.dispose();
    this.#targets = [];
    this.#isNew = true;
  }
}
