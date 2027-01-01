import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import { Entity } from '@/core/Entity.js';
import { LAYERS } from '@/utils/constants.js';
import { lerp } from '@/utils/math.js';

/** Most pieces of mark on the ground at once. Past that, the oldest are replaced. */
const CAPACITY = 8192;
/** Seconds before a mark has faded away. */
const LIFETIME = 14;
const WIDTH = 0.24;
/** Length of a piece, and the gap above which a mark is not continued (metres). */
const MIN_LENGTH = 0.4;
const MAX_LENGTH = 5;
/** Just above the ground, and above puddles. */
const HEIGHT = 0.022;

/** Marks left by sliding tyres. Each tyre draws with its own trail: see createTrail(). */
export class TyreMarks extends Entity {
  #geometry = new BufferGeometry();
  #next = 0;
  #time = 0;
  #previousTime = 0;
  #color = new Color();
  #side = new Vector3();

  constructor() {
    super();
    const attribute = (size) =>
      new BufferAttribute(new Float32Array(CAPACITY * 4 * size), size).setUsage(DynamicDrawUsage);
    this.#geometry.setAttribute('position', attribute(3));
    this.#geometry.setAttribute('aColor', attribute(3));
    // Time of birth, opacity
    this.#geometry.setAttribute('aMark', attribute(2));

    const index = [];
    for (let i = 0; i < CAPACITY * 4; i += 4) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    this.#geometry.setIndex(index);

    this.material = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uLight: { value: new Color(1, 1, 1) } },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec3 aColor;
        attribute vec2 aMark;
        varying vec4 vColor;
        void main() {
          float remaining = clamp(1.0 - (uTime - aMark.x) / ${LIFETIME.toFixed(1)}, 0.0, 1.0);
          vColor = vec4(aColor, aMark.y * remaining);
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uLight;
        varying vec4 vColor;
        void main() {
          if (vColor.a < 0.005) discard;
          gl_FragColor = vec4(vColor.rgb * uLight, vColor.a);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      // Avoids flickering against the ground in the distance.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: DoubleSide,
    });

    const mesh = new Mesh(this.#geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = LAYERS.groundMarks;
    this.object3D.add(mesh);
  }

  /** Brightness of the surroundings, from 0 to 1. */
  set light(value) {
    this.material.uniforms.uLight.value = value;
  }

  createTrail() {
    return {
      drawing: false,
      point: new Vector3(),
      left: new Vector3(),
      right: new Vector3(),
      opacity: 0,
    };
  }

  /** Continues `trail` to `point`. `direction` is the tyre's movement; `opacity` goes from 0 to 1. */
  draw(trail, point, direction, opacity, color) {
    if (opacity <= 0.02) {
      trail.drawing = false;
      return;
    }
    const length = trail.point.distanceTo(point);
    if (trail.drawing && length < MIN_LENGTH) return;

    this.#side.set(direction.z, 0, -direction.x).setLength(WIDTH / 2);
    const left = point
      .clone()
      .add(this.#side)
      .setY(point.y + HEIGHT);
    const right = point
      .clone()
      .sub(this.#side)
      .setY(point.y + HEIGHT);
    if (trail.drawing && length < MAX_LENGTH) {
      this.#addPiece(trail, left, right, opacity, this.#color.set(color));
    }

    trail.drawing = true;
    trail.point.copy(point);
    trail.left.copy(left);
    trail.right.copy(right);
    trail.opacity = opacity;
  }

  update(dt) {
    this.#time += dt;
  }

  savePrevious() {
    super.savePrevious();
    this.#previousTime = this.#time;
  }

  interpolate(alpha) {
    super.interpolate(alpha);
    this.material.uniforms.uTime.value = lerp(this.#previousTime, this.#time, alpha);
  }

  #addPiece(trail, left, right, opacity, { r, g, b }) {
    const corners = [trail.left, trail.right, left, right];
    const opacities = [trail.opacity, trail.opacity, opacity, opacity];
    this.#write(
      'position',
      corners.flatMap(({ x, y, z }) => [x, y, z]),
    );
    this.#write(
      'aColor',
      corners.flatMap(() => [r, g, b]),
    );
    this.#write(
      'aMark',
      opacities.flatMap((value) => [this.#time, value]),
    );
    this.#next = (this.#next + 1) % CAPACITY;
  }

  #write(name, values) {
    const attribute = this.#geometry.attributes[name];
    const start = this.#next * values.length;
    attribute.array.set(values, start);
    attribute.addUpdateRange(start, values.length);
    attribute.needsUpdate = true;
  }
}
