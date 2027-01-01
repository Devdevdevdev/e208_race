import { MANIFEST } from '@/assets/manifest.js';
import { Scene } from '@/core/Scene.js';
import { prepareTrees } from '@/environment/treeFiles.js';
import { Menu } from '@/ui/Menu.js';
import { SCENES } from '@/utils/constants.js';
import { prepareCars } from '@/vehicles/carAssets.js';

/** Loads the assets, then opens the menu. */
export class LoadingScene extends Scene {
  #panel = null;

  enter(game) {
    super.enter(game);

    this.#panel = new Menu({ title: 'Loading' }).element;
    this.bar = document.createElement('progress');
    this.bar.setAttribute('aria-label', 'Loading progress');
    this.#panel.append(this.bar);
    this.addUI(this.#panel);

    this.#load(game);
  }

  async #load(game) {
    try {
      await game.assets.load(MANIFEST, ({ ratio }) => {
        this.bar.value = ratio;
      });
      game.tracks.addLoaded(game.assets);
      prepareCars(game.assets);
      prepareTrees(game.assets);
      if (!this.signal.aborted) game.scenes.change(SCENES.MENU);
    } catch (error) {
      console.error(error, error.errors);
      if (!this.signal.aborted) this.#showError(game, error);
    }
  }

  #showError(game, error) {
    this.#panel.remove();
    const menu = new Menu({
      title: 'Loading failed',
      text: error.message,
      items: [{ label: 'Try again', action: () => game.scenes.change(SCENES.LOADING) }],
    });
    this.addUI(menu.element);
    menu.focus();
  }
}
