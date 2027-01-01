// The air between the camera and what it looks at. The values come from rendering/air.js:
// 0: color away from the sun, and thickness everywhere (share of the light lost per metre)
// 1: color towards the sun, and thickness of the mist at the ground
// 2: color upwards, and 1 / height of the mist
// 3: direction of the sun (or moon), and time (s)
// 4: wetness, snow on the ground, rain, clouds (0-1)
// 5: light of the sun (or moon), and strength of the light from all around
// 6: number that changes the patterns of dots in each frame, or 0
// 7: middle of the closest tunnel (x, z), and its direction
// 8: half of its length (0 without one), half of its width, height of its ceiling, and light of its lamps
// 9: height of the ground at the camera (m)

uniform vec4 air[10];

/** Color of far away things in a direction. */
vec3 airColor(vec3 direction) {
  float facing = max(dot(normalize(direction.xz + 0.0001), normalize(air[3].xz + 0.0001)), 0.0);
  vec3 color = mix(air[0].rgb, air[1].rgb, facing * facing * facing);
  return mix(color, air[2].rgb, smoothstep(0.02, 0.6, direction.y));
}

/** How much air there is along a ray from a height, up to a distance: 1 lets a third of the light through. */
float airAmount(float height, vec3 direction, float distance) {
  float rise = direction.y * air[2].w;
  float slope = rise * distance;
  // Mist gets thinner with height: this is what adds up along the ray.
  float mist = abs(slope) < 0.001 ? distance : (1.0 - exp(-clamp(slope, -30.0, 30.0))) / rise;
  return air[0].w * distance + air[1].w * exp(-max(height - air[9].x, 0.0) * air[2].w) * mist;
}

/** Whether a place is in the closest tunnel: from 0 (outside) to 1. */
float tunnelShare(vec3 place) {
  if (air[8].x <= 0.0 || place.y > air[8].z) return 0.0;
  vec2 gap = place.xz - air[7].xy;
  float along = abs(dot(gap, air[7].zw));
  float across = abs(gap.x * air[7].w - gap.y * air[7].z);
  // Daylight comes in at both ends.
  return (1.0 - smoothstep(air[8].x - 16.0, air[8].x, along)) * step(across, air[8].y);
}

/** What the light of a place is multiplied by: tunnels are dark, with a row of lamps. */
vec3 tunnelLight(vec3 place) {
  float share = tunnelShare(place);
  if (share <= 0.0) return vec3(1.0);
  float along = dot(place.xz - air[7].xy, air[7].zw);
  float lamps = 0.5 + 0.5 * cos(along * 6.2831853 / 9.0);
  return mix(vec3(1.0), vec3(1.0, 0.84, 0.6) * mix(0.3, 0.62, lamps) * air[8].w, share);
}
