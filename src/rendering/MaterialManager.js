import { ShaderMaterial } from 'three';
import FULL_SCREEN from '@/shaders/fullScreen.glsl';

const MAIN = 'void main() {';

/** Puts pieces of GLSL in the place of others, which have to be there. */
function replaceAll(text, parts, name) {
  let result = text;
  for (const [part, replacement] of Object.entries(parts)) {
    if (!result.includes(part)) throw new Error(`${name}: there is no "${part}" to replace`);
    result = result.replace(part, () => replacement);
  }
  return result;
}

/**
 * Adds GLSL to a material of Three.js, which keeps its lights, shadows and fog. The files in src/shaders
 * can include those of lygia: Vite puts them together, see scripts/glsl-plugin.js.
 *
 * - name: the same for all the materials that are changed in the same way
 * - uniforms: { name: { value } }. They are shared, not copied
 * - vertex, fragment: { functions, parts }: a text to add before main(), and pieces of the original, such
 *   as '#include <map_fragment>', with what comes in their place
 */
export function extendMaterial(material, { name, uniforms = {}, vertex, fragment }) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    for (const [key, change] of [
      ['vertexShader', vertex],
      ['fragmentShader', fragment],
    ]) {
      if (!change) continue;
      const { functions = '', parts = {} } = change;
      const text = replaceAll(shader[key], parts, name);
      shader[key] = text.replace(MAIN, () => `${functions}\n${MAIN}`);
    }
  };
  material.customProgramCacheKey = () => name;
  return material;
}

/** A material for a picture that fills the screen or a texture. `uniforms` are plain values. */
export function createScreenMaterial(fragmentShader, uniforms, options = {}) {
  return new ShaderMaterial({
    uniforms: Object.fromEntries(
      Object.entries(uniforms).map(([name, value]) => [name, { value }]),
    ),
    vertexShader: FULL_SCREEN,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    ...options,
  });
}
