import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { Entity } from '@/core/Entity.js';
import { AIR, AIR_SHADER } from '@/rendering/air.js';
import { READ_SKY, SkyPicture } from '@/rendering/SkyPicture.js';
import FRAGMENT from '@/shaders/sky.glsl';
import { LAYERS } from '@/utils/constants.js';

/**
 * Everything behind the forest: the sky from horizon to zenith, the sun or moon, clouds, stars, and
 * a line of hills. It is always as far as can be, so it doesn't move with the car.
 */
export class Sky extends Entity {
  #picture;

  /** Takes an Atmosphere. Without `hasDetail`, there is no sun, moon or stars: for reflections. */
  constructor(atmosphere, { hasDetail = true } = {}) {
    super();
    this.#picture = new SkyPicture(atmosphere);
    const { uSun, uMoon, uDisc, uCloudLight, uClouds, uOvercast, uStars } = atmosphere.sky;
    this.material = new ShaderMaterial({
      uniforms: {
        ...{ uSun, uMoon, uDisc, uCloudLight, uClouds, uOvercast, uStars },
        uSky: { value: this.#picture.texture },
        uDetail: { value: hasDetail ? 1 : 0 },
        air: AIR,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          vec4 place = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = place.xyww;
        }
      `,
      fragmentShader: `${AIR_SHADER}\n${READ_SKY}\n${FRAGMENT}`,
      side: BackSide,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new Mesh(new SphereGeometry(1, 48, 32), this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = LAYERS.sky;
    this.object3D.add(mesh);
  }

  /** Picture of the clear sky, for what reflects it. */
  get texture() {
    return this.#picture.texture;
  }

  /** Call before drawing. */
  prepare(renderer) {
    this.#picture.update(renderer);
  }

  dispose() {
    this.#picture.dispose();
    this.material.dispose();
    this.object3D.children[0].geometry.dispose();
  }
}
