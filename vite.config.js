import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import { glsl } from './scripts/glsl-plugin.js';

export default defineConfig({
  // Relative paths let the build run from any subfolder (itch.io, GitHub Pages...).
  base: './',
  plugins: [glsl(fileURLToPath(new URL('./src/shaders', import.meta.url)))],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    sourcemap: true,
    // Three.js alone is about 500 kB, so the default 500 kB warning would always fire.
    chunkSizeWarningLimit: 900,
  },
});
