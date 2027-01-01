// Works out once per picture how much of the sun is visible, for the flare in the lens.
uniform sampler2D tDepth;
// Place of the sun on the screen, and whether it is in front of the camera.
uniform vec3 uSunPlace;
varying vec2 vUv;
varying float vSun;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
  vSun = 0.0;
  if (uSunPlace.z < 0.5) return;
  for (int i = 0; i < 16; i++) {
    float angle = float(i) * 2.399963;
    vec2 place = uSunPlace.xy + vec2(cos(angle), sin(angle)) * sqrt(float(i) / 16.0) * 0.012;
    vec2 inside = step(vec2(0.0), place) * step(place, vec2(1.0));
    vSun += textureLod(tDepth, place, 0.0).r >= 1.0 ? inside.x * inside.y / 16.0 : 0.0;
  }
}
