import { Box3Helper, Vector3 } from 'three';
import { System } from '@/core/System.js';
import { COLORS, DEBUG_KEY, DEBUG_DAMAGE_KEY, LAYERS } from '@/utils/constants.js';
import { radToDeg } from '@/utils/math.js';

/** How often the figures are refreshed, in milliseconds. */
const REFRESH_INTERVAL = 250;

/** Health taken by the damage key. */
const TEST_DAMAGE = 15;

/** Shows performance figures and hitboxes. Add it before the RenderSystem. */
export class DebugSystem extends System {
  #helpers = new WeakMap();
  #frames = 0;
  #updates = 0;
  #slowestFrame = 0;
  #lastFrame = 0;
  #lastRefresh = 0;

  constructor({ renderSystem, enabled = false }) {
    super();
    this.renderSystem = renderSystem;
    this.enabled = enabled;
  }

  init(game) {
    super.init(game);
    this.panel = document.createElement('pre');
    this.panel.className = 'debug';
    game.ui.append(this.panel);
    this.#setEnabled(this.enabled);

    window.addEventListener('keydown', (event) => {
      if (event.code === DEBUG_KEY && !event.repeat) this.#setEnabled(!this.enabled);
      if (event.code === DEBUG_DAMAGE_KEY && this.enabled) this.#damagePlayer();
    });
  }

  update() {
    this.#updates += 1;
  }

  render(alpha, scene) {
    this.#showHitboxes(scene);
    if (scene.track) scene.track.debug = this.enabled;
    if (this.enabled) this.#measure(scene);
  }

  #setEnabled(enabled) {
    this.enabled = enabled;
    this.panel.hidden = !enabled;
    this.panel.textContent = 'Measuring...';
    this.#restart(performance.now());
    this.#lastFrame = this.#lastRefresh;
  }

  /** Hits the player's car from a random side, to try out damage. */
  #damagePlayer() {
    const angle = Math.random() * Math.PI * 2;
    const point = new Vector3(Math.cos(angle) * 0.9, 0.6, Math.sin(angle) * 1.95);
    this.game.scenes.current?.player?.applyDamage(TEST_DAMAGE, point);
  }

  #showHitboxes(scene) {
    for (const entity of scene.entities) {
      const visible = this.enabled && entity.hitbox !== null;
      let helper = this.#helpers.get(entity);
      if (!helper) {
        if (!visible) continue;
        helper = new Box3Helper(entity.hitbox, COLORS.hitbox);
        // Keep hitboxes visible through the objects they surround.
        helper.material.depthTest = false;
        helper.renderOrder = LAYERS.debug;
        entity.object3D.add(helper);
        this.#helpers.set(entity, helper);
      }
      helper.visible = visible;
      if (visible) helper.box = entity.hitbox;
    }
  }

  #measure(scene) {
    const now = performance.now();
    this.#frames += 1;
    this.#slowestFrame = Math.max(this.#slowestFrame, now - this.#lastFrame);
    this.#lastFrame = now;

    const elapsed = now - this.#lastRefresh;
    if (elapsed < REFRESH_INTERVAL) return;

    const perSecond = (count) => Math.round((count * 1000) / elapsed);
    const { calls, triangles } = this.renderSystem.renderer.info.render;
    this.panel.textContent = [
      `FPS        ${perSecond(this.#frames)}`,
      `Updates/s  ${perSecond(this.#updates)}`,
      `Slowest    ${this.#slowestFrame.toFixed(1)} ms`,
      `Scene      ${this.game.scenes.current.name}`,
      `Entities   ${scene.entities.size}`,
      `Draw calls ${calls}`,
      `Triangles  ${triangles}`,
      ...this.#describeForest(),
      ...(scene.player ? this.#describeCar(scene.player) : []),
    ].join('\n');
    this.#restart(now);
  }

  #describeForest() {
    const stats = this.renderSystem.forest?.stats;
    if (!stats) return [];
    return [
      `Chunks     ${stats.drawn} of ${stats.loaded}`,
      `Trees      ${stats.models} models, ${stats.sprites} flat`,
    ];
  }

  #describeCar(car) {
    return [
      '',
      `Speed      ${Math.round(car.speed * 3.6)} km/h`,
      `Surface    ${car.airborne ? 'in the air' : car.surface.name}`,
      `Slip       ${Math.round(radToDeg(car.slipAngle))}°${car.angleLocked ? ' (lock on)' : ''}`,
      `Drift      ${Math.round(car.driftScore)} pts`,
      `Boost      ${car.boost.toFixed(1)} s`,
      `Health     ${Math.round(car.health)}`,
    ];
  }

  #restart(now) {
    this.#frames = 0;
    this.#updates = 0;
    this.#slowestFrame = 0;
    this.#lastRefresh = now;
  }
}
