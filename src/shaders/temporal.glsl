// Builds a large picture from small ones, see rendering/TemporalUpscale.js. Each frame is drawn with a small
// offset, so that after a few of them every pixel of the screen was seen. What moved is followed.
uniform sampler2D tPicture;
uniform sampler2D tHistory;
uniform sampler2D tMotion;
/** Pixels of the small picture and of the large one. */
uniform vec2 uSize;
uniform vec2 uScreen;
/** Offset of the small picture, in its pixels. */
uniform vec2 uOffset;
/** From the lengths of the motion blur to real movements. 0 when nothing moves. */
uniform float uMoveScale;
/** 1 when there is no earlier picture that fits. */
uniform float uIsNew;
varying vec2 vUv;

/** How much of the latest frame is used: where it saw this very pixel, and where it only saw its neighbours. */
const float SHARE_SEEN = 0.16;
const float SHARE_GUESSED = 0.035;

vec3 toYCoCg(vec3 c) {
  return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * (c.r - c.b), 0.5 * c.g - 0.25 * (c.r + c.b));
}

vec3 fromYCoCg(vec3 c) {
  float t = c.x - c.z;
  return vec3(t + c.y, c.x + c.z, t - c.y);
}

/** Smooth like a curve and not like lines: the picture stays sharp after being moved many times. */
vec3 readHistory(vec2 place) {
  vec2 point = place * uScreen;
  vec2 center = floor(point - 0.5) + 0.5;
  vec2 f = point - center;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 middle = (center + w2 / w12) / uScreen;
  vec2 before = (center - 1.0) / uScreen;
  vec2 after = (center + 2.0) / uScreen;
  vec4 sum = vec4(texture2D(tHistory, middle).rgb, 1.0) * w12.x * w12.y;
  sum += vec4(texture2D(tHistory, vec2(middle.x, before.y)).rgb, 1.0) * w12.x * w0.y;
  sum += vec4(texture2D(tHistory, vec2(before.x, middle.y)).rgb, 1.0) * w0.x * w12.y;
  sum += vec4(texture2D(tHistory, vec2(after.x, middle.y)).rgb, 1.0) * w3.x * w12.y;
  sum += vec4(texture2D(tHistory, vec2(middle.x, after.y)).rgb, 1.0) * w12.x * w3.y;
  return max(sum.rgb / sum.a, 0.0);
}

/** The edges of cars move with them, and not with the ground behind. */
vec2 readMotion() {
  vec3 motion = texture2D(tMotion, vUv).xyz;
  vec2 pixel = 1.5 / uSize;
  for (int i = 0; i < 4; i++) {
    if (motion.z > 0.5) break;
    vec2 side = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0);
    vec3 other = texture2D(tMotion, vUv + side * pixel).xyz;
    if (other.z > 0.5) motion = other;
  }
  return motion.xy * uMoveScale;
}

void main() {
  vec2 target = vUv * uSize + uOffset;
  ivec2 base = ivec2(floor(target));
  ivec2 last = ivec2(uSize) - 1;

  vec3 sum = vec3(0.0);
  vec3 mean = vec3(0.0);
  vec3 squares = vec3(0.0);
  vec3 low = vec3(9.0);
  vec3 high = vec3(-9.0);
  float total = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 place = base + ivec2(x, y);
      vec3 color = toYCoCg(texelFetch(tPicture, clamp(place, ivec2(0), last), 0).rgb);
      vec2 away = vec2(place) + 0.5 - target;
      float weight = exp(-2.6 * dot(away, away));
      sum += color * weight;
      total += weight;
      mean += color;
      squares += color * color;
      low = min(low, color);
      high = max(high, color);
    }
  }
  vec3 color = sum / total;

  vec2 motion = readMotion();
  vec2 before = vUv - motion;
  if (uIsNew > 0.5 || before != clamp(before, 0.0, 1.0)) {
    gl_FragColor = vec4(fromYCoCg(color), 1.0);
    return;
  }

  // Colors that are nowhere around any more are from something that is gone.
  mean /= 9.0;
  float speed = length(motion * uSize);
  vec3 reach = sqrt(max(squares / 9.0 - mean * mean, 0.0)) * mix(1.6, 1.0, min(speed * 0.25, 1.0)) + 0.004;
  low = max(low, mean - reach);
  high = min(high, mean + reach);
  vec3 history = toYCoCg(readHistory(before));
  vec3 center = 0.5 * (low + high);
  vec3 away = history - center;
  vec3 share = abs(away) / max(0.5 * (high - low), 0.0001);
  history = center + away / max(max(share.x, max(share.y, share.z)), 1.0);

  // How close the middle of the closest small pixel is, in pixels of the screen.
  vec2 miss = (fract(target) - 0.5) * uScreen / uSize;
  float seen = exp(-1.4 * dot(miss, miss));
  gl_FragColor = vec4(fromYCoCg(mix(history, color, mix(SHARE_GUESSED, SHARE_SEEN, seen))), 1.0);
}
