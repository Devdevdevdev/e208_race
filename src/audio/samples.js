import { createRandom } from '../utils/random.js';
import {
  addGrain,
  createNoise,
  createSamples,
  createWander,
  filter,
  getLevel,
  getPeak,
  mix,
  saturate,
  shape,
  RATE,
  toLoop,
} from './dsp.js';

/** Loops have this average level, and other sounds this peak: volumes are set when they are played. */
const LOOP_LEVEL = 0.2;
const PEAK = 0.9;

const LOOP_LENGTH = 4;
const LOOP_FADE = 0.5;

const between = (random, min, max) => min + (max - min) * random();
/** The same, with as many between 100 and 200 as between 1000 and 2000. */
const pitchBetween = (random, min, max) => min * (max / min) ** random();

/** Many small ringing sounds, at random times. `perSecond` is how many. */
function addGrains(target, random, seconds, { perSecond, pitch, decay, volume = 1, glide = 1 }) {
  for (let i = 0; i < perSecond * seconds; i += 1) {
    const frequency = pitchBetween(random, ...pitch);
    addGrain(target, random() * seconds, {
      frequency,
      end: frequency * glide,
      decay: between(random, ...decay),
      // Mostly quiet, with a few loud ones.
      volume: volume * random() ** 3,
    });
  }
}

/** Noise between two frequencies, as a loop. */
function createNoiseLoop(random, type, frequency, q, volume = 1) {
  const noise = createNoise(LOOP_LENGTH + LOOP_FADE, random);
  filter(noise, type, frequency, q);
  shape(noise, volume);
  return toLoop(noise, LOOP_FADE);
}

/** Brings the parts of a loop to the same level before mixing them. */
const balance = (samples, volume) => shape(samples, volume / getLevel(samples));

/** What the mouth does to a voice: [Hz, sharpness, volume]. */
const VOWELS = {
  ah: [
    [800, 5, 1],
    [1250, 7, 0.6],
    [2700, 8, 0.25],
  ],
  eh: [
    [560, 5, 1],
    [1850, 8, 0.45],
    [2600, 8, 0.25],
  ],
  oh: [
    [480, 5, 1],
    [900, 6, 0.6],
    [2500, 8, 0.12],
  ],
};

/** People together. `createVoice` returns { pitch, volume, vowel }, functions of the time. */
function createVoices(seconds, count, createVoice) {
  const groups = Object.fromEntries(
    Object.keys(VOWELS).map((vowel) => [vowel, createSamples(seconds)]),
  );
  for (let i = 0; i < count; i += 1) {
    const { pitch, volume, vowel } = createVoice(i);
    const samples = groups[vowel];
    let phase = 0;
    let frequency = 0;
    let loudness = 0;
    for (let j = 0; j < samples.length; j += 1) {
      if (j % 128 === 0) {
        frequency = pitch(j / RATE);
        loudness = volume(j / RATE);
      }
      phase = (phase + frequency / RATE) % 1;
      samples[j] += (phase * 2 - 1) * loudness;
    }
  }
  const sound = createSamples(seconds);
  for (const [vowel, samples] of Object.entries(groups)) {
    for (const [frequency, sharpness, volume] of VOWELS[vowel]) {
      mix(sound, filter(samples.slice(), 'bandpass', frequency, sharpness), volume);
    }
  }
  return sound;
}

/** Hands clapping, `perSecond` times in all at each moment. */
function addClaps(target, random, seconds, perSecond) {
  for (let time = 0; time < seconds; time += -Math.log(1 - random()) / perSecond(time)) {
    const frequency = pitchBetween(random, 900, 2600);
    const volume = between(random, 0.1, 0.4);
    addGrain(target, time, { frequency, decay: 0.004, volume });
    addGrain(target, time + 0.001, { frequency: frequency * 1.7, decay: 0.003, volume });
  }
}

const createCheer = (seconds, people) => (random) => {
  // It rises at once, and fades slowly.
  const swell = (time) =>
    Math.min(time / 0.35, 1) * Math.min((seconds - time) / (seconds * 0.6), 1);
  const names = Object.keys(VOWELS);
  const sound = createVoices(seconds, people, () => {
    const start = random() * 0.6;
    const length = between(random, 0.8, seconds - 0.8);
    const base = pitchBetween(random, 150, 430);
    const wobble = createWander(random, 5, seconds);
    return {
      vowel: names[Math.floor(random() * names.length)],
      pitch: (time) =>
        base *
        (1 + 0.25 * Math.sin(Math.min((time - start) / length, 1) * Math.PI)) *
        (0.97 + 0.06 * wobble(time)),
      volume: (time) => {
        const share = (time - start) / length;
        return share < 0 || share > 1 ? 0 : Math.sin(share * Math.PI) ** 0.5 * swell(time);
      },
    };
  });
  balance(sound, 1);
  const claps = createSamples(seconds);
  addClaps(claps, random, seconds - 0.2, (time) => 20 + 160 * Math.max(swell(time), 0));
  mix(sound, claps, 1.4);
  for (let i = 0; i < 2; i += 1) {
    const at = between(random, 0.4, seconds * 0.5);
    const pitch = between(random, 1900, 2500);
    addGrain(sound, at, { frequency: pitch, end: pitch * 1.4, decay: 0.11, volume: 0.5 });
  }
  return shape(sound, (time) => Math.min((seconds - time) / 0.4, 1));
};

/** Someone on the loudspeakers, whose words get lost between the stands. */
const createAnnouncement = (seconds) => (random) => {
  const names = Object.keys(VOWELS);
  const tune = createWander(random, 2.2, seconds);
  // One voice, whose mouth changes with each syllable.
  const syllables = Array.from({ length: Math.round(seconds * 5) }, (_, i) => ({
    at: 0.1 + i * 0.19 + between(random, -0.03, 0.03),
    length: between(random, 0.1, 0.17),
    vowel: names[Math.floor(random() * names.length)],
    isPause: random() < 0.14,
  }));
  const voice = createVoices(seconds, names.length, (i) => ({
    vowel: names[i],
    pitch: (time) => 128 * (0.85 + 0.45 * tune(time)),
    volume: (time) =>
      syllables.some(
        ({ at, length, vowel, isPause }) =>
          !isPause && vowel === names[i] && time > at && time < at + length,
      )
        ? 1
        : 0,
  }));
  filter(voice, 'highpass', 420);
  filter(voice, 'lowpass', 2600);
  // The echo of the other loudspeakers.
  const sound = createSamples(seconds + 0.9);
  for (const [delay, volume] of [
    [0, 1],
    [0.17, 0.5],
    [0.39, 0.32],
    [0.71, 0.16],
  ]) {
    const start = Math.round(delay * RATE);
    for (let i = 0; i < voice.length; i += 1) {
      if (start + i < sound.length) sound[start + i] += voice[i] * volume;
    }
  }
  return shape(sound, (time) => Math.min((seconds + 0.9 - time) / 0.4, 1));
};

const createSplash = (random) => {
  const sound = createNoise(0.9, random);
  filter(sound, 'lowpass', (time) => 900 + 6500 * Math.exp(-time / 0.18));
  shape(sound, (time) => Math.min(time / 0.012, 1) * Math.exp(-time / 0.2));
  addGrains(sound, random, 0.6, {
    perSecond: 60,
    pitch: [350, 1600],
    decay: [0.01, 0.03],
    glide: 1.6,
  });
  return shape(sound, (time) => Math.min((0.9 - time) / 0.2, 1));
};

const createThunder = (random) => {
  const seconds = 7;
  const sound = createNoise(seconds, random);
  filter(sound, 'lowpass', (time) => 70 + 900 * Math.exp(-time / 0.7), 0.6);
  filter(sound, 'lowpass', (time) => 110 + 1800 * Math.exp(-time / 0.5), 0.6);
  const rolls = Array.from({ length: 6 }, () => ({
    at: random() ** 1.5 * 4,
    length: between(random, 0.35, 1.1),
    volume: between(random, 0.4, 1),
  }));
  const level = (time) =>
    rolls.reduce(
      (sum, { at, length, volume }) => {
        const since = (time - at) / length;
        return sum + (since < 0 ? 0 : volume * Math.min(since * 6, 1) * Math.exp(-since));
      },
      Math.min(time / 0.05, 1) * Math.exp(-time / 0.5),
    );
  return shape(
    sound,
    (time) => level(time) * Math.min((seconds - time) / 1.5, 1) * (1 + time * 0.8),
  );
};

const createThud = (random) => {
  const sound = shape(createNoise(0.45, random), (time) => Math.exp(-time / 0.06));
  filter(sound, 'lowpass', 1100);
  addGrain(sound, 0, { frequency: 130, end: 48, decay: 0.05, volume: 0.9 });
  // Bent metal.
  addGrains(sound, random, 0.12, {
    perSecond: 90,
    pitch: [350, 1900],
    decay: [0.01, 0.035],
    volume: 0.4,
  });
  return saturate(
    shape(sound, (time) => Math.min((0.45 - time) / 0.1, 1)),
    1.6,
  );
};

/** Sounds that repeat. Each function gets its own series of random numbers. */
export const LOOPS = {
  /** Loose stones: under the tyres, and when they are thrown at the bottom of the car. */
  gravel(random) {
    const sound = createSamples(LOOP_LENGTH);
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 420,
      pitch: [1200, 7000],
      decay: [0.0008, 0.004],
    });
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 14,
      pitch: [350, 1000],
      decay: [0.006, 0.016],
    });
    balance(sound, 1);
    return mix(sound, balance(createNoiseLoop(random, 'bandpass', 700, 0.5), 0.45));
  },
  gravelHeavy(random) {
    const sound = createSamples(LOOP_LENGTH);
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 1500,
      pitch: [700, 6000],
      decay: [0.001, 0.005],
    });
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 45,
      pitch: [250, 900],
      decay: [0.008, 0.02],
      volume: 1.6,
    });
    balance(sound, 1);
    mix(sound, balance(createNoiseLoop(random, 'bandpass', 1600, 0.4), 0.6));
    return mix(sound, balance(createNoiseLoop(random, 'lowpass', 160), 0.5));
  },
  dirt(random) {
    const sound = createSamples(LOOP_LENGTH);
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 260,
      pitch: [400, 2600],
      decay: [0.001, 0.005],
    });
    balance(sound, 0.6);
    mix(sound, balance(createNoiseLoop(random, 'lowpass', 220), 1));
    return mix(sound, balance(createNoiseLoop(random, 'bandpass', 900, 0.5), 0.35));
  },
  /** Bubbles that burst, and suction. */
  mud(random) {
    const seconds = LOOP_LENGTH + LOOP_FADE;
    const suction = createNoise(seconds, random);
    const mouth = createWander(random, 7, seconds);
    const pressure = createWander(random, 9, seconds);
    filter(suction, 'bandpass', (time) => 180 + 750 * mouth(time) ** 2, 2.5);
    shape(suction, (time) => 0.15 + pressure(time) ** 2);
    const sound = balance(toLoop(suction, LOOP_FADE), 1);
    const bubbles = createSamples(LOOP_LENGTH);
    addGrains(bubbles, random, LOOP_LENGTH, {
      perSecond: 32,
      pitch: [130, 480],
      decay: [0.012, 0.04],
      glide: 2.2,
    });
    return mix(sound, balance(bubbles, 0.8));
  },
  asphalt(random) {
    const sound = balance(createNoiseLoop(random, 'lowpass', 700, 0.5), 0.5);
    for (const [pitch, volume] of [
      [92, 0.7],
      [184, 0.6],
      [330, 0.4],
      [610, 0.2],
    ]) {
      mix(sound, balance(createNoiseLoop(random, 'bandpass', pitch, 9), volume));
    }
    return sound;
  },
  /** The stones of a kerb, about 24 each second at a rate of 1. */
  kerb(random) {
    const sound = createSamples(LOOP_LENGTH);
    const count = LOOP_LENGTH * 24;
    for (let i = 0; i < count; i += 1) {
      const at = (i * LOOP_LENGTH) / count;
      const volume = between(random, 0.75, 1);
      addGrain(sound, at, { frequency: 96, end: 62, decay: 0.012, volume });
      addGrain(sound, at, { frequency: between(random, 380, 520), decay: 0.004, volume: 0.35 });
    }
    balance(sound, 1);
    return mix(sound, balance(createNoiseLoop(random, 'lowpass', 500, 0.5), 0.35));
  },
  /** Carbon pads on carbon discs. */
  carbon(random) {
    const sound = balance(createNoiseLoop(random, 'bandpass', 420, 6), 1);
    mix(sound, balance(createNoiseLoop(random, 'bandpass', 1240, 9), 0.4));
    return mix(sound, balance(createNoiseLoop(random, 'bandpass', 2900, 1), 0.3));
  },
  grass(random) {
    const seconds = LOOP_LENGTH + LOOP_FADE;
    const rustle = filter(createNoise(seconds, random), 'highpass', 2200);
    filter(rustle, 'lowpass', 7500);
    const strokes = createWander(random, 22, seconds);
    shape(rustle, (time) => 0.2 + strokes(time) ** 2);
    const sound = balance(toLoop(rustle, LOOP_FADE), 1);
    return mix(sound, balance(createNoiseLoop(random, 'bandpass', 260, 0.6), 0.5));
  },
  /** Water thrown up by the tyres. */
  spray(random) {
    const sound = balance(createNoiseLoop(random, 'bandpass', 2600, 0.45), 1);
    const drops = createSamples(LOOP_LENGTH);
    addGrains(drops, random, LOOP_LENGTH, {
      perSecond: 110,
      pitch: [500, 2200],
      decay: [0.005, 0.018],
      glide: 1.5,
    });
    return mix(sound, balance(drops, 0.45));
  },
  /** Tyres that slide on asphalt. */
  squeal(random) {
    const seconds = LOOP_LENGTH + LOOP_FADE;
    const sound = createSamples(seconds);
    for (const [pitch, volume] of [
      [760, 1],
      [1010, 0.6],
    ]) {
      const wander = createWander(random, 18, seconds);
      let phase = 0;
      for (let i = 0; i < sound.length; i += 1) {
        phase += (pitch * (0.93 + 0.14 * wander(i / RATE))) / RATE;
        sound[i] += Math.tanh(Math.sin(phase * Math.PI * 2) * 2) * volume;
      }
    }
    filter(sound, 'lowpass', 3200);
    const loop = balance(toLoop(sound, LOOP_FADE), 1);
    return mix(loop, balance(createNoiseLoop(random, 'bandpass', 1500, 1), 0.7));
  },
  wind(random) {
    const seconds = LOOP_LENGTH + LOOP_FADE;
    const sound = createNoise(seconds, random);
    const gusts = createWander(random, 1.5, seconds);
    filter(sound, 'lowpass', (time) => 350 + 500 * gusts(time), 0.8);
    filter(sound, 'highpass', 90);
    return toLoop(
      shape(sound, (time) => 0.6 + 0.4 * gusts(time)),
      LOOP_FADE,
    );
  },
  leaves(random) {
    const seconds = LOOP_LENGTH + LOOP_FADE;
    const sound = filter(createNoise(seconds, random), 'bandpass', 3600, 0.5);
    const gusts = createWander(random, 1.2, seconds);
    const flutter = createWander(random, 14, seconds);
    return toLoop(
      shape(sound, (time) => (0.25 + gusts(time)) * (0.6 + 0.4 * flutter(time))),
      LOOP_FADE,
    );
  },
  rain(random) {
    const sound = createSamples(LOOP_LENGTH);
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 700,
      pitch: [2000, 9000],
      decay: [0.0006, 0.002],
    });
    balance(sound, 0.7);
    return mix(sound, balance(createNoiseLoop(random, 'highpass', 1400, 0.5), 1));
  },
  /** Drops on sheet metal. */
  roof(random) {
    const sound = createSamples(LOOP_LENGTH);
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 130,
      pitch: [320, 1500],
      decay: [0.004, 0.016],
    });
    addGrains(sound, random, LOOP_LENGTH, {
      perSecond: 200,
      pitch: [1800, 4200],
      decay: [0.001, 0.003],
    });
    return sound;
  },
  /** People talking, far enough not to be understood. */
  crowd(random) {
    const seconds = LOOP_LENGTH + LOOP_FADE;
    const names = Object.keys(VOWELS);
    const sound = createVoices(seconds, 26, () => {
      const base = pitchBetween(random, 95, 240);
      const tune = createWander(random, 3, seconds);
      const syllables = createWander(random, 9, seconds);
      return {
        vowel: names[Math.floor(random() * names.length)],
        pitch: (time) => base * (0.85 + 0.4 * tune(time)),
        volume: (time) => Math.max(syllables(time) - 0.45, 0),
      };
    });
    return toLoop(sound, LOOP_FADE);
  },
};

/** Sounds that play once. Several with the same name and a number are variants of each other. */
export const ONE_SHOTS = {
  splash1: createSplash,
  splash2: createSplash,
  thud1: createThud,
  thud2: createThud,
  /** Suspension at the end of its travel, after a jump. */
  landing(random) {
    const sound = shape(createNoise(0.5, random), (time) => 0.6 * Math.exp(-time / 0.05));
    filter(sound, 'lowpass', 500);
    addGrain(sound, 0, { frequency: 85, end: 42, decay: 0.07, volume: 1 });
    addGrain(sound, 0.13, { frequency: 75, end: 45, decay: 0.04, volume: 0.4 });
    addGrains(sound, random, 0.25, {
      perSecond: 70,
      pitch: [500, 1700],
      decay: [0.004, 0.012],
      volume: 0.35,
    });
    return shape(sound, (time) => Math.min((0.5 - time) / 0.1, 1));
  },
  cheer1: createCheer(3.6, 34),
  cheer2: createCheer(5.5, 48),
  thunder1: createThunder,
  thunder2: createThunder,
  thunder3: createThunder,
  announcer1: createAnnouncement(3.2),
  announcer2: createAnnouncement(4.4),
  /** The flap of the rear wing. */
  clack(random) {
    const sound = shape(createNoise(0.16, random), (time) => 0.7 * Math.exp(-time / 0.008));
    filter(sound, 'bandpass', 1900, 1);
    addGrain(sound, 0, { frequency: 640, end: 420, decay: 0.014, volume: 0.8 });
    addGrain(sound, 0.045, { frequency: 880, end: 700, decay: 0.01, volume: 0.45 });
    return shape(sound, (time) => Math.min((0.16 - time) / 0.03, 1));
  },
  /** An air gun that undoes or tightens a wheel nut. */
  wheelGun(random) {
    const seconds = 0.55;
    const sound = createSamples(seconds);
    let phase = 0;
    for (let i = 0; i < sound.length; i += 1) {
      const time = i / RATE;
      phase += (250 + 420 * Math.min(time / 0.09, 1) - 160 * Math.max(time - 0.3, 0)) / RATE;
      sound[i] = Math.tanh(Math.sin(phase * Math.PI * 2) * 3) * 0.5;
    }
    mix(sound, filter(createNoise(seconds, random), 'highpass', 2400), 0.5);
    addGrains(sound, random, 0.4, { perSecond: 45, pitch: [900, 2600], decay: [0.003, 0.008] });
    return shape(sound, (time) => Math.min(time / 0.02, 1, (seconds - time) / 0.14));
  },
  /** For the drums of the music. */
  noise: (random) => createNoise(1, random),
};

/** Makes one of the sounds above. The result is always the same. */
export function createSample(name) {
  const seed = [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) | 0, 7);
  const random = createRandom(seed);
  if (LOOPS[name]) return balance(LOOPS[name](random), LOOP_LEVEL);
  const samples = ONE_SHOTS[name](random);
  return shape(samples, PEAK / getPeak(samples));
}
