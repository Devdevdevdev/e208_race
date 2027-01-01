// The sky in a direction, from its picture (see SkyPicture.js), with clouds, sun, moon and stars.

uniform sampler2D uSky;
uniform vec3 uSun;
uniform vec3 uMoon;
uniform vec3 uDisc;
uniform vec3 uCloudLight;
uniform float uClouds;
uniform float uOvercast;
uniform float uStars;
uniform float uDetail;

varying vec3 vDirection;

float random(vec2 cell) {
  return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 point) {
  vec2 cell = floor(point);
  vec2 t = fract(point);
  t = t * t * (3.0 - 2.0 * t);
  return mix(
    mix(random(cell), random(cell + vec2(1.0, 0.0)), t.x),
    mix(random(cell + vec2(0.0, 1.0)), random(cell + vec2(1.0, 1.0)), t.x),
    t.y
  );
}

/** Large clouds with smaller ones on their edges. */
float cloudNoise(vec2 point) {
  float sum = 0.0;
  float share = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += noise(point) * share;
    point = mat2(1.6, 1.2, -1.2, 1.6) * point + 3.7;
    share *= 0.5;
  }
  return sum;
}

float cloudAt(vec2 point) {
  return smoothstep(0.78 - uClouds * 0.62, 1.12 - uClouds * 0.62, cloudNoise(point));
}

void main() {
  vec3 direction = normalize(vDirection);
  float height = max(direction.y, 0.0);
  vec3 color = readSky(uSky, vec3(direction.x, height, direction.z));
  float facing = max(dot(direction, uSun), 0.0);

  // At most one star per cell of a cube around the camera, somewhere inside of the cell.
  if (uStars > 0.01) {
    vec3 size = abs(direction);
    vec2 face = size.y > max(size.x, size.z) ? direction.xz / size.y
      : (size.x > size.z ? direction.yz / size.x + 9.0 : direction.xy / size.z + 21.0);
    vec2 cell = floor(face * 90.0);
    vec2 offset = fract(face * 90.0) - 0.25 - 0.5 * vec2(random(cell + 3.0), random(cell + 5.0));
    float star = step(0.9, random(cell)) * pow(random(cell + 7.0), 3.0) * smoothstep(0.11, 0.03, length(offset));
    color += star * uStars * 1.6 * smoothstep(0.02, 0.35, height) * uDetail;
    float moon = max(dot(direction, uMoon), 0.0);
    color += vec3(0.72, 0.82, 1.0) * uStars
      * (smoothstep(0.99982, 0.99988, moon) * 3.0 * uDetail + pow(moon, 260.0) * 0.12 + pow(moon, 14.0) * 0.03);
  }
  // The disc is much brighter than anything else, and slightly larger than in reality.
  color += uDisc * smoothstep(0.99990, 0.99995, facing) * 60.0 * uDetail;

  if (height > 0.005) {
    vec2 above = direction.xz / (height + 0.09) * 0.75;
    vec2 place = above + vec2(air[3].w * 0.004, air[3].w * 0.0015);
    float cloud = cloudAt(place);
    if (cloud > 0.0) {
      // Thicker towards the sun: that side is in the shade.
      vec2 toSun = normalize(uSun.xz + 0.001) * 0.16;
      float shade = exp(-1.7 * cloudAt(place + toSun)) * 0.75 + 0.25;
      float rim = pow(facing, 24.0) * (1.0 - cloud);
      vec3 lit = uCloudLight * mix(0.9, 1.25, shade)
        + uDisc * (shade * 0.13 + rim * 0.9) * (1.0 - uOvercast);
      color = mix(color, lit, cloud * smoothstep(0.005, 0.16, height) * mix(0.88, 0.75, uOvercast));
    }
  }

  // Hills covered with trees. Whole numbers of waves, so that the ends of the circle meet.
  float angle = atan(direction.x, direction.z);
  float hills = 0.035 + 0.012 * sin(angle * 3.0 + 1.0) + 0.008 * sin(angle * 7.0 + 4.0);
  hills += 0.004 * abs(sin(angle * 90.0)) + 0.003 * abs(sin(angle * 217.0));
  float land = 1.0 - smoothstep(hills - 0.0015, hills + 0.0015, direction.y);
  vec3 forest = vec3(0.045, 0.06, 0.04) * (air[5].w + 0.02);
  color = mix(color, mix(airColor(direction), forest, exp(-air[0].w * 1100.0)), land);

  // Low clouds and mist hide the sky as they hide the forest.
  float reach = min(90.0 / max(direction.y, 0.02), 1500.0);
  float hidden = 1.0 - exp(-airAmount(cameraPosition.y, direction, reach));
  color = mix(color, airColor(direction), hidden * smoothstep(0.0018, 0.006, air[0].w + air[1].w * 0.3));
  gl_FragColor = vec4(color, 1.0);
}
