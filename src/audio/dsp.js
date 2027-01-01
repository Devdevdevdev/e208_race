/** Samples per second of every generated sound. */
export const RATE = 44100;

/** An empty sound. */
export const createSamples = (seconds) => new Float32Array(Math.round(seconds * RATE));

export const createNoise = (seconds, random) => {
  const samples = createSamples(seconds);
  for (let i = 0; i < samples.length; i += 1) samples[i] = random() * 2 - 1;
  return samples;
};

/** How many samples share the same settings when a filter moves. */
const FILTER_BLOCK = 64;

/** Two-pole filters, from the "Audio EQ Cookbook" by Robert Bristow-Johnson. */
const getCoefficients = (type, frequency, q) => {
  const angle = (2 * Math.PI * Math.min(frequency, RATE * 0.45)) / RATE;
  const cos = Math.cos(angle);
  const alpha = Math.sin(angle) / (2 * q);
  const a0 = 1 + alpha;
  const feedback = [(-2 * cos) / a0, (1 - alpha) / a0];
  if (type === 'lowpass') {
    const b = (1 - cos) / 2 / a0;
    return [b, b * 2, b, ...feedback];
  }
  if (type === 'highpass') {
    const b = (1 + cos) / 2 / a0;
    return [b, -b * 2, b, ...feedback];
  }
  return [alpha / a0, 0, -alpha / a0, ...feedback];
};

/**
 * Filters a sound in place, and returns it. `type` is lowpass, highpass or bandpass; `frequency` is
 * in Hz, or a function that gives it from the time in seconds.
 */
export function filter(samples, type, frequency, q = 0.7) {
  const isMoving = typeof frequency === 'function';
  let [b0, b1, b2, a1, a2] = getCoefficients(type, isMoving ? frequency(0) : frequency, q);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < samples.length; i += 1) {
    if (isMoving && i % FILTER_BLOCK === 0) {
      [b0, b1, b2, a1, a2] = getCoefficients(type, frequency(i / RATE), q);
    }
    const x = samples[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    samples[i] = y;
  }
  return samples;
}

/** Changes the volume in place. `volume` is a number, or a function of the time in seconds. */
export function shape(samples, volume) {
  const isMoving = typeof volume === 'function';
  for (let i = 0; i < samples.length; i += 1) samples[i] *= isMoving ? volume(i / RATE) : volume;
  return samples;
}

/** Adds a sound to another one, in place. */
export function mix(target, source, volume = 1) {
  for (let i = 0; i < Math.min(target.length, source.length); i += 1) {
    target[i] += source[i] * volume;
  }
  return target;
}

/** Rounds off what is too loud, which adds harmonics. */
export function saturate(samples, drive) {
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.tanh(samples[i] * drive);
  return samples;
}

/**
 * Adds a short ringing sound, like a stone or a drop. It fades to a third in `decay` seconds, while
 * its frequency goes from `frequency` to `end`. Past the end of the sound, it goes on at the start:
 * a loop made only of these has no seam.
 */
export function addGrain(target, at, { frequency, end = frequency, decay, volume }) {
  const first = Math.round(at * RATE);
  const count = Math.min(Math.round(decay * 6 * RATE), target.length);
  let phase = 0;
  for (let i = 0; i < count; i += 1) {
    const time = i / RATE / decay;
    phase += (2 * Math.PI * (end + (frequency - end) * Math.exp(-time))) / RATE;
    target[(first + i) % target.length] += Math.sin(phase) * Math.exp(-time) * volume;
  }
}

/** A random curve that goes smoothly from one value to the next, `rate` times a second. */
export function createWander(random, rate, seconds) {
  const values = Array.from({ length: Math.ceil(seconds * rate) + 2 }, random);
  return (time) => {
    const place = Math.min(time * rate, values.length - 1.001);
    const index = Math.floor(place);
    const share = (1 - Math.cos((place - index) * Math.PI)) / 2;
    return values[index] + (values[index + 1] - values[index]) * share;
  };
}

/** Makes a sound that can repeat: its last `fade` seconds are blended into its start. */
export function toLoop(samples, fade) {
  const overlap = Math.round(fade * RATE);
  const loop = samples.slice(0, samples.length - overlap);
  for (let i = 0; i < overlap; i += 1) {
    const angle = ((i / overlap) * Math.PI) / 2;
    loop[i] = samples[i] * Math.sin(angle) + samples[loop.length + i] * Math.cos(angle);
  }
  return loop;
}

/** Average level of a sound. */
export function getLevel(samples) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export function getPeak(samples) {
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return peak;
}
