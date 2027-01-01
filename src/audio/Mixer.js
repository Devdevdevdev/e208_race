import { Vector3 } from 'three';

/** Seconds that sounds take to reach a new volume or pitch: jumps would click. */
const GLIDE = 0.04;
/** Smaller changes than this, as a share, are not heard. */
const TOLERANCE = 0.004;

const forward = new Vector3();
const targets = new WeakMap();

/** Moves a setting of a sound to a value without a click. Cheap to call at every frame. */
export function glide(context, param, value, time = GLIDE) {
  const last = targets.get(param);
  if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * TOLERANCE) return;
  targets.set(param, value);
  param.setTargetAtTime(value, context.currentTime, time);
}

/**
 * Plays sounds, and mixes them: `world` (what happens around the car), `signals` (beeps) and `music`
 * each have a volume, then everything goes through `master` and a limiter.
 */
export class Mixer {
  #samples = new Map();

  constructor(context) {
    this.context = context;
    // Turns down the loudest moments instead of letting them distort.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    limiter.connect(context.destination);

    this.master = this.createGain(limiter, 1);
    this.world = this.createGain(this.master, 1);
    this.signals = this.createGain(this.master, 1);
    this.music = this.createGain(this.master, 1);
  }

  /** True when sounds can be heard: anything played otherwise would pile up. */
  get running() {
    return this.context.state === 'running';
  }

  /** Adds a sound made by the sampleWorker. */
  addSample({ name, samples }, sampleRate) {
    const buffer = this.context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    this.#samples.set(name, buffer);
  }

  /** What a sound is made of, for those who play it in their own way. Undefined if it doesn't exist. */
  getBuffer(name) {
    return this.#samples.get(name);
  }

  createGain(output, volume = 0) {
    const gain = this.context.createGain();
    gain.gain.value = volume;
    gain.connect(output);
    return gain;
  }

  createFilter(output, type, frequency, q = 0.7) {
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    filter.connect(output);
    return filter;
  }

  /** From -1 (left) to 1 (right). */
  createPan(output, pan) {
    const panner = this.context.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(output);
    return panner;
  }

  /** Makes what goes through it come from a place in the world, see placeSource(). */
  createPlace(output, position) {
    const panner = this.context.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 9;
    panner.rolloffFactor = 1.2;
    if (position) this.#setPosition(panner, position);
    panner.connect(output);
    return panner;
  }

  /** Moves the place where a sound comes from. */
  placeSource(panner, position) {
    glide(this.context, panner.positionX, position.x, 0.02);
    glide(this.context, panner.positionY, position.y, 0.02);
    glide(this.context, panner.positionZ, position.z, 0.02);
  }

  /** Puts the ears where a camera is. */
  placeListener(camera) {
    const { listener } = this.context;
    const { x, y, z } = camera.position;
    camera.getWorldDirection(forward);
    // Older versions of Firefox only have the second way.
    if (listener.positionX) {
      this.#setPosition(listener, camera.position);
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
    } else {
      listener.setPosition(x, y, z);
      listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  /**
   * Starts a loop: { gain, source }. It is silent until its volume is set with glide(). Loops
   * started at the same `time` stay in step.
   */
  createLoop(name, output, { rate = 1, time = 0, offset = 0 } = {}) {
    const source = this.context.createBufferSource();
    source.buffer = this.getBuffer(name);
    source.loop = true;
    source.playbackRate.value = rate;
    const gain = this.createGain(output);
    source.connect(gain);
    source.start(time, offset);
    return { gain, source };
  }

  /** Plays a sound once. `position` is where it comes from in the world, or else it is everywhere. */
  play(name, { output = this.world, volume = 1, rate = 1, delay = 0, position, pan } = {}) {
    if (!this.running || !this.#samples.has(name)) return;
    const source = this.context.createBufferSource();
    source.buffer = this.getBuffer(name);
    source.playbackRate.value = rate;
    let end = output;
    if (position) end = this.createPlace(output, position);
    else if (pan !== undefined) end = this.createPan(output, pan);
    source.connect(this.createGain(end, volume));
    source.start(this.context.currentTime + delay);
  }

  /** Plays one of the variants of a sound, e.g. thud1 and thud2, at a slightly different pitch. */
  playVariant(name, count, options = {}) {
    const number = 1 + Math.floor(Math.random() * count);
    const rate = (options.rate ?? 1) * (0.92 + Math.random() * 0.16);
    this.play(`${name}${number}`, { ...options, rate });
  }

  #setPosition(target, { x, y, z }) {
    target.positionX.value = x;
    target.positionY.value = y;
    target.positionZ.value = z;
  }
}
