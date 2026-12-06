import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  root: 'src',
  base: './',
  publicDir: 'public',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2020',
    chunkSizeWarningLimit: 2000
  },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5173, host: true }
});
