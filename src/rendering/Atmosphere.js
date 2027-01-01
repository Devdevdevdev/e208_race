import { Color, Vector3 } from 'three';
import { setAir } from '@/rendering/air.js';
import { getSkyColor, getSunlight } from '@/rendering/scattering.js';
import { SunClock } from '@/rendering/sunPosition.js';
import { WeatherSystem } from '@/rendering/WeatherSystem.js';
import { clamp, lerp, smoothstep } from '@/utils/math.js';

/** The light is worked out again after this long (s), if it changes. */
const INTERVAL = 0.1;
/** How many times faster than in reality time goes by, by name in the settings. */
export const TIME_SPEEDS = { natural: 10, still: 0, fast: 400 };

/**
 * Eyes and cameras adapt to the light. All colors are multiplied by the exposure before anything is
 * drawn: a bright day and a dark evening both end up within the range of the screen.
 * - EXPOSURE is that for a light of REFERENCE
 * - ADAPTATION: 0 for none, and 1 if evenings were to look as bright as days
 */
const EXPOSURE = 4;
const REFERENCE = 0.55;
const ADAPTATION = 0.6;
const MAX_EXPOSURE = 130;

/** The forest reflects light too: there is more from all around than what comes from the sky. */
const SKY_BOOST = 2.7;
/** How grey that makes it. */
const SKY_GREY = 0.45;
/** Color of the ground, which lights things from below. */
const GROUND = [0.26, 0.22, 0.15];

/** At night: light of the moon, of the sky, and where the moon is. */
const MOONLIGHT = [0.2, 0.29, 0.46];
const NIGHT_SKY = [0.02, 0.034, 0.066];
const NIGHT_LIGHT = [0.075, 0.105, 0.17];
const MOON = new Vector3(-0.52, 0.62, 0.58).normalize();

/** Thickness of the mist in the cold hours, and its height (m). */
const COLD_MIST = 0.0055;
const MIST_HEIGHT = 5;

/** Snow at the start of a snowy stage, and how much more falls per second. */
const SNOW_COVER = 0.7;
const SNOWFALL = 1 / 400;

/** Headlights are turned on when it gets darker than the first value, and off above the second. */
const HEADLIGHTS = [0.5, 0.62];
const FOG_LIGHTS = 0.012;

const CHANNELS = [0, 1, 2];
const add = (a, b, scale = 1) => CHANNELS.map((i) => a[i] + b[i] * scale);
const scale = (a, by) => a.map((value) => value * by);
const mix = (a, b, share) => CHANNELS.map((i) => lerp(a[i], b[i], share));
const brightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Directions all around, with the share of the light on flat ground that comes from each. */
const SKY_SAMPLES = [0.12, 0.38, 0.62, 0.88].flatMap((y) =>
  [0, 1, 2, 3, 4, 5].map((i) => {
    const angle = ((i + 0.5) / 6) * Math.PI * 2;
    const across = Math.sqrt(1 - y * y);
    return {
      direction: { x: Math.sin(angle) * across, y, z: Math.cos(angle) * across },
      weight: (y * 2 * Math.PI) / 24,
    };
  }),
);

/**
 * The light of a stage: where the sun is at this place, date and hour, what the air and the clouds do
 * to its light, and how bright and what color everything gets. Time goes by, and so does the weather.
 *
 * The colors here are for the scene, the sky (entities/Sky.js), the air (air.js) and the effects.
 */
export class Atmosphere {
  /** Towards the sun, or the moon at night. */
  lightDirection = new Vector3();
  /** Its light, as a color whose values can be higher than 1. */
  sunlight = new Color();
  /** Light from the sky and from the ground. */
  skylight = new Color();
  groundLight = new Color();
  /** Color of flat things that are not lit by lights, such as dust: about 1 on a clear day. */
  ambient = new Color(1, 1, 1);
  headlights = false;
  /** Of this moment, for the look of the picture, see ColorGrade.js: shares from 0 to 1. */
  look = { golden: 0, dusk: 0, night: 0, rain: 0, fog: 0, snow: 0 };
  /** Goes up each time that the light changes. */
  version = 0;

  /** What the sky needs: values for the shaders. */
  sky = {
    uSun: { value: new Vector3() },
    uExposure: { value: 1 },
    uHaze: { value: 1 },
    /** Light that scatters several times, divided by the size of the sky. */
    uGlow: { value: new Color() },
    uCloudLight: { value: new Color() },
    uOvercast: { value: 0 },
    uClouds: { value: 0 },
    uNight: { value: new Color() },
    uStars: { value: 0 },
    uMoon: { value: MOON.clone() },
    uDisc: { value: new Color() },
  };

  #clock;
  #speed;
  #sun = new Vector3();
  #wait = 0;
  #time = 0;
  #hasChanged = true;
  #isSnowy;

  /**
   * `stage` has a season, a time of day and a weather, and perhaps a place and a kind of forest (`theme`).
   * `timeSpeed` is one of TIME_SPEEDS. `weather` is a WeatherSystem, if it is not that of the stage.
   */
  constructor(stage, { timeSpeed = 0, weather = new WeatherSystem(stage) } = {}) {
    this.weather = weather;
    this.#clock = new SunClock(stage);
    this.#speed = timeSpeed;
    this.#isSnowy = stage.weather === 'snow';
    /** How much snow lies on the ground and on the trees, from 0 to 1. More of it can fall. */
    this.snowCover = this.#isSnowy ? SNOW_COVER : 0;
    this.#compute();
  }

  get hour() {
    return this.#clock.hour;
  }

  /** Furthest that things can be seen (m), when the air is at its clearest. */
  get viewDistance() {
    return 3.2 / this.weather.thinnestAir;
  }

  /** How bright it is, from 0 to 1. */
  get brightness() {
    return clamp(brightness(this.ambient.toArray()), 0, 1);
  }

  /** `position` is that of the player. */
  update(dt, position) {
    this.#clock.advance((this.#speed * dt) / 3600);
    this.weather.update(dt, position);
    const { snow } = this.weather.values;
    if (this.#isSnowy) this.snowCover = Math.min(this.snowCover + snow * SNOWFALL * dt, 1);
    if (this.#speed > 0 || this.weather.isChanging) this.#hasChanged = true;
    this.#wait -= dt;
    if (this.#wait > 0 || !this.#hasChanged) return;
    this.#wait = INTERVAL;
    this.#hasChanged = false;
    this.#compute();
  }

  /** Another moment, that a recording has kept. The light is only worked out again if it is different. */
  show({ hour, snowCover, weather }) {
    const { values } = this.weather;
    const change =
      Math.abs(hour - this.hour) * 20 +
      Math.abs(snowCover - this.snowCover) +
      Object.keys(weather).reduce((sum, name) => sum + Math.abs(weather[name] - values[name]), 0);
    if (change < 0.004) return;
    this.#clock.hour = hour;
    this.snowCover = snowCover;
    this.weather.values = { ...weather };
    this.#compute();
  }

  /** Tells all the materials about the air. Call before drawing, with the time of the picture (s). */
  apply(time) {
    this.#time = time;
    this.#writeAir();
  }

  #compute() {
    const sun = this.#clock.getDirection(this.#sun);
    const { clouds, air, rain, snow } = this.weather.values;
    const haze = 1 + smoothstep(air, 0.002, 0.012) * 2;
    const isUp = smoothstep(sun.y, -0.006, 0.012);
    const night = smoothstep(-sun.y, 0.03, 0.17);

    // Without clouds
    const direct = scale(getSunlight(Math.max(sun.y, 0.0), haze), isUp);
    let sky = [0, 0, 0];
    for (const { direction, weight } of SKY_SAMPLES) {
      sky = add(sky, getSkyColor(direction, sun, haze), weight);
    }
    // They hide the sun, and spread its light.
    const overcast = smoothstep(clouds, 0.45, 1);
    const through = lerp(1, 0.02, smoothstep(clouds, 0.4, 0.95));
    const spread = brightness(add(scale(sky, 1.2), direct, Math.max(sun.y, 0) * 0.34));
    const cloudLight = mix(scale([0.95, 1, 1.07], spread), sky, 0.12);
    const sunlight = scale(direct, through);
    const skylight = mix(sky, cloudLight, overcast);

    const total = brightness(add(skylight, sunlight, Math.max(sun.y, 0)));
    const exposure = Math.min(EXPOSURE * (total / REFERENCE) ** -ADAPTATION, MAX_EXPOSURE);
    const moon = night * lerp(1, 0.2, overcast);

    const isNight = night > 0;
    this.lightDirection.copy(isNight ? MOON : sun);
    // Never quite level with the ground, or shadows would have no end.
    if (this.lightDirection.y < 0.035) this.lightDirection.setY(0.035);
    this.lightDirection.normalize();
    const light = isNight ? scale(MOONLIGHT, moon) : scale(sunlight, exposure);
    this.sunlight.setRGB(...light);

    const boosted = scale(skylight, exposure * lerp(SKY_BOOST, 1.1, overcast));
    const grey = brightness(boosted);
    const around = add(mix(boosted, [grey, grey, grey], SKY_GREY), NIGHT_LIGHT, night);
    // Snow on the ground sends more of it back.
    const ground = 1 + 1.4 * this.snowCover;
    const flat = add(around, light, Math.max(this.lightDirection.y, 0));
    this.skylight.setRGB(...around);
    this.groundLight.setRGB(...CHANNELS.map((i) => flat[i] * GROUND[i] * ground));
    // On average, dust is partly in the sun. It mixes the light, and takes less of its color.
    const dusty = scale(add(around, light, 0.24), 1 / 2.1);
    const dustGrey = brightness(dusty);
    this.ambient.setRGB(...mix(dusty, [dustGrey, dustGrey, dustGrey], 0.35));

    const isDark = brightness(this.ambient.toArray());
    this.headlights =
      air > FOG_LIGHTS || isDark < (this.headlights ? HEADLIGHTS[1] : HEADLIGHTS[0]);

    this.#setSky({ sun, haze, exposure, sky, cloudLight, overcast, night, light, clouds });
    this.#setAirColors({ sun, haze, exposure, sky, cloudLight, overcast, night });
    const height = sun.y;
    this.look = {
      golden:
        smoothstep(height, -0.01, 0.08) * (1 - smoothstep(height, 0.15, 0.42)) * (1 - overcast),
      dusk: smoothstep(height, -0.2, -0.02) * (1 - smoothstep(height, 0.0, 0.1)),
      night,
      rain: Math.max(rain, overcast * 0.6 * (1 - snow)),
      fog: smoothstep(air, 0.006, 0.014),
      snow,
    };
    this.version += 1;
  }

  #setSky({ sun, haze, exposure, sky, cloudLight, overcast, night, light, clouds }) {
    const { sky: uniforms } = this;
    uniforms.uSun.value.copy(sun);
    uniforms.uExposure.value = exposure;
    uniforms.uHaze.value = haze;
    uniforms.uGlow.value.setRGB(...scale(sky, exposure / Math.PI));
    uniforms.uCloudLight.value.setRGB(
      ...add(scale(cloudLight, exposure / Math.PI), NIGHT_SKY, night * 0.5),
    );
    uniforms.uOvercast.value = overcast;
    uniforms.uClouds.value = clouds;
    uniforms.uNight.value.setRGB(...scale(NIGHT_SKY, night));
    uniforms.uStars.value = night * (1 - overcast);
    uniforms.uDisc.value.setRGB(...(night > 0 ? [0, 0, 0] : light));
  }

  /** Colors of the air, see shaders/air.glsl. */
  #airColors = { away: [0, 0, 0], towards: [0, 0, 0], up: [0, 0, 0] };
  #setAirColors({ sun, haze, exposure, sky, cloudLight, overcast, night }) {
    const [sunX, sunZ] = [sun.x, sun.z].map((v) => v / Math.max(Math.hypot(sun.x, sun.z), 0.001));
    const at = (x, y, z, glow) => {
      const across = Math.sqrt(1 - y * y);
      const color = getSkyColor({ x: x * across, y, z: z * across }, sun, haze);
      const clear = add(scale(color, exposure), sky, (glow * exposure) / Math.PI);
      return add(mix(clear, scale(cloudLight, exposure / Math.PI), overcast), NIGHT_SKY, night);
    };
    // A little to the side: right around the sun, it is the glow of the sun that shows.
    const [towardsX, towardsZ] = [sunX * 0.9 - sunZ * 0.436, sunZ * 0.9 + sunX * 0.436];
    this.#airColors = {
      away: at(-sunX, 0.06, -sunZ, 2),
      towards: at(towardsX, 0.06, towardsZ, 2),
      up: at(-sunX, 0.6, -sunZ, 1),
    };
  }

  #writeAir() {
    const { away, towards, up } = this.#airColors;
    const { air, mist, wet, rain, clouds } = this.weather.values;
    const { golden, dusk, night } = this.look;
    const cold = COLD_MIST * Math.max(golden * 0.6, dusk, night * 0.55);
    setAir(0, away, air);
    setAir(1, towards, mist + cold);
    setAir(2, up, 1 / MIST_HEIGHT);
    setAir(3, this.lightDirection.toArray(), this.#time);
    setAir(4, [wet, this.snowCover, rain], clouds);
    setAir(5, this.sunlight.toArray(), this.brightness);
  }
}
