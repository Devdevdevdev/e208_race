/** Every event sent through the EventBus. */
export const EVENTS = {
  /** The current scene changed. Payload: { name, previous }. */
  SCENE_CHANGED: 'scene:changed',

  /** The player changed a setting. Payload: { name, value }. */
  SETTING_CHANGED: 'setting:changed',

  /**
   * A car hit something. Payload: { car, speed (m/s), solid, point, type }. Between two cars, there is
   * one event for each, with `other`; `solid` is only true for the one responsible.
   */
  COLLISION: 'collision',

  // During a race. `entry` is a car's entry in the RaceManager.
  /** Payload: { count }, from 3 to 1. */
  RACE_COUNTDOWN: 'race:countdown',
  RACE_STARTED: 'race:started',
  /** A car went through a checkpoint or the finish line. Payload: { entry, gate }. */
  RACE_CHECKPOINT: 'race:checkpoint',
  /** A car drove past a checkpoint without going through it. Payload: { entry }. */
  RACE_MISSED: 'race:missed',
  /** Payload: { entry, sector, time, delta }. `delta` is with the best lap, or null without one. */
  RACE_SECTOR: 'race:sector',
  /** Payload: { entry, lap, isRecord, previous }. `previous` is the last record's time, or null. */
  RACE_LAP: 'race:lap',
  /** Payload: { entry, penalty }. */
  RACE_PENALTY: 'race:penalty',
  /** The co-driver announces what comes next. Payload: { text }. */
  PACE_NOTE: 'race:paceNote',
  /** The weather is about to change. Payload: { text }. */
  WEATHER_FRONT: 'weather:front',
  // On circuits only, see circuit/CircuitRules.js.
  /** Payload: { flag, text }. */
  RACE_FLAG: 'race:flag',
  /** All four wheels past the white line. Payload: { entry, strikes, isDeleted }. */
  TRACK_LIMITS: 'race:trackLimits',
  /** A car can open its rear wing now, or took the joker lap. Payload: { entry }. */
  DRS: 'race:drs',
  JOKER: 'race:joker',
  /** Payload: { entry, reason }. */
  RACE_RETIRED: 'race:retired',
  /** A car comes into the pits, stops for `time` seconds, leaves its box, and is back on the road. */
  PIT_ENTRY: 'pit:entry',
  PIT_STOP: 'pit:stop',
  PIT_RELEASE: 'pit:release',
  PIT_EXIT: 'pit:exit',
  /** Someone talks to the player on the radio. Payload: { text }. */
  RADIO: 'race:radio',
  /** A car completed its last lap. Payload: { entry }. */
  RACE_FINISHED: 'race:finished',

  /** Emit to end the stage, finished or not. */
  RACE_OVER: 'race:over',
};
