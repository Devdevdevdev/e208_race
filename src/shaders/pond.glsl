// Still water under the bridges of circuits: it reflects the sky, and lets the bottom show from above.
uniform sampler2D uSky;

vec3 pondColor(vec3 color, vec3 ray, vec2 place) {
  float time = air[3].w;
  vec2 slope = vec2(0.0);
  float near = 1.0 - smoothstep(20.0, 120.0, length(ray));
  for (int i = 0; i < 5; i++) {
    float turn = float(i) * 2.4 + 0.6;
    vec2 along = vec2(sin(turn), cos(turn));
    float size = 0.7 + float(i) * 0.57;
    slope += along * cos(dot(place, along) * size * 2.3 + time * (0.9 + 0.3 * float(i))) / size;
  }
  vec3 surface = normalize(vec3(slope.x * 0.014 * near, 1.0, slope.y * 0.014 * near));
  vec3 toPoint = normalize(ray);
  vec3 mirrored = reflect(toPoint, surface);
  float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(-toPoint, surface), 0.0), 5.0);
  return mix(color, readSky(uSky, vec3(mirrored.x, abs(mirrored.y), mirrored.z)), fresnel * 0.9);
}
