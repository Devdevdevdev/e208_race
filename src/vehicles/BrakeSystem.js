import { clamp, lerp } from '@/utils/math.js';

/** Carbon only works when it is hot: °C between which it brakes best. */
export const BRAKE_WINDOW = [300, 800];
/** Share of the braking left when cold, and when far too hot. */
const COLD_BITE = 0.68;
const FADED_BITE = 0.55;
const FADED = 1100;
/** Heated by the mechanics before the start (°C). */
const START = 320;
const AIR = 20;
/** Joules to warm the two discs of an axle by 1 °C. */
const CAPACITY = { front: 2100, rear: 1500 };
/** Share of the heat lost each second: standing still, and for each m/s with the ducts half open. */
const COOLING = 0.012;
const WIND = 0.0011;

/** Temperature at which the discs start to glow, and at which they are the brightest (°C). */
const GLOW = [420, 950];

/** The carbon discs of a circuit car. */
export class BrakeDiscs {
  /** °C */
  temperatures = { front: START, rear: START };

  /** Back to what they are before the start. */
  cool() {
    this.temperatures.front = START;
    this.temperatures.rear = START;
  }

  /** `brakes` are the torques on the wheels (Nm), and `ducts` the setup: { ductFront, ductRear }. */
  update(dt, { brakes, tyres, speed, ducts }) {
    for (const [axle, first, duct] of [
      ['front', 0, ducts.ductFront],
      ['rear', 2, ducts.ductRear],
    ]) {
      let power = 0;
      for (const i of [first, first + 1]) power += brakes[i] * Math.abs(tyres[i].spin);
      const wind = COOLING + WIND * speed * lerp(0.4, 1.6, (duct ?? 5) / 10);
      const before = this.temperatures[axle];
      const change = (power / CAPACITY[axle]) * dt - (before - AIR) * wind * dt;
      this.temperatures[axle] = clamp(before + change, AIR, 1300);
    }
  }

  /** Share of the braking that the discs of an axle give now. */
  getBite(axle) {
    const temperature = this.temperatures[axle];
    const [low, high] = BRAKE_WINDOW;
    if (temperature < low) return lerp(COLD_BITE, 1, (temperature - AIR) / (low - AIR));
    return lerp(1, FADED_BITE, clamp((temperature - high) / (FADED - high), 0, 1));
  }

  /** How brightly they glow, from 0 to 1. */
  getGlow(axle) {
    return clamp((this.temperatures[axle] - GLOW[0]) / (GLOW[1] - GLOW[0]), 0, 1);
  }
}
