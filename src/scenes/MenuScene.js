import { Scene } from '@/core/Scene.js';
import { Menu } from '@/ui/Menu.js';
import { SCENES, TEST_GROUND } from '@/utils/constants.js';
import { formatMoney } from '@/utils/format.js';
import { getCarColor } from '@/vehicles/CarColorSystem.js';

/** Title screen, where the player picks a track. */
export class MenuScene extends Scene {
  enter(game) {
    super.enter(game);
    const drive = (track) => () => game.scenes.change(SCENES.GAMEPLAY, { track });

    const { championship, money } = game.career;
    const career = {
      label: 'Career',
      detail: championship
        ? `${championship.name} championship · ${formatMoney(money)}`
        : 'championships, prize money and car upgrades',
      action: () => game.scenes.change(SCENES.CAREER),
    };
    const tracks = game.tracks.list.map(({ id, name, difficulty, timeOfDay, weather }) => ({
      label: name,
      detail: [difficulty, timeOfDay, weather].join(' · '),
      action: drive(id),
    }));
    const circuits = {
      label: 'Circuit racing',
      detail: 'permanent, street, oval, club and rallycross · slicks, DRS and pit stops',
      action: () => game.scenes.change(SCENES.CIRCUIT),
    };
    const items = [career, circuits, ...tracks];
    items.push({
      label: 'New random track',
      detail: 'choose its length, theme and more',
      action: () => game.scenes.change(SCENES.GENERATOR),
    });
    items.push({
      label: 'Your car',
      detail: `e-208 GTI · ${getCarColor(game.settings.get('paint')).name}`,
      action: () => game.scenes.change(SCENES.SHOWROOM),
    });
    items.push({
      label: 'Car setup',
      detail: 'suspension, drivetrain, aero, tyres and brakes',
      action: () => game.scenes.change(SCENES.SETUP),
    });
    items.push({
      label: 'Settings',
      detail: 'sound, music, screen effects, opponents and more',
      action: () => game.scenes.change(SCENES.SETTINGS),
    });
    if (import.meta.env.DEV) {
      items.push({ label: 'Test ground', detail: 'development only', action: drive(TEST_GROUND) });
    }

    const menu = new Menu({
      title: 'Forest Rally',
      text: 'Start a career, go to a circuit, or choose a track for a single race. Press Esc while driving to pause.',
      items,
    });
    this.addUI(menu.element);
    menu.focus();
  }
}
