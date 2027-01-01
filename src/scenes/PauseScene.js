import { EVENTS } from '@/core/events.js';
import { Scene } from '@/core/Scene.js';
import { SESSIONS } from '@/systems/ChampionshipManager.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { Menu } from '@/ui/Menu.js';
import { SCENES } from '@/utils/constants.js';
import { formatTime } from '@/utils/time.js';

/** What leaving does in each session of a championship. A single race is just left. */
const EXITS = {
  [SESSIONS.PRACTICE]: { label: 'End practice' },
  [SESSIONS.QUALIFYING]: { label: 'End qualifying', detail: 'your best lap so far counts' },
  [SESSIONS.RACE]: { label: 'Retire', detail: 'last place, no points' },
};

/** The same for a part of a weekend on a circuit. */
function getSession({ part }) {
  if (part === 'practice') return SESSIONS.PRACTICE;
  return part === 'race' ? SESSIONS.RACE : SESSIONS.QUALIFYING;
}

/** Pause menu, shown over the frozen stage. */
export class PauseScene extends Scene {
  overlay = true;

  /** `race` is the RaceManager, or null on the test ground. `car` is the player's, and `recording` the race so far. */
  enter(game, { stage, race, car, recording = null }) {
    super.enter(game);
    const { session, circuit, weekend } = stage;
    const inEvent = weekend ? getSession(circuit) : session;
    const quit = inEvent
      ? {
          ...(race.state === RACE_STATES.FINISHED ? { label: 'See results' } : EXITS[inEvent]),
          action: () => game.events.emit(EVENTS.RACE_OVER),
        }
      : { label: 'Quit to menu', action: () => game.scenes.change(SCENES.MENU) };
    // Not in the middle of a race.
    const canChangeSetup = !race || inEvent === SESSIONS.PRACTICE;
    const setup = {
      label: 'Car setup',
      detail: 'with new tyres',
      action: () => game.scenes.push(SCENES.SETUP, { from: session && SCENES.CAREER, car }),
    };
    const restart = {
      label: 'Restart',
      action: () => game.scenes.change(SCENES.GAMEPLAY, stage),
    };
    const replay = {
      label: 'Replay',
      detail: 'the race so far',
      action: () => game.scenes.push(SCENES.REPLAY, { recording }),
    };
    const menu = new Menu({
      title: 'Paused',
      text: race && this.#describe(race),
      items: [
        { label: 'Resume', detail: 'Esc', action: () => this.#resume() },
        ...(recording ? [replay] : []),
        ...(canChangeSetup ? [setup] : []),
        // A part of a weekend is only driven once.
        ...(weekend && inEvent !== SESSIONS.PRACTICE ? [] : [restart]),
        quit,
      ],
    });
    this.addUI(menu.element);
    menu.focus();

    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code === 'Escape' && !event.repeat) this.#resume();
      },
      { signal: this.signal },
    );
  }

  #describe({ state, player, lapCount, entries, time }) {
    if (state === RACE_STATES.COUNTDOWN) return 'Waiting for the start';
    const parts = [formatTime(time)];
    parts.unshift(lapCount === Infinity ? `Lap ${player.lap}` : `Lap ${player.lap} of ${lapCount}`);
    if (entries.length > 1) parts.unshift(`P${player.position} of ${entries.length}`);
    return parts.join(' · ');
  }

  #resume() {
    if (this.active) this.game.scenes.pop();
  }
}
