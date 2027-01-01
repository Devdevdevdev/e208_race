import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const INCLUDE = /^[ \t]*#include\s+"([^"]+)"[^\n]*$/gm;

/**
 * Text of a shader with the files that it includes, such as `#include "lygia/generative/fbm.glsl"`. Paths
 * start from the file, or from src/shaders. Each file is only added once: those of lygia
 * include each other a lot. `#include <name>`, without quotes, is left to Three.js.
 */
async function readShader(path, root, done) {
  done.add(path);
  const text = await readFile(path, 'utf8');
  let result = '';
  let end = 0;
  for (const match of text.matchAll(INCLUDE)) {
    result += text.slice(end, match.index);
    end = match.index + match[0].length;
    const [, name] = match;
    const target = name.startsWith('lygia/') ? resolve(root, name) : resolve(dirname(path), name);
    if (!done.has(target)) result += await readShader(target, root, done);
  }
  return result + text.slice(end);
}

/** Comments and empty lines are of no use to the graphics card. */
const shorten = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/[^\n]*$/gm, '')
    .replace(/\n\s*\n+/g, '\n');

/** Lets Vite import .glsl files as text, with their includes. */
export function glsl(root) {
  return {
    name: 'glsl-includes',
    enforce: 'pre',
    async load(id) {
      const [path, query] = id.split('?');
      if (!path.endsWith('.glsl') || query?.includes('raw')) return null;
      const files = new Set();
      const text = await readShader(path, root, files);
      // The page is updated when one of them changes.
      for (const file of files) this.addWatchFile(file);
      return `export default ${JSON.stringify(shorten(text))};`;
    },
  };
}
