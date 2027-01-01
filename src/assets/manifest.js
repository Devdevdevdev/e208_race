import { TREE_MANIFEST } from '@/environment/treeFiles.js';
import { TRACK_MANIFEST } from '@/tracks/TrackManager.js';
import { CAR_MANIFEST } from '@/vehicles/carAssets.js';

/**
 * Assets loaded by the loading scene. Types: texture, model (glTF), sound, json.
 *
 *   import carUrl from './models/car.glb?url';
 *   { key: 'car', type: 'model', url: carUrl }
 *
 * then `game.assets.get('car')`. Textures are treated as colors; for normal or roughness maps, add
 * `colorSpace: NoColorSpace`.
 *
 * Tracks are added by themselves: every file in tracks/data is loaded. The files of the
 * car and of the trees are in the public folder, where `npm run car` and `npm run trees` put them.
 */
export const MANIFEST = [...TRACK_MANIFEST, ...CAR_MANIFEST, ...TREE_MANIFEST];
