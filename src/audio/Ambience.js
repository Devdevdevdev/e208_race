import { Vector3 } from 'three';
import { glide } from '@/audio/Mixer.js';
import { clamp, smoothstep } from '@/utils/math.js';

/** Air around the car: volume at a standstill, and added at full speed. */
const WIND = [0.05, 0.55];
/** Leaves all around, and those of the trees that the car goes past. */
const LEAVES = [0.05, 0.12];
const PASSING_LEAVES = 0.55;
/** Trees further than this from the car are not heard going past (m). */
const TREE_REACH = 11;
const FULL_SPEED = 45;

const RAIN = 0.3;
const ROOF = 0.32;
/** There is thunder when it rains more than this, from 0 to 1. */
const STORM = 0.8;
/** Seconds between two claps of thunder. */
const THUNDER_INTERVAL = [14, 38];

/** Crowd: how far behind the edge of the road it stands (m), and distances where it fades out. */
const CROWD_ROOM = 7;
const CROWD_FADE = [60, 170];
const CROWD_VOLUME = 1.3;
/** A cheer covers the next ones for this long (s). */
const CHEER_INTERVAL = 1.2;

const between = ([min, max]) => min + (max - min) * Math.random();
const toTree = new Vector3();

/** Wind, leaves, rain and thunder around the player's car. */
export class Ambience {
  #mixer;
  #output;
  #sources = [];
  #wind;
  #leaves;
  #passing;
  #nextThunder = between(THUNDER_INTERVAL) / 2;
  #rain;
  #weather;

  /** `weather` is a WeatherSystem. */
  constructor({ mixer, output, car, track, weather }) {
    this.#mixer = mixer;
    this.#output = output;
    this.car = car;
    this.track = track;
    this.#wind = this.#createWide('wind');
    this.#leaves = this.#createWide('leaves');
    // Left and right of the car.
    this.#passing = [-0.85, 0.85].map((pan) => this.#add('leaves', mixer.createPan(output, pan)));
    this.#weather = weather;
    this.#rain = weather.canHave('rain')
      ? [
          ...this.#createWide('rain').map((loop) => ({ ...loop, volume: RAIN })),
          ...this.#createWide('roof').map((loop) => ({ ...loop, volume: ROOF })),
        ]
      : [];
  }

  /** Call at each step of the game. */
  update(dt) {
    if (this.#weather.values.rain < STORM) return;
    this.#nextThunder -= dt;
    if (this.#nextThunder > 0) return;
    this.#nextThunder = between(THUNDER_INTERVAL);
    // Near or far: far away it is quieter, and lower.
    const distance = Math.random();
    this.#mixer.playVariant('thunder', 3, {
      output: this.#output,
      volume: 1.1 - 0.7 * distance,
      rate: 1.1 - 0.35 * distance,
      pan: Math.random() * 1.4 - 0.7,
    });
  }

  /** Call once per frame. */
  render() {
    const { context } = this.#mixer;
    const speed = clamp(this.car.speed / FULL_SPEED, 0, 1.2);
    for (const { gain, source } of this.#wind) {
      glide(context, gain.gain, WIND[0] + WIND[1] * speed ** 2, 0.1);
      glide(context, source.playbackRate, 0.75 + 0.6 * speed, 0.1);
    }
    for (const { gain } of this.#leaves) {
      glide(context, gain.gain, LEAVES[0] + LEAVES[1] * speed, 0.1);
    }
    for (const { gain, volume } of this.#rain) {
      glide(context, gain.gain, volume * this.#weather.values.rain, 0.3);
    }
    const closeness = this.#findTrees();
    this.#passing.forEach(({ gain, source }, i) => {
      glide(context, gain.gain, PASSING_LEAVES * closeness[i] * speed, 0.03);
      glide(context, source.playbackRate, 0.7 + 0.7 * speed, 0.1);
    });
  }

  stop(time) {
    for (const { source } of this.#sources) source.stop(time);
  }

  /** How close the nearest tree is on the left and on the right, from 0 to 1. */
  #findTrees() {
    const closest = [0, 0];
    if (!this.track.obstaclesNear) return closest;
    const { position, heading } = this.car;
    const [leftX, leftZ] = [Math.cos(heading), -Math.sin(heading)];
    for (const obstacle of this.track.obstaclesNear(position, TREE_REACH)) {
      if (obstacle.type !== 'tree') continue;
      toTree.subVectors(obstacle.position, position);
      const side = toTree.x * leftX + toTree.z * leftZ > 0 ? 0 : 1;
      const closeness = 1 - smoothstep(Math.hypot(toTree.x, toTree.z), 2, TREE_REACH);
      closest[side] = Math.max(closest[side], closeness);
    }
    return closest;
  }

  #add(name, output, offset = 0) {
    const loop = this.#mixer.createLoop(name, output, { offset });
    this.#sources.push(loop);
    return loop;
  }

  /** The same loop on both sides, at different moments, sounds as if it were all around. */
  #createWide(name) {
    return [-0.7, 0.7].map((pan, i) =>
      this.#add(name, this.#mixer.createPan(this.#output, pan), i * 1.7),
    );
  }
}

/** People on both sides of the start line, who cheer for the cars. */
export class Crowd {
  #mixer;
  #output;
  #stands;
  #position;
  #time = 0;
  #lastCheer = -Infinity;

  constructor({ mixer, output, course }) {
    this.#mixer = mixer;
    this.#output = mixer.createGain(output);
    const { width } = course.at(0);
    this.#position = course.at(0).position;
    this.#stands = [-1, 1].map((side) => {
      const { position } = course.at(4, side * (width / 2 + CROWD_ROOM));
      position.y = 1.5;
      const place = mixer.createPlace(this.#output, position);
      return { ...mixer.createLoop('crowd', place, { offset: side + 1 }), place };
    });
    for (const { gain } of this.#stands) glide(mixer.context, gain.gain, 0.5, 0.3);
  }

  /** `strength` goes from 0 to 1. A loud one always comes through. */
  cheer(strength) {
    if (strength < 0.8 && this.#time - this.#lastCheer < CHEER_INTERVAL) return;
    this.#lastCheer = this.#time;
    this.#stands.forEach(({ place }, i) => {
      const name = strength > 0.8 ? 'cheer2' : 'cheer1';
      const rate = (i ? 1.03 : 0.95) * (0.97 + Math.random() * 0.06);
      this.#mixer.play(name, { output: place, volume: strength, rate, delay: i * 0.13 });
    });
  }

  update(dt) {
    this.#time += dt;
  }

  /** Call once per frame. */
  render({ position }) {
    const distance = position.distanceTo(this.#position);
    const presence = 1 - smoothstep(distance, ...CROWD_FADE);
    glide(this.#mixer.context, this.#output.gain, CROWD_VOLUME * presence, 0.1);
  }

  stop(time) {
    for (const { source } of this.#stands) source.stop(time);
  }
}
