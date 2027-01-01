/** Base class for logic that runs across a whole scene (physics, input, rendering...). */
export class System {
  /** True for a system that decides what happens. It has nothing to do when a scene shows a replay. */
  isSimulation = false;

  /** Called once, when the system is added to the game. */
  init(game) {
    this.game = game;
  }

  /** update(dt, scene): runs at a fixed rate with the current scene, dt in seconds. */
  update() {}

  /**
   * render(alpha, scene): runs once per frame with the scene being drawn, which is not the current
   * one while an overlay such as the pause menu is open. alpha (0-1) is progress to the next update.
   */
  render() {}
}
