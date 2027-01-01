export const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export const lerp = (a, b, t) => a + (b - a) * t;

/** Wraps an angle in radians to the range [-PI, PI). */
export const wrapAngle = (angle) => {
  const turn = Math.PI * 2;
  return ((((angle + Math.PI) % turn) + turn) % turn) - Math.PI;
};

/** Moves `value` towards `target` by at most `maxStep`. */
export const moveTowards = (value, target, maxStep) =>
  value + clamp(target - value, -maxStep, maxStep);

/** 0 below `min`, 1 above `max`, with a smooth ramp in between. */
export const smoothstep = (value, min, max) => {
  const t = clamp((value - min) / (max - min), 0, 1);
  return t * t * (3 - 2 * t);
};

export const degToRad = (degrees) => (degrees * Math.PI) / 180;

export const radToDeg = (radians) => (radians * 180) / Math.PI;

/** From an angle to another one, the short way round. */
export const lerpAngle = (from, to, share) => from + wrapAngle(to - from) * share;
