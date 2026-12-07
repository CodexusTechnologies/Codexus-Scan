// Test harness server: node_modules/.bin/vite --config tests/vite.config.js
import { defineConfig } from 'vite';
export default defineConfig({
  root: 'tests',
  server: { port: 5190, fs: { strict: false }, hmr: false, watch: null },
  define: { __APP_VERSION__: '"test"' }
});
