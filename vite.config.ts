import vikeSolid from 'vike-solid/vite';
import vike from 'vike/plugin';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const root = resolve(__dirname, '.');

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vike({ prerender: true }), vikeSolid()],
  resolve: {
    alias: {
      '@': resolve(root, 'src'),
    },
  },

  // Tauri expects a fixed port and needs to keep its errors visible.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
});
