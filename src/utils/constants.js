/** Duration of one simulation step, in seconds. */
export const FIXED_DT = 1 / 60;

/** Longest frame the loop will try to catch up on, in seconds. */
export const MAX_FRAME_TIME = 0.25;

/** Caps the resolution on very dense screens, where extra pixels cost speed for little gain. */
export const MAX_PIXEL_RATIO = 2;
/** Most pixels of the picture on the screen: those of a 4K screen. */
export const MAX_PIXELS = 3840 * 2160;
/** The same when the computer can't keep up: filling a 4K screen takes time, even from few pixels. */
export const FEWER_PIXELS = 2560 * 1440;
/** Most pixels drawn in a frame. Larger pictures are made of several, see rendering/TemporalUpscale.js. */
export const MAX_DRAWN_PIXELS = 2_000_000;

/** Vertical field of view in degrees; distances in metres. */
export const CAMERA = {
  fov: 60,
  near: 0.1,
  far: 1000,
};

export const SCENES = {
  LOADING: 'loading',
  MENU: 'menu',
  GENERATOR: 'generator',
  GAMEPLAY: 'gameplay',
  PAUSE: 'pause',
  GAME_OVER: 'gameOver',
  CAREER: 'career',
  GARAGE: 'garage',
  SESSION_RESULT: 'sessionResult',
  SETTINGS: 'settings',
  SHOWROOM: 'showroom',
  SETUP: 'setup',
  CIRCUIT: 'circuit',
  WEEKEND: 'weekend',
  REPLAY: 'replay',
};

/** Track id that opens the test ground instead of a track. */
export const TEST_GROUND = 'test-ground';

/** Track id of the last random track. */
export const GENERATED_TRACK = 'generated';

/** Key that changes how much telemetry is shown, as a KeyboardEvent.code. */
export const TELEMETRY_KEY = 'KeyT';

/** Key that toggles debug mode, as a KeyboardEvent.code. */
export const DEBUG_KEY = 'KeyG';
/** Key that damages the player's car while debug mode is on. */
export const DEBUG_DAMAGE_KEY = 'KeyK';

export const COLORS = {
  background: '#16281c',
  sky: '#cfe3ee',
  ground: '#3b3a26',
  sun: '#fff1d6',
  hitbox: '#ffe14d',
};

/**
 * Order in which things are drawn (`renderOrder` in Three.js), from back to front. Solid things are
 * drawn first and sorted by the graphics card; see-through ones need the right order. The
 * effects of the PostProcess, and then the HUD, come on top of it all.
 */
export const LAYERS = {
  sky: -3000,
  /** Each surface zone adds one, to cover those before it. */
  ground: -2000,
  startLine: -1,
  /** Trees, objects and cars. */
  world: 0,
  groundMarks: 1,
  mist: 3,
  dust: 4,
  /** Leaves, rain and snow. */
  air: 5,
  debug: 10,
};
