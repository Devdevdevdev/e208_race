import { Scene } from '@/core/Scene.js';
import { MAX_LEVEL, UPGRADES } from '@/entities/CarUpgrades.js';
import { createButton, h } from '@/ui/dom.js';
import { SCENES } from '@/utils/constants.js';
import { formatMoney } from '@/utils/format.js';

/** Where prize money becomes a better car. */
export class GarageScene extends Scene {
  #screen = null;

  enter(game) {
    super.enter(game);
    this.#show();
    window.addEventListener('keydown', ({ code }) => code === 'Escape' && this.#goBack(), {
      signal: this.signal,
    });
  }

  #goBack() {
    if (this.active) this.game.scenes.change(SCENES.CAREER);
  }

  /** `bought` is the part that was just improved, to keep the keyboard's place. */
  #show(bought) {
    const { career } = this.game;
    this.#screen?.remove();
    const parts = Object.keys(UPGRADES).map((id) => this.#createPart(id));
    const back = createButton({ label: 'Back', action: () => this.#goBack() });
    this.#screen = h(
      'section',
      { className: 'screen garage' },
      h('h1', {}, 'Garage'),
      h('p', { role: 'status' }, `You have ${formatMoney(career.money)}`),
      h('div', { className: 'parts' }, ...parts),
      h('p', { className: 'note' }, 'Your car is repaired for free, and only used in the career.'),
      back,
    );
    this.addUI(this.#screen);
    const next = this.#screen.querySelector(`[data-part="${bought}"] button:enabled`);
    (next ?? this.#screen.querySelector('button:enabled')).focus();
  }

  #createPart(id) {
    const { career } = this.game;
    const { name, effects } = UPGRADES[id];
    const level = career.upgrades[id];
    const price = career.getPrice(id);
    const dots = '●'.repeat(level) + '○'.repeat(MAX_LEVEL - level);
    const levels = h('span', { className: 'level' }, dots);
    levels.setAttribute('role', 'img');
    levels.setAttribute('aria-label', `level ${level} of ${MAX_LEVEL}`);

    const button = createButton({
      label: price === null ? 'Best level' : `Buy · ${formatMoney(price)}`,
      disabled: !career.canBuy(id),
      action: () => {
        career.buy(id);
        this.#show(id);
      },
    });
    button.setAttribute('aria-label', `${name}: ${button.textContent}`);
    const part = h(
      'article',
      {},
      h('h2', {}, name, ' ', levels),
      h('p', {}, h('b', {}, 'Now: '), level > 0 ? effects[level - 1] : 'standard'),
      price === null ? null : h('p', {}, h('b', {}, 'Next: '), effects[level]),
      button,
    );
    part.dataset.part = id;
    return part;
  }
}
