import { smoothstep } from '../utils/math.js';

/** Share of a jump's length spent going up, and where it starts going down. */
const RISE_END = 0.42;
const FALL_START = 0.55;
/** Metres over which the sides slope down, beyond the width of the jump. */
export const JUMP_SHOULDER = 1.5;

/**
 * Height of a jump at a point: `along` is measured from its middle in the driving direction, and
 * `across` from its middle to either side. It is smooth all around, so there is no step to hit.
 */
export const jumpHeight = ({ length, width, height }, along, across) => {
  const progress = along / length + 0.5;
  if (progress <= 0 || progress >= 1) return 0;
  const profile = smoothstep(progress, 0, RISE_END) * (1 - smoothstep(progress, FALL_START, 1));
  const edge = 1 - smoothstep(Math.abs(across), width / 2, width / 2 + JUMP_SHOULDER);
  return height * profile * edge;
};
