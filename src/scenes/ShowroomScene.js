import { CircleGeometry, Mesh, MeshStandardMaterial } from 'three';
import { Scene } from '@/core/Scene.js';
import { createForestEdge, createReflections } from '@/effects/reflections.js';
import { Car } from '@/entities/Car.js';
import { Atmosphere } from '@/rendering/Atmosphere.js';
import { DEFAULT_THEME, THEMES } from '@/tracks/themes.js';
import { createButton, h } from '@/ui/dom.js';
import { SCENES } from '@/utils/constants.js';
import { clamp, lerp } from '@/utils/math.js';
import { CAR_COLORS } from '@/vehicles/CarColorSystem.js';

/** Radians per second, and per pixel when turned by hand. */
const TURN_SPEED = 0.25;
const DRAG = 0.008;
/** Lowest and highest camera, in radians above the ground. */
const HEIGHTS = [0.03, 0.75];
/** Metres from the car on a wide screen, and narrowest angle of view that the car fits in. */
const DISTANCE = 7.2;
const FOV = 38;
const NARROW = 1.35;

/** A morning in autumn, when the sun is low enough to draw the lines of the car. */
const STAGE = { place: 'germany', season: 2, timeOfDay: 'day', weather: 'clear' };
/** Only the car is sharp, as in a photo. See rendering/PostProcess.js. */
const LENS = {
  speed: 0,
  aberration: 0,
  vignette: 0.3,
  drops: 0,
  cars: [],
  focus: { distance: DISTANCE, aperture: 6 },
};

/** Turns around the player's car, to look at it and choose its color. */
export class ShowroomScene extends Scene {
  /** Where the camera is around the car. It starts at the front left. */
  #turn = 0.7;
  #previousTurn = 0.7;
  #height = 0.2;
  /** The car turns by itself until someone does it. */
  #isTurning = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  enter(game) {
    super.enter(game);
    this.setAtmosphere(new Atmosphere(STAGE));
    this.screen = { ...LENS };

    const ground = new Mesh(
      new CircleGeometry(60, 48).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ color: '#5b574e', roughness: 1 }),
    );
    ground.receiveShadow = true;
    const { grass } = THEMES[DEFAULT_THEME];
    const forest = [
      { distance: 38, height: 9, color: grass },
      { distance: 30, height: 6, color: '#2f4a28' },
    ].map(createForestEdge);
    // Not the same trees one behind the other.
    forest[0].rotation.y = 1;
    this.root.add(ground, ...forest);
    this.car = this.add(new Car({ paint: game.settings.get('paint') }));
    this.camera.fov = FOV;
    this.#createPanel();
    this.#listen();
  }

  prepareGraphics(renderer) {
    const ground = THEMES[DEFAULT_THEME].grass;
    const reflections = createReflections(renderer, { atmosphere: this.atmosphere, ground });
    this.signal.addEventListener('abort', () => reflections.dispose(), { once: true });
    this.car.setReflections(reflections.texture);
  }

  update(dt) {
    super.update(dt);
    if (this.#isTurning) this.#turn += TURN_SPEED * dt;
  }

  savePrevious() {
    super.savePrevious();
    this.#previousTurn = this.#turn;
  }

  interpolate(alpha) {
    super.interpolate(alpha);
    const turn = lerp(this.#previousTurn, this.#turn, alpha);
    const { clientWidth, clientHeight } = this.game.canvas;
    // Further away on a narrow screen, for the car to fit.
    const distance = DISTANCE * Math.max(NARROW / (clientWidth / clientHeight), 1);
    this.screen.focus.distance = distance - 0.8;
    const across = Math.cos(this.#height) * distance;
    this.camera.position.set(
      Math.sin(turn) * across,
      0.55 + Math.sin(this.#height) * distance,
      Math.cos(turn) * across,
    );
    this.camera.lookAt(0, 0.45, 0);
    this.camera.updateProjectionMatrix();
  }

  #createPanel() {
    const { settings } = this.game;
    const name = h('output', {});
    const show = (id) => {
      name.textContent = CAR_COLORS[id].name;
      this.car.setPaint(id);
    };
    const swatches = Object.entries(CAR_COLORS).map(([id, color]) => {
      const input = h('input', { type: 'radio', name: 'paint', value: id });
      input.checked = id === settings.get('paint');
      input.setAttribute('aria-label', color.name);
      input.style.setProperty('--color', color.hex);
      input.addEventListener('change', () => {
        settings.set('paint', id);
        show(id);
      });
      return input;
    });
    const colors = h('fieldset', {}, h('legend', {}, 'Color: ', name), ...swatches);
    const back = createButton({ label: 'Back', action: () => this.#goBack() });
    this.addUI(
      h('section', { className: 'screen showroom' }, h('h1', {}, 'e-208 GTI'), colors, back),
    );
    show(settings.get('paint'));
    swatches.find(({ checked }) => checked).focus();
  }

  #listen() {
    const { signal } = this;
    const { canvas } = this.game;
    window.addEventListener('keydown', ({ code }) => code === 'Escape' && this.#goBack(), {
      signal,
    });
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        this.#isTurning = false;
        canvas.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (event) => {
        if (!canvas.hasPointerCapture(event.pointerId)) return;
        this.#turn -= event.movementX * DRAG;
        this.#height = clamp(this.#height + event.movementY * DRAG, ...HEIGHTS);
      },
      { signal },
    );
  }

  #goBack() {
    if (this.active) this.game.scenes.change(SCENES.MENU);
  }
}
