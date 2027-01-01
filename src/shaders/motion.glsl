// How far each point of the picture moved on the screen, and whether it is part of a car.
uniform sampler2D tDepth;
uniform mat4 uToWorld;
uniform mat4 uToPrevious;
uniform float uScale;
uniform int uCarCount;
uniform mat4 uToCar[MAX_CARS];
/** From where a car is now to where it was. */
uniform mat4 uCarBefore[MAX_CARS];
varying vec2 vUv;

void main() {
  // Places are relative to the camera: far from the middle of the world, numbers lose precision.
  vec4 place = uToWorld * vec4(vec3(vUv, texture2D(tDepth, vUv).r) * 2.0 - 1.0, 1.0);
  place /= place.w;
  vec3 before = place.xyz;
  float isCar = 0.0;
  for (int i = 0; i < MAX_CARS; i++) {
    if (i >= uCarCount) break;
    vec3 inside = abs((uToCar[i] * place).xyz);
    if (max(inside.x, max(inside.y, inside.z)) < 1.0) {
      before = (uCarBefore[i] * place).xyz;
      isCar = 1.0;
      break;
    }
  }
  vec4 previous = uToPrevious * vec4(before, 1.0);
  // Behind the camera, it has no place on the screen.
  vec2 motion = previous.w > 0.05 ? vUv - (previous.xy / previous.w * 0.5 + 0.5) : vec2(0.0);
  gl_FragColor = vec4(motion * uScale, isCar, 1.0);
}
