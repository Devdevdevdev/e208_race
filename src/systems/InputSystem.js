import { System } from '@/core/System.js';
import { clamp } from '@/utils/math.js';

/** Keys as KeyboardEvent.code: positions on the keyboard, so WASD is ZQSD on a French layout. */
const KEYS = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  boost: ['ShiftLeft', 'ShiftRight'],
  reset: ['KeyR'],
  /** Only from the gamepad: on circuits, CircuitStage.js listens to the keyboard. */
  pit: [],
};
const DRIVING_KEYS = new Set(Object.values(KEYS).flat());

/** Button numbers of the "standard" gamepad layout. */
const PAD = {
  throttle: 7,
  brake: 6,
  handbrake: 0,
  boost: 5,
  reset: 3,
  pit: 12,
  left: 14,
  right: 15,
};
/** Sticks rarely rest exactly at zero. */
const STICK_DEADZONE = 0.12;

/** Turns the keyboard and gamepad into controls for the player's car. */
export class InputSystem extends System {
  isSimulation = true;
  #pressed = new Set();

  init(game) {
    super.init(game);

    window.addEventListener('keydown', (event) => {
      // Leave browser shortcuts alone.
      if (!DRIVING_KEYS.has(event.code) || event.metaKey || event.ctrlKey || event.altKey) return;
      this.#pressed.add(event.code);
      // Stop the page from scrolling, but let the keys work in menus.
      const scene = game.scenes.current;
      if (scene?.player && !scene.isReplay) event.preventDefault();
    });
    window.addEventListener('keyup', (event) => this.#pressed.delete(event.code));
    // Key releases are missed while the window is not focused.
    window.addEventListener('blur', () => this.#pressed.clear());
  }

  update(dt, scene) {
    if (!scene.player) return;
    const keys = this.#readKeyboard();
    const pad = this.#readGamepad();

    Object.assign(scene.player.controls, {
      throttle: Math.max(keys.throttle, pad.throttle),
      brake: Math.max(keys.brake, pad.brake),
      steer: clamp(keys.right - keys.left + pad.steer, -1, 1),
      handbrake: Math.max(keys.handbrake, pad.handbrake),
      boost: Math.max(keys.boost, pad.boost),
      reset: Math.max(keys.reset, pad.reset),
      pit: pad.pit,
    });
  }

  #readKeyboard() {
    const state = {};
    for (const [action, codes] of Object.entries(KEYS)) {
      state[action] = codes.some((code) => this.#pressed.has(code)) ? 1 : 0;
    }
    return state;
  }

  #readGamepad() {
    const pad = navigator.getGamepads().find((candidate) => candidate?.mapping === 'standard');
    const value = (action) => pad?.buttons[PAD[action]]?.value ?? 0;

    const stick = pad?.axes[0] ?? 0;
    // Rescale so that steering starts from zero at the edge of the deadzone.
    const amount = Math.max(Math.abs(stick) - STICK_DEADZONE, 0) / (1 - STICK_DEADZONE);

    return {
      throttle: value('throttle'),
      brake: value('brake'),
      steer: Math.sign(stick) * amount + value('right') - value('left'),
      handbrake: value('handbrake'),
      boost: value('boost'),
      reset: value('reset'),
      pit: value('pit'),
    };
  }
}
