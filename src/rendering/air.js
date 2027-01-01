import SHADER from '@/shaders/air.glsl';

/** GLSL of the air: airColor() and airAmount(). It declares `air`, for which AIR is the uniform. */
export const AIR_SHADER = SHADER;

/**
 * The air of the stage on screen, as 10 groups of 4 numbers, see shaders/air.glsl. All materials share
 * this list, so what the Atmosphere writes in it changes them all.
 */
export const AIR = { value: new Float32Array(40) };

/** Light of the lamps of tunnels, compared with that of the day: by day, and at night. */
const LAMP_LIGHT = { day: 1, night: 14 };

/**
 * Tells the air about the land at the camera: how high it is, and the closest tunnel. `circuit` is a
 * CircuitLayout, or null.
 */
export function setLand(circuit, { x, z }, isDark) {
  setAir(9, [circuit?.landAt(x, z) ?? 0, 0, 0], 0);
  const gap = (tunnel) => Math.hypot(tunnel.x - x, tunnel.z - z);
  const [tunnel] = [...(circuit?.tunnels ?? [])].sort((a, b) => gap(a) - gap(b));
  if (!tunnel) {
    setAir(8, [0, 0, 0], 0);
    return;
  }
  setAir(7, [tunnel.x, tunnel.z, Math.sin(tunnel.heading)], Math.cos(tunnel.heading));
  const { length, width, top } = tunnel;
  setAir(8, [length / 2, width / 2, top], LAMP_LIGHT[isDark ? 'night' : 'day']);
}

/** Writes a group: a color or a direction, and a number. */
export function setAir(group, [x, y, z], w) {
  AIR.value.set([x, y, z, w], group * 4);
}
