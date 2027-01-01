import { Vector3 } from 'three';
import { Ambience, Crowd } from '@/audio/Ambience.js';
import { CircuitSound } from '@/audio/CircuitSound.js';
import { glide } from '@/audio/Mixer.js';
import { MotorSound } from '@/audio/MotorSound.js';
import { TyreSound } from '@/audio/TyreSound.js';
import { clamp } from '@/utils/math.js';

/** Other cars that are heard at the same time, the closest ones, and up to this distance (m). */
const MAX_RIVALS = 4;
const RIVAL_REACH = 130;

/** Tyres that go past are heard half as loud at this distance (m). */
const TYRE_REACH = 22;
const STILL = new Vector3();

/** Seconds to go silent when the stage closes or is paused. */
const FADE = 0.06;

/** Everything that is heard while driving a stage. Make a new one for each stage. */
export class StageSound {
  #mixer;
  #output;
  #player;
  /** That of the player, or null if all the cars are heard from the side of the road. */
  #motor = null;
  #near;
  #rivals;
  #tyres;
  #ambience;
  #crowd = null;
  #circuit = null;
  #listener;

  constructor(mixer, { player, cars, track, course, race, atmosphere, isOutside = false }) {
    const { weather } = atmosphere;
    this.#mixer = mixer;
    this.#output = mixer.createGain(mixer.world);
    glide(mixer.context, this.#output.gain, 1, 0.2);
    const output = this.#output;

    this.#player = player;
    if (!isOutside) {
      this.#motor = new MotorSound({ mixer, output, car: player, isPlayer: true });
      this.#motor.start();
    }
    this.#rivals = cars
      .filter((car) => car !== player || isOutside)
      .map((car) => new MotorSound({ mixer, output, car }));
    const isSnowy = track.weather === 'snow';
    this.#near = mixer.createGain(output);
    this.#near.gain.value = 1;
    this.#tyres = new TyreSound({ mixer, output: this.#near, car: player, weather, isSnowy });
    this.#ambience = new Ambience({ mixer, output, car: player, track, weather });
    if (course) this.#crowd = new Crowd({ mixer, output, course });
    if (track.circuit) {
      this.#circuit = new CircuitSound({ mixer, output, car: player, race, course });
    }
  }

  /** Call at each step of the game. */
  update(dt) {
    this.#tyres.update();
    this.#ambience.update(dt);
    this.#crowd?.update(dt);
    this.#circuit?.update(dt);
  }

  /** Call once per frame, after the camera has moved. */
  render(camera) {
    this.#mixer.placeListener(camera);
    const { position, velocity } = this.#player;
    // The camera goes with the player's car, or stands next to the road.
    this.#listener = { position: camera.position, velocity: this.#motor ? velocity : STILL };
    if (!this.#motor) {
      const share = 1 / (1 + (position.distanceTo(camera.position) / TYRE_REACH) ** 2);
      glide(this.#mixer.context, this.#near.gain, share);
    }
    this.#chooseRivals();
    this.#motor?.render(this.#listener);
    for (const rival of this.#rivals) rival.render(this.#listener);
    this.#tyres.render();
    this.#ambience.render();
    this.#crowd?.render(this.#listener);
    this.#circuit?.render();
  }

  set paused(isPaused) {
    glide(this.#mixer.context, this.#output.gain, isPaused ? 0 : 1, FADE);
  }

  cheer(strength) {
    this.#crowd?.cheer(strength);
  }

  /** An impact, at a speed in m/s. `solid` is false for a small tree that falls. */
  hit({ car, speed, solid, point }) {
    const strength = clamp(speed / 20, 0, 1) * (solid ? 1 : 0.6);
    this.#mixer.playVariant('thud', 2, {
      output: this.#output,
      volume: 0.25 + 0.75 * strength,
      rate: 1.25 - 0.4 * strength,
      position: car === this.#player ? undefined : point,
    });
  }

  stop() {
    const { currentTime } = this.#mixer.context;
    glide(this.#mixer.context, this.#output.gain, 0, FADE);
    this.#motor?.stop();
    for (const rival of this.#rivals) rival.stop();
    const parts = [this.#tyres, this.#ambience, this.#crowd, this.#circuit];
    for (const part of parts) part?.stop(currentTime + 0.5);
    setTimeout(() => this.#output.disconnect(), 1000);
  }

  #chooseRivals() {
    const { position } = this.#listener;
    const order = this.#rivals
      .map((rival) => ({ rival, distance: rival.car.position.distanceTo(position) }))
      .sort((a, b) => a.distance - b.distance);
    order.forEach(({ rival, distance }, i) => {
      if (i < MAX_RIVALS && distance < RIVAL_REACH) rival.start();
      // A little further, or a car at the limit would come and go.
      else if (i > MAX_RIVALS || distance > RIVAL_REACH * 1.1) rival.stop();
    });
  }
}
