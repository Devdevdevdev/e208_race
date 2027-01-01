import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SpotLight,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { LAYERS } from '@/utils/constants.js';
import { clamp, degToRad } from '@/utils/math.js';
import { applyColor } from '@/vehicles/CarColorSystem.js';
import { getCarShape } from '@/vehicles/carShapes.js';
import { createCarMaterials } from '@/vehicles/carMaterials.js';
import { createDentable, dent, straighten } from '@/vehicles/dents.js';

/** The simpler shapes are used from these distances to the camera (m). */
const DETAIL_DISTANCES = [0, 24, 65];
/** Once a shape is in use, it stays for this much longer, so as not to flicker between two. */
const DETAIL_MARGIN = 1.1;
/** What casts a shadow. The rest is inside of it, or too small. */
const CASTERS = ['paint', 'gloss', 'glass', 'matte'];
/** A ghost has simple shapes: what is inside of it would be seen through it. */
const GHOST_LEVEL = 1;
const GHOST_COLOR = '#9fdcff';
/** Brightness of the surroundings in the car's reflections. */
const REFLECTIONS = 0.85;

/** The body leans a little more than it really does, to be seen from behind. */
const LEAN = 1.25;
/** Shaking on rough ground is a damped spring. */
const SPRING = 130;
const DAMPING = 13;

const BEAM_LENGTH = 13;

/** Heat at which the brake discs start to glow, and their color then and at full heat. */
const GLOW_START = 0.3;
const GLOW_COLORS = [new Color('#ff1e05'), new Color('#ff5510')];
/** Width of the halo around a glowing disc (m), and its strength. */
const HALO_SIZE = 0.75;
const HALO_STRENGTH = 0.9;

/** Strength of the headlights. */
const SPOTLIGHT = 85;

/** Darkness of the shadow, and height above the ground at which it has faded to half (m). */
const SHADOW_OPACITY = 0.6;
const SHADOW_FADE = 4;

/**
 * Everything visible of a car: body, wheels, suspension movement, lights and dents. Its shapes come
 * from the model files, see vehicles/carAssets.js. Without them, it is invisible.
 */
export class CarModel {
  /** Holds everything that rests on the suspension. */
  #body = new Group();
  #frontWheels = [];
  #rearWheels = [];
  #lights = new Group();
  #materials;
  #shadow;
  #beams = [];
  #spotlights = [];
  #areLightsOn = false;
  /** Parts of each level of detail: groups that are shown or hidden together. */
  #levels = [];
  #level = 0;
  /** Meshes of the body, which can be dented. */
  #panels = [];
  /** Lights around the discs, by axle. */
  #halos = { front: [], rear: [] };

  #shape;

  #roll = { value: 0, speed: 0 };
  #height = { value: 0, speed: 0 };

  /**
   * `color` is one of vehicles/CarColorSystem.js, and `livery` the decals: { number, seed }. With
   * `ghost`, it is see-through and has no shadow. `shape` is a key of CAR_SHAPES.
   */
  constructor({ color, livery, axleDistance, shape, ghost = false, spotlights = true }) {
    this.#shape = getCarShape(shape);
    this.#levels = this.#shape.getLevels().map(() => []);
    this.root = new Group();
    this.root.add(this.#body);
    this.#materials = createCarMaterials({ color, livery, shape });
    if (ghost) this.#makeGhost();
    this.#buildBody();
    this.#buildWheels(axleDistance);
    this.#buildShadow();
    this.#buildHeadlights(spotlights);
    this.headlights = false;
    this.#setLevel(ghost ? GHOST_LEVEL : 0);
    if (ghost) {
      this.#shadow.removeFromParent();
      this.#lights.removeFromParent();
      this.root.traverse((object) => {
        object.castShadow = false;
      });
    }
  }

  /** Adds something that moves with the body, like a wing. */
  addToBody(object) {
    this.#body.add(object);
  }

  /** For the parts that are added to it. */
  get paint() {
    return this.#materials.paint;
  }

  /** How solid a ghost looks, from 0 to 1. */
  set opacity(value) {
    for (const material of this.#allMaterials) material.opacity = value;
    this.root.visible = value > 0.01;
  }

  get headlights() {
    return this.#areLightsOn;
  }

  set headlights(on) {
    this.#areLightsOn = on;
    // Adding or removing lights would make every material start over, in the middle of a race.
    for (const beam of this.#beams) beam.visible = on;
    for (const spotlight of this.#spotlights) {
      spotlight.intensity = on ? SPOTLIGHT : 0;
      spotlight.shadow.autoUpdate = on;
    }
    this.#materials.lamp.emissiveIntensity = on ? 3 : 0;
  }

  get #allMaterials() {
    const { discs, ...others } = this.#materials;
    return [...Object.values(others), ...Object.values(discs)];
  }

  /** Changes the color, to one of vehicles/CarColorSystem.js. */
  setColor(color) {
    applyColor(this.#materials.paint, color);
  }

  /** What the car reflects, see effects/reflections.js. */
  setReflections(texture) {
    for (const material of this.#allMaterials) {
      material.envMap = texture;
      material.envMapIntensity = REFLECTIONS;
    }
  }

  /** Picks the shapes for a camera at `distance` metres. */
  setDistance(distance) {
    let level = DETAIL_DISTANCES.findLastIndex((start) => distance >= start);
    const isLeaving = level < this.#level;
    if (isLeaving && distance * DETAIL_MARGIN >= DETAIL_DISTANCES[this.#level]) level = this.#level;
    if (level !== this.#level) this.#setLevel(level);
  }

  #setLevel(level) {
    this.#level = level;
    this.#levels.forEach((groups, i) => {
      for (const group of groups) group.visible = i === level;
    });
  }

  /** Puts the shadow on the ground, `height` metres under the car and at an angle to it. */
  placeShadow(height, pitch, roll) {
    // Just above the ground, puddles and tyre marks.
    this.#shadow.position.y = 0.04 - height;
    this.#shadow.rotation.set(-pitch, 0, roll);
    this.#shadow.material.opacity = SHADOW_OPACITY / (1 + height / SHADOW_FADE);
  }

  update(dt, state) {
    this.#updateWheels(dt, state);
    this.#updateSuspension(dt, state);
    const tailLight = this.headlights ? 0.6 : 0.15;
    this.#materials.tail.emissiveIntensity = state.braking ? 3 : tailLight;
    this.#updateBrakes(state.brakeHeat);
  }

  #updateBrakes(heat) {
    for (const [axle, disc] of Object.entries(this.#materials.discs)) {
      const glow = clamp((heat[axle] - GLOW_START) / (1 - GLOW_START), 0, 1);
      disc.emissive.lerpColors(...GLOW_COLORS, glow);
      disc.emissiveIntensity = 1.5 * glow;
      for (const sprite of this.#halos[axle]) {
        sprite.material.color.copy(disc.emissive);
        sprite.material.opacity = HALO_STRENGTH * glow;
        sprite.visible = glow > 0.01;
      }
    }
  }

  /** Pushes the body in around `point`, more for a higher `damage`. */
  dent(point, damage) {
    for (const mesh of this.#panels) {
      if (!mesh.geometry.userData.original) mesh.geometry = createDentable(mesh.geometry);
      dent(mesh.geometry, point, damage);
    }
  }

  /** Gives the body its first shape back. */
  straighten() {
    for (const { geometry } of this.#panels) straighten(geometry);
  }

  #updateWheels(dt, { spins, bumps, steerAngle }) {
    [...this.#frontWheels, ...this.#rearWheels].forEach(({ wheel, turning, side, radius }, i) => {
      turning.rotation.x += side * spins[i] * dt;
      wheel.position.y = radius + bumps[i];
      if (i < 2) wheel.rotation.y = (side > 0 ? 0 : Math.PI) - steerAngle;
    });
  }

  /** The body leans out of turns, squats when accelerating and dives when braking. It also shakes. */
  #updateSuspension(dt, { heave, pitch, roll, shaking }) {
    const shake = (state, amount) => {
      state.speed += (Math.random() - 0.5) * shaking * amount;
      state.speed -= (state.value * SPRING + state.speed * DAMPING) * dt;
      state.value += state.speed * dt;
      return state.value;
    };
    this.#body.position.y = heave + shake(this.#height, 0.12);
    this.#body.rotation.x = -pitch * LEAN;
    this.#body.rotation.z = roll * LEAN + shake(this.#roll, 0.12);
  }

  /** Adds the parts of a level of detail to `parent`, as a group that can be hidden. */
  #addParts(parent, level, parts, materials = this.#materials) {
    if (parts.length === 0) return [];
    const group = new Group();
    const meshes = parts.map(({ material, geometry }) => {
      const mesh = new Mesh(geometry, materials[material]);
      mesh.castShadow = CASTERS.includes(material);
      mesh.receiveShadow = true;
      return mesh;
    });
    group.add(...meshes);
    parent.add(group);
    this.#levels[level].push(group);
    return meshes;
  }

  #buildBody() {
    this.#shape.getLevels().forEach(({ body }, level) => {
      this.#panels.push(...this.#addParts(this.#body, level, body));
    });
  }

  #buildWheels(axleDistance) {
    const halo = createGlow();
    this.wheelPositions = [];
    for (const [axle, z, wheels] of [
      ['front', axleDistance, this.#frontWheels],
      ['rear', -axleDistance, this.#rearWheels],
    ]) {
      const { radius, x } = this.#shape.wheels[axle];
      const materials = { ...this.#materials, disc: this.#materials.discs[axle] };
      for (const side of [1, -1]) {
        const wheel = new Group();
        const turning = new Group();
        wheel.add(turning);
        wheel.position.set(side * x, radius, z);
        // The model is that of a left wheel.
        if (side < 0) wheel.rotation.y = Math.PI;
        this.#shape.getLevels().forEach((parts, level) => {
          const { spinning, still } = parts[axle];
          this.#addParts(turning, level, spinning, materials);
          this.#addParts(wheel, level, still, materials);
        });

        const glow = new Sprite(
          new SpriteMaterial({ map: halo, blending: AdditiveBlending, depthWrite: false }),
        );
        glow.scale.setScalar(HALO_SIZE);
        glow.position.x = this.#shape.halo;
        glow.visible = false;
        this.#halos[axle].push(glow);
        wheel.add(glow);
        this.root.add(wheel);
        wheels.push({ wheel, turning, side, radius });
        this.wheelPositions.push(new Vector3(side * x, 0, z));
      }
    }
  }

  /** A soft dark spot right under the car, in addition to the shadow from the sun. */
  #buildShadow() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    const gradient = context.createRadialGradient(32, 32, 18, 32, 32, 32);
    gradient.addColorStop(0, 'rgb(0 0 0 / 100%)');
    gradient.addColorStop(1, 'rgb(0 0 0 / 0%)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);

    const { width, length } = this.#shape.size;
    this.#shadow = new Mesh(
      new PlaneGeometry(width * 1.6, length * 1.35).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({
        map: new CanvasTexture(canvas),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    );
    this.#shadow.renderOrder = LAYERS.groundMarks;
    this.root.add(this.#shadow);
    this.placeShadow(0, 0, 0);
  }

  /** Its materials are its own: they fade. */
  #makeGhost() {
    const fade = (material) => Object.assign(material.clone(), { transparent: true });
    for (const [name, material] of Object.entries(this.#materials)) {
      if (name !== 'discs') this.#materials[name] = fade(material);
    }
    const { discs, paint } = this.#materials;
    this.#materials.discs = { front: fade(discs.front), rear: fade(discs.rear) };
    paint.map = null;
    paint.color.set(GHOST_COLOR);
  }

  /** Two spotlights that light the scene, unless they are not wanted, and two visible beams. */
  #buildHeadlights(spotlights) {
    const beamGeometry = new ConeGeometry(1.9, BEAM_LENGTH, 32, 1, true)
      .translate(0, -BEAM_LENGTH / 2, 0)
      .rotateX(-Math.PI / 2);
    const beamMaterial = new ShaderMaterial({
      uniforms: { uColor: { value: new Color('#ffe9b8') }, uLength: { value: BEAM_LENGTH } },
      vertexShader: /* glsl */ `
        uniform float uLength;
        varying float vFade;
        varying float vFacing;
        void main() {
          vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
          vFade = 1.0 - position.z / uLength;
          vFacing = abs(dot(normalize(normalMatrix * normal), normalize(viewPosition.xyz)));
          gl_Position = projectionMatrix * viewPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vFade;
        varying float vFacing;
        void main() {
          // Fades with distance, and towards the edges so that the cone looks like a volume.
          gl_FragColor = vec4(uColor, 0.16 * vFade * vFade * vFacing);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
    });

    const { lamps } = this.#shape;
    for (const side of [1, -1]) {
      const x = side * lamps.x;
      const beam = new Mesh(beamGeometry, beamMaterial);
      beam.position.set(x, lamps.y, lamps.z);
      beam.rotation.set(degToRad(2), side * degToRad(2), 0);
      this.#beams.push(beam);
      this.#lights.add(beam);
    }
    if (spotlights) this.#addSpotlight();
    this.#body.add(this.#lights);
  }

  /**
   * One light for both lamps, with shadows. It is placed higher than them, and fades less than real light:
   * at bumper height, it would only skim the ground and the road ahead would stay dark.
   */
  #addSpotlight() {
    const light = new SpotLight('#ffe9c4', 0, 110, degToRad(46), 0.8, 0.6);
    light.position.set(0, 2.6, 1.6);
    light.target.position.set(0, 0, 21);
    light.castShadow = true;
    light.shadow.mapSize.setScalar(1024);
    light.shadow.camera.near = 2;
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.04;
    light.shadow.radius = 2;
    this.#spotlights.push(light);
    this.#lights.add(light, light.target);
  }
}

/** A round light that fades out towards its edge. */
function createGlow() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, 'rgb(255 255 255 / 100%)');
  gradient.addColorStop(0.35, 'rgb(255 255 255 / 35%)');
  gradient.addColorStop(1, 'rgb(255 255 255 / 0%)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
