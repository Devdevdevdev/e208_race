import { clamp, degToRad, lerp } from '@/utils/math.js';

const GRAVITY = 9.81;
/** kg/m³ */
const AIR = 1.2;

/** Surface times drag of the parts that can't be adjusted (m²). */
const BODY_DRAG = 0.6;
/** What each part adds at its highest setting: surface times drag, and times downforce (m²). */
const PARTS = {
  splitter: { drag: 0.1, down: 1.25 },
  wing: { drag: 0.56, down: 1.75 },
  floor: { drag: 0.04, down: 1.5 },
};
/** Share of the wing's drag and downforce left when the DRS is open. */
const OPEN_WING = { drag: 0.12, down: 0.3 };

/**
 * The floor works best when it is close to the ground, but not too close: the air must get through. Best
 * height (mm), and how far from it the floor only has part of its effect.
 */
const FLOOR = { best: 58, range: 62, least: 0.45 };
/** Rake (mm) at which the diffuser works best, and how much of its effect depends on it. */
const RAKE = { best: 14, range: 26, share: 0.3 };
/** Share of the downforce lost when the car goes sideways at this angle. */
const YAW = { angle: degToRad(20), loss: 0.45 };

const peak = (value, best, range) => 1 - clamp(((value - best) / range) ** 2, 0, 1);

/**
 * Drag and downforce of a circuit car: { drag, front, rear } in N. It reads a map with the ride height,
 * the rake and the yaw.
 * - speed: m/s; opening: of the DRS, from 0 to 1
 * - heave (m), pitch (rad, nose up): how the body moved on its springs; yaw: slip angle (rad)
 */
export function getAeroForces(
  { aero, setup },
  { speed, opening = 0, heave = 0, pitch = 0, yaw = 0 },
) {
  const { splitter, wing, floor } = PARTS;
  const front = setup.splitter / 10;
  const rear = setup.spoiler / 10;
  const rake = (setup.rake ?? 0) - pitch * 2500;
  const height = setup.rideHeight + heave * 1000;
  const suction = lerp(FLOOR.least, 1, peak(height, FLOOR.best, FLOOR.range));
  const diffuser = 1 - RAKE.share + RAKE.share * peak(rake, RAKE.best, RAKE.range);
  const straight = 1 - YAW.loss * clamp(Math.abs(yaw) / YAW.angle, 0, 1) ** 2;
  const push = 0.5 * AIR * speed * speed;
  const under = floor.down * suction * diffuser;
  // More rake loads the front.
  const forward = clamp(0.42 + rake * 0.002, 0.3, 0.55);
  return {
    drag:
      push *
      aero.drag *
      (BODY_DRAG +
        splitter.drag * front +
        wing.drag * rear * lerp(1, OPEN_WING.drag, opening) +
        floor.drag),
    front: push * aero.down * straight * (splitter.down * front + under * forward),
    rear:
      push *
      aero.down *
      straight *
      (wing.down * rear * lerp(1, OPEN_WING.down, opening) + under * (1 - forward)),
  };
}

/** Downforce for each (m/s)², as a share of the weight of the car. */
export function getDownforceShare(config) {
  const { front, rear } = getAeroForces(config, { speed: 1 });
  return (front + rear) / (config.mass * GRAVITY);
}
