import { Scene } from '@/core/Scene.js';
import { POINTS } from '@/race/championships.js';
import { PLAYER, SESSIONS } from '@/systems/ChampionshipManager.js';
import { createButton, createTable, h } from '@/ui/dom.js';
import { createClassification, createReplayButton, createStandings } from '@/ui/Results.js';
import { SCENES } from '@/utils/constants.js';
import { formatMoney } from '@/utils/format.js';
import { formatTime } from '@/utils/time.js';

/**
 * How qualifying or a race of a championship ended.
 * - session, title, track: what was driven
 * - order: after qualifying, [{ name, time }]; after a race, see RaceManager.classify()
 * - reward, standings: after a race only, see ChampionshipManager.finishRace()
 */
export class SessionResultScene extends Scene {
  enter(game, { session, title, track, order, reward, standings, recording = null }) {
    super.enter(game);
    const isRace = session === SESSIONS.RACE;
    // The other championships tell it in the notes.
    const isRally = !reward?.notes.some((text) => /champion/.test(text));
    const button = createButton({
      label: 'Continue',
      action: () => this.active && game.scenes.change(SCENES.CAREER),
    });
    const tables = isRace
      ? [createClassification(order, POINTS), createStandings(standings)]
      : [this.#createGrid(order)];
    this.addUI(
      h(
        'section',
        { className: 'screen' },
        h('p', { className: 'note' }, title),
        h('h1', {}, track),
        h('p', {}, isRace ? this.#describeRace(order, reward) : this.#describeGrid(order)),
        ...(reward?.notes ?? []).map((text) => h('p', {}, text)),
        reward?.position && isRally ? h('p', {}, this.#describeSeason(reward)) : null,
        h('div', { className: 'columns' }, ...tables),
        button,
        createReplayButton(this, recording),
      ),
    );
    button.focus();
  }

  #describeGrid(order) {
    const place = order.findIndex(({ name }) => name === PLAYER);
    const start = `You start from position ${place + 1} of ${order.length}`;
    return order[place].time === null ? `${start}: no valid lap` : start;
  }

  #describeRace(order, { points, prize, xp }) {
    const place = order.findIndex(({ name }) => name === PLAYER);
    if (order[place].retired) return 'Retired: no points and no prize money';
    return `Position ${place + 1} of ${order.length} · +${points} points · +${formatMoney(prize)} · +${xp} XP`;
  }

  #describeSeason({ position, bonus, unlocked }) {
    const parts = [
      position === 1
        ? 'You are the champion!'
        : `You finish the championship in position ${position}`,
    ];
    if (bonus > 0) parts.push(`bonus: ${formatMoney(bonus)}`);
    if (unlocked) parts.push(`${unlocked} championship unlocked!`);
    return parts.join(' · ');
  }

  #createGrid(order) {
    const [{ time: pole }] = order;
    const rows = order.map(({ name, time }, i) => {
      const gap = i === 0 || time === null ? '' : `+${(time - pole).toFixed(2)}`;
      return {
        cells: [i + 1, name, time === null ? 'no time' : formatTime(time), gap],
        className: name === PLAYER ? 'player' : '',
      };
    });
    return createTable({ caption: 'Starting grid', rows, className: 'classification' });
  }
}
