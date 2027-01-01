import {
  DirectionalLight,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderTarget,
} from 'three';
import { VARIANTS } from '@/environment/species.js';
import { createInstances, writeTree } from '@/environment/TreeInstancer.js';
import { createTreeMaterial } from '@/environment/treeMaterial.js';
import { getTreeShape, getTreeSize } from '@/environment/treeShapes.js';

/** Pictures taken around each tree. */
export const VIEW_COUNT = 8;
/** Pixels of a picture of a tree, and of a group of trees. */
const TREE_TILE = { width: 96, height: 192 };
const GROUP_TILE = { width: 192, height: 128 };
/** Pixels. The largest that every graphics card can do. */
const MAX_WIDTH = 4096;
/** Empty border around each picture, as a share of its size, so that neighbours don't mix. */
const PADDING = 0.05;

/** Name of the pictures of a kind of tree at an age and in a state of health. */
export const variantName = ({ kind, age, health }) => `${kind}-${age}-${health}`;
/** Bushes are too small for their health to be seen from afar. */
const HAS_HEALTH = (kind) => kind !== 'bush';

/** Light of the pictures: a white surface that faces it is white. */
const FULL_LIGHT = Math.PI;
/** The ground sends back a part of the light of the sky. */
const GROUND_LIGHT = '#8a8478';

/**
 * Pictures of everything that is drawn flat in the distance, from 8 sides: every variant of the
 * trees, whole groups of trees, and things such as rocks. There is one texture with only the light from
 * the sky, and one with only that of the sun. Added up with the colors of the moment, they follow the
 * light of the stage.
 */
export class ImpostorAtlas {
  #targets;
  #frames = new Map();
  #cursor = { x: 0, y: 0, height: 0 };
  #jobs = [];

  /**
   * - kinds: species of the trees
   * - groups: lists of trees that grow together around the middle: see Ecology.grow()
   * - things: other shapes, { name: geometry }, with their `material`
   * - look: of createForestUniforms()
   * - lightDirection: towards the sun, at the start of the stage
   */
  constructor(renderer, { kinds, groups, things, material, look, lightDirection }) {
    const scene = new Scene();
    const skyCopy = new HemisphereLight('#ffffff', GROUND_LIGHT, FULL_LIGHT);
    const sunCopy = new DirectionalLight('#ffffff', FULL_LIGHT);
    sunCopy.position.copy(lightDirection);
    scene.add(skyCopy, sunCopy);

    // Pictures are taken without wind.
    const still = { ...look, windSpeed: { value: 0 } };
    const meshes = new Map(
      kinds.map((kind) => {
        const { geometry, buffer } = createInstances(getTreeShape(kind, 0), 64);
        const mesh = new Mesh(geometry, createTreeMaterial(kind, still, { isPicture: true }));
        mesh.frustumCulled = false;
        mesh.visible = false;
        scene.add(mesh);
        return [kind, { mesh, buffer }];
      }),
    );
    /** Shows some trees only. */
    const show = (trees) => {
      for (const [kind, { mesh, buffer }] of meshes) {
        const own = trees.filter((tree) => tree.kind === kind);
        own.forEach((tree, i) => writeTree(buffer.array, i * 10, tree));
        buffer.needsUpdate = true;
        mesh.geometry.instanceCount = own.length;
        mesh.visible = own.length > 0;
      }
    };

    for (const kind of kinds) {
      for (const variant of VARIANTS) {
        if (variant.health > 0 && !HAS_HEALTH(kind)) continue;
        const tree = { kind, ...variant, x: 0, z: 0, rotation: 0, width: 1, height: 1, tint: 1 };
        const { reach, top } = getTreeSize(kind, variant);
        this.#plan(variantName(tree), TREE_TILE, [reach, 0, top], () => show([tree]));
      }
    }
    for (const [name, geometry] of Object.entries(things)) {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      const mesh = new Mesh(geometry, material);
      mesh.visible = false;
      scene.add(mesh);
      const reach = Math.max(-min.x, max.x, -min.z, max.z);
      this.#plan(name, TREE_TILE, [reach, min.y, max.y], (isOn) => {
        show([]);
        mesh.visible = isOn;
      });
    }
    groups.forEach((trees, i) => {
      let [reach, top] = [0, 0];
      for (const { kind, age, health, x, z, width, height } of trees) {
        const size = getTreeSize(kind, { age, health });
        reach = Math.max(reach, Math.hypot(x, z) + size.reach * width * 0.7);
        top = Math.max(top, size.top * height);
      }
      this.#plan(`group-${i}`, GROUP_TILE, [reach, 0, top], () => show(trees));
    });

    this.#targets = [skyCopy, sunCopy].map((light) => {
      // Without its light, and not without the light itself: the materials stay the same.
      skyCopy.intensity = light === skyCopy ? FULL_LIGHT : 0;
      sunCopy.intensity = light === sunCopy ? FULL_LIGHT : 0;
      return this.#take(renderer, scene);
    });
    this.#jobs = [];
    for (const { mesh } of meshes.values()) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.material.userData.depth.dispose();
    }
    skyCopy.dispose();
    sunCopy.dispose();
  }

  /** With the light of the sky, and with that of the sun. */
  get textures() {
    return this.#targets.map(({ texture }) => texture);
  }

  /**
   * The pictures of something: { u, v, width, height } in the texture for the first one, which the
   * others are to the right of, and its `size` in metres: { width, height, bottom }.
   */
  get(name) {
    return this.#frames.get(name);
  }

  /** The pictures of a tree. */
  getTree({ kind, age, health }) {
    return this.get(variantName({ kind, age, health: HAS_HEALTH(kind) ? health : 0 }));
  }

  dispose() {
    for (const target of this.#targets) target.dispose();
  }

  /** Finds room for the pictures of something, which `show(true)` makes visible. */
  #plan(name, tile, [reach, bottom, top], show) {
    const width = tile.width * VIEW_COUNT;
    const cursor = this.#cursor;
    if (cursor.x + width > MAX_WIDTH || (cursor.height !== tile.height && cursor.x > 0)) {
      cursor.x = 0;
      cursor.y += cursor.height;
    }
    cursor.height = tile.height;
    const side = reach * (1 + PADDING);
    const margin = (top - bottom) * PADDING;
    const area = { side, bottom: bottom - margin, top: top + margin };
    this.#jobs.push({ name, tile, x: cursor.x, y: cursor.y, area, show });
    cursor.x += width;
  }

  #take(renderer, scene) {
    const height = this.#cursor.y + this.#cursor.height;
    const target = new WebGLRenderTarget(MAX_WIDTH, height, {
      // Dark colors have more shades than bright ones, or they would show bands at night.
      colorSpace: SRGBColorSpace,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
    });
    target.texture.anisotropy = 4;
    target.scissorTest = true;

    const { autoClear } = renderer;
    const before = renderer.getRenderTarget();
    const clearAlpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    target.scissor.set(0, 0, MAX_WIDTH, height);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.autoClear = false;
    // The smaller sizes of the texture are made once, after the last picture.
    target.texture.generateMipmaps = false;
    this.#jobs.forEach(({ name, tile, x, y, area, show }, i) => {
      const { side, bottom, top } = area;
      show(true);
      // Low branches can go under the ground. They would fill the border, and show in the next picture.
      const border = Math.ceil((tile.height * PADDING) / (1 + 2 * PADDING));
      const camera = new OrthographicCamera(-side, side, top, bottom, 0, 200);
      for (let view = 0; view < VIEW_COUNT; view += 1) {
        const angle = (view / VIEW_COUNT) * Math.PI * 2;
        camera.position.set(Math.sin(angle) * 100, 0, Math.cos(angle) * 100);
        camera.lookAt(0, 0, 0);
        const left = x + view * tile.width;
        target.viewport.set(left, y, tile.width, tile.height);
        target.scissor.set(left, y + border, tile.width, tile.height - border);
        const isLast = i === this.#jobs.length - 1 && view === VIEW_COUNT - 1;
        if (isLast) target.texture.generateMipmaps = true;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      }
      show(false);
      this.#frames.set(name, {
        u: x / MAX_WIDTH,
        v: y / height,
        width: tile.width / MAX_WIDTH,
        height: tile.height / height,
        size: { width: side * 2, height: top - bottom, bottom },
      });
    });
    renderer.setRenderTarget(before);
    renderer.setClearAlpha(clearAlpha);
    renderer.autoClear = autoClear;
    return target;
  }
}
