import { PCFShadowMap, WebGLRenderer } from 'three';
import { System } from '@/core/System.js';
import { ForestSystem } from '@/environment/ForestSystem.js';
import { AdaptiveResolution } from '@/rendering/AdaptiveResolution.js';
import { CascadedShadows } from '@/rendering/CascadedShadows.js';
import { PostProcess } from '@/rendering/PostProcess.js';
import { installShaderChunks } from '@/rendering/shaderChunks.js';
import { FEWER_PIXELS, MAX_DRAWN_PIXELS, MAX_PIXEL_RATIO, MAX_PIXELS } from '@/utils/constants.js';

/**
 * Draws the scene to the canvas with WebGL. A scene with an `atmosphere` gets its sun, shadows and sky, and
 * goes through the PostProcess. The others are only a background for menus. The order of the layers
 * is set by LAYERS in utils/constants.js.
 */
export class RenderSystem extends System {
  #width = 0;
  #height = 0;
  #pixelRatio = 0;
  #resolution = new AdaptiveResolution();
  #postProcess = null;
  #shadows = null;
  #scene = null;

  /** Draws the forest of the current stage, or null if it has none. */
  forest = null;

  init(game) {
    super.init(game);
    installShaderChunks();
    // What is drawn right to the canvas fills it: the PostProcess smooths the edges.
    this.renderer = new WebGLRenderer({ canvas: game.canvas, antialias: false });
    // Each frame has several passes: count them all in the statistics.
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
  }

  render(alpha, scene) {
    this.#resolution.update(performance.now() / 1000);
    this.#resize();
    if (this.#width === 0 || this.#height === 0) return;

    const { camera } = scene;
    const aspect = this.#width / this.#height;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }

    this.#prepareScene(scene);
    this.renderer.info.reset();
    this.forest?.update(camera, scene.drawnTime);
    if (!scene.atmosphere) {
      this.renderer.render(scene.root, camera);
      return;
    }
    scene.atmosphere.apply(scene.drawnTime);
    scene.sky.prepare(this.renderer);
    this.#shadows.update(camera, scene.atmosphere);
    this.#postProcess.scale = this.#getScale();
    this.#postProcess.render(this.renderer, scene, this.#shadows);
  }

  /** Gets what a scene needs ready when it opens, such as its forest, and frees it afterwards. */
  #prepareScene(scene) {
    if (scene === this.#scene) return;
    this.#scene = scene;
    this.#resolution.restart();
    this.#postProcess?.free();
    this.#postProcess = null;
    this.#shadows = null;
    this.forest?.dispose();
    this.forest = null;
    if (scene.atmosphere) {
      const quality = this.game.settings.get('lighting');
      scene.atmosphere.apply(scene.drawnTime);
      scene.sky.prepare(this.renderer);
      this.#shadows = new CascadedShadows(scene.root, scene.sun, { isLight: quality === 'light' });
      this.#postProcess = new PostProcess(quality);
    }
    this.forest = scene.track?.scenery
      ? new ForestSystem(this.renderer, scene, this.game.settings.get('forest'))
      : null;
    scene.prepareGraphics(this.renderer);
  }

  /** Size of what is drawn in a frame, compared to that of the canvas. */
  #getScale() {
    const { width, height } = this.game.canvas;
    const most = Math.min(MAX_DRAWN_PIXELS / (width * height), 1);
    return Math.sqrt(most * this.#resolution.share);
  }

  /** Matches the drawing buffer to the canvas's size on the page. */
  #resize() {
    const { clientWidth: width, clientHeight: height } = this.game.canvas;
    const most = this.#resolution.isLow ? FEWER_PIXELS : MAX_PIXELS;
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      MAX_PIXEL_RATIO,
      Math.sqrt(most / Math.max(width * height, 1)),
    );
    // Resizing clears the canvas and reallocates buffers, so only do it on a real change.
    if (width === this.#width && height === this.#height && pixelRatio === this.#pixelRatio) return;

    this.#width = width;
    this.#height = height;
    this.#pixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio);
    // false: CSS controls the size on the page.
    this.renderer.setSize(width, height, false);
  }
}
