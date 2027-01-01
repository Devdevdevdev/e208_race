/**
 * What the game remembers, in the browser's localStorage: career, settings and ghosts. Reading and
 * writing never throw: storage can be full, damaged by hand, or not allowed at all.
 */
const PREFIX = 'forest-rally:';

/** Returns null if there is nothing, or if it can't be read. */
export function readSaved(key) {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key));
  } catch {
    return null;
  }
}

/** Returns false if the browser refused to save it. */
export function writeSaved(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`"${key}" could not be saved.`, error);
    return false;
  }
}

export function removeSaved(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // Storage is not allowed: there was nothing to remove.
  }
}

/** Every key that starts with `start`. */
export function listSaved(start) {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX + start))
      .map((key) => key.slice(PREFIX.length));
  } catch {
    return [];
  }
}
