import { Mixer, glide } from '@/audio/Mixer.js';
import { Music } from '@/audio/Music.js';
import { RATE } from '@/audio/dsp.js';
import { StageSound } from '@/audio/StageSound.js';
import { Voice } from '@/audio/Voice.js';
import { EVENTS } from '@/core/events.js';
import { System } from '@/core/System.js';
import { SECTOR_COUNT } from '@/race/Course.js';
import { RACE_STATES } from '@/systems/RaceManager.js';
import { SCENES } from '@/utils/constants.js';
import { clamp, smoothstep } from '@/utils/math.js';

/** The limiter also makes everything about 5 dB louder. */
const VOLUME = 0.4;
const SIGNAL_VOLUME = 0.5;
/** Volume of the music in the menus and while driving, and its share left while something covers it. */
const MENU_MUSIC = 1;
const RACE_MUSIC = 0.55;
const PAUSED_MUSIC = 0.4;
const SPEECH_MUSIC = 0.55;
/** The car is a little quieter while the co-driver speaks. */
const SPEECH_WORLD = 0.7;

/**
 * Signals made of notes: [frequency in Hz, start in seconds, length in seconds]. `wave` is the shape
 * of the sound, from soft (sine) to harsh (square).
 */
const SIGNALS = {
  count: { wave: 'triangle', volume: 0.8, notes: [[440, 0, 0.18]] },
  go: { wave: 'triangle', volume: 1, notes: [[880, 0, 0.6]] },
  checkpoint: { wave: 'sine', volume: 0.35, notes: [[990, 0, 0.09]] },
  sector: {
    wave: 'sine',
    volume: 0.5,
    notes: [
      [784, 0, 0.1],
      [1047, 0.09, 0.16],
    ],
  },
  lap: {
    wave: 'triangle',
    volume: 0.6,
    notes: [
      [659, 0, 0.12],
      [784, 0.11, 0.12],
      [1047, 0.22, 0.25],
    ],
  },
  record: {
    wave: 'triangle',
    volume: 0.8,
    notes: [
      [659, 0, 0.12],
      [784, 0.1, 0.12],
      [1047, 0.2, 0.12],
      [1319, 0.3, 0.45],
    ],
  },
  warning: {
    wave: 'square',
    volume: 0.2,
    notes: [
      [220, 0, 0.14],
      [165, 0.17, 0.26],
    ],
  },
};

/** Impacts of the other cars are not heard beyond this (m). */
const HEARING_DISTANCE = 60;
/** A car this close, in metres, adds to the tension of a race. */
const DUEL_DISTANCE = 25;

/**
 * Everything that is heard. The sounds are generated when the game starts, in a worker, so there are
 * no files to load; the parts are in src/audio.
 *
 * Browsers only allow sound after a click or a key press: until then there is no mixer.
 */
export class AudioSystem extends System {
  #samples = [];
  #isReady = false;
  #hasFailed = false;
  #mixer = null;
  #music = null;
  #voice = new Voice();
  /** Sounds of the stage being driven, and the scene they belong to. */
  #stage = null;
  #scene = null;
  /** Which car is heard from inside, if any. */
  #listener = null;

  init(game) {
    super.init(game);
    this.#makeSamples();

    const unlock = () => this.#unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => this.#updateRunning());
    game.events.on(EVENTS.SETTING_CHANGED, () => this.#updateVolumes());
    this.#listen();
  }

  update(dt, scene) {
    this.#try(() => this.#updateStage(dt, scene));
  }

  render(alpha, scene) {
    this.#try(() => this.#renderSounds(scene));
  }

  /** A mistake in a sound must never stop the game: it goes on, silent. */
  #try(action) {
    if (this.#hasFailed) return;
    try {
      action();
    } catch (error) {
      this.#hasFailed = true;
      console.error('The sound stopped', error);
      this.#updateRunning();
    }
  }

  #updateStage(dt, scene) {
    // The scene below a pause menu keeps its sounds, silent.
    if (scene.overlay) {
      if (this.#stage) this.#stage.paused = true;
      this.#voice.stop();
      return;
    }
    // In a replay, the car that is shown can change.
    const listener = `${scene.cars?.indexOf(scene.player)} ${scene.isOutside}`;
    if (scene !== this.#scene || listener !== this.#listener) this.#closeStage();
    this.#listener = listener;
    if (!this.#stage && scene.player && this.#mixer?.running && this.#isReady) {
      this.#stage = new StageSound(this.#mixer, scene);
      this.#scene = scene;
    }
    if (!this.#stage) return;
    this.#stage.paused = scene.timeScale === 0;
    this.#stage.update(dt);
  }

  #renderSounds(scene) {
    if (!this.#mixer?.running || !this.#isReady) return;
    const isPaused = this.game.scenes.current.overlay;
    if (!isPaused && this.#stage && scene === this.#scene) this.#stage.render(scene.camera);
    this.#playMusic(scene, isPaused);
  }

  /** Plays one of SIGNALS. */
  play(name) {
    if (!this.#mixer?.running) return;
    const { context, signals } = this.#mixer;
    const { wave, volume, notes } = SIGNALS[name];
    for (const [frequency, delay, length] of notes) {
      const from = context.currentTime + delay;
      const oscillator = context.createOscillator();
      oscillator.type = wave;
      oscillator.frequency.value = frequency;
      const { gain } = oscillator.connect(this.#mixer.createGain(signals));
      // Starting and stopping at once would click.
      gain.setValueAtTime(0.0001, from);
      gain.exponentialRampToValueAtTime(volume, from + 0.008);
      gain.exponentialRampToValueAtTime(0.0001, from + length);
      oscillator.start(from);
      oscillator.stop(from + length);
    }
  }

  #listen() {
    const { events } = this.game;
    /** Signals are only about the player. */
    const onPlayer = (type, action) =>
      events.on(type, (payload) => payload.entry.isPlayer && action(payload));

    events.on(EVENTS.RACE_COUNTDOWN, () => this.play('count'));
    events.on(EVENTS.RACE_STARTED, () => {
      this.play('go');
      this.#stage?.cheer(0.9);
    });
    // A gate that ends a sector has its own sound, and so does the end of a lap.
    onPlayer(EVENTS.RACE_CHECKPOINT, ({ gate }) => !gate.endsSector && this.play('checkpoint'));
    onPlayer(EVENTS.RACE_SECTOR, ({ entry }) => entry.sector < SECTOR_COUNT && this.play('sector'));
    onPlayer(EVENTS.RACE_LAP, ({ isRecord }) => this.play(isRecord ? 'record' : 'lap'));
    onPlayer(EVENTS.RACE_PENALTY, () => this.play('warning'));
    onPlayer(EVENTS.RACE_MISSED, () => this.play('warning'));
    events.on(EVENTS.RACE_LAP, ({ entry: { isPlayer, finished } }) => {
      this.#stage?.cheer(isPlayer ? (finished ? 1 : 0.7) : 0.4);
    });
    events.on(EVENTS.PACE_NOTE, ({ text }) => {
      const canSpeak = this.#mixer?.running && this.game.settings.get('coDriver') === 'voice';
      if (canSpeak) this.#voice.say(text);
    });
    // The engineer waits for the end of a sentence, unlike the co-driver.
    events.on(EVENTS.RADIO, ({ text }) => {
      const canSpeak = this.#mixer?.running && this.game.settings.get('coDriver') === 'voice';
      if (canSpeak && !this.#voice.isSpeaking) this.#voice.say(text);
    });
    onPlayer(EVENTS.TRACK_LIMITS, () => this.play('warning'));
    events.on(EVENTS.COLLISION, (collision) => {
      const { car, other, solid, point } = collision;
      const { player } = car.scene;
      // Both cars tell about an impact between them. It has to be heard once.
      if (other && (other === player || (car !== player && !solid))) return;
      const distance = car === player ? 0 : point.distanceTo(player.position);
      if (distance < HEARING_DISTANCE) this.#stage?.hit(collision);
    });
  }

  #playMusic(scene, isPaused) {
    const { race, player } = scene;
    let song = player && !scene.isReplay ? 'race' : 'menu';
    if (scene.name === SCENES.LOADING) song = null;
    if (race?.state === RACE_STATES.COUNTDOWN) song = 'grid';
    this.#music.play(song);
    this.#music.tension = race ? this.#getTension(race) : 0.3;
    this.#music.update();

    const { context, music, world } = this.#mixer;
    const { isSpeaking } = this.#voice;
    let volume = this.game.settings.get('music') * (player ? RACE_MUSIC : MENU_MUSIC);
    if (isPaused) volume *= PAUSED_MUSIC;
    else if (isSpeaking) volume *= SPEECH_MUSIC;
    glide(context, music.gain, volume, 0.15);
    glide(context, world.gain, isSpeaking ? SPEECH_WORLD : 1, 0.12);
  }

  /** How exciting the race is, from 0 to 1: mostly how close the finish is. */
  #getTension({ state, player, entries, lapCount }) {
    if (state === RACE_STATES.FINISHED) return 0;
    // Practice doesn't end.
    if (lapCount === Infinity) return 0.35;
    const progress = (player.lap - 1 + clamp(player.progress, 0, 1)) / lapCount;
    const isClose = entries.some(
      ({ car, isPlayer, finished }) =>
        !isPlayer && !finished && car.position.distanceTo(player.car.position) < DUEL_DISTANCE,
    );
    const tension = 0.25 + 0.3 * progress + 0.45 * smoothstep(progress, 0.6, 0.92);
    return Math.min(tension + (isClose ? 0.1 : 0), 1);
  }

  #closeStage() {
    this.#stage?.stop();
    this.#stage = null;
    this.#scene = null;
    this.#voice.stop();
  }

  #makeSamples() {
    // Written like this, in one piece, for Vite to include the worker in the build.
    const worker = new Worker(new URL('../audio/sampleWorker.js', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', ({ data }) => {
      if (data.isLast) this.#isReady = true;
      else if (this.#mixer) this.#mixer.addSample(data, RATE);
      else this.#samples.push(data);
    });
    // The game works without sound.
    worker.addEventListener('error', (event) => console.error('Sounds could not be made', event));
  }

  #unlock() {
    if (!this.#mixer) {
      this.#mixer = new Mixer(new AudioContext());
      this.#music = new Music(this.#mixer);
      for (const sample of this.#samples) this.#mixer.addSample(sample, RATE);
      this.#samples = [];
      this.#mixer.signals.gain.value = SIGNAL_VOLUME;
      this.#mixer.music.gain.value = 0;
      this.#updateVolumes();
    }
    this.#updateRunning();
  }

  #updateVolumes() {
    const volume = this.game.settings.get('volume');
    this.#voice.volume = volume;
    if (!this.#mixer) return;
    glide(this.#mixer.context, this.#mixer.master.gain, VOLUME * volume);
    this.#updateRunning();
  }

  /** Everything stops while the game is in another tab, or if the sound is off. */
  #updateRunning() {
    if (!this.#mixer) return;
    const { context } = this.#mixer;
    const isOn = this.game.settings.get('volume') > 0 && !this.#hasFailed;
    const shouldRun = isOn && !document.hidden;
    if (!shouldRun) this.#voice.stop();
    if (shouldRun === (context.state === 'running')) return;
    // Refused until the player has done something. The next click tries again.
    (shouldRun ? context.resume() : context.suspend()).catch(() => {});
  }
}
