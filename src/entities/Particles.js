import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three';
import { Entity } from '@/core/Entity.js';
import { LAYERS } from '@/utils/constants.js';
import { lerp } from '@/utils/math.js';

/** Most particles alive at once. Past that, the oldest are replaced. */
const CAPACITY = 8000;

/**
 * Kinds of particles.
 * - life: seconds; size: metres at birth and at death
 * - spread: random speed added in every direction; lift: upward speed (m/s)
 * - drag: how fast the air stops them, per second; gravity: m/s², negative to fall
 * - opacity: at birth; soft: 1 for a cloud, 0 for a droplet; glow: 1 if it shines in the dark
 * - spin: for leaves, which tumble at this speed (radians per second) and end up on the ground
 */
export const PARTICLES = {
  dust: {
    life: 1.5,
    size: [0.5, 2.8],
    spread: 1.2,
    lift: 0.9,
    drag: 2,
    gravity: 0,
    opacity: 0.24,
    soft: 1,
    glow: 0,
  },
  mud: {
    life: 0.8,
    size: [0.12, 0.09],
    spread: 1.8,
    lift: 3.6,
    drag: 0.4,
    gravity: -9.8,
    opacity: 1,
    soft: 0,
    glow: 0,
  },
  clods: {
    life: 0.7,
    size: [0.1, 0.08],
    spread: 1.4,
    lift: 2.8,
    drag: 0.4,
    gravity: -9.8,
    opacity: 1,
    soft: 0,
    glow: 0,
  },
  water: {
    life: 0.75,
    size: [0.07, 0.35],
    spread: 2.6,
    lift: 4.6,
    drag: 0.8,
    gravity: -9.8,
    opacity: 0.6,
    soft: 1,
    glow: 0,
  },
  /** From wet roads. */
  wetSpray: {
    life: 0.7,
    size: [0.25, 1.5],
    spread: 0.9,
    lift: 1.4,
    drag: 1.8,
    gravity: -2.5,
    opacity: 0.2,
    soft: 1,
    glow: 0,
  },
  tyreSmoke: {
    life: 1.8,
    size: [0.4, 2.8],
    spread: 1.3,
    lift: 0.7,
    drag: 1.8,
    gravity: 0.2,
    opacity: 0.2,
    soft: 1,
    glow: 0,
  },
  /** From the floor of a low car, and from walls. */
  sparks: {
    life: 0.55,
    size: [0.07, 0.02],
    spread: 2.6,
    lift: 1.8,
    drag: 0.6,
    gravity: -9.8,
    opacity: 1,
    soft: 0,
    glow: 1,
  },
  /** From carbon brakes, and small pieces of rubber. */
  brakeDust: {
    life: 0.7,
    size: [0.16, 0.7],
    spread: 0.5,
    lift: 0.3,
    drag: 2.2,
    gravity: 0,
    opacity: 0.16,
    soft: 1,
    glow: 0,
  },
  rubber: {
    life: 0.6,
    size: [0.045, 0.04],
    spread: 1.6,
    lift: 2.4,
    drag: 0.6,
    gravity: -9.8,
    opacity: 1,
    soft: 0,
    glow: 0,
  },
  /** Hangs over a dry road for a while. */
  dustCloud: {
    life: 3.4,
    size: [1.2, 5.2],
    spread: 0.8,
    lift: 0.7,
    drag: 1.1,
    gravity: 0,
    opacity: 0.075,
    soft: 1,
    glow: 0,
  },
  leaf: {
    life: 2.1,
    size: [0.2, 0.2],
    spread: 2.4,
    lift: 2.6,
    drag: 1.5,
    gravity: -2.2,
    opacity: 1,
    soft: 0,
    glow: 0,
    spin: 9,
  },
  damageSmoke: {
    life: 1.6,
    size: [0.3, 1.9],
    spread: 0.4,
    lift: 1.6,
    drag: 1.2,
    gravity: 0.5,
    opacity: 0.3,
    soft: 1,
    glow: 0,
  },
};

const ATTRIBUTES = {
  position: 3,
  aVelocity: 3,
  /** Time of birth, lifetime */
  aLife: 2,
  aSize: 2,
  aColor: 4,
  /** Drag, gravity, softness, glow */
  aMotion: 4,
  /** Speed at which it tumbles, or 0 if it is round; and a number that is different for each. */
  aSpin: 2,
};

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uHeight;
  uniform vec3 uLight;
  attribute vec3 aVelocity;
  attribute vec2 aLife;
  attribute vec2 aSize;
  attribute vec4 aColor;
  attribute vec4 aMotion;
  attribute vec2 aSpin;
  varying vec4 vColor;
  varying float vSoft;
  varying vec3 vLeaf;
  varying float vGlow;
  varying float vSeed;

  void main() {
    vGlow = aMotion.w;
    vSeed = fract(aSpin.y * 91.7 + aLife.x * 7.3);
    float age = uTime - aLife.x;
    float progress = age / aLife.y;
    if (aLife.y == 0.0 || progress < 0.0 || progress >= 1.0) {
      // Not alive: outside of the view.
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }

    float drag = aMotion.x;
    float travel = drag > 0.0 ? (1.0 - exp(-drag * age)) / drag : age;
    vec3 place = position + aVelocity * travel;
    place.y += 0.5 * aMotion.y * age * age;
    float size = mix(aSize.x, aSize.y, sqrt(progress));
    vLeaf = vec3(0.0);
    if (aSpin.x > 0.0) {
      float angle = aSpin.y * 6.2831853 + aSpin.x * age * (aSpin.y - 0.5);
      // Seen from the side, then from the front, and so on.
      vLeaf = vec3(cos(angle), sin(angle), 0.35 + 0.65 * abs(sin(aSpin.x * age + aSpin.y * 40.0)));
      place.xz += 0.12 * vec2(sin(age * 5.0 + aSpin.y * 30.0), cos(age * 4.0 + aSpin.y * 50.0));
      place.y = max(place.y, 0.04);
    }
    // Clouds grow upwards from the ground.
    place.y += size * 0.3 * aMotion.z;
    vec4 viewPosition = viewMatrix * vec4(place, 1.0);
    float depth = -viewPosition.z;

    gl_Position = projectionMatrix * viewPosition;
    // Clouds are flat: test their depth a little closer, or the ground would cut them in a line.
    vec4 closer = projectionMatrix * vec4(viewPosition.xy, min(viewPosition.z + size * aMotion.z, -0.2), 1.0);
    gl_Position.z = closer.z / closer.w * gl_Position.w;
    gl_PointSize = min(size * projectionMatrix[1][1] * uHeight * 0.5 / max(depth, 0.1), 400.0);

    vSoft = aMotion.z;
    // Clouds fade out as they grow; droplets stay solid. Both vanish right in front of the camera.
    float fade = mix(1.0, 1.0 - progress, vSoft) * smoothstep(0.5, 3.0, depth);
    vColor = vec4(aColor.rgb * mix(uLight, vec3(1.0), aMotion.w), aColor.a * fade);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying vec4 vColor;
  varying float vSoft;
  varying vec3 vLeaf;
  varying float vGlow;
  varying float vSeed;

  float random(vec2 cell) {
    return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 point) {
    vec2 cell = floor(point);
    vec2 t = fract(point);
    t = t * t * (3.0 - 2.0 * t);
    return mix(
      mix(random(cell), random(cell + vec2(1.0, 0.0)), t.x),
      mix(random(cell + vec2(0.0, 1.0)), random(cell + vec2(1.0, 1.0)), t.x),
      t.y
    );
  }

  void main() {
    float distance = length(gl_PointCoord - 0.5) * 2.0;
    float cloud = pow(max(1.0 - distance * distance, 0.0), 1.5);
    // Clouds are ragged, each in its own way.
    if (vSoft > 0.5) {
      vec2 point = gl_PointCoord * 2.6 + vSeed * 57.0;
      float billow = noise(point) * 0.62 + noise(point * 2.3 + 5.0) * 0.38;
      cloud *= smoothstep(0.18, 0.75, billow) * 1.35;
    }
    float shape = mix(step(distance, 1.0), cloud, vSoft);
    float shade = 1.0;
    if (vLeaf.z > 0.0) {
      vec2 point = mat2(vLeaf.x, vLeaf.y, -vLeaf.y, vLeaf.x) * (gl_PointCoord - 0.5) * 2.0;
      // Pointed at both ends.
      shape = step(abs(point.x), 0.5 * vLeaf.z * (1.0 - point.y * point.y));
      shade = 0.65 + 0.35 * vLeaf.z;
    }
    if (shape < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb * shade, vColor.a * shape);
    #include <colorspace_fragment>
    // Fire adds its light to what is behind it, and everything else hides it.
    gl_FragColor.rgb *= gl_FragColor.a;
    gl_FragColor.a *= 1.0 - 0.85 * vGlow;
  }
`;

/**
 * All the particles of a scene, drawn in one go. Only their birth is stored; the graphics card
 * works out where they are from their age, so thousands cost very little.
 */
export class Particles extends Entity {
  #geometry = new BufferGeometry();
  #next = 0;
  #time = 0;
  #previousTime = 0;
  #color = new Color();

  constructor() {
    super();
    for (const [name, size] of Object.entries(ATTRIBUTES)) {
      const attribute = new BufferAttribute(new Float32Array(CAPACITY * size), size);
      this.#geometry.setAttribute(name, attribute.setUsage(DynamicDrawUsage));
    }

    this.material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uHeight: { value: 1 },
        uLight: { value: new Color(1, 1, 1) },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });

    const points = new Points(this.#geometry, this.material);
    // They can be anywhere, so Three.js can't tell when they are out of view.
    points.frustumCulled = false;
    points.renderOrder = LAYERS.dust;
    const bufferSize = new Vector2();
    points.onBeforeRender = (renderer) => {
      this.material.uniforms.uHeight.value =
        renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(bufferSize).y;
    };
    this.object3D.add(points);
  }

  /** Color of the light around, see `ambient` in rendering/Atmosphere.js. It is kept, not copied. */
  set light(value) {
    this.material.uniforms.uLight.value = value;
  }

  /** Creates one particle at `position`. `velocity` is added to the random speed of its type. */
  emit(type, position, velocity, color) {
    const {
      life,
      size,
      spread,
      lift,
      drag,
      gravity,
      opacity,
      soft,
      glow,
      spin = 0,
    } = PARTICLES[type];
    const random = () => (Math.random() - 0.5) * 2 * spread;
    const scale = 0.55 + Math.random() * 0.9;
    const { r, g, b } = this.#color.set(color);

    this.#write('position', position.x, position.y, position.z);
    this.#write(
      'aVelocity',
      velocity.x + random(),
      velocity.y + lift * (0.5 + Math.random()),
      velocity.z + random(),
    );
    this.#write('aLife', this.#time, life * scale);
    this.#write('aSize', size[0] * scale, size[1] * scale);
    this.#write('aColor', r, g, b, opacity);
    this.#write('aMotion', drag, gravity, soft, glow);
    this.#write('aSpin', spin, Math.random());
    this.#next = (this.#next + 1) % CAPACITY;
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

  #write(name, ...values) {
    const attribute = this.#geometry.attributes[name];
    const start = this.#next * attribute.itemSize;
    attribute.array.set(values, start);
    attribute.addUpdateRange(start, attribute.itemSize);
    attribute.needsUpdate = true;
  }
}
