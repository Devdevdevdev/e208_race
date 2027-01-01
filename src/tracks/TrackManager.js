import { DIFFICULTIES, validateTrack } from '@/tracks/trackFormat.js';

/** Prefix of the tracks' keys in the AssetLoader. */
const ASSET_PREFIX = 'track:';

/** Manifest entries for every file in tracks/data. A track's id is its file name. */
export const TRACK_MANIFEST = Object.entries(
  import.meta.glob('./data/*.json', { query: '?url', import: 'default', eager: true }),
).map(([path, url]) => {
  const id = path.split('/').at(-1).replace('.json', '');
  return { key: ASSET_PREFIX + id, type: 'json', url };
});

/** Knows every track of the game. Track files are described in tracks/README.md. */
export class TrackManager {
  #tracks = new Map();
  /** Ids that are left out of the list. */
  #hidden = new Set();

  /** Every track, from easiest to hardest, each with its `id`. */
  get list() {
    const level = (track) => DIFFICULTIES.indexOf(track.difficulty);
    return [...this.#tracks.entries()]
      .filter(([id]) => !this.#hidden.has(id))
      .map(([id, track]) => ({ id, ...track }))
      .sort((a, b) => level(a) - level(b) || a.name.localeCompare(b.name));
  }

  /** Adds the tracks loaded by the AssetLoader. A broken one is reported and left out. */
  addLoaded(assets) {
    for (const { key } of TRACK_MANIFEST) {
      try {
        this.add(key.slice(ASSET_PREFIX.length), assets.get(key));
      } catch (error) {
        console.error(error.message);
      }
    }
  }

  /**
   * Adds a track from its definition, e.g. a generated one. Throws if it is not valid. A `hidden`
   * one can be driven, but is not in the list.
   */
  add(id, definition, { hidden = false } = {}) {
    const errors = validateTrack(definition);
    if (errors.length > 0) {
      const shown = errors.slice(0, 10).map((error) => `\n- ${error}`);
      const hidden = errors.length > 10 ? `\n- and ${errors.length - 10} more` : '';
      throw new Error(`Track "${id}" is not valid:${shown.join('')}${hidden}`);
    }
    this.#tracks.set(id, definition);
    if (hidden) this.#hidden.add(id);
  }

  has(id) {
    return this.#tracks.has(id);
  }

  get(id) {
    if (!this.#tracks.has(id)) throw new Error(`Unknown track: "${id}"`);
    return this.#tracks.get(id);
  }
}
