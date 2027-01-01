import { glide } from '@/audio/Mixer.js';
import { SONGS } from '@/audio/songs.js';
import { smoothstep } from '@/utils/math.js';

const STEPS = 16;
/** Notes are given to the browser this long before they play (s), so that a slow frame isn't heard. */
const LOOK_AHEAD = 0.6;
const START_DELAY = 0.08;
/** Seconds for a layer to come in, and for a song to go. */
const LAYER_FADE = 0.7;
const SONG_FADE = 0.35;

const toFrequency = (note) => 440 * 2 ** ((note - 69) / 12);

/**
 * Plays songs, note by note. `tension`, from 0 to 1, brings in the layers of a song one after the
 * other.
 */
export class Music {
  tension = 0;
  #mixer;
  /** Name and data of the song, its nodes, and the next step to play: { index, time }. */
  #name = null;
  #song = null;
  #output = null;
  #layers = [];
  #step = null;

  constructor(mixer) {
    this.#mixer = mixer;
  }

  /** Changes to a song, or to silence with null. The one already playing goes on. */
  play(name) {
    if (name === this.#name) return;
    this.#stop();
    this.#name = name;
    if (!name) return;
    const { context, music } = this.#mixer;
    this.#song = SONGS[name];
    this.#output = this.#mixer.createGain(music, this.#song.volume);
    // Echo, three steps later.
    const delay = context.createDelay(1);
    delay.delayTime.value = this.#stepLength * 3;
    const feedback = this.#mixer.createGain(delay, 0.35);
    delay.connect(feedback);
    delay.connect(this.#mixer.createGain(this.#output, 0.35));
    this.#layers = this.#song.layers.map((layer) => {
      const gain = this.#mixer.createGain(this.#output, this.#getVolume(layer));
      if (layer.instrument === 'pluck' || layer.instrument === 'lead') gain.connect(delay);
      return { ...layer, gain };
    });
    this.#step = { index: 0, time: context.currentTime + START_DELAY };
  }

  /** Call once per frame. */
  update() {
    if (!this.#name || !this.#mixer.running) return;
    const { context } = this.#mixer;
    for (const layer of this.#layers) {
      glide(context, layer.gain.gain, this.#getVolume(layer), LAYER_FADE);
    }
    const step = this.#step;
    while (step.time < context.currentTime + LOOK_AHEAD) {
      // After a long freeze, what should have been played is skipped.
      if (step.time >= context.currentTime) this.#playStep(step);
      step.index += 1;
      step.time += this.#stepLength;
    }
  }

  /** Seconds */
  get #stepLength() {
    return 60 / this.#song.tempo / 4;
  }

  #getVolume({ from, volume }) {
    if (from === undefined || from === 0) return volume;
    return volume * smoothstep(this.tension, from - 0.05, from + 0.1);
  }

  #playStep({ index, time }) {
    const bar = Math.floor(index / STEPS);
    const chord = this.#song.chords[bar % this.#song.chords.length];
    for (const layer of this.#layers) {
      if (this.#getVolume(layer) === 0) continue;
      const pattern = layer.patterns[bar % layer.patterns.length];
      const symbol = pattern[index % STEPS];
      if (symbol === '.' || symbol === '-') continue;
      const play = INSTRUMENTS[layer.instrument];
      if (symbol === 'x') {
        play(this.#mixer, layer.gain, time);
        continue;
      }
      let held = 1;
      while (pattern[(index % STEPS) + held] === '-') held += 1;
      const degrees = layer.isChord ? [0, 1, 2] : [Number(symbol)];
      for (const degree of degrees) {
        const octave = (layer.octave ?? 0) + Math.floor(degree / 3);
        const frequency = toFrequency(chord[degree % 3] + octave * 12);
        play(this.#mixer, layer.gain, time, frequency, held * this.#stepLength);
      }
    }
  }

  #stop() {
    if (!this.#output) return;
    const output = this.#output;
    glide(this.#mixer.context, output.gain, 0, SONG_FADE);
    // Not at once: the last notes were already given to the browser.
    setTimeout(() => output.disconnect(), SONG_FADE * 6000);
    this.#output = null;
    this.#layers = [];
  }
}

/** A note that rises in `attack` seconds, stays until `length`, then fades in `release`. */
function createEnvelope(mixer, output, time, { volume = 1, attack = 0.005, length, release }) {
  const envelope = mixer.createGain(output);
  envelope.gain.setValueAtTime(0, time);
  envelope.gain.linearRampToValueAtTime(volume, time + attack);
  envelope.gain.setTargetAtTime(0, Math.max(time + length, time + attack), release / 4);
  return envelope;
}

function playTone(mixer, output, time, { type, frequency, detune = 0, end }) {
  const oscillator = mixer.context.createOscillator();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  oscillator.detune.value = detune;
  oscillator.connect(output);
  oscillator.start(time);
  oscillator.stop(end);
  return oscillator;
}

function playNoise(mixer, output, time, length) {
  const source = mixer.context.createBufferSource();
  source.buffer = mixer.getBuffer('noise');
  source.connect(output);
  source.start(time, Math.random() * 0.5);
  source.stop(time + length);
}

/** Each plays one note: (mixer, output, time, frequency, length). Drums only take the first three. */
const INSTRUMENTS = {
  kick(mixer, output, time) {
    const envelope = createEnvelope(mixer, output, time, {
      attack: 0.002,
      length: 0.03,
      release: 0.3,
    });
    const tone = playTone(mixer, envelope, time, { type: 'sine', frequency: 150, end: time + 0.4 });
    tone.frequency.setValueAtTime(150, time);
    tone.frequency.exponentialRampToValueAtTime(46, time + 0.09);
  },
  snare(mixer, output, time) {
    const noise = createEnvelope(mixer, output, time, { volume: 0.6, length: 0.01, release: 0.2 });
    playNoise(mixer, mixer.createFilter(noise, 'bandpass', 2100, 0.6), time, 0.3);
    const body = createEnvelope(mixer, output, time, { volume: 0.5, length: 0.01, release: 0.12 });
    playTone(mixer, body, time, { type: 'triangle', frequency: 190, end: time + 0.25 });
  },
  hat(mixer, output, time) {
    const envelope = createEnvelope(mixer, output, time, {
      volume: 0.5,
      attack: 0.001,
      length: 0.005,
      release: 0.06,
    });
    playNoise(mixer, mixer.createFilter(envelope, 'highpass', 7500), time, 0.1);
  },
  bass(mixer, output, time, frequency, length) {
    const end = time + length + 0.15;
    const envelope = createEnvelope(mixer, output, time, {
      volume: 0.5,
      length: length * 0.8,
      release: 0.1,
    });
    const filter = mixer.createFilter(envelope, 'lowpass', 900, 3);
    filter.frequency.setValueAtTime(1100, time);
    filter.frequency.setTargetAtTime(260, time, 0.07);
    playTone(mixer, filter, time, { type: 'sawtooth', frequency, end });
    playTone(mixer, filter, time, { type: 'square', frequency: frequency / 2, end });
  },
  pluck(mixer, output, time, frequency) {
    const end = time + 0.5;
    const envelope = createEnvelope(mixer, output, time, {
      volume: 0.35,
      length: 0.02,
      release: 0.35,
    });
    const filter = mixer.createFilter(envelope, 'lowpass', 3000, 2);
    filter.frequency.setValueAtTime(3600, time);
    filter.frequency.setTargetAtTime(700, time, 0.08);
    playTone(mixer, filter, time, { type: 'sawtooth', frequency, detune: -6, end });
    playTone(mixer, filter, time, { type: 'square', frequency, detune: 6, end });
  },
  pad(mixer, output, time, frequency, length) {
    const end = time + length + 1.2;
    const envelope = createEnvelope(mixer, output, time, {
      volume: 0.16,
      attack: 0.35,
      length,
      release: 1,
    });
    const filter = mixer.createFilter(envelope, 'lowpass', 1100);
    for (const detune of [-9, 8])
      playTone(mixer, filter, time, { type: 'sawtooth', frequency, detune, end });
  },
  lead(mixer, output, time, frequency, length) {
    const end = time + length + 0.4;
    const envelope = createEnvelope(mixer, output, time, {
      volume: 0.4,
      attack: 0.02,
      length: length * 0.9,
      release: 0.3,
    });
    const filter = mixer.createFilter(envelope, 'lowpass', 2600);
    playTone(mixer, filter, time, { type: 'triangle', frequency, end });
    playTone(mixer, filter, time, { type: 'sawtooth', frequency, detune: 7, end });
  },
};
