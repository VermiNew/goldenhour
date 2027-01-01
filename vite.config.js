import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// The one place the version comes from: package.json.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  root: '.',
  publicDir: 'public',
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  server: {
    host: '0.0.0.0',
    port: 5180,
    strictPort: true,
    // Rooms during development: run `npm run server` alongside (it needs a build once: npm run build).
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:6610', ws: true },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 5181,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2023',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: id => (id.replaceAll('\\', '/').includes('/node_modules/three/') ? 'three' : undefined),
      },
    },
  },
});
