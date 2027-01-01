import { HalfFloatType, LinearFilter, Vector2, WebGLRenderTarget } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { createScreenMaterial } from '@/rendering/MaterialManager.js';
import DOWN from '@/shaders/bloomDown.glsl';
import UP from '@/shaders/bloomUp.glsl';

/** Each picture is half the size of the one before. More of them make a wider glow. */
const LEVELS = 6;
/** Share of the glow that comes from the smaller pictures. */
const SPREAD = 0.62;

/** The glow around bright things: lights, the sun, and its reflections. */
export class Bloom {
  #down = [];
  #up = [];
  #downQuad = new FullScreenQuad(
    createScreenMaterial(DOWN, { tPicture: null, uPixel: new Vector2(), uIsFirst: true }),
  );
  #upQuad = new FullScreenQuad(
    createScreenMaterial(UP, {
      tPicture: null,
      tSmaller: null,
      uPixel: new Vector2(),
      uSpread: SPREAD,
    }),
  );

  get texture() {
    return this.#up[0].texture;
  }

  setSize(width, height) {
    this.free();
    for (let i = 1; i <= LEVELS; i += 1) {
      const size = [width, height].map((side) => Math.max(Math.round(side / 2 ** i), 2));
      const options = { type: HalfFloatType, minFilter: LinearFilter, depthBuffer: false };
      this.#down.push(new WebGLRenderTarget(...size, options));
      if (i < LEVELS) this.#up.push(new WebGLRenderTarget(...size, options));
    }
  }

  render(renderer, picture) {
    const down = this.#downQuad.material.uniforms;
    let source = picture;
    this.#down.forEach((target, i) => {
      down.tPicture.value = source.texture;
      down.uPixel.value.set(1 / source.width, 1 / source.height);
      down.uIsFirst.value = i === 0;
      renderer.setRenderTarget(target);
      this.#downQuad.render(renderer);
      source = target;
    });
    const up = this.#upQuad.material.uniforms;
    for (let i = LEVELS - 2; i >= 0; i -= 1) {
      up.tPicture.value = this.#down[i].texture;
      up.tSmaller.value = source.texture;
      up.uPixel.value.set(1 / source.width, 1 / source.height);
      renderer.setRenderTarget(this.#up[i]);
      this.#upQuad.render(renderer);
      source = this.#up[i];
    }
  }

  free() {
    for (const target of [...this.#down, ...this.#up]) target.dispose();
    this.#down = [];
    this.#up = [];
  }
}
