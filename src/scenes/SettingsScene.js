import { Scene } from '@/core/Scene.js';
import { SETTINGS } from '@/core/Settings.js';
import { createButton, h } from '@/ui/dom.js';
import { SCENES } from '@/utils/constants.js';

/** Choices of the player, saved as soon as they change. */
export class SettingsScene extends Scene {
  /** True after a first click on the button that erases the career. */
  #isErasing = false;

  enter(game) {
    super.enter(game);
    const fields = Object.entries(SETTINGS).map(([name, { label, options }]) => {
      const select = h('select');
      options.forEach(([, text], i) => select.add(new Option(text, i)));
      select.value = options.findIndex(([value]) => value === game.settings.get(name));
      select.addEventListener('change', () => game.settings.set(name, options[select.value][0]));
      return h('label', {}, label, select);
    });

    const note = h('p', { className: 'note' }, 'Best laps are kept.');
    note.hidden = true;
    const erase = createButton({
      label: 'Erase career',
      action: () => {
        if (this.#isErasing) {
          game.career.reset();
          erase.textContent = 'Career erased';
          erase.disabled = true;
          return;
        }
        this.#isErasing = true;
        erase.textContent = 'Erase it for good?';
        note.hidden = false;
      },
    });
    const back = createButton({ label: 'Back', action: () => this.#goBack() });

    const heading = h('h1', {}, 'Settings');
    const form = h('div', { className: 'fields' }, ...fields);
    this.addUI(h('section', { className: 'screen settings' }, heading, form, back, erase, note));
    form.querySelector('select').focus();
    window.addEventListener('keydown', ({ code }) => code === 'Escape' && this.#goBack(), {
      signal: this.signal,
    });
  }

  #goBack() {
    if (this.active) this.game.scenes.change(SCENES.MENU);
  }
}
