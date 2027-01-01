import { EVENTS } from '@/core/events.js';

/**
 * Creates scenes by name and moves between them.
 *
 * Scenes are stacked so that one can open on top of another: pausing pushes the pause scene over
 * the gameplay scene, which stays frozen until the pause scene is popped. Only the top scene
 * updates.
 *
 * Transitions are queued and applied before the next update, so it is safe to ask for one from
 * anywhere, including the middle of an update.
 */
export class SceneManager {
  #game;
  #classes = new Map();
  #stack = [];
  #queue = [];

  constructor(game) {
    this.#game = game;
  }

  /** The scene being updated. */
  get current() {
    return this.#stack.at(-1) ?? null;
  }

  /** The scene being drawn: the topmost one that isn't an overlay. */
  get visible() {
    return this.#stack.findLast((scene) => !scene.overlay) ?? null;
  }

  /** True when a transition is about to happen. */
  get transitioning() {
    return this.#queue.length > 0;
  }

  register(name, SceneClass) {
    this.#classes.set(name, SceneClass);
    return this;
  }

  /** Replaces every open scene. `params` is passed to the new scene's enter(). */
  change(name, params) {
    this.#assertRegistered(name);
    // Everything queued so far would be replaced anyway.
    this.#queue = [
      () => {
        while (this.#stack.length > 0) this.#stack.pop().exit();
        this.#open(name, params);
      },
    ];
  }

  /** Opens a scene on top of the current one, which freezes. */
  push(name, params) {
    this.#assertRegistered(name);
    this.#queue.push(() => {
      // Drop the leftover motion, or the frozen scene would jitter between its last two updates.
      this.current?.savePrevious();
      this.#open(name, params);
    });
  }

  /** Closes the current scene and resumes the one below. */
  pop() {
    this.#queue.push(() => {
      if (this.#stack.length < 2) throw new Error('No scene to go back to');
      this.#stack.pop().exit();
    });
  }

  /** Called by the game before each update. */
  applyPending() {
    if (!this.transitioning) return;
    const previous = this.current?.name ?? null;
    const queue = this.#queue;
    this.#queue = [];
    for (const transition of queue) transition();
    this.#game.events.emit(EVENTS.SCENE_CHANGED, { name: this.current.name, previous });
  }

  #open(name, params) {
    const SceneClass = this.#classes.get(name);
    const scene = new SceneClass(name);
    this.#stack.push(scene);
    scene.enter(this.#game, params);
  }

  #assertRegistered(name) {
    if (!this.#classes.has(name)) throw new Error(`Unknown scene: "${name}"`);
  }
}
