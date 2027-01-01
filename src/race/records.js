import { listSaved, readSaved, removeSaved, writeSaved } from '@/core/storage.js';
import { LapRecording } from '@/race/LapRecording.js';

/** Best laps are kept in the browser, for this many tracks. The oldest ones go first. */
const MAX_RECORDS = 30;
const PREFIX = 'best-lap:';
/** To change with the handling of the car: laps of another car can't be compared. */
const HANDLING = 2;

/**
 * Identifies a track by what changes lap times: its shape, surfaces and weather. An edited track, or
 * another random one, doesn't get the ghost of a different road. Neither does weather that changes.
 */
export function getTrackKey(track, isChanging = false) {
  const { centerline, checkpoints, startLine, surfaces, jumps, weather, relief } = track;
  const text = JSON.stringify([
    HANDLING,
    centerline,
    checkpoints,
    startLine,
    surfaces,
    jumps,
    isChanging ? 'changing' : weather,
    // Only circuits have hills.
    ...(relief ? [relief, track.crossings] : []),
  ]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Best lap on a track, { time, sectors, recording }, or null. */
export function loadBestLap(key) {
  const { time, sectors, values } = readSaved(PREFIX + key) ?? {};
  const isValid =
    time > 0 && sectors?.length > 0 && Array.isArray(values) && values.every(Number.isFinite);
  return isValid ? { time, sectors, recording: new LapRecording(values) } : null;
}

/** Returns false if the browser refused to save it. The game goes on without it. */
export function saveBestLap(key, { time, sectors, recording }) {
  const data = { time, sectors, values: recording.values, savedAt: Date.now() };
  const isSaved = writeSaved(PREFIX + key, data);
  if (isSaved) removeOldest(MAX_RECORDS);
  return isSaved;
}

/** Makes room for something more important, by forgetting half of the ghosts. */
export function forgetSomeBestLaps() {
  removeOldest(Math.floor(listSaved(PREFIX).length / 2));
}

function removeOldest(kept) {
  const keys = listSaved(PREFIX);
  if (keys.length <= kept) return;
  const ages = new Map(keys.map((key) => [key, readSaved(key)?.savedAt ?? 0]));
  keys.sort((a, b) => ages.get(a) - ages.get(b));
  for (const key of keys.slice(0, keys.length - kept)) removeSaved(key);
}
