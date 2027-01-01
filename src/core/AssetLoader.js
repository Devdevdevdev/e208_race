import { AudioLoader, SRGBColorSpace, TextureLoader } from 'three';

let modelLoader = null;
/** Loaded on demand: the glTF parser is large, and so is Draco's, for compressed files. */
const getModelLoader = () => {
  modelLoader ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/loaders/DRACOLoader.js'),
  ]).then(([{ GLTFLoader }, { DRACOLoader }]) =>
    new GLTFLoader().setDRACOLoader(new DRACOLoader()),
  );
  return modelLoader;
};

const LOADERS = {
  async texture({ url, colorSpace = SRGBColorSpace }) {
    const texture = await new TextureLoader().loadAsync(url);
    texture.colorSpace = colorSpace;
    return texture;
  },

  async model({ url }) {
    const loader = await getModelLoader();
    return loader.loadAsync(url);
  },

  sound: ({ url }) => new AudioLoader().loadAsync(url),

  async json({ url }) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  },
};

/** Loads files listed in a manifest (see assets/manifest.js) and keeps them for later use. */
export class AssetLoader {
  #assets = new Map();

  /**
   * Loads every asset that isn't loaded yet. `onProgress({ loaded, total, ratio })` is called at
   * the start and after each asset. If some fail, the others still load, then this throws; calling
   * it again retries only the ones that failed.
   */
  async load(manifest, onProgress = () => {}) {
    const total = manifest.length;
    let loaded = 0;
    const report = () => onProgress({ loaded, total, ratio: total === 0 ? 1 : loaded / total });
    report();

    const failures = [];
    await Promise.all(
      manifest.map(async (entry) => {
        try {
          if (!this.has(entry.key)) this.#assets.set(entry.key, await this.#loadOne(entry));
        } catch (error) {
          failures.push({ key: entry.key, error });
          return;
        }
        loaded += 1;
        report();
      }),
    );

    if (failures.length > 0) {
      const keys = failures.map(({ key }) => key).join(', ');
      throw new AggregateError(
        failures.map(({ error }) => error),
        `Could not load: ${keys}`,
      );
    }
  }

  has(key) {
    return this.#assets.has(key);
  }

  get(key) {
    if (!this.has(key)) throw new Error(`Asset not loaded: "${key}"`);
    return this.#assets.get(key);
  }

  #loadOne(entry) {
    const loader = LOADERS[entry.type];
    if (!loader) throw new Error(`Unknown asset type: "${entry.type}"`);
    return loader(entry);
  }
}
