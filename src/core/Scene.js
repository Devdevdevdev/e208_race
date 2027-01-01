import {
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Scene as ThreeScene,
} from 'three';
import { Sky } from '@/entities/Sky.js';
import { setReflectedSky } from '@/rendering/TrackSurface.js';
import { CAMERA, COLORS } from '@/utils/constants.js';

/**
 * A screen of the game (menu, stage...): its entities, camera, lights and UI. The SceneManager
 * creates a new instance each time a scene opens.
 */
export class Scene {
  #controller = new AbortController();

  /** Set to true in a subclass to keep drawing the scene below, e.g. for a pause menu. */
  overlay = false;

  /** True if the cars are moved by a recording: nothing is simulated. */
  isReplay = false;
  /** How fast time goes by: 0 when it is stopped, 1 as in reality. */
  timeScale = 1;

  /** Light and weather, see rendering/Atmosphere.js, and the Sky that shows them. Null for a menu. */
  atmosphere = null;
  sky = null;

  /** Effects on the whole picture, see effects/ScreenEffects.js. Null for none. */
  screen = null;

  /** Time of what is on screen, between the last two updates (s). It stops during a pause. */
  drawnTime = 0;

  constructor(name) {
    this.name = name;
    this.game = null;
    this.entities = new Set();

    /** Root of the Three.js scene graph. */
    this.root = new ThreeScene();
    this.root.background = new Color(COLORS.background);

    this.camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    this.camera.position.set(0, 5, -10);
    this.camera.lookAt(0, 0, 0);

    this.skyLight = new HemisphereLight(COLORS.sky, COLORS.ground, 1.5);
    this.sun = new DirectionalLight(COLORS.sun, 2.5);
    this.sun.position.set(30, 50, -20);
    this.root.add(this.skyLight, this.sun);
  }

  /** Aborted on exit. Pass it to event listeners so that they are removed with the scene. */
  get signal() {
    return this.#controller.signal;
  }

  /** False while another scene is on top of this one, or once a transition is on its way. */
  get active() {
    return this.game?.scenes.current === this && !this.game.scenes.transitioning;
  }

  /** enter(game, params): called when the scene opens. Call super.enter(game) when overriding. */
  enter(game) {
    this.game = game;
  }

  /** Called once, before the scene is drawn for the first time. */
  prepareGraphics() {}

  /** Called when the scene closes. Call super.exit() when overriding. */
  exit() {
    this.#controller.abort();
    this.#freeGpuMemory();
    this.game = null;
  }

  /** Shows a DOM element above the game until the scene closes. */
  addUI(element) {
    this.game.ui.append(element);
    this.signal.addEventListener('abort', () => element.remove(), { once: true });
  }

  add(entity) {
    this.entities.add(entity);
    this.root.add(entity.object3D);
    entity.scene = this;
    // The entity may have been moved since it was created: start from where it is now.
    entity.savePrevious();
    return entity;
  }

  remove(entity) {
    if (!this.entities.delete(entity)) return;
    this.root.remove(entity.object3D);
    entity.scene = null;
  }

  savePrevious() {
    for (const entity of this.entities) entity.savePrevious();
  }

  update(dt) {
    for (const entity of this.entities) entity.update(dt);
  }

  interpolate(alpha) {
    for (const entity of this.entities) entity.interpolate(alpha);
  }

  /** Gives the scene the light of an Atmosphere, and its sky. They change together. */
  setAtmosphere(atmosphere) {
    this.atmosphere = atmosphere;
    this.sky = this.add(new Sky(atmosphere));
    this.signal.addEventListener('abort', () => this.sky.dispose(), { once: true });
    setReflectedSky(this.sky.texture);
    // The colors of the light have its strength.
    this.skyLight.intensity = 1;
    this.skyLight.color = atmosphere.skylight;
    this.skyLight.groundColor = atmosphere.groundLight;
    // Its colors come from rendering/air.js, but Three.js needs one to know that there is air.
    this.root.fog = new Fog('#ffffff');
  }

  /** Assets shared with other scenes are safe: Three.js uploads them again when next drawn. */
  #freeGpuMemory() {
    this.root.traverse((object) => {
      object.geometry?.dispose();
      // Lights have a shadow map, and instanced meshes a list of places.
      if (object.isInstancedMesh || object.isLight) object.dispose();
      for (const material of [object.material ?? []].flat()) {
        for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
        material.dispose();
      }
    });
  }
}
