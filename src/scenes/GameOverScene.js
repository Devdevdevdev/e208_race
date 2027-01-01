import { Scene } from '@/core/Scene.js';
import { POINTS } from '@/race/championships.js';
import { createButton, h } from '@/ui/dom.js';
import { createClassification, createReplayButton, createResultsTable } from '@/ui/Results.js';
import { SCENES } from '@/utils/constants.js';
import { getOrdinal } from '@/utils/format.js';
import { formatTime } from '@/utils/time.js';

/** How a single race ended. See GameplayScene for `results`. */
export class GameOverScene extends Scene {
  enter(game, { stage, results, recording = null }) {
    super.enter(game);
    const { position, classification } = results;
    const isAlone = classification.length === 1;
    const again = createButton({
      label: 'Race again',
      action: () => game.scenes.change(SCENES.GAMEPLAY, stage),
    });
    const place = position === 1 ? 'You win!' : `${getOrdinal(position)} place`;
    this.addUI(
      h(
        'section',
        { className: 'screen race-results' },
        h('p', { className: 'note' }, game.tracks.get(stage.track).name),
        h('h1', {}, isAlone ? 'Stage complete' : place),
        h('p', {}, this.#describe(results)),
        h(
          'div',
          { className: 'columns' },
          isAlone ? null : createClassification(classification, POINTS),
          createResultsTable(results),
        ),
        h(
          'div',
          { className: 'actions' },
          again,
          createReplayButton(this, recording),
          createButton({ label: 'Main menu', action: () => game.scenes.change(SCENES.MENU) }),
        ),
      ),
    );
    again.focus();
  }

  #describe({ position, classification, time, penaltyTime, isRecord }) {
    const parts = [formatTime(time + penaltyTime)];
    if (classification.length > 1) parts.push(`+${POINTS[position - 1] ?? 0} points`);
    if (isRecord) parts.push('new best lap!');
    return parts.join(' · ');
  }
}
