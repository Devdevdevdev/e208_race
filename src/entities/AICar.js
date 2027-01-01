import { Car } from '@/entities/Car.js';
import { clamp, lerp } from '@/utils/math.js';
import { PID } from '@/utils/PID.js';

/**
 * How someone drives.
 * - skill (0.5-1): how fast they dare to go, how well they follow the racing line, and how quickly
 *   they react
 * - aggression (0.3-0.9): how late they brake, and how small a gap they try to overtake in
 * - consistency (0.6-1): how much lap times vary, and how many mistakes they make
 * - surfaceAdaptation (0-1): how close to the limit they drive on mud, gravel and other loose ground
 */
export const DEFAULT_PROFILE = {
  skill: 0.75,
  aggression: 0.6,
  consistency: 0.8,
  surfaceAdaptation: 0.75,
};

const LIMITS = {
  skill: [0.5, 1],
  aggression: [0.3, 0.9],
  consistency: [0.6, 1],
  surfaceAdaptation: [0, 1],
};

/** A car with a driver. The AISystem reads the profile, and sets the car's `controls`. */
export class AICar extends Car {
  constructor({ name, profile, ...options }) {
    super({ ...options, spotlights: false });
    this.name = name;
    this.profile = Object.fromEntries(
      Object.entries({ ...DEFAULT_PROFILE, ...profile }).map(([key, value]) => [
        key,
        clamp(value, ...LIMITS[key]),
      ]),
    );

    /** What the driver has in mind, from one update to the next. For the AISystem only. */
    this.mind = {
      steering: new PID({ p: 1.9, i: 0.5, d: 0.16, iLimit: 0.06 }),
      /** Line and speeds of this lap, see RacingLine.plan(). */
      plan: null,
      planLap: 0,
      /** Place on the course, see Course.locate(). */
      place: null,
      /** Metres to the left of the middle of the road where the driver wants to be. */
      side: null,
      /** Wandering around the line: a different one for each driver. */
      phases: [Math.random() * 7, Math.random() * 7],
      /** Decision about the next corner: { corner, drift, late, slip }. */
      corner: null,
      /** Slide in progress, wanted or not: { direction, angle, hold, pulling, time }. */
      slide: null,
      /** Traffic: seconds before looking again, and what was seen. */
      lookAgain: 0,
      traffic: null,
      overtaking: null,
      /** Seconds since the start, since the car stopped, and since it left the track. */
      started: 0,
      stuck: 0,
      lost: 0,
      lastSpeed: 0,
      reversing: 0,
      attempts: 0,
    };
  }

  /** Seconds between seeing something and doing something about it. */
  get reactionTime() {
    return lerp(0.45, 0.12, (this.profile.skill - 0.5) * 2);
  }
}
