import { defineConfig } from 'vite';

export default defineConfig({
  // 'mpa' turns off the SPA fallback, so a missing /room/gl/room.glb is a real
  // 404 instead of index.html served with status 200.
  appType: 'mpa',
  server: {
    port: 3123,
    strictPort: true,
    // The portfolio copy, Blender sources and scratch folders are not part of
    // the room app; without this their builds reload the room page.
    watch: { ignored: ['**/site/**', '**/.work/**', '**/room-src/**', '**/plan/**'] },
  },
  preview: { port: 3123, strictPort: true },
  build: {
    target: 'es2022',
    // three.js alone is ~700 kB minified; it lives in the lazily loaded room chunk.
    chunkSizeWarningLimit: 1000,
  },
});
