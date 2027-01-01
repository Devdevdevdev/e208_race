import { getCarShape } from '@/vehicles/carShapes.js';

const FIELD_OF_VIEW = 68;
/** What the camera looks at: this far in front, and a little lower (m). */
const REACH = 20;
const DROP = 0.7;

/** Puts a camera on a car, where the driver sees the road from. Call it once the car is placed. */
export function placeOnboard(
  camera,
  { object3D: { position, quaternion }, config, pitch, heading },
) {
  const { onboard } = getCarShape(config.shape);
  camera.position.set(0, onboard.y, onboard.z).applyQuaternion(quaternion).add(position);
  const { x, y, z } = camera.position;
  camera.lookAt(
    x + Math.sin(heading) * REACH,
    y - DROP + Math.tan(pitch) * REACH,
    z + Math.cos(heading) * REACH,
  );
  camera.fov = FIELD_OF_VIEW;
  camera.updateProjectionMatrix();
}
