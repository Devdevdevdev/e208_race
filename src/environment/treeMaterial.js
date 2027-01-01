import {
  Color,
  DoubleSide,
  MeshDepthMaterial,
  MeshLambertMaterial,
  RGBADepthPacking,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { createBarkTexture, createFoliageTexture } from '@/environment/foliageTexture.js';
import { SPECIES } from '@/environment/species.js';
import { getTreeShape } from '@/environment/treeShapes.js';
import FRAGMENT from '@/shaders/treeFragment.glsl';
import VERTEX from '@/shaders/treeVertex.glsl';

const GLOW = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    if (vTreeLook.y > 0.5) {
      float through = pow(max(dot(-geometryViewDir, directionalLights[0].direction), 0.0), 3.0);
      reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb
        * RECIPROCAL_PI * (0.12 + 0.9 * through) * vTreeLook.x;
    }
  #endif
`;

/** Never and always, as the range of distances of a material. */
export const EVERYWHERE = [-2, -1, 1e6, 1e6 + 1];

let textures = null;
/** The same for every stage. */
const getTextures = () => {
  textures ??= { foliage: createFoliageTexture(), bark: createBarkTexture() };
  return textures;
};

/**
 * What all the trees of a stage share. Change the values to change the forest: `season` goes from
 * 0 (spring) to 1 (winter), with everything in between, `snow` from 0 to 1, and `windSpeed` too.
 */
export const createForestUniforms = ({ season, snow, wind }) => ({
  time: { value: 0 },
  windDirection: { value: new Vector2(0.874, 0.486) },
  windSpeed: { value: wind },
  season: { value: season / 3 },
  snow: { value: snow },
});

/**
 * The material of a species, for the shapes of treeShapes.js at a `level` of detail. `range`: distances to the camera where
 * it starts to appear, is all there, starts to disappear and is gone (m). `material.userData.depth` is
 * the one for its shadows. With `isPicture`, it is for the pictures of ImpostorAtlas.js.
 */
export function createTreeMaterial(
  name,
  shared,
  { level = 0, range = EVERYWHERE, isPicture = false } = {},
) {
  const { bark, leaves, late, sick, amounts } = SPECIES[name];
  const { foliage, bark: barkTexture } = getTextures();
  const { vertices, variants } = getTreeShape(name, level);
  const uniforms = {
    ...shared,
    treeVertices: { value: vertices },
    treeVariants: { value: variants.flat() },
    foliage: { value: foliage },
    barkPicture: { value: barkTexture },
    barkPattern: { value: new Vector3().setComponent(bark.pattern, 1) },
    barkDark: { value: new Color(bark.dark) },
    barkLight: { value: new Color(bark.light) },
    barkTop: { value: new Color(bark.top) },
    leafColors: { value: leaves.map((color) => new Color(color)) },
    leafAmounts: { value: new Vector4(...amounts) },
    lateColor: { value: new Color(late) },
    sickColor: { value: new Color(sick) },
    range: { value: new Vector4(...range) },
    isPicture: { value: isPicture },
  };

  const material = new MeshLambertMaterial({ side: DoubleSide, alphaToCoverage: !isPicture });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${VERTEX}\nvoid main() {`)
      .replace(
        '#include <beginnormal_vertex>',
        'vec3 treePlace;\nvec3 objectNormal;\nplaceTree(treePlace, objectNormal);',
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = treePlace;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${FRAGMENT}\nvoid main() {`)
      .replace(
        '#include <map_fragment>',
        `vec3 flatNormal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        float facing = isPicture ? 1.0 : abs(dot(flatNormal, normalize(vViewPosition)));
        vec3 up = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
        diffuseColor *= getTreeColor(up, facing);`,
      )
      // Some sunlight goes through the leaves, towards someone who looks at the sun.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${GLOW}`)
      // Both sides of a leaf are lit in the same way: its normal is that of the crown.
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
  };
  material.customProgramCacheKey = () => 'tree';

  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${VERTEX}\nvoid main() {`)
      .replace(
        '#include <begin_vertex>',
        'vec3 transformed;\nvec3 unused;\nplaceTree(transformed, unused);',
      );
    // Many leaves are behind each other for the sun: as little work as possible for each one.
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        'uniform sampler2D foliage;\nvarying vec2 vTreeUv;\nvarying vec4 vTreeLook;\nvoid main() {',
      )
      .replace(
        '#include <map_fragment>',
        'if (vTreeLook.y > 0.5 && texture2D(foliage, vTreeUv).a < 0.36) discard;',
      );
  };
  depth.customProgramCacheKey = () => 'tree-depth';
  material.userData.depth = depth;
  return material;
}
