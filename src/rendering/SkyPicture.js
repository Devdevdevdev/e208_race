import {
  HalfFloatType,
  LinearFilter,
  RepeatWrapping,
  ShaderMaterial,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import SCATTERING from '@/shaders/scattering.glsl';

const SIZE = [192, 96];

/** Reads the picture in a direction. There is more detail close to the horizon. */
export const READ_SKY = /* glsl */ `
  vec3 readSky(sampler2D sky, vec3 direction) {
    float across = atan(direction.x, direction.z) / 6.2831853 + 0.5;
    return textureLod(sky, vec2(across, sqrt(clamp(direction.y, 0.0, 1.0))), 0.0).rgb;
  }
`;

/** The clear part of the sky, drawn all around once and kept until the light changes. */
export class SkyPicture {
  #target;
  #quad;
  #version = -1;
  #atmosphere;

  constructor(atmosphere) {
    this.#atmosphere = atmosphere;
    this.#target = new WebGLRenderTarget(...SIZE, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      wrapS: RepeatWrapping,
      depthBuffer: false,
    });
    const { uSun, uExposure, uHaze, uGlow, uCloudLight, uOvercast, uNight } = atmosphere.sky;
    this.#quad = new FullScreenQuad(
      new ShaderMaterial({
        uniforms: { uSun, uExposure, uHaze, uGlow, uCloudLight, uOvercast, uNight },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uSun;
          uniform float uExposure;
          uniform float uHaze;
          uniform vec3 uGlow;
          uniform vec3 uCloudLight;
          uniform float uOvercast;
          uniform vec3 uNight;
          varying vec2 vUv;
          ${SCATTERING}
          void main() {
            float angle = (vUv.x - 0.5) * 6.2831853;
            float height = vUv.y * vUv.y;
            float across = sqrt(1.0 - height * height);
            vec3 direction = vec3(sin(angle) * across, height, cos(angle) * across);
            vec3 clear = scatterLight(direction, uSun, uHaze) * uExposure;
            // Light that is scattered again and again comes from everywhere, most of all from low down.
            clear += uGlow * (0.6 + 1.6 * exp(-height * 7.0));
            // A covered sky is brighter overhead.
            vec3 covered = uCloudLight * (0.8 + 0.4 * height);
            vec3 night = uNight * (0.7 + 1.1 * exp(-height * 5.0));
            gl_FragColor = vec4(mix(clear, covered, uOvercast) + night, 1.0);
          }
        `,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  get texture() {
    return this.#target.texture;
  }

  /** Draws it again if the light changed. */
  update(renderer) {
    if (this.#version === this.#atmosphere.version) return;
    this.#version = this.#atmosphere.version;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.#target);
    this.#quad.render(renderer);
    renderer.setRenderTarget(before);
  }

  dispose() {
    this.#target.dispose();
    this.#quad.material.dispose();
    this.#quad.dispose();
  }
}
