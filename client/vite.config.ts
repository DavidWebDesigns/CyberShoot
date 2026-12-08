import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// En desarrollo, el servidor (server/dev.ts) carga esta configuración y monta Vite como
// middleware en su propio puerto: página, HMR y WebSocket del juego comparten puerto.
// `npm run build` genera client/dist, que el servidor sirve en producción.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // El worker del mundo (client/world/meshWorker.ts) es un módulo ES.
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
    // Three.js solo ya pesa más de 500 kB minificado; no es un problema real.
    chunkSizeWarningLimit: 1000,
  },
});
