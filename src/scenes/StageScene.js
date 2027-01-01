import { Scene } from '@/core/Scene.js';
import { createReflections } from '@/effects/reflections.js';
import { Particles } from '@/entities/Particles.js';
import { TyreMarks } from '@/entities/TyreMarks.js';
import { Weather } from '@/entities/Weather.js';
import { setLand } from '@/rendering/air.js';
import { setReflectedSky } from '@/rendering/TrackSurface.js';
import { DEFAULT_THEME, THEMES } from '@/tracks/themes.js';

/** What cars reflect is drawn again when the light has changed by this share, but not too often (s). */
const REFLECTION_CHANGE = 0.12;
const REFLECTION_INTERVAL = 2;

/**
 * A place with cars in it, its light and its weather, whether they are driven or shown again. Subclasses set
 * `track`, `cars` and `player`, the car that everything is about, before prepareStage().
 */
export class StageScene extends Scene {
  /** Seconds since the scene opened. The race has its own clock. */
  time = 0;
  /** What the cars reflect, and in which light it was drawn: { light, time }. */
  #renderer;
  #reflections = null;
  #reflected = null;

  /** Everything around the cars. Call it once they are there. */
  prepareStage(atmosphere) {
    this.tyreMarks = this.add(new TyreMarks());
    this.particles = this.add(new Particles());
    this.setAtmosphere(atmosphere);
    this.weather = this.add(new Weather({ atmosphere, player: this.player }));
    this.particles.light = atmosphere.ambient;
    this.tyreMarks.light = atmosphere.ambient;
    this.followWeather();
  }

  prepareGraphics(renderer) {
    this.#renderer = renderer;
    // Another scene may have been on top of this one.
    setReflectedSky(this.sky.texture);
    this.signal.addEventListener(
      'abort',
      () => {
        this.#reflections?.dispose();
        // The next scene has no hills.
        setLand(null, this.camera.position);
      },
      { once: true },
    );
    this.#updateReflections();
  }

  /** Gives the cars something to reflect. Override to give it to other things too. */
  setReflections(texture) {
    for (const car of this.cars) car.setReflections(texture);
  }

  /** What the light and the weather do to the cars and to the road. */
  followWeather() {
    const { headlights, weather } = this.atmosphere;
    for (const car of this.cars) if (car.headlights !== headlights) car.headlights = headlights;
    if (weather.isChanging && this.track.weather !== 'snow') {
      this.track.wetness = weather.values.wet;
    }
    if (!this.track.circuit) return;
    // The lights of a circuit follow the player.
    const { show } = this.track;
    show.position = this.player.position;
    show.isDark = headlights;
  }

  /** Call in interpolate(), once the camera is placed. */
  followCamera() {
    const { atmosphere, camera } = this;
    setLand(this.track.circuit, camera.position, atmosphere.headlights);
    for (const car of this.cars) car.setCamera(camera);
    this.#checkReflections();
  }

  #updateReflections() {
    const { atmosphere, track } = this;
    const ground = (track.theme ?? THEMES[DEFAULT_THEME]).grass;
    const last = this.#reflections;
    this.#reflections = createReflections(this.#renderer, { atmosphere, ground });
    this.#reflected = { light: atmosphere.ambient.clone(), time: this.time };
    this.setReflections(this.#reflections.texture);
    last?.dispose();
  }

  /** Draws what the cars reflect again if the light is not the same any more. */
  #checkReflections() {
    if (!this.#reflected || Math.abs(this.time - this.#reflected.time) < REFLECTION_INTERVAL)
      return;
    const { light } = this.#reflected;
    const { ambient } = this.atmosphere;
    const change = ['r', 'g', 'b'].map((key) => Math.abs(ambient[key] / light[key] - 1));
    if (Math.max(...change) > REFLECTION_CHANGE) this.#updateReflections();
  }
}
